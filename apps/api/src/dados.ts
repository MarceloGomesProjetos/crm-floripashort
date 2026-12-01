// Leitura do banco. Toda função que lê dados de uma empresa recebe o empresaId: não existe consulta "solta".
import { TEXTOS_PROPOSTA_PADRAO, type Empresa, type Membro, type MinhaEmpresa, type Papel, type Plano, type StatusEmpresa } from '@crm/core';

export interface LinhaUsuario {
  id: string;
  telefone: string;
  nome: string;
}

interface LinhaEmpresa {
  id: string;
  nome: string;
  slug: string;
  plano: Plano;
  status: StatusEmpresa;
  cor: string;
  logo_url: string | null;
  textos_proposta: string;
  criado_em: string;
}

export function empresaDaLinha(l: LinhaEmpresa): Empresa {
  let textos = {};
  try {
    textos = JSON.parse(l.textos_proposta);
  } catch {
    // texto inválido no banco: usa o padrão
  }
  return {
    id: l.id,
    nome: l.nome,
    slug: l.slug,
    plano: l.plano,
    status: l.status,
    cor: l.cor,
    logoUrl: l.logo_url,
    textosProposta: { ...TEXTOS_PROPOSTA_PADRAO, ...textos },
    criadoEm: l.criado_em,
  };
}

export const usuarioPorTelefone = (db: D1Database, telefone: string) =>
  db.prepare('SELECT id, telefone, nome FROM usuarios WHERE telefone = ?').bind(telefone).first<LinhaUsuario>();

export const usuarioPorId = (db: D1Database, id: string) =>
  db.prepare('SELECT id, telefone, nome FROM usuarios WHERE id = ?').bind(id).first<LinhaUsuario>();

export async function empresaPorId(db: D1Database, id: string): Promise<Empresa | null> {
  const l = await db.prepare('SELECT * FROM empresas WHERE id = ?').bind(id).first<LinhaEmpresa>();
  return l ? empresaDaLinha(l) : null;
}

export async function empresasDoUsuario(db: D1Database, usuarioId: string): Promise<MinhaEmpresa[]> {
  const { results } = await db
    .prepare(
      `SELECT e.id, e.nome, e.status, e.cor, m.papel
         FROM membros m JOIN empresas e ON e.id = m.empresa_id
        WHERE m.usuario_id = ? AND m.ativo = 1
        ORDER BY e.nome`,
    )
    .bind(usuarioId)
    .all<MinhaEmpresa>();
  return results;
}

/** Vínculo ativo da pessoa com a empresa, com o que a API precisa para decidir o acesso. */
export const vinculo = (db: D1Database, empresaId: string, usuarioId: string) =>
  db
    .prepare(
      `SELECT m.papel, e.status, e.plano
         FROM membros m JOIN empresas e ON e.id = m.empresa_id
        WHERE m.empresa_id = ? AND m.usuario_id = ? AND m.ativo = 1`,
    )
    .bind(empresaId, usuarioId)
    .first<{ papel: Papel; status: StatusEmpresa; plano: Plano }>();

interface LinhaMembro {
  usuario_id: string;
  nome: string;
  telefone: string;
  papel: Papel;
  ativo: number;
  codigo_omie: number | null;
  criado_em: string;
}

const membroDaLinha = (l: LinhaMembro): Membro => ({
  usuarioId: l.usuario_id,
  nome: l.nome,
  telefone: l.telefone,
  papel: l.papel,
  ativo: l.ativo === 1,
  codigoOmie: l.codigo_omie,
  criadoEm: l.criado_em,
});

const SELECT_MEMBRO = `SELECT m.usuario_id, u.nome, u.telefone, m.papel, m.ativo, m.codigo_omie, m.criado_em
  FROM membros m JOIN usuarios u ON u.id = m.usuario_id`;

export async function membrosDaEmpresa(db: D1Database, empresaId: string): Promise<Membro[]> {
  const { results } = await db
    .prepare(`${SELECT_MEMBRO} WHERE m.empresa_id = ? ORDER BY m.ativo DESC, u.nome`)
    .bind(empresaId)
    .all<LinhaMembro>();
  return results.map(membroDaLinha);
}

export async function membro(db: D1Database, empresaId: string, usuarioId: string): Promise<Membro | null> {
  const l = await db
    .prepare(`${SELECT_MEMBRO} WHERE m.empresa_id = ? AND m.usuario_id = ?`)
    .bind(empresaId, usuarioId)
    .first<LinhaMembro>();
  return l ? membroDaLinha(l) : null;
}

export async function contarAtivos(db: D1Database, empresaId: string, papel?: Papel): Promise<number> {
  const sql = papel
    ? 'SELECT COUNT(*) AS n FROM membros WHERE empresa_id = ? AND ativo = 1 AND papel = ?'
    : 'SELECT COUNT(*) AS n FROM membros WHERE empresa_id = ? AND ativo = 1';
  const stmt = papel ? db.prepare(sql).bind(empresaId, papel) : db.prepare(sql).bind(empresaId);
  return (await stmt.first<number>('n')) ?? 0;
}

export async function temAcessoAlgum(db: D1Database, usuarioId: string): Promise<boolean> {
  const n = await db
    .prepare('SELECT COUNT(*) AS n FROM membros WHERE usuario_id = ? AND ativo = 1')
    .bind(usuarioId)
    .first<number>('n');
  return (n ?? 0) > 0;
}
