// Converte o catálogo do app antigo da YARDCOM (yardcom_catalogo.json, gerado da planilha de preços)
// numa planilha CSV pronta para a importação do Cellos (aba Orçamentos → Catálogo → Importar planilha).
//
// Uso: node scripts/yardcom-catalogo.mjs <yardcom_catalogo.json> [saida.csv]
//
// As regras abaixo são as mesmas de frontend-pwa/src/catalogo/regras.ts do app antigo (decisões de 27 e 30/11/2026):
//  - réguas de deck e cladding vendidas por m²: preço do m² = preço da planilha ÷ largura da peça em metros;
//  - fixação oculta: 1 clipe por cruzamento régua × apoio (apoio a cada 400 mm, A CONFIRMAR) e 1 parafuso por clipe;
//  - itens sem preço, com preço por faixa (divisórias) ou com aviso da YARDCOM ficam de fora até a confirmação.
// O código se repete na planilha (mesmo produto em séries/cores diferentes): a partir da 2ª linha vira "CÓDIGO#2", "#3"...
// O conector Omie procura o produto pelo código antes do "#".
import { readFileSync, writeFileSync } from 'node:fs';

const [, , entrada, saida = 'catalogo-yardcom.csv'] = process.argv;
if (!entrada) {
  console.error('Uso: node scripts/yardcom-catalogo.mjs <yardcom_catalogo.json> [saida.csv]');
  process.exit(1);
}
const catalogo = JSON.parse(readFileSync(entrada, 'utf8'));

const UNIDADE = {
  'decking-pu': 'pç', 'decking-wpc': 'pç', 'cladding-wpc': 'pç', 'louver-wpc': 'pç', 'louver-apc': 'pç',
  entry: 'un', 'micro-architecture': 'un', 'garden-scape': 'un', partition: 'un', 'fencing-railing': 'un',
};
const COMPRIMENTO_PECA_MM = { 'decking-wpc': [3660, 4880, 6100], 'cladding-wpc': [3660], 'louver-wpc': [5800], 'louver-apc': [4100, 6100] };
const ITENS_POR_M2 = new Set(['HLSC-002B', 'HLSC-043F', 'HLSC-043F(FSC)', 'HLHC-003F(003B)', 'HLSC-031F', 'HLPU-SU-005U', 'HLPU-SU-006U', 'HLYC-017F', 'HLYC-025F', 'HLYC-018F']);
const APOIO_MM = 400; // A CONFIRMAR com a equipe técnica da YARDCOM
const FIX_DECK = { clipe: 'HLPM-039-2(B)', parafuso: 'HLPM-014-3(B)', junta: 4 };
const FIX_CLAD = { clipe: 'HLPM-100(J)', parafuso: 'HLPM-116(I)', junta: 0 };
const FIX_CLAD_018 = { clipe: 'HLPM-103-2(J)', parafuso: 'HLPM-118(I)', junta: 0 };
const FIXACAO = {
  'HLSC-002B': FIX_DECK, 'HLSC-043F': FIX_DECK, 'HLSC-043F(FSC)': FIX_DECK, 'HLHC-003F(003B)': FIX_DECK, 'HLSC-031F': FIX_DECK,
  'HLYC-017F': FIX_CLAD, 'HLYC-025F': FIX_CLAD, 'HLYC-018F': FIX_CLAD_018,
};
/** Itens vendidos pela YARDCOM fora da planilha (herdados do app antigo). */
const EXTRAS = [{ codigo: 'YDL-JB01', nome: 'Dawn White Lamp (24V 80W PE/Alumínio)', unidade: 'un', preco: 4200, categoria: 'Iluminação', detalhes: 'Fora da tabela de preços: valor herdado da versão anterior do app. Confirmar.' }];

