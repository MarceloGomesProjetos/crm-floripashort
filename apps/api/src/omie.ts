// Conector Omie (plano Integrado). Cada empresa usa as próprias chaves (app_key + app_secret cifrado).
// Ao ganhar uma oportunidade, entram na fila: cliente (UpsertCliente), oportunidade (IncluirOportunidade)
// e pedido de venda (IncluirPedido) com os itens do orçamento aceito. A fila é processada na hora e,
// se falhar, de novo pelo Cron a cada 15 minutos, com espera crescente, até 5 tentativas.
import {
  apenasDigitos,
  CONFIG_OMIE_PADRAO,
  hojeLocal,
  type ConfigOmie,
  type EntidadeEnvio,
  type EnvioIntegracao,
  type IntegracaoOmie,
  type StatusEnvio,
} from '@crm/core';
import { decifrar } from './cripto';
import { agoraIso, evento } from './crm';
import { HttpErro, type Env } from './env';

export const MAX_TENTATIVAS = 5;
const ORDEM: Record<EntidadeEnvio, number> = { cliente: 0, oportunidade: 1, pedido: 2 };

export interface CredenciaisOmie {
  appKey: string;
  appSecret: string;
  config: ConfigOmie;
}

/** Erro devolvido pelo Omie (mensagem pronta para mostrar). */
export class ErroOmie extends Error {}

/** Código de integração curto e estável (o Omie limita o tamanho): prefixo + id sem traços. */
export const codigoIntegracao = (prefixo: string, id: string) => `${prefixo}${id.replace(/-/g, '')}`.slice(0, 20);

function lerConfig(texto: string | null | undefined): ConfigOmie {
  try {
    return { ...CONFIG_OMIE_PADRAO, ...(JSON.parse(texto || '{}') as Partial<ConfigOmie>) };
  } catch {
    return { ...CONFIG_OMIE_PADRAO };
  }
}

export async function credenciaisOmie(env: Env, empresaId: string, mesmoInativa = false): Promise<CredenciaisOmie | null> {
  const l = await env.DB.prepare("SELECT ativo, chave, segredo_cifrado, config FROM integracoes WHERE empresa_id = ? AND tipo = 'omie'")
    .bind(empresaId)
    .first<{ ativo: number; chave: string; segredo_cifrado: string; config: string }>();
  if (!l || (!l.ativo && !mesmoInativa) || !env.AUTH_SECRET) return null;
  const segredo = await decifrar(env.AUTH_SECRET, l.segredo_cifrado);
  return segredo ? { appKey: l.chave, appSecret: segredo, config: lerConfig(l.config) } : null;
}

export async function integracaoOmie(db: D1Database, empresaId: string): Promise<IntegracaoOmie> {
  const l = await db.prepare("SELECT ativo, chave, config FROM integracoes WHERE empresa_id = ? AND tipo = 'omie'").bind(empresaId).first<{ ativo: number; chave: string; config: string }>();
  const cont = await db
    .prepare("SELECT SUM(CASE WHEN status = 'pendente' THEN 1 ELSE 0 END) AS p, SUM(CASE WHEN status = 'erro' THEN 1 ELSE 0 END) AS e FROM envios_integracao WHERE empresa_id = ? AND tipo = 'omie'")
    .bind(empresaId)
    .first<{ p: number | null; e: number | null }>();
  return {
    configurada: Boolean(l),
    ativo: Boolean(l?.ativo),
    chave: l ? `${l.chave.slice(0, 4)}…${l.chave.slice(-3)}` : '',
    config: lerConfig(l?.config),
    pendentes: cont?.p ?? 0,
    erros: cont?.e ?? 0,
  };
}

