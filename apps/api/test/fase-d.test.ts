// Fase D: medidas e fixação por produto, painel de vendas, integração Omie e Painel FloripaShort (implantação).
// Foco: uma empresa nunca vê dados de outra, e o que vai ao Omie sai com as chaves da própria empresa.
import { COLUNAS_PRODUTO, lerPlanilha, normalizarCabecalho } from '@crm/core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rodarCron } from '../src/cron';
import type { Env } from '../src/env';
import { app } from '../src/index';
import { d1Falso } from './d1';
import { kvFalso } from './kv';

let env: Env;
let codigos: Map<string, string>;
/** Chamadas ao Omie: endpoint, call, chaves e parâmetro. */
let omie: { endpoint: string; call: string; appKey: string; appSecret: string; param: any }[];
/** Respostas do Omie de mentira, por call (função para variar). */
let respostasOmie: Record<string, (param: any) => { status?: number; corpo: any }>;

const OMIE_PADRAO: Record<string, (param: any) => { status?: number; corpo: any }> = {
  ListarContasCorrentes: () => ({ corpo: { ListarContasCorrentes: [{ nCodCC: 777, descricao: 'Banco do Brasil' }, { nCodCC: 888, descricao: 'Caixa', inativo: 'S' }] } }),
  ListarCategorias: () => ({ corpo: { categoria_cadastro: [{ codigo: '1.01.01', descricao: 'Venda de produtos' }, { codigo: '2.01.01', descricao: 'Compras' }] } }),
  UpsertCliente: () => ({ corpo: { codigo_cliente_omie: 5001, codigo_status: '0' } }),
  IncluirOportunidade: () => ({ corpo: { nCodOp: 9001 } }),
  ConsultarProduto: (p) => (p.codigo === 'D01' ? { corpo: { codigo_produto: 3001 } } : { status: 500, corpo: { faultstring: 'ERROR: Produto não cadastrado para o Código [X]' } }),
  IncluirPedido: () => ({ corpo: { codigo_pedido: 12345, numero_pedido: '000042' } }),
};

