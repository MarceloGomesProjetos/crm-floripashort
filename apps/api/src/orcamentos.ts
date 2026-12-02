// Peças do módulo de Orçamentos (Fase C). Toda função recebe o empresaId: nada atravessa empresas.
import {
  formatarMoeda,
  formatarPercentual,
  limiteDoPapel,
  type AprovacaoDesconto,
  type ItemOrcamento,
  type LimitesDesconto,
  type Orcamento,
  type OrcamentoResumo,
  type Papel,
  type Produto,
  type StatusAprovacao,
  type StatusOrcamento,
} from '@crm/core';
import type { MiddlewareHandler } from 'hono';
import { registro } from './auditoria';
import type { AppTipos, Ctx } from './contexto';
import { decifrar } from './cripto';
import { agoraIso, evento, tocarOportunidade, veTudo } from './crm';
import { HttpErro, type Env } from './env';
import { enviarTemplate, type CredenciaisWhatsapp } from './whatsapp';

/** Orçamentos e aprovação de desconto fazem parte dos planos Profissional e Integrado. */
export const planoComOrcamentos: MiddlewareHandler<AppTipos> = async (c, next) => {
  if (c.get('ctx').plano === 'essencial') {
    throw new HttpErro(403, 'Orçamentos fazem parte do plano Profissional. Fale com a FloripaShort para mudar de plano.');
  }
  await next();
};

export function exigePapel(c: Ctx, ...papeis: Papel[]) {
  if (!papeis.includes(c.get('ctx').papel)) throw new HttpErro(403, 'Seu perfil não permite esta ação.');
}

export async function limitesDaEmpresa(db: D1Database, empresaId: string): Promise<LimitesDesconto> {
  const l = await db
    .prepare('SELECT desconto_max_vendedor AS vendedor, desconto_max_gestor AS gestor FROM empresas WHERE id = ?')
    .bind(empresaId)
    .first<LimitesDesconto>();
  return l ?? { vendedor: 500, gestor: 1000 };
}

// --- Catálogo ---------------------------------------------------------------

export interface LinhaProduto {
  id: string;
  codigo: string;
  nome: string;
  unidade: string;
  preco_centavos: number;
  categoria: string;
  descricao: string;
  ativo: number;
  atualizado_em: string;
  largura_mm: number | null;
  comprimento_mm: number | null;
  clipe_codigo: string;
  parafuso_codigo: string;
  junta_mm: number;
  apoio_mm: number;
}

export const SELECT_PRODUTO =
  'SELECT id, codigo, nome, unidade, preco_centavos, categoria, descricao, ativo, atualizado_em, largura_mm, comprimento_mm, clipe_codigo, parafuso_codigo, junta_mm, apoio_mm FROM produtos';

export const produtoDaLinha = (l: LinhaProduto): Produto => ({
  id: l.id,
  codigo: l.codigo,
  nome: l.nome,
  unidade: l.unidade,
  precoCentavos: l.preco_centavos,
  categoria: l.categoria,
  descricao: l.descricao,
  ativo: l.ativo === 1,
  atualizadoEm: l.atualizado_em,
  larguraMm: l.largura_mm,
  comprimentoMm: l.comprimento_mm,
  clipeCodigo: l.clipe_codigo,
  parafusoCodigo: l.parafuso_codigo,
  juntaMm: l.junta_mm,
  apoioMm: l.apoio_mm,
});

export async function produtoPorId(db: D1Database, empresaId: string, id: string): Promise<Produto | null> {
  const l = await db.prepare(`${SELECT_PRODUTO} WHERE empresa_id = ? AND id = ?`).bind(empresaId, id).first<LinhaProduto>();
  return l ? produtoDaLinha(l) : null;
}

// --- Orçamentos -------------------------------------------------------------

export interface LinhaOrcamento {
  id: string;
  numero: number;
  cliente_id: string;
  cliente_nome: string;
  oportunidade_id: string | null;
  oportunidade_titulo: string | null;
  responsavel_id: string;
  responsavel_nome: string;
  status: StatusOrcamento;
  desconto_bp: number;
  subtotal_centavos: number;
  desconto_centavos: number;
  total_centavos: number;
  tabela_centavos: number;
  desconto_efetivo_bp: number;
  desconto_aprovado_bp: number;
  observacoes: string;
  validade: string;
  token_publico: string;
  enviado_em: string | null;
  atualizado_em: string;
  criado_em: string;
}