const titulo = (t) => (t !== t.toUpperCase() ? t : t.toLowerCase().replace(/(^|\s|\()\S/g, (c) => c.toUpperCase()));
const nomeBase = (i) => `${i.name}${i.variant && !i.name.includes(i.variant) ? ` — ${i.variant}` : ''}`;
const grupo = (i) => (i.kind === 'accessory' ? (i.group ? `Acessórios · ${titulo(i.group)}` : 'Acessórios') : [i.collection && titulo(i.collection), i.series].filter(Boolean).join(' · '));
function largura(i) {
  const mm = i.dimensions?.mm;
  if (!mm) return null;
  if (mm.length === 3 && i.dimensions.axes === 'L×W×H') return mm[1];
  if (mm.length === 2) return mm[0];
  return null;
}
function comprimento(i) {
  const mm = i.dimensions?.mm;
  if (mm && mm.length === 3 && i.dimensions.axes === 'L×W×H') return mm[0];
  return i.kind === 'product' ? (COMPRIMENTO_PECA_MM[i.category]?.[0] ?? null) : null;
}
const unidadeAcessorio = (i) => (/joist|tube|longarina|tubo/i.test(i.name) ? 'pç' : 'un');
const preco = (n) => n.toFixed(2).replace('.', ',');

const fora = [];
const linhas = [];
for (const i of catalogo.items) {
  if (i.priceStatus !== 'ok' || i.price == null) { fora.push(`${i.code ?? i.id}: sem preço simples (${i.priceStatus})`); continue; }
  if (i.category === 'partition') { fora.push(`${i.code}: divisória, unidade a confirmar`); continue; }
  if (i.warnings?.length) { fora.push(`${i.code ?? i.id}: aguardando confirmação da YARDCOM (${i.warnings[0]})`); continue; }
  const larg = largura(i);
  const porM2 = i.kind === 'product' && i.code && ITENS_POR_M2.has(i.code) && larg;
  const fix = porM2 ? FIXACAO[i.code] : null;
  const detalhes = [grupo(i), i.dimensions?.text && `Medidas ${i.dimensions.text} mm`, i.colors?.length && `Cores: ${i.colors.join(', ')}`, i.color && `Cor: ${i.color}`, porM2 && `Preço da peça na planilha: R$ ${preco(i.price)}`]
    .filter(Boolean)
    .join(' · ');
  linhas.push({
    codigoBase: i.code ?? '',
    nome: nomeBase(i),
    serie: i.series ?? i.group ?? '',
    unidade: porM2 ? 'm²' : i.kind === 'accessory' ? unidadeAcessorio(i) : UNIDADE[i.category],
    preco: porM2 ? Math.round((i.price / (larg / 1000)) * 100) / 100 : i.price,
    categoria: catalogo.categories.find((c) => c.id === i.category)?.name ?? i.category,
    detalhes,
    largura: porM2 ? larg : '',
    comprimento: porM2 ? (comprimento(i) ?? '') : '',
    clipe: fix?.clipe ?? '',
    parafuso: fix?.parafuso ?? '',
    junta: fix ? fix.junta : '',
    apoio: fix ? APOIO_MM : '',
  });
}
for (const e of EXTRAS) linhas.push({ codigoBase: e.codigo, nome: e.nome, serie: '', unidade: e.unidade, preco: e.preco, categoria: e.categoria, detalhes: e.detalhes, largura: '', comprimento: '', clipe: '', parafuso: '', junta: '', apoio: '' });

// Código único: a 2ª linha com o mesmo código vira "CÓDIGO#2". Nome repetido ganha a série.
const usos = new Map();
const nomes = new Map();
for (const l of linhas) nomes.set(l.nome, (nomes.get(l.nome) ?? 0) + 1);
for (const l of linhas) {
  if (!l.codigoBase) { l.codigo = ''; continue; }
  const n = (usos.get(l.codigoBase) ?? 0) + 1;
  usos.set(l.codigoBase, n);
  l.codigo = n === 1 ? l.codigoBase : `${l.codigoBase}#${n}`;
  if (nomes.get(l.nome) > 1 && l.serie && !l.nome.includes(l.serie)) l.nome = `${l.nome} · ${l.serie}`;
}
// Clipes e parafusos precisam existir pelo código base (1ª ocorrência).
for (const l of linhas) for (const c of [l.clipe, l.parafuso].filter(Boolean)) if (!usos.has(c)) throw new Error(`Fixação ${c} não está no catálogo`);

const cel = (v) => {
  const t = String(v ?? '');
  return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
const cab = ['Código', 'Produto', 'Unidade', 'Preço', 'Categoria', 'Detalhes', 'Largura (mm)', 'Comprimento (mm)', 'Clipe', 'Parafuso', 'Junta (mm)', 'Apoio (mm)'];
const csv = [cab, ...linhas.map((l) => [l.codigo, l.nome, l.unidade, preco(l.preco), l.categoria, l.detalhes.slice(0, 500), l.largura, l.comprimento, l.clipe, l.parafuso, l.junta, l.apoio])]
  .map((r) => r.map(cel).join(';'))
  .join('\r\n');
writeFileSync(saida, `﻿${csv}\r\n`);
console.log(`${linhas.length} produtos em ${saida} (${linhas.filter((l) => l.unidade === 'm²').length} por m², ${linhas.filter((l) => l.clipe).length} com fixação).`);
console.log(`${fora.length} itens ficaram de fora:`);
for (const f of fora) console.log(`  - ${f}`);