beforeEach(() => {
  env = {
    DB: d1Falso(),
    CODIGOS: kvFalso(),
    AUTH_SECRET: 'segredo-teste-com-mais-de-vinte-letras',
    SUPERADMINS: '48900000000',
    WHATSAPP_TOKEN: 'tok-floripa',
    WHATSAPP_PHONE_NUMBER_ID: '111',
  };
  codigos = new Map();
  omie = [];
  respostasOmie = { ...OMIE_PADRAO };
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const corpo = JSON.parse(String(init.body));
      if (url.includes('omie.com.br')) {
        omie.push({ endpoint: url.split('/api/v1/')[1], call: corpo.call, appKey: corpo.app_key, appSecret: corpo.app_secret, param: corpo.param[0] });
        const r = respostasOmie[corpo.call]?.(corpo.param[0]) ?? { status: 500, corpo: { faultstring: 'call desconhecida' } };
        return Response.json(r.corpo, { status: r.status ?? 200 });
      }
      if (corpo.type === 'template' && corpo.template.name === 'codigo_acesso') {
        codigos.set(corpo.to, corpo.template.components[0].parameters[0].text);
      }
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
  const tipo = r.headers.get('Content-Type') ?? '';
  return { status: r.status, corpo: (tipo.includes('json') ? await r.json() : null) as T, resposta: r };
}

async function entrar(telefone: string): Promise<string> {
  await chamar('POST', '/api/auth/codigo', { corpo: { telefone } });
  const r = await chamar<{ token: string }>('POST', '/api/auth/verificar', { corpo: { telefone, codigo: codigos.get(`55${telefone}`) } });
  expect(r.status).toBe(200);
  return r.corpo.token;
}

/** A (Integrado): dono Ana e vendedora Vera. B (Integrado): dono Bruno. P (Profissional): dona Paula. */
async function cenario() {
  const admin = await entrar('48900000000');
  const nova = async (nome: string, tel: string, dono: string, plano = 'integrado') =>
    (await chamar<{ id: string }>('POST', '/api/admin/empresas', { token: admin, corpo: { nome, plano, dono: { telefone: tel, nome: dono } } })).corpo.id;
  const a = await nova('Madeiras Alfa', '48911110000', 'Ana Souza');
  const b = await nova('Beta Decks', '48922220000', 'Bruno Lima');
  const p = await nova('Pro Ltda', '48933330000', 'Paula Reis', 'profissional');
  const donoA = await entrar('48911110000');
  const donoB = await entrar('48922220000');
  const donaP = await entrar('48933330000');
  await chamar('POST', '/api/empresa/membros', { token: donoA, empresa: a, corpo: { telefone: '48911112222', nome: 'Vera Dias', papel: 'vendedor' } });
  const vendA = await entrar('48911112222');
  const vera = (await chamar('GET', '/api/eu', { token: vendA })).corpo.id as string;
  const cliente = (await chamar<{ id: string }>('POST', '/api/clientes', { token: donoA, empresa: a, corpo: { nome: 'Construtora São José', telefone: '(48) 99888-7777', documento: '11.222.333/0001-81', cidade: 'Florianópolis', uf: 'SC' } })).corpo.id;
  return { admin, a, b, p, donoA, donoB, donaP, vendA, vera, cliente };
}

describe('medidas e fixação no catálogo e no orçamento', () => {
  it('guarda medidas, exige clipe existente, importa régua antes do clipe e calcula peças no orçamento', async () => {
    const { a, donoA, cliente } = await cenario();
    // Clipe que não existe no catálogo: recusa.
    const semClipe = await chamar('POST', '/api/catalogo', { token: donoA, empresa: a, corpo: { codigo: 'R1', nome: 'Régua', unidade: 'm²', precoCentavos: 57483, larguraMm: 155, comprimentoMm: 3660, clipeCodigo: 'CL1' } });
    expect(semClipe.status).toBe(400);
    // Planilha com a régua antes do clipe e do parafuso: aceita (confere contra a própria planilha).
    const imp = await chamar('POST', '/api/catalogo/importar', {
      token: donoA,
      empresa: a,
      corpo: {
        linhas: [
          { codigo: 'R1', nome: 'Castellated Cladding Board', unidade: 'm²', precoCentavos: '574,83', larguraMm: '155', comprimentoMm: '3660', clipeCodigo: 'CL1', parafusoCodigo: 'PF1', apoioMm: '400' },
          { codigo: 'CL1', nome: 'Connecting Clip', unidade: 'un', precoCentavos: '3,20' },
          { codigo: 'PF1', nome: 'Clip Screw', unidade: 'un', precoCentavos: '0,50' },
          { codigo: 'R2', nome: 'Régua sem clipe', unidade: 'm²', precoCentavos: '100', clipeCodigo: 'NAO' },
          { codigo: 'R3', nome: 'Largura errada', unidade: 'm²', precoCentavos: '100', larguraMm: 'abc' },
        ],
      },
    });
    expect(imp.corpo).toMatchObject({ criados: 3, atualizados: 0 });
    expect(imp.corpo.erros.map((e: any) => e.linha)).toEqual([5, 6]);
    const { produtos } = (await chamar('GET', '/api/catalogo', { token: donoA, empresa: a })).corpo;
    const regua = produtos.find((p: any) => p.codigo === 'R1');
    expect(regua).toMatchObject({ larguraMm: 155, comprimentoMm: 3660, clipeCodigo: 'CL1', parafusoCodigo: 'PF1', juntaMm: 0, apoioMm: 400 });
    const clipe = produtos.find((p: any) => p.codigo === 'CL1');
    // Orçamento de 20 m²: o app manda os clipes calculados como itens automáticos.
    const orc = await chamar('POST', '/api/orcamentos', {
      token: donoA,
      empresa: a,
      corpo: {
        clienteId: cliente,
        itens: [
          { produtoId: regua.id, descricao: regua.nome, unidade: 'm²', quantidade: 20, precoUnitarioCentavos: 57483 },
          { produtoId: clipe.id, descricao: clipe.nome, unidade: 'un', quantidade: 323, precoUnitarioCentavos: 320, automatico: true },
          { produtoId: null, descricao: 'Instalação', unidade: 'un', quantidade: 1, precoUnitarioCentavos: 100000, automatico: true },
        ],
      },
    });
    expect(orc.status).toBe(201);
    expect(orc.corpo.itens[0]).toMatchObject({ detalhe: '≈ 36 peças de 3,66 m', automatico: false });
    expect(orc.corpo.itens[1]).toMatchObject({ automatico: true, detalhe: '' });
    // Item avulso nunca é "automático".
    expect(orc.corpo.itens[2].automatico).toBe(false);
    // O PDF sai com o detalhe (fonte sem "≈" não quebra).
    const token = orc.corpo.linkPdf.split('/p/')[1];
    const pdf = await app.request(`/p/${token}`, {}, env);
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('Content-Type')).toBe('application/pdf');
  });
});

