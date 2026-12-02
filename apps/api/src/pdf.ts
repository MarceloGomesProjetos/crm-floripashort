// PDF da proposta, gerado na hora a partir do banco (sempre igual ao orçamento atual). Usa pdf-lib, que roda no Worker.
import {
  formatarDocumento,
  formatarMoeda,
  formatarPercentual,
  formatarQuantidade,
  formatarTelefone,
  type TextosProposta,
} from '@crm/core';
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import { contatosDoCliente, clientePorId } from './crm';
import { empresaPorId } from './dados';
import type { Env } from './env';
import { itensDoOrcamento, linhaOrcamento } from './orcamentos';
import { lerLogo } from './logo';

const A4: [number, number] = [595.28, 841.89];
const MARGEM = 40;
const LARGURA_UTIL = A4[0] - MARGEM * 2;
const CINZA = rgb(0.38, 0.42, 0.48);
const LINHA = rgb(0.85, 0.88, 0.92);
const TEXTO = rgb(0.06, 0.1, 0.18);

// Fonte padrão do PDF (WinAnsi): troca o que ela não desenha (emoji, setas...) por "?".
const EXTRAS_WINANSI = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');
function limpar(t: string): string {
  return [...t.replace(/\t/g, ' ').replace(/\r/g, '').replace(/≈/g, '~')]
    .map((ch) => (ch === '\n' || (ch >= ' ' && ch.charCodeAt(0) <= 0xff && !(ch.charCodeAt(0) >= 0x7f && ch.charCodeAt(0) < 0xa0)) || EXTRAS_WINANSI.has(ch) ? ch : '?'))
    .join('');
}

function quebrar(texto: string, fonte: PDFFont, tamanho: number, largura: number): string[] {
  const linhas: string[] = [];
  for (const paragrafo of limpar(texto).split('\n')) {
    let atual = '';
    for (const palavra of paragrafo.split(/\s+/).filter(Boolean)) {
      const tentativa = atual ? `${atual} ${palavra}` : palavra;
      if (fonte.widthOfTextAtSize(tentativa, tamanho) <= largura) atual = tentativa;
      else {
        if (atual) linhas.push(atual);
        // Palavra maior que a linha: corta.
        let resto = palavra;
        while (fonte.widthOfTextAtSize(resto, tamanho) > largura && resto.length > 1) {
          let n = resto.length - 1;
          while (n > 1 && fonte.widthOfTextAtSize(resto.slice(0, n), tamanho) > largura) n--;
          linhas.push(resto.slice(0, n));
          resto = resto.slice(n);
        }
        atual = resto;
      }
    }
    linhas.push(atual);
  }
  return linhas;
}

function corHex(hex: string) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  return m ? rgb(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255) : rgb(0.04, 0.165, 0.36);
}

const dataBr = (d: string) => d.slice(0, 10).split('-').reverse().join('/');

async function carregarLogo(env: Env, doc: PDFDocument, empresaId: string, logoUrl: string | null): Promise<PDFImage | null> {
  let bytes: Uint8Array | null = null;
  const proprio = await lerLogo(env, empresaId);
  if (proprio) bytes = proprio.bytes;
  else if (logoUrl && /^https:\/\//.test(logoUrl)) {
    try {
      const r = await fetch(logoUrl, { signal: AbortSignal.timeout(4000) });
      if (r.ok) bytes = new Uint8Array(await r.arrayBuffer());
    } catch {
      // sem logo
    }
  }
  if (!bytes || bytes.length > 2_000_000) return null;
  try {
    if (bytes[0] === 0x89 && bytes[1] === 0x50) return await doc.embedPng(bytes);
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return await doc.embedJpg(bytes);
  } catch {
    // imagem que o pdf-lib não entende: segue sem logo
  }
  return null;
}

