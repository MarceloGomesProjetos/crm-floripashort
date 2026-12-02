// Orçamentos: montagem com itens do catálogo, desconto com aprovação, PDF e envio pelo WhatsApp.
import {
  calcularTotais,
  dataValida,
  detalheDoItem,
  formatarMoeda,
  formatarPercentual,
  formatarTelefone,
  hojeLocal,
  limiteDoPapel,
  normalizarTelefone,
  somarDias,
  STATUS_ORCAMENTO,
  telefoneValido,
  textoPropostaWhatsapp,
  totalItem,
  type ItemEntrada,
} from '@crm/core';
import { Hono } from 'hono';
import { registro } from '../auditoria';
import { corpoJson, exigeEmpresa, type AppTipos, type Ctx } from '../contexto';
import { tokenAleatorio } from '../cripto';
import { agoraIso, etapasDaEmpresa, evento, exigeCliente, exigeOportunidade, responsavelPedido, textoOpcional, tocarOportunidade, veTudo } from '../crm';
import { empresaPorId } from '../dados';
import { HttpErro } from '../env';
import {
  aprovacoesPendentes,
  avisarDonos,
  credenciaisDaEmpresa,
  decidirAprovacao,
  exigeLinhaOrcamento,
  exigePapel,
  limitesDaEmpresa,
  linhaOrcamento,
  linkPdf,
  montarOrcamento,
  planoComOrcamentos,
  produtoPorId,
  resumoDaLinha,
  SELECT_ORCAMENTO,
  type LinhaOrcamento,
} from '../orcamentos';
import { emSegundoPlano, enviarGanhoAoOmie } from '../omie';
import { gerarPdfOrcamento } from '../pdf';
import { enviarTemplate } from '../whatsapp';

export const rotasOrcamentos = new Hono<AppTipos>();
rotasOrcamentos.use('*', exigeEmpresa(), planoComOrcamentos);

const origem = (c: Ctx) => new URL(c.req.url).origin;

/** O que o editor precisa saber: meu limite de desconto, os limites da empresa e se o WhatsApp da empresa está ligado. */
rotasOrcamentos.get('/config', async (c) => {
  const { empresaId, papel } = c.get('ctx');
  const limites = await limitesDaEmpresa(c.env.DB, empresaId);
  const cred = await credenciaisDaEmpresa(c.env, empresaId);
  return c.json({ meuLimiteBp: limiteDoPapel(papel, limites), limites, whatsappEmpresa: Boolean(cred), validadeDias: 15 });
});

rotasOrcamentos.get('/', async (c) => {
  const { empresaId, papel } = c.get('ctx');
  const filtros = ['o.empresa_id = ?'];
  const params: unknown[] = [empresaId];
  if (!veTudo(papel)) {
    filtros.push('o.responsavel_id = ?');
    params.push(c.get('usuario').id);
  } else if (c.req.query('responsavel')) {
    filtros.push('o.responsavel_id = ?');
    params.push(c.req.query('responsavel'));
  }
  const status = c.req.query('status');
  if (status && (STATUS_ORCAMENTO as readonly string[]).includes(status)) {
    filtros.push('o.status = ?');
    params.push(status);
  }
  for (const campo of ['clienteId', 'oportunidadeId'] as const) {
    const v = c.req.query(campo);
    if (v) {
      filtros.push(campo === 'clienteId' ? 'o.cliente_id = ?' : 'o.oportunidade_id = ?');
      params.push(v);
    }
  }
  const q = (c.req.query('q') ?? '').trim();
  if (q) {
    if (/^\d+$/.test(q)) {
      filtros.push('(o.numero = ? OR c.busca LIKE ?)');
      params.push(Number(q), `%${q}%`);
    } else {
      filtros.push('c.busca LIKE ?');
      params.push(`%${q.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()}%`);
    }
  }
  const { results } = await c.env.DB.prepare(`${SELECT_ORCAMENTO} WHERE ${filtros.join(' AND ')} ORDER BY o.atualizado_em DESC LIMIT 200`)
    .bind(...params)
    .all<LinhaOrcamento>();
  return c.json({ orcamentos: results.map(resumoDaLinha) });
});