/** Mesma leitura da tela de importação: cabeçalho → campos do produto. */
function linhasDaPlanilha(texto: string) {
  const [cab, ...resto] = lerPlanilha(texto);
  const mapa = cab.map((c) => COLUNAS_PRODUTO[normalizarCabecalho(c)] ?? null);
  return resto.map((l) => {
    const o: Record<string, string> = {};
    mapa.forEach((campo, i) => {
      if (campo && l[i] && !o[campo]) o[campo] = l[i];
    });
    return o;
  });
}

describe('migração do catálogo da YARDCOM', () => {
  it('a planilha convertida entra inteira, com réguas por m² e fixação; reimportar só preços mantém as medidas', async () => {
    const { a, donoA, cliente } = await cenario();
    const csv = readFileSync(join(import.meta.dirname, '..', '..', '..', 'docs', 'yardcom', 'catalogo-yardcom.csv'), 'utf8');
    const linhas = linhasDaPlanilha(csv);
    const r = await chamar('POST', '/api/catalogo/importar', { token: donoA, empresa: a, corpo: { linhas } });
    expect(r.corpo.erros).toEqual([]);
    expect(r.corpo.criados).toBe(linhas.length);
    const { produtos } = (await chamar('GET', '/api/catalogo', { token: donoA, empresa: a })).corpo;
    const castellated = produtos.find((p: any) => p.codigo === 'HLYC-018F');
    // R$ 89,10 a peça ÷ 0,155 m = R$ 574,84/m² (arredondado na planilha convertida).
    expect(castellated).toMatchObject({ unidade: 'm²', larguraMm: 155, clipeCodigo: 'HLPM-103-2(J)', parafusoCodigo: 'HLPM-118(I)', apoioMm: 400 });
    expect(Math.abs(castellated.precoCentavos - 57484)).toBeLessThanOrEqual(1);
    // Reimportar uma lista só de preços não apaga a fixação.
    await chamar('POST', '/api/catalogo/importar', { token: donoA, empresa: a, corpo: { linhas: [{ codigo: 'HLYC-018F', nome: castellated.nome, precoCentavos: '600,00', unidade: 'm²' }] } });
    const depois = (await chamar('GET', '/api/catalogo?q=HLYC-018F', { token: donoA, empresa: a })).corpo.produtos[0];
    expect(depois).toMatchObject({ precoCentavos: 60000, larguraMm: 155, clipeCodigo: 'HLPM-103-2(J)' });
    expect(cliente).toBeTruthy();
  });
});