export const SELECT_ORCAMENTO = `SELECT o.id, o.numero, o.cliente_id, c.nome AS cliente_nome, o.oportunidade_id, op.titulo AS oportunidade_titulo,
  o.responsavel_id, u.nome AS responsavel_nome, o.status, o.desconto_bp, o.subtotal_centavos, o.desconto_centavos, o.total_centavos,
  o.tabela_centavos, o.desconto_efetivo_bp, o.desconto_aprovado_bp, o.observacoes, o.validade, o.token_publico, o.enviado_em,
  o.atualizado_em, o.criado_em
  FROM orcamentos o
  JOIN clientes c ON c.id = o.cliente_id AND c.empresa_id = o.empresa_id
  JOIN usuarios u ON u.id = o.responsavel_id
  LEFT JOIN oportunidades op ON op.id = o.oportunidade_id AND op.empresa_id = o.empresa_id`;

export const resumoDaLinha = (l: LinhaOrcamento): OrcamentoResumo => ({
  id: l.id,
  numero: l.numero,
  clienteId: l.cliente_id,
  clienteNome: l.cliente_nome,
  oportunidadeId: l.oportunidade_id,
  oportunidadeTitulo: l.oportunidade_titulo,
  responsavelId: l.responsavel_id,
  responsavelNome: l.responsavel_nome,
  status: l.status,
  totalCentavos: l.total_centavos,
  descontoEfetivoBp: l.desconto_efetivo_bp,
  validade: l.validade,
  enviadoEm: l.enviado_em,
  atualizadoEm: l.atualizado_em,
  criadoEm: l.criado_em,
});

export async function linhaOrcamento(db: D1Database, empresaId: string, id: string) {
  return db.prepare(`${SELECT_ORCAMENTO} WHERE o.empresa_id = ? AND o.id = ?`).bind(empresaId, id).first<LinhaOrcamento>();
}

/** Orçamento da empresa que a pessoa pode ver (vendedor: só os dele). */
export async function exigeLinhaOrcamento(c: Ctx, id: unknown): Promise<LinhaOrcamento> {
  const { empresaId, papel } = c.get('ctx');
  const l = typeof id === 'string' ? await linhaOrcamento(c.env.DB, empresaId, id) : null;
  if (!l || (!veTudo(papel) && l.responsavel_id !== c.get('usuario').id)) throw new HttpErro(404, 'Orçamento não encontrado.');
  return l;
}

export async function itensDoOrcamento(db: D1Database, empresaId: string, orcamentoId: string): Promise<ItemOrcamento[]> {
  const { results } = await db
    .prepare(
      `SELECT id, produto_id AS produtoId, codigo, descricao, unidade, quantidade, preco_unitario_centavos AS precoUnitarioCentavos,
              preco_tabela_centavos AS precoTabelaCentavos, total_centavos AS totalCentavos, automatico, detalhe
         FROM itens_orcamento WHERE empresa_id = ? AND orcamento_id = ? ORDER BY ordem`,
    )
    .bind(empresaId, orcamentoId)
    .all<Omit<ItemOrcamento, 'automatico'> & { automatico: number }>();
  return results.map((i) => ({ ...i, automatico: i.automatico === 1 }));
}

const SELECT_APROVACAO = `SELECT a.id, a.orcamento_id AS orcamentoId, o.numero AS orcamentoNumero, c.nome AS clienteNome, s.nome AS solicitanteNome,
  a.desconto_bp AS descontoBp, a.total_centavos AS totalCentavos, a.status, d.nome AS decididoPorNome, a.decidido_em AS decididoEm, a.criado_em AS criadoEm
  FROM aprovacoes_desconto a
  JOIN orcamentos o ON o.id = a.orcamento_id AND o.empresa_id = a.empresa_id
  JOIN clientes c ON c.id = o.cliente_id AND c.empresa_id = o.empresa_id
  JOIN usuarios s ON s.id = a.solicitante_id
  LEFT JOIN usuarios d ON d.id = a.decidido_por`;

