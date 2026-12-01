import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/env';
import { app } from '../src/index';
import { d1Falso } from './d1';
import { kvFalso } from './kv';

const ADMIN = '5548900000000';

function montarEnv(extra: Partial<Env> = {}): Env {
  return {
    DB: d1Falso(),
    CODIGOS: kvFalso(),
    AUTH_SECRET: 'segredo-teste',
    SUPERADMINS: `(48) 90000-0000`,
    WHATSAPP_TOKEN: 'tok',
    WHATSAPP_PHONE_NUMBER_ID: '111',
    CORS_ORIGINS: 'https://*-crm-web.marcelo-gomes.workers.dev',
    ...extra,
  };
}

let env: Env;
let codigos: Map<string, string>;

beforeEach(() => {
  env = montarEnv();
  codigos = new Map();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const corpo = JSON.parse(String(init.body));
      codigos.set(corpo.to, corpo.template.components[0].parameters[0].text);
      return Response.json({ messages: [{ id: 'x' }] });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

function chamar(metodo: string, rota: string, opcoes: { token?: string; empresa?: string; corpo?: unknown } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opcoes.token) headers.Authorization = `Bearer ${opcoes.token}`;
  if (opcoes.empresa) headers['X-Empresa'] = opcoes.empresa;
  return app.request(rota, { method: metodo, headers, body: opcoes.corpo === undefined ? undefined : JSON.stringify(opcoes.corpo) }, env);
}

async function entrar(telefone: string): Promise<string> {
  const r1 = await chamar('POST', '/api/auth/codigo', { corpo: { telefone } });
  expect(r1.status, await r1.clone().text()).toBe(200);
  const tel = telefone.replace(/\D/g, '').replace(/^(?!55)/, '55');
  const r2 = await chamar('POST', '/api/auth/verificar', { corpo: { telefone, codigo: codigos.get(tel) } });
  expect(r2.status).toBe(200);
  return ((await r2.json()) as { token: string }).token;
}

async function criarEmpresa(admin: string, nome: string, dono: { telefone: string; nome: string }, plano = 'essencial') {
  const r = await chamar('POST', '/api/admin/empresas', { token: admin, corpo: { nome, plano, dono } });
  expect(r.status, await r.clone().text()).toBe(201);
  return ((await r.json()) as { id: string }).id;
}

/** Cenário: duas empresas, cada uma com seu dono. */
async function cenario() {
  const admin = await entrar('48900000000');
  const a = await criarEmpresa(admin, 'Madeiras Alfa', { telefone: '48911110000', nome: 'Ana' });
  const b = await criarEmpresa(admin, 'Beta Decks', { telefone: '48922220000', nome: 'Bruno' }, 'profissional');
  const donoA = await entrar('48911110000');
  const donoB = await entrar('48922220000');
  return { admin, a, b, donoA, donoB };
}

describe('login', () => {
  it('recusa número sem cadastro e aceita superadmin', async () => {
    const r = await chamar('POST', '/api/auth/codigo', { corpo: { telefone: '48977770000' } });
    expect(r.status).toBe(403);
    const admin = await entrar('48900000000');
    const eu = await (await chamar('GET', '/api/eu', { token: admin })).json();
    expect(eu).toMatchObject({ telefone: ADMIN, superadmin: true, empresas: [] });
  });

  it('código errado conta tentativas', async () => {
    await chamar('POST', '/api/auth/codigo', { corpo: { telefone: '48900000000' } });
    const r = await chamar('POST', '/api/auth/verificar', { corpo: { telefone: '48900000000', codigo: '000000' === codigos.get(ADMIN) ? '111111' : '000000' } });
    expect(r.status).toBe(401);
  });

  it('dono entra e vê só a própria empresa', async () => {
    const { a, donoA } = await cenario();
    const eu = (await (await chamar('GET', '/api/eu', { token: donoA })).json()) as { empresas: { id: string; papel: string }[] };
    expect(eu.empresas).toEqual([expect.objectContaining({ id: a, papel: 'dono' })]);
  });

  it('token adulterado é recusado', async () => {
    const { donoA } = await cenario();
    const r = await chamar('GET', '/api/eu', { token: donoA.slice(0, -2) + 'xx' });
    expect(r.status).toBe(401);
  });
});

describe('isolamento entre empresas', () => {
  it('dono de A não lê nem altera B', async () => {
    const { b, donoA } = await cenario();
    for (const [m, rota, corpo] of [
      ['GET', '/api/empresa', undefined],
      ['PUT', '/api/empresa', { nome: 'Invadida' }],
      ['GET', '/api/empresa/membros', undefined],
      ['POST', '/api/empresa/membros', { telefone: '48933330000', nome: 'X', papel: 'vendedor' }],
      ['GET', '/api/empresa/auditoria', undefined],
    ] as const) {
      const r = await chamar(m, rota, { token: donoA, empresa: b, corpo });
      expect(r.status, `${m} ${rota}`).toBe(403);
    }
  });

  it('não altera membro de outra empresa pelo id', async () => {
    const { a, b, donoA, donoB } = await cenario();
    const membrosB = (await (await chamar('GET', '/api/empresa/membros', { token: donoB, empresa: b })).json()) as { membros: { usuarioId: string }[] };
    const idBruno = membrosB.membros[0].usuarioId;
    const r = await chamar('PATCH', `/api/empresa/membros/${idBruno}`, { token: donoA, empresa: a, corpo: { ativo: false } });
    expect(r.status).toBe(404);
  });

  it('sem cabeçalho de empresa pede para escolher', async () => {
    const { donoA } = await cenario();
    expect((await chamar('GET', '/api/empresa', { token: donoA })).status).toBe(400);
  });

  it('mesma pessoa em duas empresas, com papéis diferentes', async () => {
    const { a, b, donoA, donoB } = await cenario();
    await chamar('POST', '/api/empresa/membros', { token: donoB, empresa: b, corpo: { telefone: '48911110000', nome: 'Ana', papel: 'vendedor' } });
    const eu = (await (await chamar('GET', '/api/eu', { token: donoA })).json()) as { empresas: { id: string; papel: string }[] };
    expect(eu.empresas.map((e) => [e.id, e.papel]).sort()).toEqual([[a, 'dono'], [b, 'vendedor']].sort());
    expect((await chamar('GET', '/api/empresa/membros', { token: donoA, empresa: b })).status).toBe(403);
    expect((await chamar('GET', '/api/empresa/membros', { token: donoA, empresa: a })).status).toBe(200);
  });
});

describe('equipe e papéis', () => {
  it('limite do plano Essencial (3 usuários)', async () => {
    const { a, donoA } = await cenario();
    for (const tel of ['48911110001', '48911110002']) {
      const r = await chamar('POST', '/api/empresa/membros', { token: donoA, empresa: a, corpo: { telefone: tel, nome: 'V', papel: 'vendedor' } });
      expect(r.status).toBe(201);
    }
    const r = await chamar('POST', '/api/empresa/membros', { token: donoA, empresa: a, corpo: { telefone: '48911110003', nome: 'V', papel: 'vendedor' } });
    expect(r.status).toBe(409);
  });

  it('gestor cadastra vendedor mas não gestor nem dono', async () => {
    const { a, donoA } = await cenario();
    await chamar('POST', '/api/empresa/membros', { token: donoA, empresa: a, corpo: { telefone: '48911119999', nome: 'Gil', papel: 'gestor' } });
    const gestor = await entrar('48911119999');
    expect((await chamar('POST', '/api/empresa/membros', { token: gestor, empresa: a, corpo: { telefone: '48911110005', nome: 'V', papel: 'vendedor' } })).status).toBe(201);
    expect((await chamar('POST', '/api/empresa/membros', { token: gestor, empresa: a, corpo: { telefone: '48911110006', nome: 'G', papel: 'gestor' } })).status).toBe(403);
    expect((await chamar('PUT', '/api/empresa', { token: gestor, empresa: a, corpo: { nome: 'X' } })).status).toBe(403);
  });

  it('vendedor não vê a equipe', async () => {
    const { a, donoA } = await cenario();
    await chamar('POST', '/api/empresa/membros', { token: donoA, empresa: a, corpo: { telefone: '48911110007', nome: 'Vera', papel: 'vendedor' } });
    const vendedor = await entrar('48911110007');
    expect((await chamar('GET', '/api/empresa', { token: vendedor, empresa: a })).status).toBe(200);
    expect((await chamar('GET', '/api/empresa/membros', { token: vendedor, empresa: a })).status).toBe(403);
  });

  it('empresa nunca fica sem dono e ninguém se desativa', async () => {
    const { a, donoA } = await cenario();
    const eu = (await (await chamar('GET', '/api/eu', { token: donoA })).json()) as { id: string };
    const r = await chamar('PATCH', `/api/empresa/membros/${eu.id}`, { token: donoA, empresa: a, corpo: { ativo: false } });
    expect(r.status).toBe(400);
  });

  it('desativado perde o acesso na hora', async () => {
    const { a, donoA } = await cenario();
    const novo = (await (await chamar('POST', '/api/empresa/membros', { token: donoA, empresa: a, corpo: { telefone: '48911110008', nome: 'Duda', papel: 'vendedor' } })).json()) as { usuarioId: string };
    const duda = await entrar('48911110008');
    await chamar('PATCH', `/api/empresa/membros/${novo.usuarioId}`, { token: donoA, empresa: a, corpo: { ativo: false, codigoOmie: 123 } });
    expect((await chamar('GET', '/api/empresa', { token: duda, empresa: a })).status).toBe(401);
    expect((await chamar('POST', '/api/auth/codigo', { corpo: { telefone: '48911110008' } })).status).toBe(403);
  });
});

describe('configurações e painel FloripaShort', () => {
  it('dono altera cor e textos da proposta, e fica na auditoria', async () => {
    const { a, donoA } = await cenario();
    const r = await chamar('PUT', '/api/empresa', { token: donoA, empresa: a, corpo: { cor: '#0a7d4f', textosProposta: { validade: 'Válida por 10 dias.' } } });
    expect(r.status).toBe(200);
    const e = (await r.json()) as { cor: string; textosProposta: { validade: string; garantia: string } };
    expect(e.cor).toBe('#0a7d4f');
    expect(e.textosProposta.validade).toBe('Válida por 10 dias.');
    expect(e.textosProposta.garantia).toBe('Garantia de fábrica.');
    const aud = (await (await chamar('GET', '/api/empresa/auditoria', { token: donoA, empresa: a })).json()) as { acao: string }[];
    expect(aud.map((x) => x.acao)).toContain('empresa.atualizada');
    expect((await chamar('PUT', '/api/empresa', { token: donoA, empresa: a, corpo: { cor: 'verde' } })).status).toBe(400);
  });

  it('suspensão bloqueia a empresa, e só superadmin acessa o painel', async () => {
    const { admin, a, donoA } = await cenario();
    expect((await chamar('GET', '/api/admin/empresas', { token: donoA })).status).toBe(403);
    await chamar('PATCH', `/api/admin/empresas/${a}`, { token: admin, corpo: { status: 'suspensa' } });
    const r = await chamar('GET', '/api/empresa', { token: donoA, empresa: a });
    expect(r.status).toBe(403);
    expect(((await r.json()) as { message: string[] }).message[0]).toMatch(/suspenso/);
    const lista = (await (await chamar('GET', '/api/admin/empresas', { token: admin })).json()) as { id: string; usuariosAtivos: number; status: string }[];
    expect(lista.find((e) => e.id === a)).toMatchObject({ usuariosAtivos: 1, status: 'suspensa' });
  });

  it('nomes iguais geram endereços diferentes', async () => {
    const admin = await entrar('48900000000');
    await criarEmpresa(admin, 'Deck & Cia', { telefone: '48944440000', nome: 'D' });
    const r = await chamar('POST', '/api/admin/empresas', { token: admin, corpo: { nome: 'Deck & Cia', dono: { telefone: '48955550000', nome: 'E' } } });
    expect(((await r.json()) as { slug: string }).slug).toBe('deck-cia-2');
  });
});

describe('CORS', () => {
  const origem = async (o: string) => {
    const r = await app.request('/api/eu', { method: 'OPTIONS', headers: { Origin: o, 'Access-Control-Request-Method': 'GET' } }, env);
    return r.headers.get('Access-Control-Allow-Origin');
  };

  it('aceita o app em qualquer conta workers.dev (padrão do wrangler.jsonc) e recusa o resto', async () => {
    env = montarEnv({ CORS_ORIGINS: 'https://crm-web.*.workers.dev,https://*-crm-web.*.workers.dev,http://localhost:5173' });
    expect(await origem('https://crm-web.minha-conta.workers.dev')).toBe('https://crm-web.minha-conta.workers.dev');
    expect(await origem('https://a1b2c3d4-crm-web.minha-conta.workers.dev')).toBe('https://a1b2c3d4-crm-web.minha-conta.workers.dev');
    expect(await origem('http://localhost:5173')).toBe('http://localhost:5173');
    expect(await origem('https://crm-web.evil.com')).toBeNull();
    expect(await origem('https://crm-web.a.b.workers.dev')).toBeNull();
  });
});
