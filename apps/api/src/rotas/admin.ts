// Painel FloripaShort: criar empresas, mudar plano, suspender. Só para SUPERADMINS.
import {
  ehPlano,
  gerarSlug,
  normalizarTelefone,
  PLANOS,
  telefoneValido,
  TEXTOS_PROPOSTA_PADRAO,
  type EmpresaAdmin,
  type ItemChecklist,
  type ResultadoImportacaoEquipe,
  type StatusEmpresa,
} from '@crm/core';
import { Hono } from 'hono';
import { registro } from '../auditoria';
import { corpoJson, exigeSuperadmin, textoObrigatorio, type AppTipos } from '../contexto';
import { contarAtivos, empresaDaLinha, empresaPorId, usuarioPorTelefone } from '../dados';
import { HttpErro } from '../env';

export const rotasAdmin = new Hono<AppTipos>();
rotasAdmin.use('*', exigeSuperadmin);

rotasAdmin.get('/empresas', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT e.*, (SELECT COUNT(*) FROM membros m WHERE m.empresa_id = e.id AND m.ativo = 1) AS usuarios_ativos
       FROM empresas e ORDER BY e.nome`,
  ).all<Parameters<typeof empresaDaLinha>[0] & { usuarios_ativos: number }>();
  const lista: EmpresaAdmin[] = results.map((l) => ({ ...empresaDaLinha(l), usuariosAtivos: l.usuarios_ativos }));
  return c.json(lista);
});

async function slugLivre(db: D1Database, base: string): Promise<string> {
  const raiz = base || 'empresa';
  for (let i = 1; i < 100; i++) {
    const slug = i === 1 ? raiz : `${raiz}-${i}`;
    const existe = await db.prepare('SELECT 1 AS x FROM empresas WHERE slug = ?').bind(slug).first('x');
    if (!existe) return slug;
  }
  return `${raiz}-${crypto.randomUUID().slice(0, 8)}`;
}

rotasAdmin.post('/empresas', async (c) => {
  const corpo = await corpoJson(c);
  const nome = textoObrigatorio(corpo.nome, 'o nome da empresa');
  const plano = corpo.plano ?? 'essencial';
  if (!ehPlano(plano)) throw new HttpErro(400, 'Plano inválido.');
  const dono = (corpo.dono ?? {}) as Record<string, unknown>;
  if (!telefoneValido(dono.telefone)) throw new HttpErro(400, 'Informe o celular do dono com DDD.');
  const nomeDono = textoObrigatorio(dono.nome, 'o nome do dono');

  const db = c.env.DB;
  const empresaId = crypto.randomUUID();
  const telefone = normalizarTelefone(dono.telefone);
  const existente = await usuarioPorTelefone(db, telefone);
  const donoId = existente?.id ?? crypto.randomUUID();
  const ops: D1PreparedStatement[] = [
    db.prepare("INSERT INTO empresas (id, nome, slug, plano, cor) VALUES (?, ?, ?, ?, '#14324E')").bind(empresaId, nome, await slugLivre(db, gerarSlug(nome)), plano),
  ];
  if (!existente) ops.push(db.prepare('INSERT INTO usuarios (id, telefone, nome) VALUES (?, ?, ?)').bind(donoId, telefone, nomeDono));
  ops.push(
    db.prepare("INSERT INTO membros (empresa_id, usuario_id, papel) VALUES (?, ?, 'dono')").bind(empresaId, donoId),
    registro(db, { empresaId: null, usuarioId: c.get('usuario').id, acao: 'admin.empresa_criada', detalhes: { empresaId, nome, plano } }),
    registro(db, { empresaId, usuarioId: c.get('usuario').id, acao: 'empresa.criada', detalhes: { plano, dono: nomeDono } }),
  );
  await db.batch(ops);
  return c.json(await empresaPorId(db, empresaId), 201);
});

rotasAdmin.patch('/empresas/:id', async (c) => {
  const id = c.req.param('id');
  const db = c.env.DB;
  const atual = await empresaPorId(db, id);
  if (!atual) throw new HttpErro(404, 'Empresa não encontrada.');
  const corpo = await corpoJson(c);
  const plano = corpo.plano ?? atual.plano;
  if (!ehPlano(plano)) throw new HttpErro(400, 'Plano inválido.');
  const status = (corpo.status ?? atual.status) as StatusEmpresa;
  if (status !== 'ativa' && status !== 'suspensa') throw new HttpErro(400, 'Situação inválida.');
  const nome = corpo.nome === undefined ? atual.nome : textoObrigatorio(corpo.nome, 'o nome da empresa');

  await db.batch([
    db.prepare('UPDATE empresas SET plano = ?, status = ?, nome = ? WHERE id = ?').bind(plano, status, nome, id),
    registro(db, { empresaId: null, usuarioId: c.get('usuario').id, acao: 'admin.empresa_alterada', detalhes: { empresaId: id, plano, status, nome } }),
  ]);
  return c.json(await empresaPorId(db, id));
});

/**
 * Checklist de implantação de uma empresa (o que falta para ela usar o Cellos de verdade).
 * Obrigatório = sem isso o piloto não roda; o resto é recomendado.
 */
rotasAdmin.get('/empresas/:id/implantacao', async (c) => {
  const db = c.env.DB;
  const e = await empresaPorId(db, c.req.param('id'));
  if (!e) throw new HttpErro(404, 'Empresa não encontrada.');
  const conta = async (sql: string) => (await db.prepare(sql).bind(e.id).first<number>('n')) ?? 0;
  const [ativos, vendedores, clientes, produtos, regua, oportunidades, semOmie, whats, omie, envErro] = await Promise.all([
    contarAtivos(db, e.id),
    contarAtivos(db, e.id, 'vendedor'),
    conta('SELECT COUNT(*) AS n FROM clientes WHERE empresa_id = ?'),
    conta('SELECT COUNT(*) AS n FROM produtos WHERE empresa_id = ? AND ativo = 1'),
    conta("SELECT COUNT(*) AS n FROM produtos WHERE empresa_id = ? AND ativo = 1 AND clipe_codigo <> ''"),
    conta('SELECT COUNT(*) AS n FROM oportunidades WHERE empresa_id = ?'),
    conta("SELECT COUNT(*) AS n FROM membros WHERE empresa_id = ? AND ativo = 1 AND papel = 'vendedor' AND codigo_omie IS NULL"),
    conta('SELECT COUNT(*) AS n FROM empresas WHERE id = ? AND whatsapp_phone_number_id IS NOT NULL AND whatsapp_token_cifrado IS NOT NULL'),
    db.prepare("SELECT ativo, config FROM integracoes WHERE empresa_id = ? AND tipo = 'omie'").bind(e.id).first<{ ativo: number; config: string }>(),
    conta("SELECT COUNT(*) AS n FROM envios_integracao WHERE empresa_id = ? AND status = 'erro'"),
  ]);
  const textosProprios = (Object.keys(TEXTOS_PROPOSTA_PADRAO) as (keyof typeof TEXTOS_PROPOSTA_PADRAO)[]).some((k) => e.textosProposta[k] !== TEXTOS_PROPOSTA_PADRAO[k]);
  const temOrc = e.plano !== 'essencial';
  let contaOmie = false;
  try {
    contaOmie = Boolean(omie && JSON.parse(omie.config).contaCorrente);
  } catch {
    // config inválida = sem conta
  }
  const itens: ItemChecklist[] = [
    { chave: 'ativa', titulo: 'Empresa ativa', ok: e.status === 'ativa', obrigatorio: true, detalhe: e.status === 'ativa' ? `Plano ${PLANOS[e.plano].nome}` : 'Suspensa' },
    { chave: 'equipe', titulo: 'Equipe cadastrada', ok: vendedores > 0, obrigatorio: true, detalhe: `${ativos} de ${PLANOS[e.plano].usuarios} usuários, ${vendedores} vendedor(es)` },
    { chave: 'identidade', titulo: 'Logo e cor da empresa', ok: Boolean(e.logoUrl), obrigatorio: false, detalhe: e.logoUrl ? 'Logo enviado' : 'Sem logo (aba Empresa)' },
    { chave: 'clientes', titulo: 'Clientes importados', ok: clientes > 0, obrigatorio: false, detalhe: `${clientes} cliente(s)` },
    { chave: 'funil', titulo: 'Funil em uso', ok: oportunidades > 0, obrigatorio: false, detalhe: `${oportunidades} oportunidade(s)` },
  ];
  if (temOrc) {
    itens.push(
      { chave: 'catalogo', titulo: 'Catálogo de produtos', ok: produtos > 0, obrigatorio: true, detalhe: `${produtos} produto(s) ativo(s)${regua ? `, ${regua} com fixação calculada` : ''}` },
      { chave: 'textos', titulo: 'Textos da proposta da empresa', ok: textosProprios, obrigatorio: true, detalhe: textosProprios ? 'Personalizados' : 'Ainda os textos padrão do Cellos' },
      { chave: 'whatsapp', titulo: 'WhatsApp da empresa', ok: whats > 0, obrigatorio: false, detalhe: whats ? 'Ligado' : 'Opcional: sem ele a proposta sai pelo WhatsApp do vendedor' },
    );
  }
  if (e.plano === 'integrado') {
    itens.push(
      { chave: 'omie', titulo: 'Omie ligado', ok: Boolean(omie?.ativo), obrigatorio: true, detalhe: omie ? (omie.ativo ? 'Chaves guardadas' : 'Desligado') : 'Falta colar App Key e App Secret (aba Empresa)' },
      { chave: 'omie_conta', titulo: 'Conta corrente do pedido no Omie', ok: contaOmie, obrigatorio: true, detalhe: contaOmie ? 'Escolhida' : 'Escolha na aba Empresa → Omie' },
      { chave: 'omie_vendedores', titulo: 'Código Omie dos vendedores', ok: vendedores > 0 && semOmie === 0, obrigatorio: false, detalhe: semOmie ? `${semOmie} vendedor(es) sem código (aba Equipe)` : 'Todos com código' },
      { chave: 'omie_envios', titulo: 'Envios ao Omie sem erro', ok: envErro === 0, obrigatorio: false, detalhe: envErro ? `${envErro} envio(s) com erro` : 'Nenhum erro' },
    );
  }
  return c.json({ empresa: { id: e.id, nome: e.nome, plano: e.plano }, itens });
});

/**
 * Conferência da configuração do servidor (variáveis do crm-api). Mostra só se existe, nunca o valor.
 * Serve de base para a revisão de pendências de configuração (Meta, WhatsApp, Omie...).
 */
rotasAdmin.get('/configuracao', async (c) => {
  const env = c.env;
  const tem = (v?: string) => Boolean(v && v.trim());
  const dev = env.DEV === 'true';
  const itens: ItemChecklist[] = [
    { chave: 'AUTH_SECRET', titulo: 'AUTH_SECRET (assinatura das sessões e cifra dos tokens)', ok: tem(env.AUTH_SECRET) && env.AUTH_SECRET!.length >= 20, obrigatorio: true, detalhe: tem(env.AUTH_SECRET) ? (env.AUTH_SECRET!.length >= 20 ? 'Configurado' : 'Curto demais: use 40 caracteres ou mais') : 'Falta (Secret no crm-api)' },
    { chave: 'SUPERADMINS', titulo: 'SUPERADMINS (acesso a este painel)', ok: tem(env.SUPERADMINS), obrigatorio: true, detalhe: tem(env.SUPERADMINS) ? `${env.SUPERADMINS!.split(',').filter(Boolean).length} telefone(s)` : 'Falta' },
    { chave: 'WHATSAPP_TOKEN', titulo: 'WhatsApp da FloripaShort: token', ok: tem(env.WHATSAPP_TOKEN), obrigatorio: true, detalhe: tem(env.WHATSAPP_TOKEN) ? 'Configurado' : dev ? 'Falta (modo teste: códigos vão para o log)' : 'Falta: ninguém recebe o código de login' },
    { chave: 'WHATSAPP_PHONE_NUMBER_ID', titulo: 'WhatsApp da FloripaShort: Phone number ID', ok: tem(env.WHATSAPP_PHONE_NUMBER_ID), obrigatorio: true, detalhe: tem(env.WHATSAPP_PHONE_NUMBER_ID) ? 'Configurado' : 'Falta' },
    { chave: 'WHATSAPP_APP_SECRET', titulo: 'Webhook da Meta: chave secreta do app', ok: tem(env.WHATSAPP_APP_SECRET), obrigatorio: false, detalhe: tem(env.WHATSAPP_APP_SECRET) ? 'Configurado' : 'Falta: botões Aprovar/Recusar e mensagens dos clientes não chegam' },
    { chave: 'WHATSAPP_VERIFY_TOKEN', titulo: 'Webhook da Meta: token de verificação', ok: tem(env.WHATSAPP_VERIFY_TOKEN), obrigatorio: false, detalhe: tem(env.WHATSAPP_VERIFY_TOKEN) ? 'Configurado' : 'Falta (usado ao cadastrar o webhook na Meta)' },
    { chave: 'DEV', titulo: 'Modo teste desligado', ok: !dev, obrigatorio: true, detalhe: dev ? 'DEV=true: tire antes do piloto (códigos aparecem no log)' : 'Desligado' },
  ];
  const modelos = [
    { nome: env.WHATSAPP_TEMPLATE || 'codigo_acesso', categoria: 'Autenticação', uso: 'Código de login' },
    { nome: env.WHATSAPP_TEMPLATE_LEMBRETE || 'lembrete_tarefa', categoria: 'Utilidade', uso: 'Lembrete de tarefa' },
    { nome: env.WHATSAPP_TEMPLATE_RESUMO || 'resumo_dia', categoria: 'Utilidade', uso: 'Resumo das 8h' },
    { nome: env.WHATSAPP_TEMPLATE_APROVACAO || 'aprovacao_desconto', categoria: 'Utilidade', uso: 'Pedido de desconto ao dono' },
    { nome: env.WHATSAPP_TEMPLATE_RESULTADO || 'resultado_desconto', categoria: 'Utilidade', uso: 'Resposta do desconto ao vendedor' },
  ];
  const fila = await c.env.DB.prepare("SELECT SUM(CASE WHEN status = 'pendente' THEN 1 ELSE 0 END) AS p, SUM(CASE WHEN status = 'erro' THEN 1 ELSE 0 END) AS e FROM envios_integracao")
    .first<{ p: number | null; e: number | null }>();
  return c.json({ itens, modelos, filaOmie: { pendentes: fila?.p ?? 0, erros: fila?.e ?? 0 } });
});

/**
 * Importa a equipe colando a variável VENDEDORES do app antigo (ou uma lista no mesmo formato):
 *   "5548999990000|Ana Souza|123456;5548988887777|Bruno Lima|"  (telefone | nome | código do vendedor no Omie)
 * Entram como vendedores. Quem já é da empresa só tem o código Omie atualizado.
 */
rotasAdmin.post('/empresas/:id/equipe', async (c) => {
  const db = c.env.DB;
  const e = await empresaPorId(db, c.req.param('id'));
  if (!e) throw new HttpErro(404, 'Empresa não encontrada.');
  const { texto } = await corpoJson(c);
  if (typeof texto !== 'string' || !texto.trim()) throw new HttpErro(400, 'Cole a lista da equipe.');
  const linhas = texto.split(/[;\n]/).map((l) => l.trim()).filter(Boolean);
  if (linhas.length > 50) throw new HttpErro(400, 'Até 50 pessoas por vez.');
  const resultado: ResultadoImportacaoEquipe = { criados: 0, atualizados: 0, erros: [] };
  let ativos = await contarAtivos(db, e.id);
  for (const [i, linha] of linhas.entries()) {
    const [tel, nomeBruto, cod] = linha.split('|').map((x) => x?.trim() ?? '');
    try {
      if (!telefoneValido(tel)) throw new HttpErro(400, `Telefone inválido: ${tel || '(vazio)'}.`);
      const telefone = normalizarTelefone(tel);
      const nome = (nomeBruto || '').slice(0, 120);
      const codigoOmie = cod ? Number(cod) : null;
      if (codigoOmie !== null && (!Number.isInteger(codigoOmie) || codigoOmie <= 0)) throw new HttpErro(400, `Código Omie inválido: ${cod}.`);
      const existente = await usuarioPorTelefone(db, telefone);
      const vinc = existente
        ? await db.prepare('SELECT ativo FROM membros WHERE empresa_id = ? AND usuario_id = ?').bind(e.id, existente.id).first<{ ativo: number }>()
        : null;
      if (vinc?.ativo) {
        await db.prepare('UPDATE membros SET codigo_omie = COALESCE(?, codigo_omie) WHERE empresa_id = ? AND usuario_id = ?').bind(codigoOmie, e.id, existente!.id).run();
        resultado.atualizados++;
        continue;
      }
      if (!existente && !nome) throw new HttpErro(400, 'Falta o nome.');
      if (ativos >= PLANOS[e.plano].usuarios) throw new HttpErro(409, `Limite do plano ${PLANOS[e.plano].nome} (${PLANOS[e.plano].usuarios} usuários).`);
      const usuarioId = existente?.id ?? crypto.randomUUID();
      const ops: D1PreparedStatement[] = [];
      if (!existente) ops.push(db.prepare('INSERT INTO usuarios (id, telefone, nome) VALUES (?, ?, ?)').bind(usuarioId, telefone, nome));
      ops.push(
        vinc
          ? db.prepare("UPDATE membros SET ativo = 1, papel = 'vendedor', codigo_omie = COALESCE(?, codigo_omie) WHERE empresa_id = ? AND usuario_id = ?").bind(codigoOmie, e.id, usuarioId)
          : db.prepare("INSERT INTO membros (empresa_id, usuario_id, papel, codigo_omie) VALUES (?, ?, 'vendedor', ?)").bind(e.id, usuarioId, codigoOmie),
        registro(db, { empresaId: e.id, usuarioId: c.get('usuario').id, acao: 'membro.adicionado', detalhes: { usuarioId, nome: nome || existente?.nome, papel: 'vendedor', importado: true } }),
      );
      await db.batch(ops);
      ativos++;
      resultado.criados++;
    } catch (err) {
      resultado.erros.push({ linha: i + 1, motivo: (err as Error).message });
    }
  }
  return c.json(resultado);
});