export async function aprovacoesPendentes(db: D1Database, empresaId: string): Promise<AprovacaoDesconto[]> {
  const { results } = await db
    .prepare(`${SELECT_APROVACAO} WHERE a.empresa_id = ? AND a.status = 'pendente' ORDER BY a.criado_em`)
    .bind(empresaId)
    .all<AprovacaoDesconto>();
  return results;
}

export async function ultimaAprovacao(db: D1Database, empresaId: string, orcamentoId: string): Promise<AprovacaoDesconto | null> {
  return db
    .prepare(`${SELECT_APROVACAO} WHERE a.empresa_id = ? AND a.orcamento_id = ? AND a.status <> 'cancelada' ORDER BY a.criado_em DESC, a.rowid DESC LIMIT 1`)
    .bind(empresaId, orcamentoId)
    .first<AprovacaoDesconto>();
}

export const linkPdf = (origem: string, token: string) => `${origem}/p/${token}`;

export async function montarOrcamento(db: D1Database, empresaId: string, l: LinhaOrcamento, origem: string): Promise<Orcamento> {
  const [itens, aprovacao] = await Promise.all([itensDoOrcamento(db, empresaId, l.id), ultimaAprovacao(db, empresaId, l.id)]);
  return {
    ...resumoDaLinha(l),
    subtotalCentavos: l.subtotal_centavos,
    descontoCentavos: l.desconto_centavos,
    tabelaCentavos: l.tabela_centavos,
    descontoBp: l.desconto_bp,
    descontoAprovadoBp: l.desconto_aprovado_bp,
    observacoes: l.observacoes,
    itens,
    aprovacao,
    linkPdf: linkPdf(origem, l.token_publico),
  };
}

// --- Aprovação de desconto ----------------------------------------------------

export const PREFIXO_BOTAO = 'desconto:';

/** Avisa no WhatsApp (número da FloripaShort) os donos ativos da empresa, com botões Aprovar e Recusar. */
export async function avisarDonos(env: Env, empresaId: string, aprovacaoId: string) {
  const db = env.DB;
  const a = await db.prepare(`${SELECT_APROVACAO} WHERE a.empresa_id = ? AND a.id = ?`).bind(empresaId, aprovacaoId).first<AprovacaoDesconto>();
  if (!a) return;
  const { results: donos } = await db
    .prepare("SELECT u.telefone FROM membros m JOIN usuarios u ON u.id = m.usuario_id WHERE m.empresa_id = ? AND m.ativo = 1 AND m.papel = 'dono'")
    .bind(empresaId)
    .all<{ telefone: string }>();
  for (const d of donos) {
    await enviarTemplate(env, {
      telefone: d.telefone,
      template: env.WHATSAPP_TEMPLATE_APROVACAO || 'aprovacao_desconto',
      parametros: [a.solicitanteNome, formatarPercentual(a.descontoBp), String(a.orcamentoNumero), a.clienteNome, formatarMoeda(a.totalCentavos)],
      botoes: [`${PREFIXO_BOTAO}${a.id}:aprovar`, `${PREFIXO_BOTAO}${a.id}:recusar`],
    });
  }
}

/**
 * Decide um pedido de desconto (pelo app ou pelo botão do WhatsApp).
 * Quem decide precisa ser da empresa e ter limite de desconto igual ou maior que o pedido (dono sempre pode).
 */
