/** Monta o registro de auditoria (para rodar sozinho ou dentro de um batch). */
export function registro(
  db: D1Database,
  r: { empresaId: string | null; usuarioId: string | null; acao: string; detalhes?: Record<string, unknown> },
) {
  return db
    .prepare('INSERT INTO auditoria (empresa_id, usuario_id, acao, detalhes) VALUES (?, ?, ?, ?)')
    .bind(r.empresaId, r.usuarioId, r.acao, JSON.stringify(r.detalhes ?? {}));
}