describe('painel de vendas', () => {
  it('soma funil, conversão, ticket médio, previsão e ranking, e vendedor só vê os próprios números', async () => {
    const { a, b, donoA, donoB, vendA, vera, cliente } = await cenario();
    const funil = (await chamar('GET', '/api/funil', { token: donoA, empresa: a })).corpo;
    const [e1, e2, e3] = funil.etapas;
    const mes = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 7);
    const criar = async (token: string, titulo: string, valor: number, extra: Record<string, unknown> = {}) =>
      (await chamar('POST', '/api/funil/oportunidades', { token, empresa: a, corpo: { clienteId: cliente, titulo, valorCentavos: valor, ...extra } })).corpo.id as string;
    const o1 = await criar(donoA, 'Deck A', 100000, { etapaId: e3.id });
    const o2 = await criar(donoA, 'Deck B', 300000, { etapaId: e2.id, previsaoFechamento: `${mes}-28` });
    const o3 = await criar(vendA, 'Deck C', 50000, { etapaId: e1.id });
    await criar(vendA, 'Deck D', 70000, { etapaId: e2.id, previsaoFechamento: `${mes}-27` });
    await chamar('PATCH', `/api/funil/oportunidades/${o1}`, { token: donoA, empresa: a, corpo: { status: 'ganha' } });
    await chamar('PATCH', `/api/funil/oportunidades/${o3}`, { token: vendA, empresa: a, corpo: { status: 'ganha', valorCentavos: 60000 } });
    await chamar('PATCH', `/api/funil/oportunidades/${o2}`, { token: donoA, empresa: a, corpo: { status: 'perdida', motivoPerda: 'Preço' } });

    const p = (await chamar('GET', `/api/painel?mes=${mes}`, { token: donoA, empresa: a })).corpo;
    expect(p.resumo).toMatchObject({ criadas: 4, ganhas: 2, perdidas: 1, valorGanhoCentavos: 160000, ticketMedioCentavos: 80000, taxaFechamentoBp: 6667 });
    expect(p.funil.find((f: any) => f.etapaId === e2.id)).toMatchObject({ quantidade: 1, valorCentavos: 70000 });
    // Conversão: todas chegaram à 1ª etapa; à 2ª: B (perdida lá), D e as duas ganhas.
    expect(p.conversao[0]).toMatchObject({ chegaram: 4, taxaBp: 10000 });
    expect(p.conversao[1]).toMatchObject({ chegaram: 4 });
    expect(p.conversao[2]).toMatchObject({ chegaram: 2, taxaBp: 5000 });
    expect(p.previsao).toMatchObject({ ganhoCentavos: 160000, abertoCentavos: 70000, abertas: 1 });
    expect(p.motivosPerda).toEqual([{ motivo: 'Preço', quantidade: 1 }]);
    expect(p.ranking[0]).toMatchObject({ nome: 'Ana Souza', ganhas: 1, valorCentavos: 100000 });
    expect(p.ranking.find((r: any) => r.usuarioId === vera)).toMatchObject({ ganhas: 1, valorCentavos: 60000, abertas: 1, valorAbertoCentavos: 70000 });
    expect(p.historico).toHaveLength(6);
    expect(p.historico[5]).toMatchObject({ mes, ganhas: 2, valorCentavos: 160000 });
    expect(p.propostas).toMatchObject({ enviadas: 0 });

    // Vendedora: só o dela, mesmo pedindo outra pessoa.
    const pv = (await chamar('GET', `/api/painel?mes=${mes}&responsavel=x`, { token: vendA, empresa: a })).corpo;
    expect(pv.resumo).toMatchObject({ criadas: 2, ganhas: 1, valorGanhoCentavos: 60000 });
    expect(pv.ranking).toHaveLength(1);
    expect(pv.ranking[0].usuarioId).toBe(vera);
    // Dono filtrando por pessoa.
    const pf = (await chamar('GET', `/api/painel?mes=${mes}&responsavel=${vera}`, { token: donoA, empresa: a })).corpo;
    expect(pf.resumo.ganhas).toBe(1);

    // Empresa B não vê nada de A (nem com o header de A).
    const pb = (await chamar('GET', `/api/painel?mes=${mes}`, { token: donoB, empresa: b })).corpo;
    expect(pb.resumo).toMatchObject({ criadas: 0, ganhas: 0, valorGanhoCentavos: 0 });
    expect(pb.ranking.map((r: any) => r.nome)).toEqual(['Bruno Lima']);
    expect((await chamar('GET', '/api/painel', { token: donoB, empresa: a })).status).toBe(403);
    expect((await chamar('GET', '/api/painel?mes=2026-13', { token: donoA, empresa: a })).status).toBe(400);
  });
});