/** Pedidos de desconto esperando decisão (dono e gestor). */
rotasOrcamentos.get('/aprovacoes', async (c) => {
  exigePapel(c, 'dono', 'gestor');
  return c.json({ aprovacoes: await aprovacoesPendentes(c.env.DB, c.get('ctx').empresaId) });
});

rotasOrcamentos.post('/aprovacoes/:id', async (c) => {
  exigePapel(c, 'dono', 'gestor');
  const { empresaId, papel } = c.get('ctx');
  const { decisao } = await corpoJson(c);
  if (decisao !== 'aprovar' && decisao !== 'recusar') throw new HttpErro(400, 'Decisão inválida.');
  const a = await decidirAprovacao(c.env, { empresaId, aprovacaoId: c.req.param('id'), decisorId: c.get('usuario').id, papel, aprovar: decisao === 'aprovar' });
  return c.json(a);
});

function lerItens(v: unknown): Omit<ItemEntrada, 'precoTabelaCentavos'>[] {
  if (!Array.isArray(v) || v.length === 0) throw new HttpErro(400, 'Inclua pelo menos um item.');
  if (v.length > 200) throw new HttpErro(400, 'O orçamento pode ter até 200 itens.');
  return v.map((bruto, i) => {
    const x = (bruto ?? {}) as Record<string, unknown>;
    const n = `Item ${i + 1}:`;
    const descricao = typeof x.descricao === 'string' ? x.descricao.trim() : '';
    if (!descricao) throw new HttpErro(400, `${n} informe a descrição.`);
    if (descricao.length > 300) throw new HttpErro(400, `${n} descrição pode ter até 300 caracteres.`);
    const q = x.quantidade;
    if (typeof q !== 'number' || !Number.isFinite(q) || q <= 0 || q > 1_000_000) throw new HttpErro(400, `${n} quantidade inválida.`);
    const preco = x.precoUnitarioCentavos;
    if (typeof preco !== 'number' || !Number.isInteger(preco) || preco < 0 || preco > 1e11) throw new HttpErro(400, `${n} preço inválido.`);
    return {
      produtoId: typeof x.produtoId === 'string' && x.produtoId ? x.produtoId : null,
      descricao,
      codigo: typeof x.codigo === 'string' ? x.codigo.trim().slice(0, 40) : '',
      unidade: (typeof x.unidade === 'string' && x.unidade.trim().slice(0, 10)) || 'un',
      quantidade: Math.round(q * 1000) / 1000,
      precoUnitarioCentavos: preco,
      automatico: x.automatico === true,
    };
  });
}

function lerDesconto(v: unknown): number {
  if (v === undefined || v === null || v === '') return 0;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 10000) throw new HttpErro(400, 'Desconto inválido.');
  return v;
}

/**
 * Grava o orçamento (novo ou existente). Mede o desconto real sobre a tabela; acima do limite de quem salva
 * (e do que já foi aprovado), o orçamento fica "aguardando" e os donos recebem o pedido no WhatsApp.
 */
