// Painel de vendas: funil, conversão por etapa, ticket médio, previsão do mês e ranking de vendedores.
// Vendedor vê só os próprios números; dono e gestor veem a empresa toda (ou filtram por pessoa).
import { hojeLocal, limitesDoMes, mesValido, type PainelVendas } from '@crm/core';
import { Hono } from 'hono';
import { exigeEmpresa, type AppTipos } from '../contexto';
import { etapasDaEmpresa, veTudo } from '../crm';
import { HttpErro } from '../env';

export const rotasPainel = new Hono<AppTipos>();
rotasPainel.use('*', exigeEmpresa());

const bp = (parte: number, todo: number) => (todo > 0 ? Math.round((parte * 10000) / todo) : 0);

function mesAnterior(mes: string, n: number): string {
  const [a, m] = mes.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1 - n, 1));
  return d.toISOString().slice(0, 7);
}

/** GET /api/painel?mes=AAAA-MM&responsavel=<id> */
rotasPainel.get('/', async (c) => {
  const { empresaId, papel, plano } = c.get('ctx');
  const db = c.env.DB;
  const hoje = hojeLocal();
  const mes = c.req.query('mes') || hoje.slice(0, 7);
  if (!mesValido(mes)) throw new HttpErro(400, 'Mês inválido (use AAAA-MM).');
  const { de, ate } = limitesDoMes(mes);

  // Filtro de pessoa: vendedor sempre ele mesmo.
  let resp: string | null = null;
  if (!veTudo(papel)) resp = c.get('usuario').id;
  else if (c.req.query('responsavel')) resp = c.req.query('responsavel')!;
  const fResp = resp ? ' AND o.responsavel_id = ?' : '';
  const pResp = resp ? [resp] : [];

  const etapas = await etapasDaEmpresa(db, empresaId);

  // Funil: oportunidades abertas agora, por etapa.
  const { results: porEtapa } = await db
    .prepare(
      `SELECT o.etapa_id AS etapaId, COUNT(*) AS quantidade, COALESCE(SUM(o.valor_centavos), 0) AS valor
         FROM oportunidades o WHERE o.empresa_id = ? AND o.status = 'aberta'${fResp} GROUP BY o.etapa_id`,
    )
    .bind(empresaId, ...pResp)
    .all<{ etapaId: string; quantidade: number; valor: number }>();
  const mapaFunil = new Map(porEtapa.map((r) => [r.etapaId, r]));
  const funil = etapas.map((e) => ({ etapaId: e.id, nome: e.nome, quantidade: mapaFunil.get(e.id)?.quantidade ?? 0, valorCentavos: mapaFunil.get(e.id)?.valor ?? 0 }));

  // Conversão: das criadas no mês, quantas chegaram a cada etapa (etapa atual na mesma ordem ou depois, ou ganha).
  // A perdida fica na etapa em que estava quando perdeu, então conta até ali.
  const { results: criadas } = await db
    .prepare(
      `SELECT o.status, COALESCE(e.ordem, -1) AS ordem, e.ativa
         FROM oportunidades o LEFT JOIN etapas_funil e ON e.id = o.etapa_id AND e.empresa_id = o.empresa_id
        WHERE o.empresa_id = ? AND o.criado_em >= ? AND o.criado_em < ?${fResp}`,
    )
    .bind(empresaId, de, ate, ...pResp)
    .all<{ status: string; ordem: number }>();
  const conversao = etapas.map((e) => {
    const chegaram = criadas.filter((o) => o.status === 'ganha' || o.ordem >= e.ordem).length;
    return { etapaId: e.id, nome: e.nome, chegaram, taxaBp: bp(chegaram, criadas.length) };
  });

  // Fechadas no mês.
  const fechadas = await db
    .prepare(
      `SELECT SUM(CASE WHEN o.status = 'ganha' THEN 1 ELSE 0 END) AS ganhas,
              SUM(CASE WHEN o.status = 'perdida' THEN 1 ELSE 0 END) AS perdidas,
              COALESCE(SUM(CASE WHEN o.status = 'ganha' THEN o.valor_centavos ELSE 0 END), 0) AS valor
         FROM oportunidades o WHERE o.empresa_id = ? AND o.status IN ('ganha', 'perdida') AND o.fechado_em >= ? AND o.fechado_em < ?${fResp}`,
    )
    .bind(empresaId, de, ate, ...pResp)
    .first<{ ganhas: number | null; perdidas: number | null; valor: number }>();
  const ganhas = fechadas?.ganhas ?? 0;
  const perdidas = fechadas?.perdidas ?? 0;
  const valorGanho = fechadas?.valor ?? 0;

  // Previsão: abertas com previsão de fechamento dentro do mês.
  const fimMes = `${mes}-31`;
  const prev = await db
    .prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(o.valor_centavos), 0) AS valor,
              SUM(CASE WHEN o.previsao_fechamento < ? THEN 1 ELSE 0 END) AS atrasadas
         FROM oportunidades o WHERE o.empresa_id = ? AND o.status = 'aberta' AND o.previsao_fechamento >= ? AND o.previsao_fechamento <= ?${fResp}`,
    )
    .bind(hoje, empresaId, `${mes}-01`, fimMes, ...pResp)
    .first<{ n: number; valor: number; atrasadas: number | null }>();

  // Ranking: ganhas no mês e carteira aberta, por responsável (só membros desta empresa).
  const { results: ranking } = await db
    .prepare(
      `SELECT u.id AS usuarioId, u.nome,
              COALESCE(SUM(CASE WHEN o.status = 'ganha' AND o.fechado_em >= ? AND o.fechado_em < ? THEN 1 ELSE 0 END), 0) AS ganhas,
              COALESCE(SUM(CASE WHEN o.status = 'ganha' AND o.fechado_em >= ? AND o.fechado_em < ? THEN o.valor_centavos ELSE 0 END), 0) AS valorCentavos,
              COALESCE(SUM(CASE WHEN o.status = 'aberta' THEN 1 ELSE 0 END), 0) AS abertas,
              COALESCE(SUM(CASE WHEN o.status = 'aberta' THEN o.valor_centavos ELSE 0 END), 0) AS valorAbertoCentavos
         FROM membros m
         JOIN usuarios u ON u.id = m.usuario_id
         LEFT JOIN oportunidades o ON o.empresa_id = m.empresa_id AND o.responsavel_id = m.usuario_id
        WHERE m.empresa_id = ? AND (m.ativo = 1 OR o.id IS NOT NULL)${resp ? ' AND m.usuario_id = ?' : ''}
        GROUP BY u.id, u.nome
        ORDER BY valorCentavos DESC, ganhas DESC, valorAbertoCentavos DESC, u.nome`,
    )
    .bind(de, ate, de, ate, empresaId, ...pResp)
    .all<PainelVendas['ranking'][number]>();

  const { results: motivos } = await db
    .prepare(
      `SELECT COALESCE(o.motivo_perda, 'Sem motivo') AS motivo, COUNT(*) AS quantidade
         FROM oportunidades o WHERE o.empresa_id = ? AND o.status = 'perdida' AND o.fechado_em >= ? AND o.fechado_em < ?${fResp}
        GROUP BY motivo ORDER BY quantidade DESC LIMIT 8`,
    )
    .bind(empresaId, de, ate, ...pResp)
    .all<{ motivo: string; quantidade: number }>();

  let propostas: PainelVendas['propostas'] = null;
  if (plano !== 'essencial') {
    const fRespO = resp ? ' AND o.responsavel_id = ?' : '';
    const p = await db
      .prepare(
        `SELECT COUNT(*) AS enviadas, SUM(CASE WHEN o.status = 'aceito' THEN 1 ELSE 0 END) AS aceitas, COALESCE(SUM(o.total_centavos), 0) AS valor
           FROM orcamentos o WHERE o.empresa_id = ? AND o.enviado_em >= ? AND o.enviado_em < ?${fRespO}`,
      )
      .bind(empresaId, de, ate, ...pResp)
      .first<{ enviadas: number; aceitas: number | null; valor: number }>();
    propostas = { enviadas: p?.enviadas ?? 0, aceitas: p?.aceitas ?? 0, valorEnviadoCentavos: p?.valor ?? 0 };
  }

  // Últimos 6 meses (incluindo o escolhido), para o gráfico.
  const meses = Array.from({ length: 6 }, (_, i) => mesAnterior(mes, 5 - i));
  const inicio = limitesDoMes(meses[0]).de;
  const { results: hist } = await db
    .prepare(
      `SELECT o.fechado_em, o.valor_centavos FROM oportunidades o
        WHERE o.empresa_id = ? AND o.status = 'ganha' AND o.fechado_em >= ? AND o.fechado_em < ?${fResp}`,
    )
    .bind(empresaId, inicio, ate, ...pResp)
    .all<{ fechado_em: string; valor_centavos: number }>();
  const historico = meses.map((m) => {
    const lim = limitesDoMes(m);
    const doMes = hist.filter((h) => h.fechado_em >= lim.de && h.fechado_em < lim.ate);
    return { mes: m, ganhas: doMes.length, valorCentavos: doMes.reduce((s, h) => s + h.valor_centavos, 0) };
  });

  const painel: PainelVendas = {
    mes,
    funil,
    conversao,
    resumo: {
      criadas: criadas.length,
      ganhas,
      perdidas,
      valorGanhoCentavos: valorGanho,
      ticketMedioCentavos: ganhas ? Math.round(valorGanho / ganhas) : 0,
      taxaFechamentoBp: bp(ganhas, ganhas + perdidas),
    },
    previsao: { ganhoCentavos: valorGanho, abertoCentavos: prev?.valor ?? 0, abertas: prev?.n ?? 0, atrasadas: prev?.atrasadas ?? 0 },
    ranking,
    motivosPerda: motivos,
    propostas,
    historico,
  };
  return c.json(painel);
});
