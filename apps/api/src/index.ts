import { telefoneValido } from '@crm/core';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { solicitarCodigo, verificarCodigo } from './auth';
import { corpoJson, exigeLogin, type AppTipos } from './contexto';
import { origemPermitida, origensPermitidas } from './cors';
import { empresasDoUsuario } from './dados';
import { HttpErro, type Env } from './env';
import { rodarCron } from './cron';
import { rotasAdmin } from './rotas/admin';
import { rotasClientes } from './rotas/clientes';
import { rotasEmpresa } from './rotas/empresa';
import { rotasFunil } from './rotas/funil';
import { rotasTarefas } from './rotas/tarefas';

export const app = new Hono<AppTipos>();

app.use('/api/*', async (c, next) => {
  const regras = origensPermitidas(c.env.CORS_ORIGINS);
  return cors({
    origin: (origin) => (origemPermitida(origin, regras) ? origin : null),
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-Empresa'],
    maxAge: 600,
  })(c, next);
});

app.onError((err, c) => {
  if (err instanceof HttpErro) return c.json({ statusCode: err.status, message: err.detalhes }, err.status);
  console.error(err);
  return c.json({ statusCode: 500, message: ['Erro interno.'] }, 500);
});

app.notFound((c) => c.json({ statusCode: 404, message: ['Rota não encontrada.'] }, 404));

app.get('/', (c) => c.text('CRM API ok'));

app.post('/api/auth/codigo', async (c) => {
  const { telefone } = await corpoJson(c);
  if (!telefoneValido(telefone)) throw new HttpErro(400, 'Informe o celular com DDD.');
  return c.json(await solicitarCodigo(c.env, telefone));
});

app.post('/api/auth/verificar', async (c) => {
  const { telefone, codigo } = await corpoJson(c);
  if (!telefoneValido(telefone)) throw new HttpErro(400, 'Informe o celular com DDD.');
  if (typeof codigo !== 'string' || !/^\d{6}$/.test(codigo)) throw new HttpErro(400, 'O código tem 6 dígitos.');
  return c.json(await verificarCodigo(c.env, telefone, codigo));
});

/** Quem sou eu e de quais empresas participo. */
app.get('/api/eu', exigeLogin, async (c) => {
  const u = c.get('usuario');
  return c.json({ id: u.id, nome: u.nome, telefone: u.telefone, superadmin: u.superadmin, empresas: await empresasDoUsuario(c.env.DB, u.id) });
});

app.route('/api/empresa', rotasEmpresa);
app.route('/api/admin', rotasAdmin);
app.route('/api/clientes', rotasClientes);
app.route('/api/funil', rotasFunil);
app.route('/api/tarefas', rotasTarefas);

export default {
  fetch: app.fetch,
  /** Cron Triggers (wrangler.jsonc → triggers.crons): lembretes, alertas de oportunidade parada e resumo do dia. */
  async scheduled(evento: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(rodarCron(evento.cron, env, new Date(evento.scheduledTime)));
  },
} satisfies ExportedHandler<Env>;
