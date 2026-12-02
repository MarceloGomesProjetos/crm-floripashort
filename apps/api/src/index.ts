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
import { rotasCatalogo } from './rotas/catalogo';
import { rotasOrcamentos } from './rotas/orcamentos';
import { rotasWhatsapp } from './rotas/whatsapp';
import { rotasPainel } from './rotas/painel';
import { rotasIntegracoes } from './rotas/integracoes';
import { lerLogo } from './logo';
import { gerarPdfOrcamento } from './pdf';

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
app.route('/api/catalogo', rotasCatalogo);
app.route('/api/orcamentos', rotasOrcamentos);
app.route('/api/whatsapp', rotasWhatsapp);
app.route('/api/painel', rotasPainel);
app.route('/api/integracoes', rotasIntegracoes);

/** Link público da proposta (o que o cliente recebe no WhatsApp). O token é aleatório e só existe no orçamento. */
app.get('/p/:token', async (c) => {
  const token = c.req.param('token').replace(/\.pdf$/, '');
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return c.text('Proposta não encontrada.', 404);
  const o = await c.env.DB.prepare(
    "SELECT o.id, o.empresa_id, o.numero FROM orcamentos o JOIN empresas e ON e.id = o.empresa_id AND e.status = 'ativa' WHERE o.token_publico = ?",
  )
    .bind(token)
    .first<{ id: string; empresa_id: string; numero: number }>();
  if (!o) return c.text('Proposta não encontrada.', 404);
  const pdf = await gerarPdfOrcamento(c.env, o.empresa_id, o.id);
  return new Response(pdf, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="proposta-${o.numero}.pdf"`,
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
});

/** Logo enviado pela empresa (aparece no app e no PDF). */
app.get('/logo/:empresaId', async (c) => {
  const logo = await lerLogo(c.env, c.req.param('empresaId'));
  if (!logo) return c.text('Sem logo.', 404);
  return new Response(logo.bytes, { headers: { 'Content-Type': logo.tipo, 'Cache-Control': 'public, max-age=86400' } });
});

export default {
  fetch: app.fetch,
  /** Cron Triggers (wrangler.jsonc → triggers.crons): lembretes, alertas de oportunidade parada e resumo do dia. */
  async scheduled(evento: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(rodarCron(evento.cron, env, new Date(evento.scheduledTime)));
  },
} satisfies ExportedHandler<Env>;
