// Funil de vendas: etapas configuráveis por empresa e oportunidades em colunas.
import { dataValida, formatarMoeda, MOTIVOS_PERDA, type StatusOportunidade } from '@crm/core';
import { Hono } from 'hono';
import { registro } from '../auditoria';
import { corpoJson, exigeEmpresa, textoObrigatorio, type AppTipos } from '../contexto';
import {
  agoraIso,
  etapasDaEmpresa,
  evento,
  exigeCliente,
  exigeOportunidade,
  oportunidadeDaLinha,
  responsavelPedido,
  SELECT_OPORTUNIDADE,
  veTudo,
  type LinhaOportunidade,
} from '../crm';
import { HttpErro } from '../env';
import { emSegundoPlano, enviarGanhoAoOmie } from '../omie';

export const rotasFunil = new Hono<AppTipos>();

/** Etapas + oportunidades abertas (e fechadas nos últimos 30 dias) que a pessoa pode ver. */
rotasFunil.get('/', exigeEmpresa(), async (c) => {
  const { empresaId, papel } = c.get('ctx');
  const db = c.env.DB;
  const etapas = await etapasDaEmpresa(db, empresaId);
  const filtros = ['o.empresa_id = ?', "(o.status = 'aberta' OR o.fechado_em >= ?)"];
  const params: unknown[] = [empresaId, new Date(Date.now() - 30 * 86_400_000).toISOString()];
  const resp = c.req.query('responsavel');
  if (!veTudo(papel)) {
    filtros.push('o.responsavel_id = ?');
    params.push(c.get('usuario').id);
  } else if (resp) {
    filtros.push('o.responsavel_id = ?');
    params.push(resp);
  }
  const { results } = await db
    .prepare(`${SELECT_OPORTUNIDADE} WHERE ${filtros.join(' AND ')} ORDER BY o.ultima_atividade_em DESC`)
    .bind(...params)
    .all<LinhaOportunidade>();
  const empresa = await db.prepare('SELECT dias_alerta FROM empresas WHERE id = ?').bind(empresaId).first<number>('dias_alerta');
  return c.json({ etapas, oportunidades: results.map(oportunidadeDaLinha), diasAlerta: empresa ?? 7, motivosPerda: MOTIVOS_PERDA });
});

/**
 * Salva as etapas (dono/gestor). Recebe a lista completa na ordem: [{ id?, nome }].
 * Etapa sem id é criada; etapa que sumiu da lista só pode sair se não tiver oportunidade aberta.
 */
rotasFunil.put('/etapas', exigeEmpresa('dono', 'gestor'), async (c) => {
  const { empresaId } = c.get('ctx');
  const db = c.env.DB;
  const corpo = await corpoJson(c);
  if (!Array.isArray(corpo.etapas) || corpo.etapas.length < 1 || corpo.etapas.length > 12) {
    throw new HttpErro(400, 'O funil precisa ter de 1 a 12 etapas.');
  }
  const atuais = await etapasDaEmpresa(db, empresaId);
  const idsAtuais = new Set(atuais.map((e) => e.id));
  const novas = corpo.etapas.map((e: unknown) => {
    const x = (e ?? {}) as Record<string, unknown>;
    const id = typeof x.id === 'string' && x.id ? x.id : null;
    if (id && !idsAtuais.has(id)) throw new HttpErro(404, 'Etapa não encontrada.');
    return { id, nome: textoObrigatorio(x.nome, 'o nome da etapa', 40) };
  });
  const ficam = new Set(novas.filter((e) => e.id).map((e) => e.id));
  const saem = atuais.filter((e) => !ficam.has(e.id));
  for (const e of saem) {
    const n = await db
      .prepare("SELECT COUNT(*) AS n FROM oportunidades WHERE empresa_id = ? AND etapa_id = ? AND status = 'aberta'")
      .bind(empresaId, e.id)
      .first<number>('n');
    if (n) throw new HttpErro(409, `A etapa "${e.nome}" tem ${n} oportunidade(s) aberta(s). Mova-as antes de remover.`);
  }
  const ops: D1PreparedStatement[] = [];
  novas.forEach((e, i) => {
    ops.push(
      e.id
        ? db.prepare('UPDATE etapas_funil SET nome = ?, ordem = ? WHERE empresa_id = ? AND id = ?').bind(e.nome, i, empresaId, e.id)
        : db.prepare('INSERT INTO etapas_funil (id, empresa_id, nome, ordem) VALUES (?, ?, ?, ?)').bind(crypto.randomUUID(), empresaId, e.nome, i),
    );
  });
  // Etapas removidas ficam inativas (oportunidades fechadas continuam apontando para elas).
  for (const e of saem) ops.push(db.prepare('UPDATE etapas_funil SET ativa = 0 WHERE empresa_id = ? AND id = ?').bind(empresaId, e.id));
  ops.push(registro(db, { empresaId, usuarioId: c.get('usuario').id, acao: 'funil.etapas', detalhes: { etapas: novas.map((e) => e.nome) } }));
  await db.batch(ops);
  return c.json(await etapasDaEmpresa(db, empresaId));
});