export async function decidirAprovacao(
  env: Env,
  p: { empresaId: string; aprovacaoId: string; decisorId: string; papel: Papel; aprovar: boolean },
): Promise<AprovacaoDesconto> {
  const db = env.DB;
  const a = await db
    .prepare(
      `SELECT a.id, a.orcamento_id, a.solicitante_id, a.desconto_bp, a.status, o.numero, o.cliente_id, o.oportunidade_id, c.nome AS cliente_nome,
              u.nome AS decisor_nome
         FROM aprovacoes_desconto a
         JOIN orcamentos o ON o.id = a.orcamento_id AND o.empresa_id = a.empresa_id
         JOIN clientes c ON c.id = o.cliente_id AND c.empresa_id = o.empresa_id
         JOIN usuarios u ON u.id = ?
        WHERE a.empresa_id = ? AND a.id = ?`,
    )
    .bind(p.decisorId, p.empresaId, p.aprovacaoId)
    .first<{
      id: string;
      orcamento_id: string;
      solicitante_id: string;
      desconto_bp: number;
      status: StatusAprovacao;
      numero: number;
      cliente_id: string;
      oportunidade_id: string | null;
      cliente_nome: string;
      decisor_nome: string;
    }>();
  if (!a) throw new HttpErro(404, 'Pedido de desconto não encontrado.');
  if (a.status !== 'pendente') throw new HttpErro(409, a.status === 'cancelada' ? 'Este pedido foi substituído por uma nova versão do orçamento.' : 'Este pedido já foi decidido.');
  const limites = await limitesDaEmpresa(db, p.empresaId);
  if (limiteDoPapel(p.papel, limites) < a.desconto_bp) {
    throw new HttpErro(403, `Seu limite de desconto é ${formatarPercentual(limiteDoPapel(p.papel, limites))}. Este pedido precisa do dono.`);
  }
  const agora = agoraIso();
  const pct = formatarPercentual(a.desconto_bp);
  const ops: D1PreparedStatement[] = [
    db
      .prepare("UPDATE aprovacoes_desconto SET status = ?, decidido_por = ?, decidido_em = ? WHERE empresa_id = ? AND id = ? AND status = 'pendente'")
      .bind(p.aprovar ? 'aprovada' : 'recusada', p.decisorId, agora, p.empresaId, a.id),
    p.aprovar
      ? db
          .prepare("UPDATE orcamentos SET desconto_aprovado_bp = MAX(desconto_aprovado_bp, ?), status = CASE WHEN status = 'aguardando' THEN 'rascunho' ELSE status END, atualizado_em = ? WHERE empresa_id = ? AND id = ?")
          .bind(a.desconto_bp, agora, p.empresaId, a.orcamento_id)
      : db
          .prepare("UPDATE orcamentos SET status = CASE WHEN status = 'aguardando' THEN 'rascunho' ELSE status END, atualizado_em = ? WHERE empresa_id = ? AND id = ?")
          .bind(agora, p.empresaId, a.orcamento_id),
    evento(db, {
      empresaId: p.empresaId,
      clienteId: a.cliente_id,
      oportunidadeId: a.oportunidade_id,
      usuarioId: p.decisorId,
      tipo: p.aprovar ? 'orcamento.desconto_aprovado' : 'orcamento.desconto_recusado',
      texto: `Desconto de ${pct} no orçamento nº ${a.numero} ${p.aprovar ? 'aprovado' : 'recusado'} por ${a.decisor_nome}`,
    }),
    registro(db, { empresaId: p.empresaId, usuarioId: p.decisorId, acao: p.aprovar ? 'desconto.aprovado' : 'desconto.recusado', detalhes: { orcamento: a.numero, desconto: pct } }),
  ];
  if (a.oportunidade_id) ops.push(tocarOportunidade(db, p.empresaId, a.oportunidade_id));
  await db.batch(ops);

  // Avisa quem pediu (se não foi a própria pessoa que decidiu).
  if (a.solicitante_id !== p.decisorId) {
    const sol = await db.prepare('SELECT telefone FROM usuarios WHERE id = ?').bind(a.solicitante_id).first<string>('telefone');
    if (sol) {
      await enviarTemplate(env, {
        telefone: sol,
        template: env.WHATSAPP_TEMPLATE_RESULTADO || 'resultado_desconto',
        parametros: [String(a.numero), a.cliente_nome, `${p.aprovar ? 'aprovado' : 'recusado'} por ${a.decisor_nome.split(' ')[0]}`],
      });
    }
  }
  return (await db.prepare(`${SELECT_APROVACAO} WHERE a.empresa_id = ? AND a.id = ?`).bind(p.empresaId, a.id).first<AprovacaoDesconto>())!;
}

// --- WhatsApp da empresa --------------------------------------------------------

export async function credenciaisDaEmpresa(env: Env, empresaId: string): Promise<(CredenciaisWhatsapp & { template: string }) | null> {
  const l = await env.DB.prepare('SELECT whatsapp_phone_number_id AS id, whatsapp_token_cifrado AS tok, whatsapp_template_proposta AS template FROM empresas WHERE id = ?')
    .bind(empresaId)
    .first<{ id: string | null; tok: string | null; template: string }>();
  if (!l?.id || !l.tok || !env.AUTH_SECRET) return null;
  const token = await decifrar(env.AUTH_SECRET, l.tok);
  return token ? { phoneNumberId: l.id, token, template: l.template } : null;
}
