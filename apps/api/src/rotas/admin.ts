// Painel FloripaShort: criar empresas, mudar plano, suspender. Só para SUPERADMINS.
import { ehPlano, gerarSlug, normalizarTelefone, telefoneValido, type EmpresaAdmin, type StatusEmpresa } from '@crm/core';
import { Hono } from 'hono';
import { registro } from '../auditoria';
import { corpoJson, exigeSuperadmin, textoObrigatorio, type AppTipos } from '../contexto';
import { empresaDaLinha, empresaPorId, usuarioPorTelefone } from '../dados';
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