describe('integração Omie', () => {
  async function ligarOmie(token: string, empresa: string, appKey = '1234567890') {
    return chamar('PUT', '/api/integracoes/omie', { token, empresa, corpo: { appKey, appSecret: 'segredo-omie-abc', config: { contaCorrente: 777, categoria: '1.01.01' } } });
  }

  async function orcamentoAceito(c: Awaited<ReturnType<typeof cenario>>, oportunidade = true) {
    const deck = (await chamar('POST', '/api/catalogo', { token: c.donoA, empresa: c.a, corpo: { codigo: 'D01', nome: 'Deck', unidade: 'm²', precoCentavos: 20000 } })).corpo;
    const opId = oportunidade
      ? (await chamar('POST', '/api/funil/oportunidades', { token: c.donoA, empresa: c.a, corpo: { clienteId: c.cliente, titulo: 'Deck da obra' } })).corpo.id
      : null;
    const orc = (
      await chamar('POST', '/api/orcamentos', {
        token: c.donoA,
        empresa: c.a,
        corpo: { clienteId: c.cliente, oportunidadeId: opId, descontoBp: 500, itens: [{ produtoId: deck.id, descricao: 'Deck', unidade: 'm²', quantidade: 10, precoUnitarioCentavos: 20000 }] },
      })
    ).corpo;
    const env1 = await chamar('POST', `/api/orcamentos/${orc.id}/enviar`, { token: c.donoA, empresa: c.a, corpo: { telefone: '48998887777' } });
    expect(env1.status).toBe(200);
    const aceito = await chamar('POST', `/api/orcamentos/${orc.id}/situacao`, { token: c.donoA, empresa: c.a, corpo: { status: 'aceito' } });
    expect(aceito.status).toBe(200);
    return { orc: aceito.corpo, deck, oportunidadeId: aceito.corpo.oportunidadeId as string };
  }

  it('só no plano Integrado, só o dono mexe nas chaves e o segredo nunca volta', async () => {
    const { a, p, donoA, donaP, vendA } = await cenario();
    expect((await chamar('GET', '/api/integracoes/omie', { token: donaP, empresa: p })).status).toBe(403);
    expect((await chamar('GET', '/api/integracoes/omie', { token: vendA, empresa: a })).status).toBe(403);
    expect((await ligarOmie(donaP, p)).status).toBe(403);
    expect((await chamar('PUT', '/api/integracoes/omie', { token: donoA, empresa: a, corpo: { appKey: '123' } })).status).toBe(400);
    const r = await ligarOmie(donoA, a);
    expect(r.status).toBe(200);
    expect(r.corpo).toMatchObject({ configurada: true, ativo: true, chave: '1234…890', config: { contaCorrente: 777, categoria: '1.01.01', enviarPedido: true, etapaPedido: '10' } });
    expect(JSON.stringify(r.corpo)).not.toContain('segredo-omie');
    // Guardado cifrado no banco.
    const linha = (env.DB as any).sqlite.prepare('SELECT segredo_cifrado FROM integracoes').get();
    expect(linha.segredo_cifrado).not.toContain('segredo-omie');
    // Trocar só a configuração mantém o segredo.
    const r2 = await chamar('PUT', '/api/integracoes/omie', { token: donoA, empresa: a, corpo: { config: { contaCorrente: 778 } } });
    expect(r2.corpo.config.contaCorrente).toBe(778);
    // Testar conexão usa as chaves guardadas e lista contas ativas e categorias de receita.
    const t = await chamar('POST', '/api/integracoes/omie/testar', { token: donoA, empresa: a, corpo: {} });
    expect(t.corpo).toMatchObject({ ok: true, contas: [{ codigo: 777, descricao: 'Banco do Brasil' }], categorias: [{ codigo: '1.01.01', descricao: 'Venda de produtos' }] });
    expect(omie[0]).toMatchObject({ appKey: '1234567890', appSecret: 'segredo-omie-abc', call: 'ListarContasCorrentes' });
    respostasOmie.ListarContasCorrentes = () => ({ status: 500, corpo: { faultstring: 'ERROR: A chave de acesso não está preenchida ou não é válida.' } });
    const ruim = await chamar('POST', '/api/integracoes/omie/testar', { token: donoA, empresa: a, corpo: { appKey: '999999', appSecret: 'outra-chave-xyz' } });
    expect(ruim.status).toBe(502);
    expect(ruim.corpo.message[0]).toContain('chave de acesso');
  });

  it('ao ganhar: cliente, oportunidade e pedido com os itens do orçamento aceito, com as chaves da empresa', async () => {
    const c = await cenario();
    await ligarOmie(c.donoA, c.a);
    await chamar('PATCH', `/api/empresa/membros/${c.vera}`, { token: c.donoA, empresa: c.a, corpo: { codigoOmie: 4321 } });
    const { orc, oportunidadeId } = await orcamentoAceito(c);
    expect(omie.map((x) => x.call)).toEqual(['UpsertCliente', 'IncluirOportunidade', 'ConsultarProduto', 'IncluirPedido']);
    expect(omie.every((x) => x.appKey === '1234567890' && x.appSecret === 'segredo-omie-abc')).toBe(true);
    expect(omie[0].param).toMatchObject({ razao_social: 'Construtora São José', cnpj_cpf: '11222333000181', telefone1_ddd: '48', telefone1_numero: '998887777', cidade: 'Florianópolis', estado: 'SC', pessoa_fisica: 'N' });
    expect(omie[0].param.codigo_cliente_integracao).toHaveLength(20);
    expect(omie[1].param.identificacao).toMatchObject({ nCodConta: 5001, cDesOp: 'Deck da obra' });
    expect(omie[3].param.cabecalho).toMatchObject({ codigo_cliente: 5001, etapa: '10', codigo_parcela: '000', quantidade_itens: 1 });
    // Desconto geral de 5% distribuído no preço: R$ 200,00 → R$ 190,00.
    expect(omie[3].param.det[0].produto).toEqual({ codigo_produto: 3001, quantidade: 10, valor_unitario: 190 });
    expect(omie[3].param.informacoes_adicionais).toMatchObject({ codigo_conta_corrente: 777, codigo_categoria: '1.01.01' });
    expect(omie[3].param.observacoes.obs_venda).toContain(`nº ${orc.numero}`);
    const envios = (await chamar('GET', '/api/integracoes/omie/envios', { token: c.donoA, empresa: c.a })).corpo.envios;
    expect(envios.map((e: any) => [e.entidade, e.status, e.codigoExterno]).sort()).toEqual([
      ['cliente', 'ok', '5001'],
      ['oportunidade', 'ok', '9001'],
      ['pedido', 'ok', '000042'],
    ]);
    // Linha do tempo do cliente registra o pedido.
    const linha = (await chamar('GET', `/api/clientes/${c.cliente}/linha-do-tempo`, { token: c.donoA, empresa: c.a })).corpo;
    expect(JSON.stringify(linha)).toContain('Pedido de venda nº 000042');
    // O código do produto no Omie fica guardado: um segundo pedido não consulta de novo.
    omie = [];
    await chamar('POST', `/api/integracoes/omie/oportunidades/${oportunidadeId}`, { token: c.donoA, empresa: c.a });
    expect(omie.map((x) => x.call)).toEqual(['UpsertCliente']); // oportunidade e pedido já foram
  });

  it('falha vira erro com mensagem, o Cron tenta de novo e o reenvio manual funciona; B não mexe nos envios de A', async () => {
    const c = await cenario();
    await ligarOmie(c.donoA, c.a);
    respostasOmie.UpsertCliente = () => ({ status: 500, corpo: { faultstring: 'ERROR: Tag [cidade] inválida' } });
    await orcamentoAceito(c);
    let envios = (await chamar('GET', '/api/integracoes/omie/envios', { token: c.donoA, empresa: c.a })).corpo.envios;
    const cli = envios.find((e: any) => e.entidade === 'cliente');
    expect(cli).toMatchObject({ status: 'erro', tentativas: 1, erro: 'Omie (UpsertCliente): ERROR: Tag [cidade] inválida' });
    // Oportunidade e pedido esperam o cliente (sem gastar tentativa).
    expect(envios.filter((e: any) => e.entidade !== 'cliente').map((e: any) => [e.status, e.tentativas])).toEqual([
      ['pendente', 0],
      ['pendente', 0],
    ]);
    expect((await chamar('GET', '/api/integracoes/omie', { token: c.donoA, empresa: c.a })).corpo).toMatchObject({ pendentes: 2, erros: 1 });

    // B não vê nem reenvia os envios de A.
    await ligarOmie(c.donoB, c.b, '5555555555');
    expect((await chamar('GET', '/api/integracoes/omie/envios', { token: c.donoB, empresa: c.b })).corpo.envios).toEqual([]);
    expect((await chamar('POST', `/api/integracoes/omie/envios/${cli.id}/tentar`, { token: c.donoB, empresa: c.b })).status).toBe(404);

    // Cron antes da hora: não tenta. Depois de 16 min: tenta (ainda falhando, tentativa 2).
    omie = [];
    await rodarCron('*/15 * * * *', env, new Date(Date.now() + 5 * 60_000));
    expect(omie).toHaveLength(0);
    await rodarCron('*/15 * * * *', env, new Date(Date.now() + 16 * 60_000));
    expect(omie.map((x) => x.call)).toEqual(['UpsertCliente']);

    // Corrigido no Omie: reenvio manual leva tudo.
    respostasOmie.UpsertCliente = OMIE_PADRAO.UpsertCliente;
    const r = await chamar('POST', `/api/integracoes/omie/envios/${cli.id}/tentar`, { token: c.donoA, empresa: c.a });
    expect(r.corpo.envios.every((e: any) => e.status === 'ok')).toBe(true);
    envios = r.corpo.envios;
    expect(envios).toHaveLength(3);
  });

  it('produto sem cadastro no Omie: pedido fica com erro explicando qual código falta', async () => {
    const c = await cenario();
    await ligarOmie(c.donoA, c.a);
    respostasOmie.ConsultarProduto = () => ({ status: 500, corpo: { faultstring: 'ERROR: Produto não cadastrado para o Código [D01]' } });
    await orcamentoAceito(c);
    const envios = (await chamar('GET', '/api/integracoes/omie/envios', { token: c.donoA, empresa: c.a })).corpo.envios;
    expect(envios.find((e: any) => e.entidade === 'pedido')).toMatchObject({ status: 'erro', erro: 'Produto D01 não está cadastrado no Omie com esse código.' });
  });

  it('sem integração ligada, ganhar não chama o Omie', async () => {
    const c = await cenario();
    await orcamentoAceito(c);
    expect(omie).toHaveLength(0);
    // Desligada (ativo=false) também não.
    await chamar('PUT', '/api/integracoes/omie', { token: c.donoA, empresa: c.a, corpo: { appKey: '1234567890', appSecret: 'segredo-omie-abc', ativo: false } });
    const op = (await chamar('POST', '/api/funil/oportunidades', { token: c.donoA, empresa: c.a, corpo: { clienteId: c.cliente, titulo: 'Outra' } })).corpo.id;
    await chamar('PATCH', `/api/funil/oportunidades/${op}`, { token: c.donoA, empresa: c.a, corpo: { status: 'ganha' } });
    expect(omie).toHaveLength(0);
  });
});