/** Dias sem atividade para virar alerta (dono/gestor). */
rotasFunil.put('/alerta', exigeEmpresa('dono', 'gestor'), async (c) => {
  const { empresaId } = c.get('ctx');
  const { dias } = await corpoJson(c);
  if (typeof dias !== 'number' || !Number.isInteger(dias) || dias < 1 || dias > 90) throw new HttpErro(400, 'Informe de 1 a 90 dias.');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE empresas SET dias_alerta = ? WHERE id = ?').bind(dias, empresaId),
    registro(c.env.DB, { empresaId, usuarioId: c.get('usuario').id, acao: 'funil.alerta', detalhes: { dias } }),
  ]);
  return c.json({ diasAlerta: dias });
});

function lerValor(v: unknown): number {
  if (v === undefined || v === null || v === '') return 0;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 1e13) throw new HttpErro(400, 'Valor inválido.');
  return v;
}

function lerPrevisao(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return null;
  if (!dataValida(v)) throw new HttpErro(400, 'Previsão de fechamento inválida.');
  return v;
}

async function exigeEtapa(db: D1Database, empresaId: string, id: unknown) {
  const etapas = await etapasDaEmpresa(db, empresaId);
  if (id === undefined || id === null || id === '') return etapas[0];
  const e = etapas.find((x) => x.id === id);
  if (!e) throw new HttpErro(404, 'Etapa não encontrada.');
  return e;
}