async function salvar(c: Ctx, atual: LinhaOrcamento | null) {
  const { empresaId, papel } = c.get('ctx');
  const db = c.env.DB;
  const eu = c.get('usuario').id;
  const corpo = await corpoJson(c);

  const cliente = await exigeCliente(db, empresaId, corpo.clienteId ?? atual?.cliente_id);
  let oportunidadeId: string | null = atual?.oportunidade_id ?? null;
  if (corpo.oportunidadeId !== undefined) {
    oportunidadeId = corpo.oportunidadeId ? (await exigeOportunidade(c, corpo.oportunidadeId)).id : null;
  }
  if (oportunidadeId) {
    const op = await exigeOportunidade(c, oportunidadeId);
    if (op.clienteId !== cliente.id) throw new HttpErro(400, 'A oportunidade escolhida é de outro cliente.');
  }
  const responsavelId = atual ? await responsavelPedido(c, corpo.responsavelId, atual.responsavel_id) : await responsavelPedido(c, corpo.responsavelId);

  // Preço de tabela vem do catálogo (nunca do app): é com ele que o desconto real é medido.
  const entradas = lerItens(corpo.itens);
  const itens: (ItemEntrada & { detalhe: string })[] = [];
  for (const e of entradas) {
    let precoTabela = e.precoUnitarioCentavos;
    let codigo = e.codigo;
    let detalhe = '';
    if (e.produtoId) {
      const p = await produtoPorId(db, empresaId, e.produtoId);
      if (!p) throw new HttpErro(404, `Produto não encontrado: ${e.descricao}.`);
      precoTabela = p.precoCentavos;
      codigo = p.codigo;
      detalhe = detalheDoItem(p, e.quantidade);
    }
    // Só item do catálogo pode ser "calculado pelo Cellos".
    itens.push({ ...e, codigo, precoTabelaCentavos: precoTabela, detalhe, automatico: Boolean(e.automatico && e.produtoId) });
  }
  const descontoBp = lerDesconto(corpo.descontoBp);
  const totais = calcularTotais(itens, descontoBp);
  const observacoes = textoOpcional(corpo.observacoes, 'Observações', 2000);
  let validade = atual?.validade ?? somarDias(hojeLocal(), 15);
  if (corpo.validade !== undefined && corpo.validade !== null && corpo.validade !== '') {
    if (!dataValida(corpo.validade)) throw new HttpErro(400, 'Validade inválida.');
    validade = corpo.validade;
  }
  if (atual && (atual.status === 'aceito' || atual.status === 'recusado')) {
    throw new HttpErro(409, 'Orçamento já fechado com o cliente. Crie um novo orçamento.');
  }

  const limites = await limitesDaEmpresa(db, empresaId);
  const aprovado = atual?.desconto_aprovado_bp ?? 0;
  const precisaAprovar = totais.descontoEfetivoBp > Math.max(limiteDoPapel(papel, limites), aprovado);
  const status = precisaAprovar ? 'aguardando' : 'rascunho';
  const agora = agoraIso();
  const id = atual?.id ?? crypto.randomUUID();
  const ops: D1PreparedStatement[] = [];

  if (atual) {
    ops.push(
      db
        .prepare(
          `UPDATE orcamentos SET cliente_id = ?, oportunidade_id = ?, responsavel_id = ?, status = ?, desconto_bp = ?, subtotal_centavos = ?,
             desconto_centavos = ?, total_centavos = ?, tabela_centavos = ?, desconto_efetivo_bp = ?, observacoes = ?, validade = ?, atualizado_em = ?
            WHERE empresa_id = ? AND id = ?`,
        )
        .bind(cliente.id, oportunidadeId, responsavelId, status, descontoBp, totais.subtotalCentavos, totais.descontoCentavos, totais.totalCentavos, totais.tabelaCentavos, totais.descontoEfetivoBp, observacoes, validade, agora, empresaId, id),
      db.prepare('DELETE FROM itens_orcamento WHERE empresa_id = ? AND orcamento_id = ?').bind(empresaId, id),
    );
  } else {
    // Número sequencial por empresa, calculado no próprio INSERT.
    ops.push(
      db
        .prepare(
          `INSERT INTO orcamentos (id, empresa_id, numero, cliente_id, oportunidade_id, responsavel_id, status, desconto_bp, subtotal_centavos,
             desconto_centavos, total_centavos, tabela_centavos, desconto_efetivo_bp, observacoes, validade, token_publico)
           SELECT ?, ?, COALESCE(MAX(numero), 0) + 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM orcamentos WHERE empresa_id = ?`,
        )
        .bind(id, empresaId, cliente.id, oportunidadeId, responsavelId, status, descontoBp, totais.subtotalCentavos, totais.descontoCentavos, totais.totalCentavos, totais.tabelaCentavos, totais.descontoEfetivoBp, observacoes, validade, tokenAleatorio(), empresaId),
    );
  }
  itens.forEach((it, i) =>
    ops.push(
      db
        .prepare(
          `INSERT INTO itens_orcamento (id, empresa_id, orcamento_id, produto_id, ordem, codigo, descricao, unidade, quantidade,
             preco_unitario_centavos, preco_tabela_centavos, total_centavos, automatico, detalhe) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(crypto.randomUUID(), empresaId, id, it.produtoId, i, it.codigo, it.descricao, it.unidade, it.quantidade, it.precoUnitarioCentavos, it.precoTabelaCentavos, totalItem(it.quantidade, it.precoUnitarioCentavos), it.automatico ? 1 : 0, it.detalhe),
    ),
  );
  // Uma versão nova do orçamento substitui o pedido anterior que ainda não foi decidido.
  ops.push(db.prepare("UPDATE aprovacoes_desconto SET status = 'cancelada' WHERE empresa_id = ? AND orcamento_id = ? AND status = 'pendente'").bind(empresaId, id));
  const aprovacaoId = precisaAprovar ? crypto.randomUUID() : null;
  if (aprovacaoId) {
    ops.push(
      db
        .prepare('INSERT INTO aprovacoes_desconto (id, empresa_id, orcamento_id, solicitante_id, desconto_bp, total_centavos) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(aprovacaoId, empresaId, id, eu, totais.descontoEfetivoBp, totais.totalCentavos),
    );
  }
  if (oportunidadeId) ops.push(tocarOportunidade(db, empresaId, oportunidadeId));
  await db.batch(ops);

  const linha = (await linhaOrcamento(db, empresaId, id))!;
  const textos: string[] = [];
  if (!atual) textos.push(`Orçamento nº ${linha.numero} criado: ${formatarMoeda(totais.totalCentavos)}`);
  else if (atual.total_centavos !== totais.totalCentavos) textos.push(`Orçamento nº ${linha.numero} alterado: ${formatarMoeda(totais.totalCentavos)}`);
  if (aprovacaoId) textos.push(`desconto de ${formatarPercentual(totais.descontoEfetivoBp)} enviado para aprovação`);
  if (textos.length) {
    await evento(db, {
      empresaId,
      clienteId: cliente.id,
      oportunidadeId,
      usuarioId: eu,
      tipo: aprovacaoId ? 'orcamento.desconto_pedido' : atual ? 'orcamento.alterado' : 'orcamento.criado',
      texto: textos.join('; '),
    }).run();
  }
  if (aprovacaoId) await avisarDonos(c.env, empresaId, aprovacaoId);
  return montarOrcamento(db, empresaId, linha, origem(c));
}

rotasOrcamentos.post('/', async (c) => c.json(await salvar(c, null), 201));

rotasOrcamentos.get('/:id', async (c) => {
  const l = await exigeLinhaOrcamento(c, c.req.param('id'));
  return c.json(await montarOrcamento(c.env.DB, c.get('ctx').empresaId, l, origem(c)));
});

rotasOrcamentos.put('/:id', async (c) => c.json(await salvar(c, await exigeLinhaOrcamento(c, c.req.param('id')))));

rotasOrcamentos.delete('/:id', async (c) => {
  const { empresaId, papel } = c.get('ctx');
  const db = c.env.DB;
  const l = await exigeLinhaOrcamento(c, c.req.param('id'));
  if (!veTudo(papel) && l.status !== 'rascunho' && l.status !== 'aguardando') throw new HttpErro(403, 'Orçamento já enviado só pode ser excluído pelo dono ou gestor.');
  await db.batch([
    db.prepare('DELETE FROM aprovacoes_desconto WHERE empresa_id = ? AND orcamento_id = ?').bind(empresaId, l.id),
    db.prepare('DELETE FROM itens_orcamento WHERE empresa_id = ? AND orcamento_id = ?').bind(empresaId, l.id),
    db.prepare('DELETE FROM orcamentos WHERE empresa_id = ? AND id = ?').bind(empresaId, l.id),
    evento(db, { empresaId, clienteId: l.cliente_id, oportunidadeId: l.oportunidade_id, usuarioId: c.get('usuario').id, tipo: 'orcamento.excluido', texto: `Orçamento nº ${l.numero} excluído` }),
  ]);
  return c.json({ ok: true });
});

/** PDF para baixar no app (com login). O cliente recebe o link público /p/<token>. */
rotasOrcamentos.get('/:id/pdf', async (c) => {
  const l = await exigeLinhaOrcamento(c, c.req.param('id'));
  const pdf = await gerarPdfOrcamento(c.env, c.get('ctx').empresaId, l.id);
  return new Response(pdf, {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="proposta-${l.numero}.pdf"`, 'Cache-Control': 'no-store' },
  });
});