describe('Painel FloripaShort: implantação, configuração e equipe', () => {
  it('checklist de implantação, conferência de variáveis sem mostrar valores e importação da equipe no formato VENDEDORES', async () => {
    const { admin, a, p, donoA } = await cenario();
    const imp = (await chamar('GET', `/api/admin/empresas/${a}/implantacao`, { token: admin })).corpo;
    const item = (chave: string) => imp.itens.find((i: any) => i.chave === chave);
    expect(item('equipe').ok).toBe(true);
    expect(item('catalogo')).toMatchObject({ ok: false, obrigatorio: true });
    expect(item('omie')).toMatchObject({ ok: false, obrigatorio: true });
    // Profissional não tem itens de Omie.
    const impP = (await chamar('GET', `/api/admin/empresas/${p}/implantacao`, { token: admin })).corpo;
    expect(impP.itens.some((i: any) => i.chave.startsWith('omie'))).toBe(false);
    // Só superadmin.
    expect((await chamar('GET', `/api/admin/empresas/${a}/implantacao`, { token: donoA })).status).toBe(403);
    expect((await chamar('GET', '/api/admin/configuracao', { token: donoA })).status).toBe(403);

    const conf = (await chamar('GET', '/api/admin/configuracao', { token: admin })).corpo;
    expect(conf.itens.find((i: any) => i.chave === 'AUTH_SECRET').ok).toBe(true);
    expect(conf.itens.find((i: any) => i.chave === 'WHATSAPP_APP_SECRET').ok).toBe(false);
    expect(conf.modelos.map((m: any) => m.nome)).toContain('aprovacao_desconto');
    expect(JSON.stringify(conf)).not.toContain('segredo-teste');
    expect(JSON.stringify(conf)).not.toContain('tok-floripa');

    // Equipe: 1 nova com código, 1 já membro (Vera) ganha código, 1 telefone ruim, e o limite do plano.
    const eq = (
      await chamar('POST', `/api/admin/empresas/${a}/equipe`, { token: admin, corpo: { texto: '5548911114444|Igor Melo|111;48911112222||222;123|X|' } })
    ).corpo;
    expect(eq).toMatchObject({ criados: 1, atualizados: 1 });
    expect(eq.erros).toEqual([{ linha: 3, motivo: 'Telefone inválido: 123.' }]);
    const membros = (await chamar('GET', '/api/empresa/membros', { token: donoA, empresa: a })).corpo.membros;
    expect(membros.find((m: any) => m.nome === 'Igor Melo')).toMatchObject({ papel: 'vendedor', codigoOmie: 111 });
    expect(membros.find((m: any) => m.nome === 'Vera Dias').codigoOmie).toBe(222);
  });
});
