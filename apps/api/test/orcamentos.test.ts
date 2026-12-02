// Fase C: catálogo, orçamentos, aprovação de desconto, PDF, envio pelo WhatsApp e webhook.
// Foco: uma empresa nunca vê dados de outra, e desconto acima do limite nunca sai sem aprovação.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cifrar, hmacHex } from '../src/cripto';
import type { Env } from '../src/env';
import { app } from '../src/index';
import { d1Falso } from './d1';
import { kvFalso } from './kv';

let env: Env;
let codigos: Map<string, string>;
/** Tudo o que saiu para a Meta (menos os códigos de login). */
let saidas: { url: string; to: string; tipo: string; template?: string; params: string[]; botoes: string[]; texto?: string; auth: string }[];
let falharEnvio = false;

beforeEach(() => {
  env = {
    DB: d1Falso(),
    CODIGOS: kvFalso(),
    AUTH_SECRET: 'segredo-teste',
    SUPERADMINS: '48900000000',
    WHATSAPP_TOKEN: 'tok-floripa',
    WHATSAPP_PHONE_NUMBER_ID: '111',
    WHATSAPP_APP_SECRET: 'segredo-app',
    WHATSAPP_VERIFY_TOKEN: 'verifica',
  };
  codigos = new Map();
  saidas = [];
  falharEnvio = false;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const corpo = JSON.parse(String(init.body));
      const auth = String((init.headers as Record<string, string>).Authorization);
      if (corpo.type === 'template') {
        const comps = corpo.template.components as { type: string; parameters: { text?: string; payload?: string }[] }[];
        const params = (comps.find((x) => x.type === 'body')?.parameters ?? []).map((p) => p.text!);
        if (corpo.template.name === 'codigo_acesso') {
          codigos.set(corpo.to, params[0]);
          return Response.json({ messages: [{ id: 'x' }] });
        }
        const botoes = comps.filter((x) => x.type === 'button').map((x) => x.parameters[0].payload!);
        saidas.push({ url, to: corpo.to, tipo: 'template', template: corpo.template.name, params, botoes, auth });
      } else {
        saidas.push({ url, to: corpo.to, tipo: corpo.type, params: [], botoes: [], texto: corpo.text?.body, auth });
      }
      if (falharEnvio) return Response.json({ error: { message: 'Template não existe' } }, { status: 400 });
      return Response.json({ messages: [{ id: `wamid.${saidas.length}` }] });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

async function chamar<T = any>(metodo: string, rota: string, op: { token?: string; empresa?: string; corpo?: unknown } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (op.token) headers.Authorization = `Bearer ${op.token}`;
  if (op.empresa) headers['X-Empresa'] = op.empresa;
  const r = await app.request(rota, { method: metodo, headers, body: op.corpo === undefined ? undefined : JSON.stringify(op.corpo) }, env);
  const tipo = r.headers.get('Content-Type') ?? '';
  const corpo = (tipo.includes('json') ? await r.json() : null) as T;
  return { status: r.status, corpo, resposta: r };
}

async function entrar(telefone: string): Promise<string> {
  await chamar('POST', '/api/auth/codigo', { corpo: { telefone } });
  const r = await chamar<{ token: string }>('POST', '/api/auth/verificar', { corpo: { telefone, codigo: codigos.get(`55${telefone}`) } });
  expect(r.status).toBe(200);
  return r.corpo.token;
}

/** A (Profissional): dono Ana, gestor Gil e vendedora Vera. B (Profissional): dono Bruno. E (Essencial): dona Eva. */
async function cenario() {
  const admin = await entrar('48900000000');
  const nova = async (nome: string, tel: string, dono: string, plano = 'profissional') =>
    (await chamar<{ id: string }>('POST', '/api/admin/empresas', { token: admin, corpo: { nome, plano, dono: { telefone: tel, nome: dono } } })).corpo.id;
  const a = await nova('Madeiras Alfa', '48911110000', 'Ana Souza');
  const b = await nova('Beta Decks', '48922220000', 'Bruno Lima');
  const e = await nova('Essencial Ltda', '48933330000', 'Eva Reis', 'essencial');
  const donoA = await entrar('48911110000');
  const donoB = await entrar('48922220000');
  const donaE = await entrar('48933330000');
  await chamar('POST', '/api/empresa/membros', { token: donoA, empresa: a, corpo: { telefone: '48911112222', nome: 'Vera Dias', papel: 'vendedor' } });
  await chamar('POST', '/api/empresa/membros', { token: donoA, empresa: a, corpo: { telefone: '48911113333', nome: 'Gil Rocha', papel: 'gestor' } });
  const vendA = await entrar('48911112222');
  const gestorA = await entrar('48911113333');
  const cliente = (await chamar<{ id: string }>('POST', '/api/clientes', { token: donoA, empresa: a, corpo: { nome: 'Construtora São José', telefone: '(48) 99888-7777' } })).corpo.id;
  const deck = (await chamar<{ id: string }>('POST', '/api/catalogo', { token: donoA, empresa: a, corpo: { codigo: 'D01', nome: 'Deck de cumaru', unidade: 'm²', precoCentavos: 20000 } })).corpo.id;
  return { admin, a, b, e, donoA, donoB, donaE, vendA, gestorA, cliente, deck };
}

const item = (produtoId: string | null, quantidade: number, preco: number, descricao = 'Deck de cumaru') => ({ produtoId, descricao, unidade: 'm²', quantidade, precoUnitarioCentavos: preco });

async function webhook(corpo: unknown, assinar = true) {
  const texto = JSON.stringify(corpo);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (assinar) headers['X-Hub-Signature-256'] = `sha256=${await hmacHex('segredo-app', new TextEncoder().encode(texto).buffer as ArrayBuffer)}`;
  return app.request('/api/whatsapp/webhook', { method: 'POST', headers, body: texto }, env);
}

const msgMeta = (phoneId: string, m: Record<string, unknown>) => ({ entry: [{ changes: [{ value: { metadata: { phone_number_id: phoneId }, messages: [m] } }] }] });

describe('catálogo', () => {
  it('cadastra, busca, importa planilha com atualização por código e isola empresas', async () => {
    const { a, b, donoA, donoB, vendA, e, donaE } = await cenario();
    const imp = await chamar('POST', '/api/catalogo/importar', {
      token: donoA,
      empresa: a,
      corpo: { linhas: [{ codigo: 'D01', nome: 'Deck de cumaru 21mm', precoCentavos: '210,00', unidade: 'm²' }, { codigo: 'C02', nome: 'Clipe inox', precoCentavos: '1,50' }, { nome: '' }] },
    });
    expect(imp.corpo).toMatchObject({ criados: 1, atualizados: 1 });
    expect(imp.corpo.erros[0].linha).toBe(4);
    const lista = await chamar('GET', '/api/catalogo?q=cumaru', { token: vendA, empresa: a });
    expect(lista.corpo.produtos).toHaveLength(1);
    expect(lista.corpo.produtos[0]).toMatchObject({ nome: 'Deck de cumaru 21mm', precoCentavos: 21000 });
    // Vendedor vê, mas não mexe no catálogo.
    expect((await chamar('POST', '/api/catalogo', { token: vendA, empresa: a, corpo: { nome: 'X', precoCentavos: 1 } })).status).toBe(403);
    // Código repetido
    expect((await chamar('POST', '/api/catalogo', { token: donoA, empresa: a, corpo: { codigo: 'C02', nome: 'Outro', precoCentavos: 1 } })).status).toBe(409);
    // Empresa B não vê nem altera o catálogo de A.
    expect((await chamar('GET', '/api/catalogo', { token: donoB, empresa: b })).corpo.produtos).toHaveLength(0);
    const id = lista.corpo.produtos[0].id;
    expect((await chamar('PATCH', `/api/catalogo/${id}`, { token: donoB, empresa: b, corpo: { precoCentavos: 1 } })).status).toBe(404);
    expect((await chamar('GET', '/api/catalogo', { token: donoB, empresa: a })).status).toBe(403);
    // Plano Essencial não tem orçamentos.
    expect((await chamar('GET', '/api/catalogo', { token: donaE, empresa: e })).status).toBe(403);
    // Inativo some da lista padrão
    await chamar('PATCH', `/api/catalogo/${id}`, { token: donoA, empresa: a, corpo: { ativo: false } });
    expect((await chamar('GET', '/api/catalogo?q=cumaru', { token: vendA, empresa: a })).corpo.produtos).toHaveLength(0);
    expect((await chamar('GET', '/api/catalogo?q=cumaru&todos=1', { token: donoA, empresa: a })).corpo.produtos).toHaveLength(1);
  });
});

describe('orçamentos', () => {
  it('numera por empresa, calcula totais e usa o preço de tabela do catálogo', async () => {
    const { a, b, donoA, donoB, cliente, deck } = await cenario();
    const r = await chamar('POST', '/api/orcamentos', { token: donoA, empresa: a, corpo: { clienteId: cliente, itens: [item(deck, 12.5, 20000), item(null, 1, 35000, 'Instalação')], descontoBp: 0 } });
    expect(r.status).toBe(201);
    expect(r.corpo).toMatchObject({ numero: 1, subtotalCentavos: 285000, totalCentavos: 285000, status: 'rascunho', descontoEfetivoBp: 0 });
    expect(r.corpo.itens[0]).toMatchObject({ codigo: 'D01', precoTabelaCentavos: 20000, totalCentavos: 250000 });
    expect(r.corpo.linkPdf).toMatch(/\/p\/[A-Za-z0-9_-]{43}$/);
    const r2 = await chamar('POST', '/api/orcamentos', { token: donoA, empresa: a, corpo: { clienteId: cliente, itens: [item(null, 1, 100)] } });
    expect(r2.corpo.numero).toBe(2);
    // B começa do 1 e não enxerga os de A.
    const cliB = (await chamar('POST', '/api/clientes', { token: donoB, empresa: b, corpo: { nome: 'Cliente B' } })).corpo.id;
    expect((await chamar('POST', '/api/orcamentos', { token: donoB, empresa: b, corpo: { clienteId: cliB, itens: [item(null, 1, 100)] } })).corpo.numero).toBe(1);
    expect((await chamar('GET', '/api/orcamentos', { token: donoB, empresa: b })).corpo.orcamentos).toHaveLength(1);
    expect((await chamar('GET', `/api/orcamentos/${r.corpo.id}`, { token: donoB, empresa: b })).status).toBe(404);
    expect((await chamar('PUT', `/api/orcamentos/${r.corpo.id}`, { token: donoB, empresa: b, corpo: { itens: [item(null, 1, 1)] } })).status).toBe(404);
    expect((await chamar('GET', `/api/orcamentos/${r.corpo.id}/pdf`, { token: donoB, empresa: b })).status).toBe(404);
    // B não usa cliente nem produto de A.
    expect((await chamar('POST', '/api/orcamentos', { token: donoB, empresa: b, corpo: { clienteId: cliente, itens: [item(null, 1, 1)] } })).status).toBe(404);
    expect((await chamar('POST', '/api/orcamentos', { token: donoB, empresa: b, corpo: { clienteId: cliB, itens: [item(deck, 1, 1)] } })).status).toBe(404);
  });

  it('vendedor vê só os próprios orçamentos', async () => {
    const { a, donoA, vendA, cliente } = await cenario();
    await chamar('POST', '/api/orcamentos', { token: donoA, empresa: a, corpo: { clienteId: cliente, itens: [item(null, 1, 100)] } });
    const meu = await chamar('POST', '/api/orcamentos', { token: vendA, empresa: a, corpo: { clienteId: cliente, itens: [item(null, 1, 100)] } });
    expect((await chamar('GET', '/api/orcamentos', { token: vendA, empresa: a })).corpo.orcamentos.map((o: any) => o.id)).toEqual([meu.corpo.id]);
    expect((await chamar('GET', '/api/orcamentos', { token: donoA, empresa: a })).corpo.orcamentos).toHaveLength(2);
  });

  it('desconto acima do limite vai para o dono no WhatsApp; botão Aprovar libera o envio', async () => {
    const { a, donoA, vendA, cliente, deck } = await cenario();
    // Vendedor tem 5% livre. Baixar o preço também conta como desconto: 10 m² a R$ 190 = 5% (dentro).
    const ok = await chamar('POST', '/api/orcamentos', { token: vendA, empresa: a, corpo: { clienteId: cliente, itens: [item(deck, 10, 19000)] } });
    expect(ok.corpo).toMatchObject({ status: 'rascunho', descontoEfetivoBp: 500 });
    expect(saidas).toHaveLength(0);
    // Agora 8% de desconto geral: passa do limite.
    const r = await chamar('PUT', `/api/orcamentos/${ok.corpo.id}`, { token: vendA, empresa: a, corpo: { itens: [item(deck, 10, 20000)], descontoBp: 800 } });
    expect(r.corpo).toMatchObject({ status: 'aguardando', totalCentavos: 184000, descontoEfetivoBp: 800 });
    expect(r.corpo.aprovacao).toMatchObject({ status: 'pendente', descontoBp: 800, solicitanteNome: 'Vera Dias' });
    const aviso = saidas.find((s) => s.template === 'aprovacao_desconto')!;
    expect(aviso.to).toBe('5548911110000'); // só o dono
    expect(aviso.params).toEqual(['Vera Dias', '8%', '1', 'Construtora São José', expect.stringContaining('1.840,00')]);
    expect(aviso.botoes).toEqual([`desconto:${r.corpo.aprovacao.id}:aprovar`, `desconto:${r.corpo.aprovacao.id}:recusar`]);
    expect(saidas.filter((s) => s.template === 'aprovacao_desconto')).toHaveLength(1);
    // Não dá para enviar enquanto espera.
    expect((await chamar('POST', `/api/orcamentos/${ok.corpo.id}/enviar`, { token: vendA, empresa: a, corpo: { telefone: '48998887777' } })).status).toBe(409);
    // Alguém de fora apertando o botão não decide nada.
    expect((await webhook(msgMeta('111', { from: '5548922220000', id: 'w1', type: 'button', button: { payload: aviso.botoes[0], text: 'Aprovar' } }))).status).toBe(200);
    expect((await chamar('GET', `/api/orcamentos/${ok.corpo.id}`, { token: vendA, empresa: a })).corpo.status).toBe('aguardando');
    // Assinatura errada é recusada.
    expect((await webhook(msgMeta('111', { from: '5548911110000', id: 'w2', type: 'button', button: { payload: aviso.botoes[0] } }), false)).status).toBe(401);
    // O dono aperta Aprovar.
    saidas = [];
    expect((await webhook(msgMeta('111', { from: '5548911110000', id: 'w3', type: 'button', button: { payload: aviso.botoes[0], text: 'Aprovar' } }))).status).toBe(200);
    const depois = await chamar('GET', `/api/orcamentos/${ok.corpo.id}`, { token: vendA, empresa: a });
    expect(depois.corpo).toMatchObject({ status: 'rascunho', descontoAprovadoBp: 800 });
    expect(depois.corpo.aprovacao).toMatchObject({ status: 'aprovada', decididoPorNome: 'Ana Souza' });
    expect(saidas.find((s) => s.tipo === 'text')).toMatchObject({ to: '5548911110000', texto: expect.stringContaining('aprovado') });
    expect(saidas.find((s) => s.template === 'resultado_desconto')).toMatchObject({ to: '5548911112222', params: ['1', 'Construtora São José', 'aprovado por Ana'] });
    // Apertar de novo só responde que já foi decidido.
    saidas = [];
    await webhook(msgMeta('111', { from: '5548911110000', id: 'w4', type: 'button', button: { payload: aviso.botoes[1] } }));
    expect(saidas[0].texto).toContain('já foi decidido');
    // Agora o envio sai (pelo celular do vendedor, sem WhatsApp da empresa).
    const env1 = await chamar('POST', `/api/orcamentos/${ok.corpo.id}/enviar`, { token: vendA, empresa: a, corpo: { telefone: '48998887777', nome: 'Carlos' } });
    expect(env1.status).toBe(200);
    expect(env1.corpo.via).toBe('celular');
    expect(env1.corpo.url).toMatch(/^https:\/\/wa\.me\/5548998887777\?text=Ol%C3%A1%2C%20Carlos!/);
    // Aumentar o desconto depois de aprovado pede de novo.
    const mais = await chamar('PUT', `/api/orcamentos/${ok.corpo.id}`, { token: vendA, empresa: a, corpo: { itens: [item(deck, 10, 20000)], descontoBp: 1200 } });
    expect(mais.corpo.status).toBe('aguardando');
  });

  it('dono e gestor decidem pelo app; gestor só até o limite dele', async () => {
    const { a, donoA, gestorA, vendA, cliente, deck } = await cenario();
    const r = await chamar('POST', '/api/orcamentos', { token: vendA, empresa: a, corpo: { clienteId: cliente, itens: [item(deck, 1, 20000)], descontoBp: 1500 } });
    const pend = await chamar('GET', '/api/orcamentos/aprovacoes', { token: gestorA, empresa: a });
    expect(pend.corpo.aprovacoes).toHaveLength(1);
    expect((await chamar('GET', '/api/orcamentos/aprovacoes', { token: vendA, empresa: a })).status).toBe(403);
    // Gestor tem 10%: não pode aprovar 15%.
    expect((await chamar('POST', `/api/orcamentos/aprovacoes/${r.corpo.aprovacao.id}`, { token: gestorA, empresa: a, corpo: { decisao: 'aprovar' } })).status).toBe(403);
    const rec = await chamar('POST', `/api/orcamentos/aprovacoes/${r.corpo.aprovacao.id}`, { token: donoA, empresa: a, corpo: { decisao: 'recusar' } });
    expect(rec.corpo.status).toBe('recusada');
    const o = await chamar('GET', `/api/orcamentos/${r.corpo.id}`, { token: vendA, empresa: a });
    expect(o.corpo.status).toBe('rascunho');
    // Recusado: continua sem poder enviar com 15%.
    expect((await chamar('POST', `/api/orcamentos/${r.corpo.id}/enviar`, { token: vendA, empresa: a, corpo: { telefone: '48998887777' } })).status).toBe(409);
    // Dono salvando com qualquer desconto não precisa de aprovação.
    const d = await chamar('PUT', `/api/orcamentos/${r.corpo.id}`, { token: donoA, empresa: a, corpo: { itens: [item(deck, 1, 20000)], descontoBp: 3000 } });
    expect(d.corpo.status).toBe('rascunho');
  });

  it('limites de desconto: só o dono muda', async () => {
    const { a, donoA, gestorA, vendA, cliente } = await cenario();
    expect((await chamar('PUT', '/api/empresa/descontos', { token: gestorA, empresa: a, corpo: { vendedor: 2000, gestor: 3000 } })).status).toBe(403);
    expect((await chamar('PUT', '/api/empresa/descontos', { token: donoA, empresa: a, corpo: { vendedor: 1000, gestor: 500 } })).status).toBe(400);
    expect((await chamar('PUT', '/api/empresa/descontos', { token: donoA, empresa: a, corpo: { vendedor: 1000, gestor: 2000 } })).status).toBe(200);
    expect((await chamar('GET', '/api/orcamentos/config', { token: vendA, empresa: a })).corpo.meuLimiteBp).toBe(1000);
    const r = await chamar('POST', '/api/orcamentos', { token: vendA, empresa: a, corpo: { clienteId: cliente, itens: [item(null, 1, 10000)], descontoBp: 1000 } });
    expect(r.corpo.status).toBe('rascunho');
  });

  it('PDF: link público funciona sem login, token errado não', async () => {
    const { a, donoA, cliente, deck } = await cenario();
    await chamar('PUT', '/api/empresa', { token: donoA, empresa: a, corpo: { textosProposta: { garantia: 'Garantia de 5 anos 😀' } } });
    const r = await chamar('POST', '/api/orcamentos', {
      token: donoA,
      empresa: a,
      corpo: { clienteId: cliente, itens: Array.from({ length: 40 }, (_, i) => item(deck, i + 1, 20000, `Deck de cumaru ${'muito comprido '.repeat(i % 4)}nº ${i}`)), descontoBp: 300, observacoes: 'Frete por conta do cliente.\nInstalação em até 10 dias.' },
    });
    const caminho = new URL(r.corpo.linkPdf).pathname;
    const pub = await app.request(caminho, {}, env);
    expect(pub.status).toBe(200);
    expect(pub.headers.get('Content-Type')).toBe('application/pdf');
    const bytes = new Uint8Array(await pub.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    expect((await app.request('/p/abc', {}, env)).status).toBe(404);
    expect((await app.request(`/p/${'x'.repeat(43)}`, {}, env)).status).toBe(404);
    const autent = await chamar('GET', `/api/orcamentos/${r.corpo.id}/pdf`, { token: donoA, empresa: a });
    expect(autent.status).toBe(200);
  });

  it('envio pelo WhatsApp da empresa cria a oportunidade, registra e aceite marca como ganha', async () => {
    const { a, b, donoA, donoB, cliente, deck } = await cenario();
    // B não consegue ligar o número de A depois que A ligou.
    expect((await chamar('PUT', '/api/empresa/whatsapp', { token: donoA, empresa: a, corpo: { phoneNumberId: '222333444', token: 'EAAG-token-da-empresa-alfa-123' } })).corpo).toMatchObject({ configurado: true, template: 'proposta_cellos' });
    expect((await chamar('PUT', '/api/empresa/whatsapp', { token: donoB, empresa: b, corpo: { phoneNumberId: '222333444', token: 'EAAG-token-da-empresa-beta-1234' } })).status).toBe(409);
    // O token fica cifrado no banco.
    const salvo = await env.DB.prepare('SELECT whatsapp_token_cifrado AS t FROM empresas WHERE id = ?').bind(a).first<string>('t');
    expect(salvo).not.toContain('EAAG');
    const r = await chamar('POST', '/api/orcamentos', { token: donoA, empresa: a, corpo: { clienteId: cliente, itens: [item(deck, 2, 20000)] } });
    const env1 = await chamar('POST', `/api/orcamentos/${r.corpo.id}/enviar`, { token: donoA, empresa: a, corpo: { telefone: '(48) 99888-7777', nome: 'Carlos Pereira' } });
    expect(env1.status).toBe(200);
    expect(env1.corpo.via).toBe('whatsapp');
    const s = saidas.find((x) => x.template === 'proposta_cellos')!;
    expect(s.url).toContain('/222333444/messages');
    expect(s.auth).toBe('Bearer EAAG-token-da-empresa-alfa-123');
    expect(s.params).toEqual(['Carlos', '1', expect.stringContaining('400,00'), r.corpo.linkPdf]);
    const o = env1.corpo.orcamento;
    expect(o.status).toBe('enviado');
    expect(o.oportunidadeTitulo).toBe('Orçamento nº 1');
    const op = await chamar('GET', `/api/funil/oportunidades/${o.oportunidadeId}`, { token: donoA, empresa: a });
    expect(op.corpo).toMatchObject({ valorCentavos: 40000, status: 'aberta' });
    const ficha = await chamar('GET', `/api/clientes/${cliente}/linha-do-tempo`, { token: donoA, empresa: a });
    expect(JSON.stringify(ficha.corpo)).toContain('enviada pelo WhatsApp da empresa');
    // Template recusado pela Meta: erro claro.
    falharEnvio = true;
    expect((await chamar('POST', `/api/orcamentos/${r.corpo.id}/enviar`, { token: donoA, empresa: a, corpo: { telefone: '48998887777' } })).status).toBe(502);
    falharEnvio = false;
    // Aceite: oportunidade ganha.
    const ac = await chamar('POST', `/api/orcamentos/${r.corpo.id}/situacao`, { token: donoA, empresa: a, corpo: { status: 'aceito' } });
    expect(ac.corpo.status).toBe('aceito');
    expect((await chamar('GET', `/api/funil/oportunidades/${o.oportunidadeId}`, { token: donoA, empresa: a })).corpo.status).toBe('ganha');
    expect((await chamar('PUT', `/api/orcamentos/${r.corpo.id}`, { token: donoA, empresa: a, corpo: { itens: [item(null, 1, 1)] } })).status).toBe(409);
  });

  it('mensagem do cliente para o número da empresa entra na linha do tempo só daquela empresa', async () => {
    const { a, b, donoA, donoB } = await cenario();
    await chamar('PUT', '/api/empresa/whatsapp', { token: donoA, empresa: a, corpo: { phoneNumberId: '222333444', token: 'EAAG-token-da-empresa-alfa-123' } });
    // B tem um cliente com o mesmo telefone: não pode receber a mensagem que foi para A.
    const cliB = (await chamar('POST', '/api/clientes', { token: donoB, empresa: b, corpo: { nome: 'Mesmo Fone', telefone: '(48) 99888-7777' } })).corpo.id;
    const corpo = {
      entry: [{ changes: [{ value: { metadata: { phone_number_id: '222333444' }, contacts: [{ wa_id: '5548998887777', profile: { name: 'Carlos' } }], messages: [{ from: '5548998887777', id: 'wamid.in1', type: 'text', text: { body: 'Recebi a proposta, podemos fechar!' } }] } }] }],
    };
    expect((await webhook(corpo)).status).toBe(200);
    await webhook(corpo); // a Meta reenviou: não duplica
    const lista = await chamar('GET', '/api/clientes?q=sao jose', { token: donoA, empresa: a });
    const ficha = await chamar('GET', `/api/clientes/${lista.corpo.clientes[0].id}/linha-do-tempo`, { token: donoA, empresa: a });
    const eventos = ficha.corpo;
    expect(eventos.filter((ev: any) => ev.tipo === 'whatsapp.recebida')).toHaveLength(1);
    expect(eventos.find((ev: any) => ev.tipo === 'whatsapp.recebida').texto).toContain('podemos fechar');
    const fichaB = await chamar('GET', `/api/clientes/${cliB}/linha-do-tempo`, { token: donoB, empresa: b });
    expect(JSON.stringify(fichaB.corpo)).not.toContain('podemos fechar');
  });

  it('webhook: verificação da Meta', async () => {
    const ok = await app.request('/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verifica&hub.challenge=123', {}, env);
    expect(await ok.text()).toBe('123');
    expect((await app.request('/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=123', {}, env)).status).toBe(403);
  });

  it('logo: dono envia PNG, aparece em /logo e ninguém mais troca', async () => {
    const { a, donoA, gestorA } = await cenario();
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    expect((await chamar('PUT', '/api/empresa/logo', { token: gestorA, empresa: a, corpo: { imagem: png } })).status).toBe(403);
    expect((await chamar('PUT', '/api/empresa/logo', { token: donoA, empresa: a, corpo: { imagem: 'data:image/png;base64,AAAA' } })).status).toBe(400);
    const r = await chamar('PUT', '/api/empresa/logo', { token: donoA, empresa: a, corpo: { imagem: png } });
    expect(r.corpo.logoUrl).toMatch(new RegExp(`/logo/${a}\\?v=\\d+$`));
    const img = await app.request(`/logo/${a}`, {}, env);
    expect(img.headers.get('Content-Type')).toBe('image/png');
  });

  it('cifra do token devolve o original só com o mesmo segredo', async () => {
    const { decifrar } = await import('../src/cripto');
    const c = await cifrar('s1', 'meu-token');
    expect(await decifrar('s1', c)).toBe('meu-token');
    expect(await decifrar('s2', c)).toBeNull();
  });
});
