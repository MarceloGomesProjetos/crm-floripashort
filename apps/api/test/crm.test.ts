// Fase B: clientes, funil, tarefas, linha do tempo e Cron. Foco em provar que uma empresa nunca vê dados de outra.
import { hojeLocal, somarDias } from '@crm/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CRON_DIARIO, CRON_LEMBRETES, rodarCron } from '../src/cron';
import type { Env } from '../src/env';
import { app } from '../src/index';
import { d1Falso } from './d1';
import { kvFalso } from './kv';

const CNPJ = '11.222.333/0001-81';
const CPF = '529.982.247-25';

let env: Env;
let codigos: Map<string, string>;
let enviados: { to: string; template: string; params: string[] }[];

beforeEach(() => {
  env = {
    DB: d1Falso(),
    CODIGOS: kvFalso(),
    AUTH_SECRET: 'segredo-teste',
    SUPERADMINS: '48900000000',
    WHATSAPP_TOKEN: 'tok',
    WHATSAPP_PHONE_NUMBER_ID: '111',
  };
  codigos = new Map();
  enviados = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const corpo = JSON.parse(String(init.body));
      const params = (corpo.template.components[0].parameters as { text: string }[]).map((p) => p.text);
      if (corpo.template.name === 'codigo_acesso') codigos.set(corpo.to, params[0]);
      else enviados.push({ to: corpo.to, template: corpo.template.name, params });
      return Response.json({ messages: [{ id: 'x' }] });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

async function chamar<T = any>(metodo: string, rota: string, op: { token?: string; empresa?: string; corpo?: unknown } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (op.token) headers.Authorization = `Bearer ${op.token}`;
  if (op.empresa) headers['X-Empresa'] = op.empresa;
  const r = await app.request(rota, { method: metodo, headers, body: op.corpo === undefined ? undefined : JSON.stringify(op.corpo) }, env);
  const corpo = (await r.json().catch(() => null)) as T;
  return { status: r.status, corpo };
}

async function entrar(telefone: string): Promise<string> {
  await chamar('POST', '/api/auth/codigo', { corpo: { telefone } });
  const r = await chamar<{ token: string }>('POST', '/api/auth/verificar', { corpo: { telefone, codigo: codigos.get(`55${telefone}`) } });
  expect(r.status).toBe(200);
  return r.corpo.token;
}

/** Duas empresas: A (dono Ana + vendedora Vera) e B (dono Bruno). */
async function cenario() {
  const admin = await entrar('48900000000');
  const nova = async (nome: string, tel: string, dono: string) =>
    (await chamar<{ id: string }>('POST', '/api/admin/empresas', { token: admin, corpo: { nome, plano: 'profissional', dono: { telefone: tel, nome: dono } } })).corpo.id;
  const a = await nova('Madeiras Alfa', '48911110000', 'Ana Souza');
  const b = await nova('Beta Decks', '48922220000', 'Bruno Lima');
  const donoA = await entrar('48911110000');
  const donoB = await entrar('48922220000');
  const vera = (await chamar<{ usuarioId: string }>('POST', '/api/empresa/membros', { token: donoA, empresa: a, corpo: { telefone: '48911112222', nome: 'Vera Dias', papel: 'vendedor' } })).corpo;
  const vendA = await entrar('48911112222');
  const eu = async (t: string) => (await chamar<{ id: string }>('GET', '/api/eu', { token: t })).corpo.id;
  return { admin, a, b, donoA, donoB, vendA, veraId: vera.usuarioId, anaId: await eu(donoA), brunoId: await eu(donoB) };
}

const novoCliente = async (token: string, empresa: string, corpo: Record<string, unknown>) =>
  chamar<{ id: string; contatos: unknown[]; duplicados?: { nome: string }[] }>('POST', '/api/clientes', { token, empresa, corpo });

describe('clientes e contatos', () => {
  it('cadastra, busca por nome, telefone, CNPJ e contato', async () => {
    const { a, donoA } = await cenario();
    const r = await novoCliente(donoA, a, { nome: 'Construtora São José', documento: CNPJ, telefone: '(48) 3333-4444', cidade: 'Florianópolis', uf: 'sc' });
    expect(r.status).toBe(201);
    await chamar('POST', `/api/clientes/${r.corpo.id}/contatos`, { token: donoA, empresa: a, corpo: { nome: 'Marta Ribeiro', cargo: 'Compras', telefone: '48988887777' } });
    await novoCliente(donoA, a, { nome: 'Pedro Alves', tipo: 'pf', documento: CPF });
    const busca = async (q: string) => (await chamar<{ clientes: { nome: string }[] }>('GET', `/api/clientes?q=${encodeURIComponent(q)}`, { token: donoA, empresa: a })).corpo.clientes.map((c) => c.nome);
    expect(await busca('sao jose')).toEqual(['Construtora São José']);
    expect(await busca('3333-4444')).toEqual(['Construtora São José']);
    expect(await busca('11222333')).toEqual(['Construtora São José']);
    expect(await busca('marta')).toEqual(['Construtora São José']);
    expect(await busca('88887777')).toEqual(['Construtora São José']);
    expect(await busca('')).toHaveLength(2);
  });

  it('avisa duplicado por telefone (inclusive de contato) ou CNPJ, e deixa salvar se a pessoa confirmar', async () => {
    const { a, donoA } = await cenario();
    const c1 = await novoCliente(donoA, a, { nome: 'Deck Sul', documento: CNPJ });
    await chamar('POST', `/api/clientes/${c1.corpo.id}/contatos`, { token: donoA, empresa: a, corpo: { nome: 'Joana', telefone: '48977776666' } });
    const porDoc = await novoCliente(donoA, a, { nome: 'Deck Sul Filial', documento: '11222333000181' });
    expect(porDoc.status).toBe(409);
    expect(porDoc.corpo.duplicados?.[0].nome).toBe('Deck Sul');
    expect((await novoCliente(donoA, a, { nome: 'Outra', telefone: '(48) 97777-6666' })).status).toBe(409);
    const dup = await chamar<{ motivo: string }[]>('GET', '/api/clientes/duplicados?telefone=48977776666', { token: donoA, empresa: a });
    expect(dup.corpo).toEqual([expect.objectContaining({ nome: 'Deck Sul', motivo: 'mesmo telefone' })]);
    expect((await novoCliente(donoA, a, { nome: 'Outra', telefone: '48977776666', ignorarDuplicado: true })).status).toBe(201);
    expect((await novoCliente(donoA, a, { nome: 'X', documento: '11.222.333/0001-00' })).status).toBe(400);
  });

  it('duplicado só vale dentro da mesma empresa', async () => {
    const { a, b, donoA, donoB } = await cenario();
    await novoCliente(donoA, a, { nome: 'Deck Sul', documento: CNPJ, telefone: '48977776666' });
    expect((await novoCliente(donoB, b, { nome: 'Deck Sul', documento: CNPJ, telefone: '48977776666' })).status).toBe(201);
    const dup = await chamar<unknown[]>('GET', `/api/clientes/duplicados?documento=${CNPJ}`, { token: donoB, empresa: b });
    expect(dup.corpo).toHaveLength(1);
  });

  it('importa planilha pulando duplicados e linhas com erro', async () => {
    const { a, donoA, vendA } = await cenario();
    await novoCliente(donoA, a, { nome: 'Já Existe', telefone: '48911113333' });
    const linhas = [
      { nome: 'Cliente Um', telefone: '48 91111-4444', documento: CNPJ, contato: 'Rita' },
      { nome: 'Cliente Dois', telefone: '48911113333' },
      { nome: 'Cliente Três', documento: '11222333000181' },
      { nome: '', telefone: '48911115555' },
      { nome: 'Cliente Cinco', documento: CPF, email: 'cinco@x.com' },
    ];
    expect((await chamar('POST', '/api/clientes/importar', { token: vendA, empresa: a, corpo: { linhas } })).status).toBe(403);
    const r = await chamar<{ criados: number; duplicados: { linha: number }[]; erros: { linha: number }[] }>('POST', '/api/clientes/importar', { token: donoA, empresa: a, corpo: { linhas } });
    expect(r.corpo.criados).toBe(2);
    expect(r.corpo.duplicados.map((d) => d.linha)).toEqual([3, 4]);
    expect(r.corpo.erros.map((d) => d.linha)).toEqual([5]);
    const busca = await chamar<{ clientes: { nome: string }[] }>('GET', '/api/clientes?q=rita', { token: donoA, empresa: a });
    expect(busca.corpo.clientes.map((c) => c.nome)).toEqual(['Cliente Um']);
  });
});

describe('isolamento entre empresas (Fase B)', () => {
  it('B não lista, não lê, não altera e não usa clientes de A', async () => {
    const { a, b, donoA, donoB } = await cenario();
    const cli = (await novoCliente(donoA, a, { nome: 'Segredo de A', telefone: '48911116666' })).corpo.id;
    const oport = (await chamar<{ id: string }>('POST', '/api/funil/oportunidades', { token: donoA, empresa: a, corpo: { clienteId: cli, titulo: 'Deck 40m²' } })).corpo.id;
    const tarefa = (await chamar<{ id: string }>('POST', '/api/tarefas', { token: donoA, empresa: a, corpo: { titulo: 'Ligar', data: hojeLocal(), clienteId: cli } })).corpo.id;

    // Com o cabeçalho de A, B é barrado logo na entrada.
    for (const [m, rota] of [['GET', '/api/clientes'], ['GET', `/api/clientes/${cli}`], ['GET', '/api/funil'], ['GET', '/api/tarefas/agenda']] as const) {
      expect((await chamar(m, rota, { token: donoB, empresa: a })).status, rota).toBe(403);
    }
    // Com o próprio cabeçalho, B não enxerga nada de A, nem pelo id.
    expect((await chamar<{ total: number }>('GET', '/api/clientes?q=segredo', { token: donoB, empresa: b })).corpo.total).toBe(0);
    for (const [m, rota, corpo] of [
      ['GET', `/api/clientes/${cli}`, undefined],
      ['PATCH', `/api/clientes/${cli}`, { nome: 'Invadido' }],
      ['DELETE', `/api/clientes/${cli}`, undefined],
      ['POST', `/api/clientes/${cli}/contatos`, { nome: 'Intruso' }],
      ['POST', `/api/clientes/${cli}/notas`, { texto: 'oi' }],
      ['GET', `/api/clientes/${cli}/linha-do-tempo`, undefined],
      ['GET', `/api/clientes/${cli}/resumo`, undefined],
      ['GET', `/api/funil/oportunidades/${oport}`, undefined],
      ['PATCH', `/api/funil/oportunidades/${oport}`, { status: 'ganha' }],
      ['DELETE', `/api/funil/oportunidades/${oport}`, undefined],
      ['POST', '/api/funil/oportunidades', { clienteId: cli, titulo: 'Roubada' }],
      ['PATCH', `/api/tarefas/${tarefa}`, { concluida: true }],
      ['DELETE', `/api/tarefas/${tarefa}`, undefined],
      ['POST', '/api/tarefas', { titulo: 'X', data: hojeLocal(), clienteId: cli }],
      ['POST', '/api/tarefas', { titulo: 'X', data: hojeLocal(), oportunidadeId: oport }],
    ] as const) {
      expect((await chamar(m, rota, { token: donoB, empresa: b, corpo })).status, `${m} ${rota}`).toBe(404);
    }
    const funilB = await chamar<{ oportunidades: unknown[] }>('GET', '/api/funil', { token: donoB, empresa: b });
    expect(funilB.corpo.oportunidades).toHaveLength(0);
    const agendaB = await chamar<{ doDia: unknown[] }>('GET', '/api/tarefas/agenda?responsavel=todos', { token: donoB, empresa: b });
    expect(agendaB.corpo.doDia).toHaveLength(0);
    // Nada mudou em A.
    const cliA = await chamar<{ nome: string }>('GET', `/api/clientes/${cli}`, { token: donoA, empresa: a });
    expect(cliA.corpo.nome).toBe('Segredo de A');
  });

  it('não usa etapa nem responsável de outra empresa', async () => {
    const { a, b, donoA, donoB, brunoId } = await cenario();
    const etapaB = (await chamar<{ etapas: { id: string }[] }>('GET', '/api/funil', { token: donoB, empresa: b })).corpo.etapas[0].id;
    const cli = (await novoCliente(donoA, a, { nome: 'C' })).corpo.id;
    expect((await chamar('POST', '/api/funil/oportunidades', { token: donoA, empresa: a, corpo: { clienteId: cli, titulo: 'T', etapaId: etapaB } })).status).toBe(404);
    expect((await chamar('POST', '/api/funil/oportunidades', { token: donoA, empresa: a, corpo: { clienteId: cli, titulo: 'T', responsavelId: brunoId } })).status).toBe(400);
    expect((await chamar('POST', '/api/tarefas', { token: donoA, empresa: a, corpo: { titulo: 'T', data: hojeLocal(), responsavelId: brunoId } })).status).toBe(400);
    expect((await chamar('PUT', '/api/funil/etapas', { token: donoA, empresa: a, corpo: { etapas: [{ id: etapaB, nome: 'Roubada' }] } })).status).toBe(404);
    const etapasB = (await chamar<{ etapas: { nome: string }[] }>('GET', '/api/funil', { token: donoB, empresa: b })).corpo.etapas;
    expect(etapasB[0].nome).toBe('Primeiro contato');
  });

  it('Cron de alerta só cria tarefa e evento na empresa da oportunidade', async () => {
    const { a, b, donoA, donoB, anaId } = await cenario();
    const cli = (await novoCliente(donoA, a, { nome: 'Parado' })).corpo.id;
    const o = (await chamar<{ id: string }>('POST', '/api/funil/oportunidades', { token: donoA, empresa: a, corpo: { clienteId: cli, titulo: 'Pergolado' } })).corpo.id;
    const dezDiasAtras = new Date(Date.now() - 10 * 86_400_000).toISOString();
    (env.DB as any).sqlite.prepare('UPDATE oportunidades SET ultima_atividade_em = ? WHERE id = ?').run(dezDiasAtras, o);
    await rodarCron(CRON_DIARIO, env);
    const agendaA = await chamar<{ doDia: { titulo: string; responsavelId: string }[]; paradas: { id: string }[] }>('GET', '/api/tarefas/agenda', { token: donoA, empresa: a });
    expect(agendaA.corpo.doDia).toEqual([expect.objectContaining({ titulo: 'Retomar contato: Pergolado', responsavelId: anaId })]);
    expect(agendaA.corpo.paradas.map((p) => p.id)).toEqual([o]);
    const agendaB = await chamar<{ doDia: unknown[]; paradas: unknown[] }>('GET', '/api/tarefas/agenda?responsavel=todos', { token: donoB, empresa: b });
    expect(agendaB.corpo.doDia).toHaveLength(0);
    expect(agendaB.corpo.paradas).toHaveLength(0);
  });
});

describe('funil', () => {
  it('cria etapas padrão, move, ganha e perde com motivo; tudo na linha do tempo', async () => {
    const { a, donoA } = await cenario();
    const funil = await chamar<{ etapas: { id: string; nome: string }[] }>('GET', '/api/funil', { token: donoA, empresa: a });
    expect(funil.corpo.etapas.map((e) => e.nome)).toEqual(['Primeiro contato', 'Visita / diagnóstico', 'Proposta enviada', 'Negociação']);
    const cli = (await novoCliente(donoA, a, { nome: 'Hotel Mar' })).corpo.id;
    const criada = await chamar<{ id: string; etapaId: string; status: string }>('POST', '/api/funil/oportunidades', {
      token: donoA,
      empresa: a,
      corpo: { clienteId: cli, titulo: 'Deck da piscina', valorCentavos: 4_500_000, previsaoFechamento: somarDias(hojeLocal(), 20) },
    });
    expect(criada.corpo).toMatchObject({ etapaId: funil.corpo.etapas[0].id, status: 'aberta' });
    const id = criada.corpo.id;
    const mover = await chamar<{ etapaId: string }>('PATCH', `/api/funil/oportunidades/${id}`, { token: donoA, empresa: a, corpo: { etapaId: funil.corpo.etapas[2].id } });
    expect(mover.corpo.etapaId).toBe(funil.corpo.etapas[2].id);
    expect((await chamar('PATCH', `/api/funil/oportunidades/${id}`, { token: donoA, empresa: a, corpo: { status: 'perdida' } })).status).toBe(400);
    const perdida = await chamar<{ status: string; motivoPerda: string; fechadoEm: string }>('PATCH', `/api/funil/oportunidades/${id}`, { token: donoA, empresa: a, corpo: { status: 'perdida', motivoPerda: 'Preço' } });
    expect(perdida.corpo).toMatchObject({ status: 'perdida', motivoPerda: 'Preço' });
    expect(perdida.corpo.fechadoEm).toBeTruthy();
    const reaberta = await chamar<{ status: string; motivoPerda: null }>('PATCH', `/api/funil/oportunidades/${id}`, { token: donoA, empresa: a, corpo: { status: 'aberta' } });
    expect(reaberta.corpo).toMatchObject({ status: 'aberta', motivoPerda: null });
    await chamar('PATCH', `/api/funil/oportunidades/${id}`, { token: donoA, empresa: a, corpo: { status: 'ganha' } });
    const linha = await chamar<{ texto: string }[]>('GET', `/api/clientes/${cli}/linha-do-tempo`, { token: donoA, empresa: a });
    const textos = linha.corpo.map((e) => e.texto).reverse();
    expect(textos[0]).toBe('Cliente cadastrado');
    expect(textos[1]).toMatch(/^Oportunidade criada: Deck da piscina \(R\$\s45\.000,00\), em Primeiro contato$/);
    expect(textos[2]).toBe('Deck da piscina: Movida para Proposta enviada');
    expect(textos[3]).toBe('Deck da piscina: Perdida: Preço');
    expect(textos[4]).toBe('Deck da piscina: Reaberta');
    expect(textos[5]).toMatch(/Ganha/);
  });

  it('dono configura etapas; não remove etapa com oportunidade aberta; vendedor não configura', async () => {
    const { a, donoA, vendA } = await cenario();
    const etapas = (await chamar<{ etapas: { id: string; nome: string }[] }>('GET', '/api/funil', { token: donoA, empresa: a })).corpo.etapas;
    const cli = (await novoCliente(donoA, a, { nome: 'C' })).corpo.id;
    await chamar('POST', '/api/funil/oportunidades', { token: donoA, empresa: a, corpo: { clienteId: cli, titulo: 'T', etapaId: etapas[1].id } });
    expect((await chamar('PUT', '/api/funil/etapas', { token: vendA, empresa: a, corpo: { etapas: [{ nome: 'X' }] } })).status).toBe(403);
    const semVisita = etapas.filter((_, i) => i !== 1);
    expect((await chamar('PUT', '/api/funil/etapas', { token: donoA, empresa: a, corpo: { etapas: semVisita } })).status).toBe(409);
    const novas = [{ nome: 'Lead' }, etapas[1], { ...etapas[0], nome: 'Contato feito' }, etapas[3]];
    const r = await chamar<{ nome: string }[]>('PUT', '/api/funil/etapas', { token: donoA, empresa: a, corpo: { etapas: novas } });
    expect(r.status).toBe(200);
    expect(r.corpo.map((e) => e.nome)).toEqual(['Lead', 'Visita / diagnóstico', 'Contato feito', 'Negociação']);
    expect((await chamar('PUT', '/api/funil/alerta', { token: donoA, empresa: a, corpo: { dias: 5 } })).status).toBe(200);
    expect((await chamar<{ diasAlerta: number }>('GET', '/api/funil', { token: donoA, empresa: a })).corpo.diasAlerta).toBe(5);
  });

  it('vendedor só vê e mexe nas próprias oportunidades e não atribui a outro', async () => {
    const { a, donoA, vendA, veraId, anaId } = await cenario();
    const cli = (await novoCliente(donoA, a, { nome: 'C' })).corpo.id;
    const daAna = (await chamar<{ id: string }>('POST', '/api/funil/oportunidades', { token: donoA, empresa: a, corpo: { clienteId: cli, titulo: 'Da Ana' } })).corpo.id;
    await chamar('POST', '/api/funil/oportunidades', { token: donoA, empresa: a, corpo: { clienteId: cli, titulo: 'Da Vera', responsavelId: veraId } });
    const funilVera = await chamar<{ oportunidades: { titulo: string }[] }>('GET', '/api/funil', { token: vendA, empresa: a });
    expect(funilVera.corpo.oportunidades.map((o) => o.titulo)).toEqual(['Da Vera']);
    expect((await chamar('PATCH', `/api/funil/oportunidades/${daAna}`, { token: vendA, empresa: a, corpo: { status: 'ganha' } })).status).toBe(404);
    expect((await chamar('POST', '/api/funil/oportunidades', { token: vendA, empresa: a, corpo: { clienteId: cli, titulo: 'X', responsavelId: anaId } })).status).toBe(403);
    expect((await chamar('DELETE', `/api/clientes/${cli}`, { token: vendA, empresa: a })).status).toBe(403);
    const funilAna = await chamar<{ oportunidades: unknown[] }>('GET', '/api/funil', { token: donoA, empresa: a });
    expect(funilAna.corpo.oportunidades).toHaveLength(2);
  });
});

describe('tarefas, agenda e Cron', () => {
  it('agenda separa atrasadas, hoje e próximas; concluir registra na linha do tempo', async () => {
    const { a, donoA } = await cenario();
    const hoje = hojeLocal();
    const cli = (await novoCliente(donoA, a, { nome: 'Loja Centro' })).corpo.id;
    for (const [titulo, data] of [['Atrasada', somarDias(hoje, -2)], ['Hoje', hoje], ['Amanhã', somarDias(hoje, 1)], ['Longe', somarDias(hoje, 30)]]) {
      await chamar('POST', '/api/tarefas', { token: donoA, empresa: a, corpo: { titulo, data, clienteId: cli } });
    }
    const ag = (await chamar<any>('GET', '/api/tarefas/agenda', { token: donoA, empresa: a })).corpo;
    expect([ag.atrasadas, ag.doDia, ag.proximas].map((l: { titulo: string }[]) => l.map((t) => t.titulo))).toEqual([['Atrasada'], ['Hoje'], ['Amanhã']]);
    const id = ag.doDia[0].id;
    const r = await chamar<{ concluidaEm: string }>('PATCH', `/api/tarefas/${id}`, { token: donoA, empresa: a, corpo: { concluida: true, resultado: 'Pediu orçamento' } });
    expect(r.corpo.concluidaEm).toBeTruthy();
    const linha = await chamar<{ texto: string }[]>('GET', `/api/clientes/${cli}/linha-do-tempo`, { token: donoA, empresa: a });
    expect(linha.corpo[0].texto).toBe('Tarefa concluída: Hoje. Pediu orçamento');
    expect((await chamar('POST', '/api/tarefas', { token: donoA, empresa: a, corpo: { titulo: 'X', data: '2026-02-30' } })).status).toBe(400);
  });

  it('vendedor só vê as próprias tarefas; dono vê as de todos', async () => {
    const { a, donoA, vendA, veraId } = await cenario();
    await chamar('POST', '/api/tarefas', { token: donoA, empresa: a, corpo: { titulo: 'Da Vera', data: hojeLocal(), responsavelId: veraId } });
    await chamar('POST', '/api/tarefas', { token: donoA, empresa: a, corpo: { titulo: 'Da Ana', data: hojeLocal() } });
    const daVera = (await chamar<any>('GET', '/api/tarefas/agenda?responsavel=todos', { token: vendA, empresa: a })).corpo.doDia;
    expect(daVera.map((t: { titulo: string }) => t.titulo)).toEqual(['Da Vera']);
    const todas = (await chamar<any>('GET', '/api/tarefas/agenda?responsavel=todos', { token: donoA, empresa: a })).corpo.doDia;
    expect(todas).toHaveLength(2);
  });

  it('lembrete no WhatsApp do responsável na hora da tarefa, uma vez só', async () => {
    const { a, donoA, veraId } = await cenario();
    const agora = new Date();
    const daqui10 = new Date(agora.getTime() + 10 * 60_000 - 3 * 3_600_000).toISOString().slice(11, 16);
    const cli = (await novoCliente(donoA, a, { nome: 'Restaurante Ilha' })).corpo.id;
    await chamar('POST', '/api/tarefas', { token: donoA, empresa: a, corpo: { titulo: 'Ligar para fechar', data: hojeLocal(agora), hora: daqui10, responsavelId: veraId, clienteId: cli } });
    await rodarCron(CRON_LEMBRETES, env, agora);
    await rodarCron(CRON_LEMBRETES, env, agora);
    // Perto da meia-noite a janela pode não pegar; o caso normal é 1 envio.
    if (daqui10 > '00:30') {
      expect(enviados).toEqual([{ to: '5548911112222', template: 'lembrete_tarefa', params: ['Ligar para fechar (Restaurante Ilha)', daqui10] }]);
    }
  });

  it('resumo das 8h para quem tem tarefa ou oportunidade parada', async () => {
    const { a, donoA } = await cenario();
    await chamar('POST', '/api/tarefas', { token: donoA, empresa: a, corpo: { titulo: 'T1', data: hojeLocal() } });
    await chamar('POST', '/api/tarefas', { token: donoA, empresa: a, corpo: { titulo: 'T0', data: somarDias(hojeLocal(), -1) } });
    await rodarCron(CRON_DIARIO, env);
    expect(enviados).toEqual([{ to: '5548911110000', template: 'resumo_dia', params: ['Ana', '1', '1', '0'] }]);
  });

  it('atividade na oportunidade tira do alerta', async () => {
    const { a, donoA } = await cenario();
    const cli = (await novoCliente(donoA, a, { nome: 'C' })).corpo.id;
    const o = (await chamar<{ id: string }>('POST', '/api/funil/oportunidades', { token: donoA, empresa: a, corpo: { clienteId: cli, titulo: 'Deck' } })).corpo.id;
    (env.DB as any).sqlite.prepare('UPDATE oportunidades SET ultima_atividade_em = ? WHERE id = ?').run(new Date(Date.now() - 9 * 86_400_000).toISOString(), o);
    await rodarCron(CRON_DIARIO, env);
    await rodarCron(CRON_DIARIO, env); // não duplica a tarefa de alerta
    let ag = (await chamar<any>('GET', '/api/tarefas/agenda', { token: donoA, empresa: a })).corpo;
    expect(ag.paradas).toHaveLength(1);
    expect(ag.doDia).toHaveLength(1);
    await chamar('POST', `/api/clientes/${cli}/notas`, { token: donoA, empresa: a, corpo: { texto: 'Liguei, vai decidir semana que vem', oportunidadeId: o } });
    ag = (await chamar<any>('GET', '/api/tarefas/agenda', { token: donoA, empresa: a })).corpo;
    expect(ag.paradas).toHaveLength(0);
  });
});