export async function gerarPdfOrcamento(env: Env, empresaId: string, orcamentoId: string): Promise<Uint8Array> {
  const db = env.DB;
  const o = (await linhaOrcamento(db, empresaId, orcamentoId))!;
  const [empresa, cliente, itens, contatos, resp] = await Promise.all([
    empresaPorId(db, empresaId),
    clientePorId(db, empresaId, o.cliente_id),
    itensDoOrcamento(db, empresaId, o.id),
    contatosDoCliente(db, empresaId, o.cliente_id),
    db.prepare('SELECT nome, telefone FROM usuarios WHERE id = ?').bind(o.responsavel_id).first<{ nome: string; telefone: string }>(),
  ]);
  const doc = await PDFDocument.create();
  doc.setTitle(`Proposta ${o.numero} - ${empresa!.nome}`);
  doc.setAuthor(empresa!.nome);
  doc.setCreator('Cellos');
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const negrito = await doc.embedFont(StandardFonts.HelveticaBold);
  const cor = corHex(empresa!.cor);
  const logo = await carregarLogo(env, doc, empresaId, empresa!.logoUrl);
  const textos: TextosProposta = empresa!.textosProposta;

  let page: PDFPage = doc.addPage(A4);
  let y = A4[1] - MARGEM;
  const paginas: PDFPage[] = [page];

  const escrever = (t: string, x: number, yy: number, op: { tam?: number; fonte?: PDFFont; cor?: ReturnType<typeof rgb>; direita?: number } = {}) => {
    const tam = op.tam ?? 9.5;
    const fonte = op.fonte ?? normal;
    const txt = limpar(t);
    const xx = op.direita !== undefined ? op.direita - fonte.widthOfTextAtSize(txt, tam) : x;
    page.drawText(txt, { x: xx, y: yy, size: tam, font: fonte, color: op.cor ?? TEXTO });
  };
  const novaPagina = () => {
    page = doc.addPage(A4);
    paginas.push(page);
    y = A4[1] - MARGEM;
  };
  const garantir = (altura: number, aoQuebrar?: () => void) => {
    if (y - altura < MARGEM + 30) {
      novaPagina();
      aoQuebrar?.();
    }
  };

  // Cabeçalho: faixa na cor da empresa, logo, nome e número da proposta.
  page.drawRectangle({ x: 0, y: A4[1] - 92, width: A4[0], height: 92, color: cor });
  let xNome = MARGEM;
  if (logo) {
    const escala = Math.min(56 / logo.height, 120 / logo.width);
    const w = logo.width * escala;
    const h = logo.height * escala;
    page.drawRectangle({ x: MARGEM - 6, y: A4[1] - 46 - h / 2 - 6, width: w + 12, height: h + 12, color: rgb(1, 1, 1) });
    page.drawImage(logo, { x: MARGEM, y: A4[1] - 46 - h / 2, width: w, height: h });
    xNome = MARGEM + w + 20;
  }
  const larguraNome = A4[0] - MARGEM - 150 - xNome;
  const linhasNome = quebrar(empresa!.nome, negrito, 15, larguraNome).slice(0, 2);
  linhasNome.forEach((l, i) => escrever(l, xNome, A4[1] - 42 - i * 17 + (linhasNome.length - 1) * 8, { tam: 15, fonte: negrito, cor: rgb(1, 1, 1) }));
  escrever('PROPOSTA COMERCIAL', 0, A4[1] - 36, { tam: 8, fonte: negrito, cor: rgb(1, 1, 1), direita: A4[0] - MARGEM });
  escrever(`Nº ${o.numero}`, 0, A4[1] - 56, { tam: 16, fonte: negrito, cor: rgb(1, 1, 1), direita: A4[0] - MARGEM });
  escrever(`Emitida em ${dataBr(o.atualizado_em)} · válida até ${dataBr(o.validade)}`, 0, A4[1] - 72, { tam: 8, cor: rgb(1, 1, 1), direita: A4[0] - MARGEM });
  y = A4[1] - 92 - 28;

  // Cliente
  escrever('CLIENTE', MARGEM, y, { tam: 7.5, fonte: negrito, cor: CINZA });
  y -= 15;
  escrever(cliente!.nome, MARGEM, y, { tam: 12, fonte: negrito });
  y -= 14;
  const contato = contatos[0];
  const dadosCliente = [
    cliente!.documento && `${cliente!.documento.length === 14 ? 'CNPJ' : 'CPF'} ${formatarDocumento(cliente!.documento)}`,
    cliente!.telefone && formatarTelefone(cliente!.telefone),
    cliente!.email,
    cliente!.cidade && `${cliente!.cidade}${cliente!.uf ? `/${cliente!.uf}` : ''}`,
  ].filter(Boolean) as string[];
  if (dadosCliente.length) {
    for (const l of quebrar(dadosCliente.join('  ·  '), normal, 9, LARGURA_UTIL)) {
      escrever(l, MARGEM, y, { tam: 9, cor: CINZA });
      y -= 12;
    }
  }
  if (contato) {
    escrever(`A/C ${contato.nome}${contato.cargo ? ` (${contato.cargo})` : ''}`, MARGEM, y, { tam: 9, cor: CINZA });
    y -= 12;
  }
  y -= 14;

  // Tabela de itens
  const col = { item: MARGEM, desc: MARGEM + 22, qtd: MARGEM + 310, un: MARGEM + 352, preco: MARGEM + 440, total: A4[0] - MARGEM };
  const larguraDesc = col.qtd - col.desc - 40;
  const cabecalhoTabela = () => {
    page.drawRectangle({ x: MARGEM, y: y - 6, width: LARGURA_UTIL, height: 20, color: rgb(0.96, 0.95, 0.93) });
    escrever('#', col.item + 4, y, { tam: 8, fonte: negrito, cor: CINZA });
    escrever('Descrição', col.desc, y, { tam: 8, fonte: negrito, cor: CINZA });
    escrever('Qtd.', 0, y, { tam: 8, fonte: negrito, cor: CINZA, direita: col.qtd });
    escrever('Un.', col.un - 30, y, { tam: 8, fonte: negrito, cor: CINZA });
    escrever('Preço un.', 0, y, { tam: 8, fonte: negrito, cor: CINZA, direita: col.preco });
    escrever('Total', 0, y, { tam: 8, fonte: negrito, cor: CINZA, direita: col.total });
    y -= 22;
  };
  cabecalhoTabela();
  itens.forEach((it, i) => {
    const linhas = quebrar(it.codigo ? `${it.descricao} (cód. ${it.codigo})` : it.descricao, normal, 9, larguraDesc);
    const extra = it.detalhe ? quebrar(it.automatico ? `${it.detalhe} (fixação calculada)` : it.detalhe, normal, 8, larguraDesc) : it.automatico ? quebrar('Fixação calculada pela área', normal, 8, larguraDesc) : [];
    const nLinhas = linhas.length + extra.length;
    const altura = (nLinhas - 1) * 11.5 + 22;
    garantir(altura, cabecalhoTabela);
    escrever(String(i + 1), col.item + 4, y, { tam: 9, cor: CINZA });
    linhas.forEach((l, j) => escrever(l, col.desc, y - j * 11.5, { tam: 9 }));
    extra.forEach((l, j) => escrever(l, col.desc, y - (linhas.length + j) * 11.5, { tam: 8, cor: CINZA }));
    escrever(formatarQuantidade(it.quantidade), 0, y, { tam: 9, direita: col.qtd });
    escrever(it.unidade, col.un - 30, y, { tam: 9, cor: CINZA });
    escrever(formatarMoeda(it.precoUnitarioCentavos), 0, y, { tam: 9, direita: col.preco });
    escrever(formatarMoeda(it.totalCentavos), 0, y, { tam: 9, fonte: negrito, direita: col.total });
    // Linha separadora entre o pé desta linha e o topo da próxima.
    const base = y - (nLinhas - 1) * 11.5;
    page.drawLine({ start: { x: MARGEM, y: base - 6 }, end: { x: A4[0] - MARGEM, y: base - 6 }, thickness: 0.5, color: LINHA });
    y -= altura;
  });

  // Totais
  garantir(80);
  y -= 6;
  const xRotulo = A4[0] - MARGEM - 200;
  const linhaTotal = (rotulo: string, valor: string, destaque = false) => {
    escrever(rotulo, xRotulo, y, { tam: destaque ? 11 : 9.5, fonte: destaque ? negrito : normal, cor: destaque ? TEXTO : CINZA });
    escrever(valor, 0, y, { tam: destaque ? 13 : 9.5, fonte: negrito, direita: col.total });
    y -= destaque ? 20 : 15;
  };
  if (o.desconto_centavos > 0) {
    linhaTotal('Subtotal', formatarMoeda(o.subtotal_centavos));
    linhaTotal(`Desconto (${formatarPercentual(o.desconto_bp)})`, `- ${formatarMoeda(o.desconto_centavos)}`);
  }
  y -= 6;
  page.drawRectangle({ x: xRotulo - 10, y: y - 8, width: col.total - xRotulo + 10, height: 26, color: rgb(0.96, 0.95, 0.93) });
  linhaTotal('Total', formatarMoeda(o.total_centavos), true);
  y -= 10;

  // Observações e condições
  const bloco = (titulo: string, texto: string) => {
    if (!texto.trim()) return;
    const linhas = quebrar(texto, normal, 9, LARGURA_UTIL);
    garantir(26 + Math.min(linhas.length, 3) * 12);
    escrever(titulo.toUpperCase(), MARGEM, y, { tam: 7.5, fonte: negrito, cor: CINZA });
    y -= 13;
    for (const l of linhas) {
      garantir(12);
      escrever(l, MARGEM, y, { tam: 9 });
      y -= 12;
    }
    y -= 8;
  };
  bloco('Observações', o.observacoes);
  bloco('Validade', textos.validade);
  bloco('Prazo de entrega', textos.prazoEntrega);
  bloco('Condições de pagamento', textos.condicoesPagamento);
  bloco('Garantia', textos.garantia);

  // Rodapé em todas as páginas: responsável e número da página.
  const rodape = resp ? `${resp.nome} · ${formatarTelefone(resp.telefone)}` : empresa!.nome;
  paginas.forEach((p, i) => {
    p.drawLine({ start: { x: MARGEM, y: MARGEM + 8 }, end: { x: A4[0] - MARGEM, y: MARGEM + 8 }, thickness: 0.5, color: LINHA });
    p.drawText(limpar(`Atendimento: ${rodape}`), { x: MARGEM, y: MARGEM - 6, size: 8, font: normal, color: CINZA });
    const pag = `Página ${i + 1} de ${paginas.length}`;
    p.drawText(pag, { x: A4[0] - MARGEM - normal.widthOfTextAtSize(pag, 8), y: MARGEM - 6, size: 8, font: normal, color: CINZA });
  });
  return doc.save();
}