rotasFunil.post('/oportunidades', exigeEmpresa(), async (c) => {
  const { empresaId } = c.get('ctx');
  const db = c.env.DB;
  const corpo = await corpoJson(c);
  const cliente = await exigeCliente(db, empresaId, corpo.clienteId);
  const titulo = textoObrigatorio(corpo.titulo, 'o título da oportunidade', 120);
  const valor = lerValor(corpo.valorCentavos);
  const previsao = lerPrevisao(corpo.previsaoFechamento);
  const etapa = await exigeEtapa(db, empresaId, corpo.etapaId);
  const responsavelId = await responsavelPedido(c, corpo.responsavelId);
  const id = crypto.randomUUID();
  await db.batch([
    db
      .prepare(
        `INSERT INTO oportunidades (id, empresa_id, cliente_id, titulo, valor_centavos, etapa_id, previsao_fechamento, responsavel_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, empresaId, cliente.id, titulo, valor, etapa.id, previsao, responsavelId),
    evento(db, {
      empresaId,
      clienteId: cliente.id,
      oportunidadeId: id,
      usuarioId: c.get('usuario').id,
      tipo: 'oportunidade.criada',
      texto: `Oportunidade criada: ${titulo}${valor ? ` (${formatarMoeda(valor)})` : ''}, em ${etapa.nome}`,
    }),
  ]);
  return c.json(await exigeOportunidade(c, id), 201);
});

rotasFunil.get('/oportunidades/:id', exigeEmpresa(), async (c) => c.json(await exigeOportunidade(c, c.req.param('id'))));

/** Edita, move de etapa, marca como ganha ou perdida (com motivo) ou reabre. */
rotasFunil.patch('/oportunidades/:id', exigeEmpresa(), async (c) => {
  const { empresaId } = c.get('ctx');
  const db = c.env.DB;
  const atual = await exigeOportunidade(c, c.req.param('id'));
  const corpo = await corpoJson(c);
  const eu = c.get('usuario').id;

  const titulo = corpo.titulo === undefined ? atual.titulo : textoObrigatorio(corpo.titulo, 'o título da oportunidade', 120);
  const valor = corpo.valorCentavos === undefined ? atual.valorCentavos : lerValor(corpo.valorCentavos);
  const previsao = corpo.previsaoFechamento === undefined ? atual.previsaoFechamento : lerPrevisao(corpo.previsaoFechamento);
  const etapa = corpo.etapaId === undefined ? null : await exigeEtapa(db, empresaId, corpo.etapaId);
  const etapaId = etapa?.id ?? atual.etapaId;
  const responsavelId = corpo.responsavelId === undefined ? atual.responsavelId : await responsavelPedido(c, corpo.responsavelId, atual.responsavelId);
  const status = (corpo.status ?? atual.status) as StatusOportunidade;
  if (!['aberta', 'ganha', 'perdida'].includes(status)) throw new HttpErro(400, 'Situação inválida.');
  let motivo = atual.motivoPerda;
  if (status === 'perdida' && atual.status !== 'perdida') {
    motivo = textoObrigatorio(corpo.motivoPerda, 'o motivo da perda', 200);
  } else if (status === 'perdida' && corpo.motivoPerda !== undefined) {
    motivo = textoObrigatorio(corpo.motivoPerda, 'o motivo da perda', 200);
  } else if (status !== 'perdida') motivo = null;
  const fechadoEm = status === 'aberta' ? null : status === atual.status ? atual.fechadoEm : agoraIso();

  const textos: string[] = [];
  if (etapaId !== atual.etapaId && etapa) textos.push(`Movida para ${etapa.nome}`);
  if (status !== atual.status) {
    textos.push(status === 'ganha' ? `Ganha${valor ? ` (${formatarMoeda(valor)})` : ''}` : status === 'perdida' ? `Perdida: ${motivo}` : 'Reaberta');
  }
  if (valor !== atual.valorCentavos) textos.push(`Valor: ${formatarMoeda(valor)}`);
  if (previsao !== atual.previsaoFechamento) textos.push(previsao ? `Previsão de fechamento: ${previsao.split('-').reverse().join('/')}` : 'Previsão de fechamento removida');
  if (responsavelId !== atual.responsavelId) textos.push('Responsável alterado');
  if (titulo !== atual.titulo) textos.push(`Título: ${titulo}`);

  const ops: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE oportunidades SET titulo = ?, valor_centavos = ?, previsao_fechamento = ?, etapa_id = ?, responsavel_id = ?, status = ?,
           motivo_perda = ?, fechado_em = ?, ultima_atividade_em = ?, alerta_em = NULL
          WHERE empresa_id = ? AND id = ?`,
      )
      .bind(titulo, valor, previsao, etapaId, responsavelId, status, motivo, fechadoEm, agoraIso(), empresaId, atual.id),
  ];
  if (textos.length) {
    ops.push(
      evento(db, { empresaId, clienteId: atual.clienteId, oportunidadeId: atual.id, usuarioId: eu, tipo: `oportunidade.${status === atual.status ? 'alterada' : status}`, texto: `${titulo}: ${textos.join('; ')}` }),
    );
  }
  // Fechou a oportunidade: as tarefas abertas dela deixam de fazer sentido.
  if (status !== 'aberta' && atual.status === 'aberta') {
    ops.push(db.prepare('UPDATE tarefas SET concluida_em = ? WHERE empresa_id = ? AND oportunidade_id = ? AND concluida_em IS NULL').bind(agoraIso(), empresaId, atual.id));
  }
  await db.batch(ops);
  if (status === 'ganha' && atual.status !== 'ganha') await emSegundoPlano(c, enviarGanhoAoOmie(c.env, empresaId, atual.id));
  return c.json(await exigeOportunidade(c, atual.id));
});

rotasFunil.delete('/oportunidades/:id', exigeEmpresa('dono', 'gestor'), async (c) => {
  const { empresaId } = c.get('ctx');
  const db = c.env.DB;
  const o = await exigeOportunidade(c, c.req.param('id'));
  await db.batch([
    db.prepare('DELETE FROM tarefas WHERE empresa_id = ? AND oportunidade_id = ?').bind(empresaId, o.id),
    db.prepare('UPDATE eventos SET oportunidade_id = NULL WHERE empresa_id = ? AND oportunidade_id = ?').bind(empresaId, o.id),
    db.prepare('DELETE FROM oportunidades WHERE empresa_id = ? AND id = ?').bind(empresaId, o.id),
    evento(db, { empresaId, clienteId: o.clienteId, usuarioId: c.get('usuario').id, tipo: 'oportunidade.excluida', texto: `Oportunidade excluída: ${o.titulo}` }),
  ]);
  return c.json({ ok: true });
});

