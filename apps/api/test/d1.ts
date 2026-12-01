// D1 de mentira sobre o SQLite do Node (node:sqlite), com as migrações reais aplicadas.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const PASTA_MIGRACOES = join(import.meta.dirname, '..', 'migrations');

class Stmt {
  constructor(
    private db: DatabaseSync,
    readonly sql: string,
    private params: unknown[] = [],
  ) {}
  bind(...params: unknown[]) {
    return new Stmt(this.db, this.sql, params);
  }
  private args() {
    return this.params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? Number(p) : p)) as never[];
  }
  async first<T>(coluna?: string): Promise<T | null> {
    const r = this.db.prepare(this.sql).get(...this.args()) as Record<string, unknown> | undefined;
    if (!r) return null;
    return (coluna ? r[coluna] : { ...r }) as T;
  }
  async all<T>() {
    const rows = this.db.prepare(this.sql).all(...this.args()) as Record<string, unknown>[];
    return { results: rows.map((r) => ({ ...r })) as T[], success: true };
  }
  async run() {
    const info = this.db.prepare(this.sql).run(...this.args());
    return { success: true, meta: { changes: info.changes, last_row_id: Number(info.lastInsertRowid) } };
  }
  executarSincrono() {
    return this.db.prepare(this.sql).run(...this.args());
  }
}

export function d1Falso() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  for (const arq of readdirSync(PASTA_MIGRACOES).filter((a) => a.endsWith('.sql')).sort()) {
    db.exec(readFileSync(join(PASTA_MIGRACOES, arq), 'utf8'));
  }
  return {
    sqlite: db,
    prepare: (sql: string) => new Stmt(db, sql),
    async batch(stmts: Stmt[]) {
      db.exec('BEGIN');
      try {
        const r = stmts.map((s) => s.executarSincrono());
        db.exec('COMMIT');
        return r.map(() => ({ success: true }));
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  } as unknown as D1Database & { sqlite: DatabaseSync };
}
