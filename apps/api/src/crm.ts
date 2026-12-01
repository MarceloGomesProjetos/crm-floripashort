// Peças usadas pelas rotas do núcleo do CRM. Toda função recebe o empresaId: nada atravessa empresas.
import {
  ETAPAS_PADRAO,
  type Cliente,
  type Contato,
  type EtapaFunil,
  type Oportunidade,
  type Papel,
  type Tarefa,
} from '@crm/core';
import type { Ctx } from './contexto';
import { HttpErro } from './env';

export const agoraIso = () => new Date().toISOString();

/** Dono e gestor veem tudo; vendedor vê só as oportunidades e tarefas dele. */
export const veTudo = (papel: Papel) => papel !== 'vendedor';

/** Texto sem acento e minúsculo, usado na coluna de busca. */
export const paraBusca = (...partes: string[]) =>
  partes
    .join(' ')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Registro na linha do tempo do cliente (para rodar sozinho ou num batch). */
export function evento(
  db: D1Database,
  e: { empresaId: string; clienteId: string; oportunidadeId?: string | null; usuarioId: string | null; tipo: string; texto: string },
) {
  return db
    .prepare('INSERT INTO eventos (empresa_id, cliente_id, oportunidade_id, usuario_id, tipo, texto) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(e.empresaId, e.clienteId, e.oportunidadeId ?? null, e.usuarioId, e.tipo, e.texto);
}

export function textoOpcional(v: unknown, campo: string, max = 200): string {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw new HttpErro(400, `${campo} inválido.`);
  if (v.trim().length > max) throw new HttpErro(400, `${campo} pode ter até ${max} caracteres.`);
  return v.trim();
}

// --- Clientes ---------------------------------------------------------------

export interface LinhaCliente {
  id: string;
  tipo: 'pj' | 'pf';
  nome: string;
  documento: string;
  telefone: string;
  email: string;
  cidade: string;
  uf: string;
  observacoes: string;
  responsavel_id: string | null;
  responsavel_nome: string | null;
  criado_em: string;
}

export const SELECT_CLIENTE = `SELECT c.id, c.tipo, c.nome, c.documento, c.telefone, c.email, c.cidade, c.uf, c.observacoes,
  c.responsavel_id, u.nome AS responsavel_nome, c.criado_em
  FROM clientes c LEFT JOIN usuarios u ON u.id = c.responsavel_id`;

export const clienteDaLinha = (l: LinhaCliente): Cliente => ({
  id: l.id,
  tipo: l.tipo,
  nome: l.nome,
  documento: l.documento,
  telefone: l.telefone,
  email: l.email,
  cidade: l.cidade,
  uf: l.uf,
  observacoes: l.observacoes,
  responsavelId: l.responsavel_id,
  responsavelNome: l.responsavel_nome,
  criadoEm: l.criado_em,
});

export async function clientePorId(db: D1Database, empresaId: string, id: string): Promise<Cliente | null> {
  const l = await db.prepare(`${SELECT_CLIENTE} WHERE c.empresa_id = ? AND c.id = ?`).bind(empresaId, id).first<LinhaCliente>();
  return l ? clienteDaLinha(l) : null;
}

export async function exigeCliente(db: D1Database, empresaId: string, id: unknown): Promise<Cliente> {
  const c = typeof id === 'string' ? await clientePorId(db, empresaId, id) : null;
  if (!c) throw new HttpErro(404, 'Cliente não encontrado.');
  return c;
}

export async function contatosDoCliente(db: D1Database, empresaId: string, clienteId: string): Promise<Contato[]> {
  const { results } = await db
    .prepare(
      `SELECT id, cliente_id AS clienteId, nome, cargo, telefone, email FROM contatos
        WHERE empresa_id = ? AND cliente_id = ? ORDER BY nome`,
    )
    .bind(empresaId, clienteId)
    .all<Contato>();
  return results;
}

/** Atualiza a coluna de busca do cliente com nome, documento, e-mail e contatos. */
export async function reindexarCliente(db: D1Database, empresaId: string, clienteId: string) {
  const c = await clientePorId(db, empresaId, clienteId);
  if (!c) return;
  const contatos = await contatosDoCliente(db, empresaId, clienteId);
  const busca = paraBusca(c.nome, c.documento, c.telefone, c.email, c.cidade, ...contatos.flatMap((k) => [k.nome, k.telefone, k.email]));
  await db.prepare('UPDATE clientes SET busca = ? WHERE empresa_id = ? AND id = ?').bind(busca, empresaId, clienteId).run();
}

/** Clientes da empresa com o mesmo telefone (também em contatos) ou o mesmo CPF/CNPJ. */
export async function duplicados(
  db: D1Database,
  empresaId: string,
  { telefone, documento, ignorarId }: { telefone?: string; documento?: string; ignorarId?: string },
): Promise<{ id: string; nome: string; motivo: string }[]> {
  const achados = new Map<string, { id: string; nome: string; motivo: string }>();
  if (documento) {
    const { results } = await db
      .prepare('SELECT id, nome FROM clientes WHERE empresa_id = ? AND documento = ?')
      .bind(empresaId, documento)
      .all<{ id: string; nome: string }>();
    for (const r of results) achados.set(r.id, { ...r, motivo: documento.length === 14 ? 'mesmo CNPJ' : 'mesmo CPF' });
  }
  if (telefone) {
    const { results } = await db
      .prepare(
        `SELECT id, nome FROM clientes WHERE empresa_id = ? AND telefone = ?
         UNION
         SELECT c.id, c.nome FROM contatos k JOIN clientes c ON c.id = k.cliente_id AND c.empresa_id = k.empresa_id
          WHERE k.empresa_id = ? AND k.telefone = ?`,
      )
      .bind(empresaId, telefone, empresaId, telefone)
      .all<{ id: string; nome: string }>();
    for (const r of results) if (!achados.has(r.id)) achados.set(r.id, { ...r, motivo: 'mesmo telefone' });
  }
  if (ignorarId) achados.delete(ignorarId);
  return [...achados.values()];
}

// --- Equipe -----------------------------------------------------------------

/** Garante que o usuário é membro ativo da empresa (para ser responsável). */
export async function exigeMembroAtivo(db: D1Database, empresaId: string, usuarioId: unknown): Promise<string> {
  if (typeof usuarioId !== 'string') throw new HttpErro(400, 'Responsável inválido.');
  const ok = await db
    .prepare('SELECT 1 AS x FROM membros WHERE empresa_id = ? AND usuario_id = ? AND ativo = 1')
    .bind(empresaId, usuarioId)
    .first('x');
  if (!ok) throw new HttpErro(400, 'O responsável precisa ser alguém ativo da equipe.');
  return usuarioId;
}

/** Responsável pedido no corpo: vendedor só pode atribuir a si mesmo. */
export async function responsavelPedido(c: Ctx, valor: unknown, atual?: string): Promise<string> {
  const { empresaId, papel } = c.get('ctx');
  const eu = c.get('usuario').id;
  if (valor === undefined || valor === null || valor === '') return atual ?? eu;
  if (!veTudo(papel) && valor !== eu && valor !== atual) throw new HttpErro(403, 'Vendedor só pode atribuir a si mesmo.');
  return exigeMembroAtivo(c.env.DB, empresaId, valor);
}

// --- Funil ------------------------------------------------------------------

/** Etapas abertas da empresa, criando as padrão na primeira vez. */
export async function etapasDaEmpresa(db: D1Database, empresaId: string): Promise<EtapaFunil[]> {
  const ler = () =>
    db
      .prepare('SELECT id, nome, ordem FROM etapas_funil WHERE empresa_id = ? AND ativa = 1 ORDER BY ordem')
      .bind(empresaId)
      .all<EtapaFunil>();
  let { results } = await ler();
  if (results.length === 0) {
    const algumaVez = await db.prepare('SELECT 1 AS x FROM etapas_funil WHERE empresa_id = ? LIMIT 1').bind(empresaId).first('x');
    if (!algumaVez) {
      await db.batch(
        ETAPAS_PADRAO.map((nome, i) =>
          db.prepare('INSERT INTO etapas_funil (id, empresa_id, nome, ordem) VALUES (?, ?, ?, ?)').bind(crypto.randomUUID(), empresaId, nome, i),
        ),
      );
      ({ results } = await ler());
    }
  }
  return results;
}

export interface LinhaOportunidade {
  id: string;
  cliente_id: string;
  cliente_nome: string;
  titulo: string;
  valor_centavos: number;
  etapa_id: string;
  status: Oportunidade['status'];
  previsao_fechamento: string | null;
  motivo_perda: string | null;
  responsavel_id: string;
  responsavel_nome: string;
  ultima_atividade_em: string;
  fechado_em: string | null;
  criado_em: string;
}

export const SELECT_OPORTUNIDADE = `SELECT o.id, o.cliente_id, c.nome AS cliente_nome, o.titulo, o.valor_centavos, o.etapa_id, o.status,
  o.previsao_fechamento, o.motivo_perda, o.responsavel_id, u.nome AS responsavel_nome, o.ultima_atividade_em, o.fechado_em, o.criado_em
  FROM oportunidades o
  JOIN clientes c ON c.id = o.cliente_id AND c.empresa_id = o.empresa_id
  JOIN usuarios u ON u.id = o.responsavel_id`;

export const oportunidadeDaLinha = (l: LinhaOportunidade): Oportunidade => ({
  id: l.id,
  clienteId: l.cliente_id,
  clienteNome: l.cliente_nome,
  titulo: l.titulo,
  valorCentavos: l.valor_centavos,
  etapaId: l.etapa_id,
  status: l.status,
  previsaoFechamento: l.previsao_fechamento,
  motivoPerda: l.motivo_perda,
  responsavelId: l.responsavel_id,
  responsavelNome: l.responsavel_nome,
  ultimaAtividadeEm: l.ultima_atividade_em,
  fechadoEm: l.fechado_em,
  criadoEm: l.criado_em,
});

/** Oportunidade da empresa que a pessoa pode ver (vendedor: só as dele). */
export async function exigeOportunidade(c: Ctx, id: unknown): Promise<Oportunidade> {
  const { empresaId, papel } = c.get('ctx');
  if (typeof id !== 'string') throw new HttpErro(404, 'Oportunidade não encontrada.');
  const l = await c.env.DB.prepare(`${SELECT_OPORTUNIDADE} WHERE o.empresa_id = ? AND o.id = ?`).bind(empresaId, id).first<LinhaOportunidade>();
  if (!l || (!veTudo(papel) && l.responsavel_id !== c.get('usuario').id)) throw new HttpErro(404, 'Oportunidade não encontrada.');
  return oportunidadeDaLinha(l);
}

/** Marca atividade na oportunidade: zera o relógio de "parada" e o alerta. */
export const tocarOportunidade = (db: D1Database, empresaId: string, id: string) =>
  db.prepare('UPDATE oportunidades SET ultima_atividade_em = ?, alerta_em = NULL WHERE empresa_id = ? AND id = ?').bind(agoraIso(), empresaId, id);

// --- Tarefas ----------------------------------------------------------------

export interface LinhaTarefa {
  id: string;
  titulo: string;
  descricao: string;
  data: string;
  hora: string | null;
  responsavel_id: string;
  responsavel_nome: string;
  cliente_id: string | null;
  cliente_nome: string | null;
  oportunidade_id: string | null;
  oportunidade_titulo: string | null;
  concluida_em: string | null;
  criado_em: string;
}

export const SELECT_TAREFA = `SELECT t.id, t.titulo, t.descricao, t.data, t.hora, t.responsavel_id, u.nome AS responsavel_nome,
  t.cliente_id, c.nome AS cliente_nome, t.oportunidade_id, o.titulo AS oportunidade_titulo, t.concluida_em, t.criado_em
  FROM tarefas t
  JOIN usuarios u ON u.id = t.responsavel_id
  LEFT JOIN clientes c ON c.id = t.cliente_id AND c.empresa_id = t.empresa_id
  LEFT JOIN oportunidades o ON o.id = t.oportunidade_id AND o.empresa_id = t.empresa_id`;

export const tarefaDaLinha = (l: LinhaTarefa): Tarefa => ({
  id: l.id,
  titulo: l.titulo,
  descricao: l.descricao,
  data: l.data,
  hora: l.hora,
  responsavelId: l.responsavel_id,
  responsavelNome: l.responsavel_nome,
  clienteId: l.cliente_id,
  clienteNome: l.cliente_nome,
  oportunidadeId: l.oportunidade_id,
  oportunidadeTitulo: l.oportunidade_titulo,
  concluidaEm: l.concluida_em,
  criadoEm: l.criado_em,
});