/** Chamada à API do Omie. Nunca registra o corpo no log (leva app_key e app_secret). */
export async function chamarOmie(cred: Pick<CredenciaisOmie, 'appKey' | 'appSecret'>, env: Env, endpoint: string, call: string, param: Record<string, unknown>): Promise<any> {
  const base = (env.OMIE_BASE_URL || 'https://app.omie.com.br/api/v1').replace(/\/$/, '');
  let res: Response;
  try {
    res = await fetch(`${base}/${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ call, app_key: cred.appKey, app_secret: cred.appSecret, param: [param] }),
    });
  } catch (e) {
    throw new ErroOmie(`Sem resposta do Omie (${call}): ${(e as Error).message}`);
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  if (!res.ok || data.faultstring) {
    const msg = String(data.faultstring ?? `HTTP ${res.status}`).slice(0, 300);
    console.error(`Omie ${call} falhou: ${msg}`);
    throw new ErroOmie(`Omie (${call}): ${msg}`);
  }
  return data;
}

/** Confere as chaves e devolve contas correntes e categorias de receita para o dono escolher. */
export async function testarOmie(env: Env, cred: Pick<CredenciaisOmie, 'appKey' | 'appSecret'>) {
  const contas = await chamarOmie(cred, env, 'geral/contacorrente/', 'ListarContasCorrentes', { pagina: 1, registros_por_pagina: 100, apenas_importado_api: 'N' });
  let categorias: { codigo: string; descricao: string }[] = [];
  try {
    const cat = await chamarOmie(cred, env, 'geral/categorias/', 'ListarCategorias', { pagina: 1, registros_por_pagina: 500 });
    categorias = ((cat.categoria_cadastro ?? []) as any[])
      .filter((x) => typeof x.codigo === 'string' && x.codigo.startsWith('1.') && x.conta_inativa !== 'S' && x.totalizadora !== 'S')
      .map((x) => ({ codigo: x.codigo, descricao: String(x.descricao ?? x.codigo) }));
  } catch {
    // categorias são opcionais: fica o código digitado
  }
  return {
    contas: ((contas.ListarContasCorrentes ?? []) as any[]).filter((x) => x.inativo !== 'S').map((x) => ({ codigo: Number(x.nCodCC), descricao: String(x.descricao ?? x.nCodCC) })),
    categorias,
  };
}

// --- Fila ---------------------------------------------------------------------

/** Põe (ou recoloca) um envio na fila. Cliente sempre reenvia (os dados podem ter mudado); o resto só se ainda não foi. */
function enfileirar(db: D1Database, empresaId: string, entidade: EntidadeEnvio, entidadeId: string, descricao: string) {
  const agora = agoraIso();
  return db
    .prepare(
      `INSERT INTO envios_integracao (id, empresa_id, tipo, entidade, entidade_id, descricao, proximo_em)
       VALUES (?, ?, 'omie', ?, ?, ?, ?)
       ON CONFLICT (empresa_id, tipo, entidade, entidade_id) DO UPDATE SET
         descricao = excluded.descricao,
         status = CASE WHEN envios_integracao.status = 'ok' AND envios_integracao.entidade <> 'cliente' THEN 'ok' ELSE 'pendente' END,
         tentativas = CASE WHEN envios_integracao.status = 'ok' AND envios_integracao.entidade <> 'cliente' THEN envios_integracao.tentativas ELSE 0 END,
         proximo_em = excluded.proximo_em,
         atualizado_em = excluded.proximo_em`,
    )
    .bind(crypto.randomUUID(), empresaId, entidade, entidadeId, descricao, agora);
}

/**
 * Oportunidade ganha → cliente, oportunidade e (se configurado e houver orçamento) pedido de venda na fila.
 * Só para empresas do plano Integrado com o Omie ligado. Devolve se enfileirou.
 */
export async function enfileirarGanho(env: Env, empresaId: string, oportunidadeId: string): Promise<boolean> {
  const db = env.DB;
  const ok = await db
    .prepare("SELECT i.config FROM integracoes i JOIN empresas e ON e.id = i.empresa_id WHERE i.empresa_id = ? AND i.tipo = 'omie' AND i.ativo = 1 AND e.plano = 'integrado'")
    .bind(empresaId)
    .first<{ config: string }>();
  if (!ok) return false;
  const config = lerConfig(ok.config);
  const o = await db
    .prepare("SELECT o.id, o.titulo, o.cliente_id, c.nome AS cliente FROM oportunidades o JOIN clientes c ON c.id = o.cliente_id AND c.empresa_id = o.empresa_id WHERE o.empresa_id = ? AND o.id = ? AND o.status = 'ganha'")
    .bind(empresaId, oportunidadeId)
    .first<{ id: string; titulo: string; cliente_id: string; cliente: string }>();
  if (!o) return false;
  const ops = [enfileirar(db, empresaId, 'cliente', o.cliente_id, o.cliente), enfileirar(db, empresaId, 'oportunidade', o.id, o.titulo)];
  if (config.enviarPedido) {
    const orc = await orcamentoDoGanho(db, empresaId, o.id);
    if (orc) ops.push(enfileirar(db, empresaId, 'pedido', orc.id, `Orçamento nº ${orc.numero} · ${o.cliente}`));
  }
  await db.batch(ops);
  return true;
}

/** Orçamento que vira pedido: o aceito mais recente; sem aceito, o último enviado. */
async function orcamentoDoGanho(db: D1Database, empresaId: string, oportunidadeId: string) {
  return db
    .prepare(
      `SELECT id, numero FROM orcamentos WHERE empresa_id = ? AND oportunidade_id = ? AND status IN ('aceito', 'enviado')
        ORDER BY CASE status WHEN 'aceito' THEN 0 ELSE 1 END, atualizado_em DESC LIMIT 1`,
    )
    .bind(empresaId, oportunidadeId)
    .first<{ id: string; numero: number }>();
}

interface LinhaEnvio {
  id: string;
  empresa_id: string;
  entidade: EntidadeEnvio;
  entidade_id: string;
  descricao: string;
  status: StatusEnvio;
  tentativas: number;
  codigo_externo: string | null;
  erro: string | null;
  atualizado_em: string;
}

export const envioDaLinha = (l: LinhaEnvio): EnvioIntegracao => ({
  id: l.id,
  entidade: l.entidade,
  entidadeId: l.entidade_id,
  descricao: l.descricao,
  status: l.status,
  tentativas: l.tentativas,
  codigoExterno: l.codigo_externo,
  erro: l.erro,
  atualizadoEm: l.atualizado_em,
});

export async function enviosDaEmpresa(db: D1Database, empresaId: string, limite = 50): Promise<EnvioIntegracao[]> {
  const { results } = await db
    .prepare("SELECT * FROM envios_integracao WHERE empresa_id = ? AND tipo = 'omie' ORDER BY atualizado_em DESC LIMIT ?")
    .bind(empresaId, limite)
    .all<LinhaEnvio>();
  return results.map(envioDaLinha);
}

/** Código já conhecido no Omie para uma coisa enviada (cliente → codigo_cliente_omie etc.). */
async function codigoEnviado(db: D1Database, empresaId: string, entidade: EntidadeEnvio, entidadeId: string): Promise<string | null> {
  return db
    .prepare("SELECT codigo_externo FROM envios_integracao WHERE empresa_id = ? AND tipo = 'omie' AND entidade = ? AND entidade_id = ? AND status = 'ok'")
    .bind(empresaId, entidade, entidadeId)
    .first<string>('codigo_externo');
}

/** Espera antes da próxima tentativa: 15 min, 30, 1 h, 2 h. */
const esperaMin = (tentativas: number) => 15 * 2 ** Math.max(0, tentativas - 1);

/**
 * Processa a fila: pendentes (e erros ainda com tentativa) cuja hora chegou. Com empresaId, só dessa empresa.
 * Cliente vem antes da oportunidade, que vem antes do pedido. Devolve quantos deram certo.
 */
export async function processarFilaOmie(env: Env, empresaId?: string, agora = new Date()): Promise<number> {
  const db = env.DB;
  const { results } = await db
    .prepare(
      `SELECT v.* FROM envios_integracao v
         JOIN integracoes i ON i.empresa_id = v.empresa_id AND i.tipo = 'omie' AND i.ativo = 1
         JOIN empresas e ON e.id = v.empresa_id AND e.status = 'ativa' AND e.plano = 'integrado'
        WHERE v.tipo = 'omie' AND v.status IN ('pendente', 'erro') AND v.tentativas < ? AND v.proximo_em <= ?${empresaId ? ' AND v.empresa_id = ?' : ''}
        ORDER BY v.criado_em LIMIT 60`,
    )
    .bind(MAX_TENTATIVAS, agora.toISOString(), ...(empresaId ? [empresaId] : []))
    .all<LinhaEnvio>();
  results.sort((a, b) => a.empresa_id.localeCompare(b.empresa_id) || ORDEM[a.entidade] - ORDEM[b.entidade]);
  const creds = new Map<string, CredenciaisOmie | null>();
  let ok = 0;
  for (const v of results) {
    if (!creds.has(v.empresa_id)) creds.set(v.empresa_id, await credenciaisOmie(env, v.empresa_id));
    const cred = creds.get(v.empresa_id);
    if (!cred) continue;
    try {
      const codigo = await executarEnvio(env, cred, v);
      if (codigo === null) continue; // aguardando o envio de que depende
      await db
        .prepare("UPDATE envios_integracao SET status = 'ok', codigo_externo = ?, erro = NULL, tentativas = tentativas + 1, atualizado_em = ? WHERE id = ?")
        .bind(codigo, agoraIso(), v.id)
        .run();
      ok++;
    } catch (e) {
      const msg = e instanceof ErroOmie || e instanceof HttpErro ? e.message : 'Erro inesperado ao enviar ao Omie.';
      if (!(e instanceof ErroOmie || e instanceof HttpErro)) console.error(e);
      const tentativas = v.tentativas + 1;
      await db
        .prepare("UPDATE envios_integracao SET status = 'erro', erro = ?, tentativas = ?, proximo_em = ?, atualizado_em = ? WHERE id = ?")
        .bind(msg, tentativas, new Date(agora.getTime() + esperaMin(tentativas) * 60_000).toISOString(), agoraIso(), v.id)
        .run();
    }
  }
  return ok;
}

/** Executa um envio. Devolve o código no Omie, ou null se depende de outro envio que ainda não foi. */
async function executarEnvio(env: Env, cred: CredenciaisOmie, v: LinhaEnvio): Promise<string | null> {
  if (v.entidade === 'cliente') return enviarCliente(env, cred, v.empresa_id, v.entidade_id);
  if (v.entidade === 'oportunidade') return enviarOportunidade(env, cred, v.empresa_id, v.entidade_id);
  return enviarPedido(env, cred, v.empresa_id, v.entidade_id);
}

function separarTelefone(telefone: string) {
  let d = apenasDigitos(telefone);
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2);
  return { ddd: d.slice(0, 2), numero: d.slice(2) };
}

async function enviarCliente(env: Env, cred: CredenciaisOmie, empresaId: string, clienteId: string): Promise<string> {
  const c = await env.DB.prepare('SELECT id, tipo, nome, documento, telefone, email, cidade, uf FROM clientes WHERE empresa_id = ? AND id = ?')
    .bind(empresaId, clienteId)
    .first<{ id: string; tipo: string; nome: string; documento: string; telefone: string; email: string; cidade: string; uf: string }>();
  if (!c) throw new ErroOmie('Cliente não existe mais no Cellos.');
  const dados: Record<string, unknown> = {
    codigo_cliente_integracao: codigoIntegracao('CEL', c.id),
    razao_social: c.nome.slice(0, 60),
    nome_fantasia: c.nome.slice(0, 100),
    pessoa_fisica: c.tipo === 'pf' ? 'S' : 'N',
    tags: [{ tag: 'Cellos' }],
  };
  if (c.documento) dados.cnpj_cpf = c.documento;
  if (c.telefone) Object.assign(dados, ((t) => ({ telefone1_ddd: t.ddd, telefone1_numero: t.numero }))(separarTelefone(c.telefone)));
  if (c.email) dados.email = c.email;
  if (c.cidade) dados.cidade = c.cidade;
  if (c.uf) dados.estado = c.uf.toUpperCase();
  const r = await chamarOmie(cred, env, 'geral/clientes/', 'UpsertCliente', dados);
  if (!r.codigo_cliente_omie) throw new ErroOmie('O Omie não devolveu o código do cliente.');
  return String(r.codigo_cliente_omie);
}

async function vendedorOmie(db: D1Database, empresaId: string, usuarioId: string): Promise<number | null> {
  return db.prepare('SELECT codigo_omie FROM membros WHERE empresa_id = ? AND usuario_id = ?').bind(empresaId, usuarioId).first<number>('codigo_omie');
}

async function enviarOportunidade(env: Env, cred: CredenciaisOmie, empresaId: string, oportunidadeId: string): Promise<string | null> {
  const db = env.DB;
  const o = await db
    .prepare('SELECT id, titulo, cliente_id, valor_centavos, responsavel_id, fechado_em FROM oportunidades WHERE empresa_id = ? AND id = ?')
    .bind(empresaId, oportunidadeId)
    .first<{ id: string; titulo: string; cliente_id: string; valor_centavos: number; responsavel_id: string; fechado_em: string | null }>();
  if (!o) throw new ErroOmie('Oportunidade não existe mais no Cellos.');
  const conta = await codigoEnviado(db, empresaId, 'cliente', o.cliente_id);
  if (!conta) return null;
  const identificacao: Record<string, unknown> = {
    cCodIntOp: codigoIntegracao('OP', o.id),
    cDesOp: o.titulo.slice(0, 100),
    nCodConta: Number(conta),
  };
  const vend = await vendedorOmie(db, empresaId, o.responsavel_id);
  if (vend) identificacao.nCodVendedor = vend;
  try {
    const r = await chamarOmie(cred, env, 'crm/oportunidades/', 'IncluirOportunidade', {
      identificacao,
      ticket: { nTicket: o.valor_centavos / 100 },
      observacoes: { mObs: `Ganha no Cellos em ${(o.fechado_em ?? agoraIso()).slice(0, 10).split('-').reverse().join('/')}.` },
    });
    return String(r.nCodOp ?? identificacao.cCodIntOp);
  } catch (e) {
    // Reenvio de uma que já entrou: o Omie recusa o código de integração repetido. Vale como enviada.
    if (e instanceof ErroOmie && /j[áa] (est[áa] )?cadastrad|j[áa] existe/i.test(e.message)) return String(identificacao.cCodIntOp);
    throw e;
  }
}

/** Código do produto no Omie pelo código do catálogo (guardado depois da primeira consulta). */
async function produtoOmie(env: Env, cred: CredenciaisOmie, empresaId: string, produtoId: string | null, codigo: string, descricao: string): Promise<number> {
  const db = env.DB;
  if (produtoId) {
    const salvo = await db.prepare('SELECT codigo_omie FROM produtos WHERE empresa_id = ? AND id = ?').bind(empresaId, produtoId).first<number>('codigo_omie');
    if (salvo) return salvo;
  }
  if (!codigo) throw new ErroOmie(`"${descricao}" não tem código: cadastre o produto no Omie e use o mesmo código no catálogo.`);
  let r: any;
  try {
    r = await chamarOmie(cred, env, 'geral/produtos/', 'ConsultarProduto', { codigo: codigo.split('#')[0] });
  } catch (e) {
    if (e instanceof ErroOmie && /n[ãa]o (foi )?(encontrad|cadastrad)|n[ãa]o existe/i.test(e.message)) {
      throw new ErroOmie(`Produto ${codigo} não está cadastrado no Omie com esse código.`);
    }
    throw e;
  }
  const cod = Number(r.codigo_produto);
  if (!cod) throw new ErroOmie(`Produto ${codigo} não está cadastrado no Omie com esse código.`);
  if (produtoId) await db.prepare('UPDATE produtos SET codigo_omie = ? WHERE empresa_id = ? AND id = ?').bind(cod, empresaId, produtoId).run();
  return cod;
}

const dataOmie = (iso: string) => iso.split('-').reverse().join('/');

async function enviarPedido(env: Env, cred: CredenciaisOmie, empresaId: string, orcamentoId: string): Promise<string | null> {
  const db = env.DB;
  const o = await db
    .prepare('SELECT id, numero, cliente_id, oportunidade_id, responsavel_id, desconto_bp, total_centavos, observacoes FROM orcamentos WHERE empresa_id = ? AND id = ?')
    .bind(empresaId, orcamentoId)
    .first<{ id: string; numero: number; cliente_id: string; oportunidade_id: string | null; responsavel_id: string; desconto_bp: number; total_centavos: number; observacoes: string }>();
  if (!o) throw new ErroOmie('Orçamento não existe mais no Cellos.');
  const cliente = await codigoEnviado(db, empresaId, 'cliente', o.cliente_id);
  if (!cliente) return null;
  if (!cred.config.contaCorrente) throw new ErroOmie('Escolha a conta corrente do pedido na aba Empresa → Omie.');
  const { results: itens } = await db
    .prepare('SELECT produto_id, codigo, descricao, unidade, quantidade, preco_unitario_centavos FROM itens_orcamento WHERE empresa_id = ? AND orcamento_id = ? ORDER BY ordem')
    .bind(empresaId, o.id)
    .all<{ produto_id: string | null; codigo: string; descricao: string; unidade: string; quantidade: number; preco_unitario_centavos: number }>();
  const det = [];
  const faltando: string[] = [];
  for (const [i, it] of itens.entries()) {
    try {
      const codProduto = await produtoOmie(env, cred, empresaId, it.produto_id, it.codigo, it.descricao);
      // Desconto geral do orçamento distribuído no preço de cada item.
      const unit = Math.round(it.preco_unitario_centavos * (1 - o.desconto_bp / 10000)) / 100;
      det.push({ ide: { codigo_item_integracao: String(i + 1) }, produto: { codigo_produto: codProduto, quantidade: it.quantidade, valor_unitario: unit } });
    } catch (e) {
      if (!(e instanceof ErroOmie)) throw e;
      faltando.push(e.message);
    }
  }
  if (faltando.length) throw new ErroOmie(faltando.slice(0, 5).join(' '));
  const info: Record<string, unknown> = {
    codigo_categoria: cred.config.categoria || '1.01.01',
    codigo_conta_corrente: cred.config.contaCorrente,
    consumidor_final: 'S',
    enviar_email: 'N',
  };
  const vend = await vendedorOmie(db, empresaId, o.responsavel_id);
  if (vend) info.codVend = vend;
  const r = await chamarOmie(cred, env, 'produtos/pedido/', 'IncluirPedido', {
    cabecalho: {
      codigo_pedido_integracao: codigoIntegracao('PV', o.id),
      codigo_cliente: Number(cliente),
      data_previsao: dataOmie(hojeLocal()),
      etapa: cred.config.etapaPedido || '10',
      codigo_parcela: '000',
      quantidade_itens: det.length,
    },
    det,
    informacoes_adicionais: info,
    observacoes: { obs_venda: `Orçamento nº ${o.numero} do Cellos.${o.observacoes ? `\n${o.observacoes}` : ''}`.slice(0, 2000) },
  });
  const numero = r.numero_pedido ?? r.codigo_pedido;
  // Registra na linha do tempo do cliente.
  await evento(db, {
    empresaId,
    clienteId: o.cliente_id,
    oportunidadeId: o.oportunidade_id,
    usuarioId: null,
    tipo: 'omie.pedido',
    texto: `Pedido de venda${numero ? ` nº ${numero}` : ''} criado no Omie a partir do orçamento nº ${o.numero}`,
  }).run();
  return String(numero ?? r.codigo_pedido ?? 'ok');
}

/** Oportunidade acabou de ser ganha: enfileira e já tenta enviar (sem integração ligada, não faz nada). */
export async function enviarGanhoAoOmie(env: Env, empresaId: string, oportunidadeId: string) {
  if (await enfileirarGanho(env, empresaId, oportunidadeId)) await processarFilaOmie(env, empresaId);
}

/** Para chamar depois de responder: no Worker usa waitUntil; nos testes, espera. */
export async function emSegundoPlano(c: { executionCtx: { waitUntil(p: Promise<unknown>): void } }, tarefa: Promise<unknown>) {
  const segura = tarefa.catch((e) => console.error(e));
  try {
    c.executionCtx.waitUntil(segura);
  } catch {
    await segura;
  }
}