/**
 * Envia a proposta ao cliente pelo WhatsApp. Corpo: { telefone, nome? }.
 * Com o WhatsApp da empresa ligado, sai pela API (template). Sem ele, devolve o link wa.me para abrir no celular do vendedor.
 * Nos dois casos registra na linha do tempo e na oportunidade (cria uma se o orçamento não tiver).
 */
rotasOrcamentos.post('/:id/enviar', async (c) => {
  const { empresaId, papel } = c.get('ctx');
  const db = c.env.DB;
  const eu = c.get('usuario').id;
  const l = await exigeLinhaOrcamento(c, c.req.param('id'));
  const corpo = await corpoJson(c);
  if (l.status === 'aguardando') throw new HttpErro(409, 'O desconto ainda espera aprovação do dono.');
  if (l.status === 'aceito' || l.status === 'recusado') throw new HttpErro(409, 'Orçamento já fechado com o cliente.');
  const limites = await limitesDaEmpresa(db, empresaId);
  if (l.desconto_efetivo_bp > Math.max(limiteDoPapel(papel, limites), l.desconto_aprovado_bp)) {
    throw new HttpErro(409, `O desconto de ${formatarPercentual(l.desconto_efetivo_bp)} passa do seu limite e não foi aprovado. Ajuste o desconto e salve de novo.`);
  }
  if (!telefoneValido(corpo.telefone)) throw new HttpErro(400, 'Informe o WhatsApp do cliente com DDD.');
  const telefone = normalizarTelefone(corpo.telefone);
  const nome = typeof corpo.nome === 'string' && corpo.nome.trim() ? corpo.nome.trim().slice(0, 120) : l.cliente_nome;
  const empresa = (await empresaPorId(db, empresaId))!;
  const link = linkPdf(origem(c), l.token_publico);

  const cred = await credenciaisDaEmpresa(c.env, empresaId);
  let via: 'whatsapp' | 'celular' = 'celular';
  let waId: string | undefined;
  if (cred && corpo.via !== 'celular') {
    const r = await enviarTemplate(c.env, {
      telefone,
      template: cred.template,
      parametros: [nome.split(' ')[0], String(l.numero), formatarMoeda(l.total_centavos), link],
      cred,
    });
    if (!r.ok) throw new HttpErro(502, `O WhatsApp da empresa recusou o envio: ${r.erro}. Confira o modelo "${cred.template}" na Meta ou envie pelo seu celular.`);
    via = 'whatsapp';
    waId = r.id;
  }

  // Sem oportunidade: cria uma na etapa "Proposta enviada" (ou na primeira), para o envio aparecer no funil.
  let oportunidadeId = l.oportunidade_id;
  const ops: D1PreparedStatement[] = [];
  if (!oportunidadeId) {
    const etapas = await etapasDaEmpresa(db, empresaId);
    const etapa = etapas.find((e) => /proposta/i.test(e.nome)) ?? etapas[0];
    oportunidadeId = crypto.randomUUID();
    ops.push(
      db
        .prepare('INSERT INTO oportunidades (id, empresa_id, cliente_id, titulo, valor_centavos, etapa_id, responsavel_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(oportunidadeId, empresaId, l.cliente_id, `Orçamento nº ${l.numero}`, l.total_centavos, etapa.id, l.responsavel_id),
      db.prepare('UPDATE orcamentos SET oportunidade_id = ? WHERE empresa_id = ? AND id = ?').bind(oportunidadeId, empresaId, l.id),
    );
  } else {
    ops.push(db.prepare("UPDATE oportunidades SET valor_centavos = ? WHERE empresa_id = ? AND id = ? AND status = 'aberta'").bind(l.total_centavos, empresaId, oportunidadeId));
  }
  const agora = agoraIso();
  ops.push(
    db.prepare("UPDATE orcamentos SET status = 'enviado', enviado_em = ?, atualizado_em = ? WHERE empresa_id = ? AND id = ?").bind(agora, agora, empresaId, l.id),
    tocarOportunidade(db, empresaId, oportunidadeId),
    evento(db, {
      empresaId,
      clienteId: l.cliente_id,
      oportunidadeId,
      usuarioId: eu,
      tipo: 'orcamento.enviado',
      texto: `Proposta nº ${l.numero} (${formatarMoeda(l.total_centavos)}) enviada ${via === 'whatsapp' ? 'pelo WhatsApp da empresa' : 'pelo WhatsApp do vendedor'} para ${nome} ${formatarTelefone(telefone)}`,
    }),
  );
  if (via === 'whatsapp') {
    ops.push(
      db
        .prepare("INSERT INTO mensagens (empresa_id, cliente_id, direcao, telefone, tipo, texto, wa_id) VALUES (?, ?, 'saida', ?, 'proposta', ?, ?)")
        .bind(empresaId, l.cliente_id, telefone, `Proposta nº ${l.numero}: ${link}`, waId ?? null),
    );
  }
  await db.batch(ops);
  const texto = textoPropostaWhatsapp({ contato: nome, empresa: empresa.nome, numero: l.numero, total: l.total_centavos, link });
  return c.json({
    via,
    link,
    url: via === 'celular' ? `https://wa.me/${telefone}?text=${encodeURIComponent(texto)}` : null,
    orcamento: await montarOrcamento(db, empresaId, (await linhaOrcamento(db, empresaId, l.id))!, origem(c)),
  });
});

/** Resultado com o cliente: { status: 'aceito' | 'recusado' }. Aceito marca a oportunidade como ganha. */
rotasOrcamentos.post('/:id/situacao', async (c) => {
  const { empresaId } = c.get('ctx');
  const db = c.env.DB;
  const l = await exigeLinhaOrcamento(c, c.req.param('id'));
  const { status, motivo } = await corpoJson(c);
  if (status !== 'aceito' && status !== 'recusado') throw new HttpErro(400, 'Situação inválida.');
  if (l.status !== 'enviado') throw new HttpErro(409, 'Só dá para marcar o resultado de um orçamento enviado.');
  const agora = agoraIso();
  const ops: D1PreparedStatement[] = [
    db.prepare('UPDATE orcamentos SET status = ?, atualizado_em = ? WHERE empresa_id = ? AND id = ?').bind(status, agora, empresaId, l.id),
    evento(db, {
      empresaId,
      clienteId: l.cliente_id,
      oportunidadeId: l.oportunidade_id,
      usuarioId: c.get('usuario').id,
      tipo: `orcamento.${status}`,
      texto: `Orçamento nº ${l.numero} ${status === 'aceito' ? 'aceito pelo cliente' : 'recusado pelo cliente'}${typeof motivo === 'string' && motivo.trim() ? `: ${motivo.trim().slice(0, 200)}` : ''}`,
    }),
  ];
  if (status === 'aceito' && l.oportunidade_id) {
    ops.push(
      db
        .prepare("UPDATE oportunidades SET status = 'ganha', valor_centavos = ?, fechado_em = ?, motivo_perda = NULL, ultima_atividade_em = ?, alerta_em = NULL WHERE empresa_id = ? AND id = ? AND status = 'aberta'")
        .bind(l.total_centavos, agora, agora, empresaId, l.oportunidade_id),
      db.prepare('UPDATE tarefas SET concluida_em = ? WHERE empresa_id = ? AND oportunidade_id = ? AND concluida_em IS NULL').bind(agora, empresaId, l.oportunidade_id),
    );
  }
  ops.push(registro(db, { empresaId, usuarioId: c.get('usuario').id, acao: `orcamento.${status}`, detalhes: { numero: l.numero } }));
  await db.batch(ops);
  if (status === 'aceito' && l.oportunidade_id) await emSegundoPlano(c, enviarGanhoAoOmie(c.env, empresaId, l.oportunidade_id));
  return c.json(await montarOrcamento(db, empresaId, (await linhaOrcamento(db, empresaId, l.id))!, origem(c)));
});
