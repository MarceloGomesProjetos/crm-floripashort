// Tipos e regras usados pelo app e pela API. Nada aqui depende de Cloudflare ou React.

export const PAPEIS = ['dono', 'gestor', 'vendedor'] as const;
export type Papel = (typeof PAPEIS)[number];

export const NOME_PAPEL: Record<Papel, string> = {
  dono: 'Dono',
  gestor: 'Gestor',
  vendedor: 'Vendedor',
};

export const PLANOS = {
  essencial: { nome: 'Essencial', usuarios: 3, mensalidade: 197 },
  profissional: { nome: 'Profissional', usuarios: 8, mensalidade: 397 },
  integrado: { nome: 'Integrado', usuarios: 15, mensalidade: 697 },
} as const;
export type Plano = keyof typeof PLANOS;
export const ehPlano = (v: unknown): v is Plano => typeof v === 'string' && v in PLANOS;
export const ehPapel = (v: unknown): v is Papel => typeof v === 'string' && (PAPEIS as readonly string[]).includes(v);

export type StatusEmpresa = 'ativa' | 'suspensa';

/** Textos fixos da proposta, configurados por empresa. */
export interface TextosProposta {
  validade: string;
  prazoEntrega: string;
  condicoesPagamento: string;
  garantia: string;
}

export const TEXTOS_PROPOSTA_PADRAO: TextosProposta = {
  validade: 'Proposta válida por 15 dias.',
  prazoEntrega: 'Entrega em até 30 dias após a confirmação do pedido.',
  condicoesPagamento: '50% na confirmação e 50% na entrega.',
  garantia: 'Garantia de fábrica.',
};

export interface Empresa {
  id: string;
  nome: string;
  slug: string;
  plano: Plano;
  status: StatusEmpresa;
  cor: string;
  logoUrl: string | null;
  textosProposta: TextosProposta;
  criadoEm: string;
}

/** Empresa como aparece para quem está logado (com o papel da pessoa nela). */
export interface MinhaEmpresa {
  id: string;
  nome: string;
  status: StatusEmpresa;
  papel: Papel;
  cor: string;
}

export interface Membro {
  usuarioId: string;
  nome: string;
  telefone: string;
  papel: Papel;
  ativo: boolean;
  codigoOmie: number | null;
  criadoEm: string;
}

export interface Eu {
  id: string;
  nome: string;
  telefone: string;
  superadmin: boolean;
  empresas: MinhaEmpresa[];
}

export interface EmpresaAdmin extends Empresa {
  usuariosAtivos: number;
}

export interface RegistroAuditoria {
  id: number;
  acao: string;
  usuarioNome: string | null;
  detalhes: Record<string, unknown>;
  criadoEm: string;
}

/** Telefone só com dígitos e DDI 55: "(48) 99999-0000" → "5548999990000". */
export function normalizarTelefone(valor: string): string {
  const d = valor.replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) return `55${d}`;
  return d;
}

export function telefoneValido(valor: unknown): valor is string {
  if (typeof valor !== 'string') return false;
  const d = normalizarTelefone(valor);
  return /^55\d{10,11}$/.test(d);
}

/** "5548999990000" → "(48) 99999-0000". */
export function formatarTelefone(tel: string): string {
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(tel);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : tel;
}

/** "Madeiras São João Ltda" → "madeiras-sao-joao-ltda". */
export function gerarSlug(nome: string): string {
  return nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export const corValida = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);

/** Quem pode gerenciar quem: dono gerencia todos; gestor só vendedores. */
export function podeGerenciar(quem: Papel, alvo: Papel): boolean {
  if (quem === 'dono') return true;
  if (quem === 'gestor') return alvo === 'vendedor';
  return false;
}

// ---------------------------------------------------------------------------
// Fase B: núcleo do CRM (clientes, contatos, funil, tarefas, linha do tempo).
// ---------------------------------------------------------------------------

/** Fuso usado em agenda, lembretes e alertas (Brasília, sem horário de verão desde 2019). */
export const FUSO_MINUTOS = -180;

/** Data local (Brasília) no formato AAAA-MM-DD. */
export function hojeLocal(agora: Date = new Date()): string {
  return new Date(agora.getTime() + FUSO_MINUTOS * 60_000).toISOString().slice(0, 10);
}

/** Soma dias a uma data AAAA-MM-DD. */
export function somarDias(data: string, dias: number): string {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export const dataValida = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
export const horaValida = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/** Dias inteiros entre um instante ISO e agora (para "parada há X dias"). */
export function diasDesde(iso: string, agora: Date = new Date()): number {
  return Math.max(0, Math.floor((agora.getTime() - Date.parse(iso)) / 86_400_000));
}

export function apenasDigitos(v: string): string {
  return v.replace(/\D/g, '');
}

/** Valida CPF (11 dígitos) ou CNPJ (14 dígitos) pelos dígitos verificadores. */
export function documentoValido(valor: string): boolean {
  const d = apenasDigitos(valor);
  if (d.length === 11) {
    if (/^(\d)\1+$/.test(d)) return false;
    const calc = (n: number) => {
      let s = 0;
      for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i);
      const r = (s * 10) % 11;
      return r === 10 ? 0 : r;
    };
    return calc(9) === Number(d[9]) && calc(10) === Number(d[10]);
  }
  if (d.length === 14) {
    if (/^(\d)\1+$/.test(d)) return false;
    const calc = (n: number) => {
      const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
      const s = pesos.reduce((acc, p, i) => acc + p * Number(d[i]), 0);
      const r = s % 11;
      return r < 2 ? 0 : 11 - r;
    };
    return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
  }
  return false;
}

/** "12345678000195" → "12.345.678/0001-95"; "12345678909" → "123.456.789-09". */
export function formatarDocumento(doc: string): string {
  const d = apenasDigitos(doc);
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return doc;
}

/** Centavos → "R$ 1.234,56". */
export function formatarMoeda(centavos: number): string {
  return (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** "1.234,56", "1234.56", "R$ 1.234" → centavos. Devolve null se não entender. */
export function lerMoeda(texto: string): number | null {
  let t = texto.replace(/[R$\s]/g, '');
  if (!t) return null;
  if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  else t = t.replace(/,/g, '');
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

export type TipoCliente = 'pj' | 'pf';

export interface Contato {
  id: string;
  clienteId: string;
  nome: string;
  cargo: string;
  telefone: string;
  email: string;
}

export interface Cliente {
  id: string;
  tipo: TipoCliente;
  nome: string;
  documento: string;
  telefone: string;
  email: string;
  cidade: string;
  uf: string;
  observacoes: string;
  responsavelId: string | null;
  responsavelNome: string | null;
  criadoEm: string;
}

export interface ClienteDetalhe extends Cliente {
  contatos: Contato[];
}

export interface EtapaFunil {
  id: string;
  nome: string;
  ordem: number;
}

export const ETAPAS_PADRAO = ['Primeiro contato', 'Visita / diagnóstico', 'Proposta enviada', 'Negociação'];

export const MOTIVOS_PERDA = ['Preço', 'Prazo de entrega', 'Escolheu concorrente', 'Sem retorno do cliente', 'Desistiu da compra', 'Outro'];

export type StatusOportunidade = 'aberta' | 'ganha' | 'perdida';

export interface Oportunidade {
  id: string;
  clienteId: string;
  clienteNome: string;
  titulo: string;
  valorCentavos: number;
  etapaId: string;
  status: StatusOportunidade;
  previsaoFechamento: string | null;
  motivoPerda: string | null;
  responsavelId: string;
  responsavelNome: string;
  ultimaAtividadeEm: string;
  fechadoEm: string | null;
  criadoEm: string;
}

export interface Tarefa {
  id: string;
  titulo: string;
  descricao: string;
  data: string;
  hora: string | null;
  responsavelId: string;
  responsavelNome: string;
  clienteId: string | null;
  clienteNome: string | null;
  oportunidadeId: string | null;
  oportunidadeTitulo: string | null;
  concluidaEm: string | null;
  criadoEm: string;
}

export interface Agenda {
  hoje: string;
  atrasadas: Tarefa[];
  doDia: Tarefa[];
  proximas: Tarefa[];
  paradas: Oportunidade[];
  diasAlerta: number;
}

export interface EventoLinhaTempo {
  id: number;
  tipo: string;
  texto: string;
  usuarioNome: string | null;
  oportunidadeId: string | null;
  criadoEm: string;
}

export interface ResultadoImportacao {
  criados: number;
  duplicados: { linha: number; nome: string; motivo: string }[];
  erros: { linha: number; motivo: string }[];
}

/** Colunas reconhecidas na importação (cabeçalho da planilha, sem acento e minúsculo). */
export const COLUNAS_IMPORTACAO: Record<string, keyof Pick<Cliente, 'nome' | 'documento' | 'telefone' | 'email' | 'cidade' | 'uf' | 'observacoes'> | 'contato'> = {
  nome: 'nome',
  cliente: 'nome',
  'razao social': 'nome',
  empresa: 'nome',
  cnpj: 'documento',
  cpf: 'documento',
  'cpf/cnpj': 'documento',
  documento: 'documento',
  telefone: 'telefone',
  celular: 'telefone',
  whatsapp: 'telefone',
  fone: 'telefone',
  email: 'email',
  'e-mail': 'email',
  cidade: 'cidade',
  municipio: 'cidade',
  uf: 'uf',
  estado: 'uf',
  observacoes: 'observacoes',
  observacao: 'observacoes',
  obs: 'observacoes',
  contato: 'contato',
};

/** Normaliza texto de cabeçalho: "Razão Social " → "razao social". */
export function normalizarCabecalho(t: string): string {
  return t.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
}

/**
 * Lê uma planilha colada (Tab) ou salva como CSV (vírgula ou ponto e vírgula), respeitando aspas.
 * Devolve as linhas como listas de células.
 */
export function lerPlanilha(texto: string): string[][] {
  const limpo = texto.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const primeira = limpo.split('\n', 1)[0] ?? '';
  const sep = primeira.includes('\t') ? '\t' : (primeira.match(/;/g)?.length ?? 0) >= (primeira.match(/,/g)?.length ?? 0) ? ';' : ',';
  const linhas: string[][] = [];
  let linha: string[] = [];
  let celula = '';
  let aspas = false;
  for (let i = 0; i < limpo.length; i++) {
    const ch = limpo[i];
    if (aspas) {
      if (ch === '"' && limpo[i + 1] === '"') {
        celula += '"';
        i++;
      } else if (ch === '"') aspas = false;
      else celula += ch;
    } else if (ch === '"' && celula === '') aspas = true;
    else if (ch === sep) {
      linha.push(celula.trim());
      celula = '';
    } else if (ch === '\n') {
      linha.push(celula.trim());
      if (linha.some((c) => c)) linhas.push(linha);
      linha = [];
      celula = '';
    } else celula += ch;
  }
  linha.push(celula.trim());
  if (linha.some((c) => c)) linhas.push(linha);
  return linhas;
}

// ---------------------------------------------------------------------------
// Fase C: catálogo, orçamentos, aprovação de desconto e WhatsApp.
// ---------------------------------------------------------------------------

/** Percentual guardado em centésimos de ponto (bp): 500 = 5%, 750 = 7,5%. */
export type PontosBase = number;

/** Desconto máximo sem aprovação, por papel (dono não tem limite). Padrão de empresa nova. */
export const LIMITES_DESCONTO_PADRAO = { vendedor: 500, gestor: 1000 } as const;

export interface LimitesDesconto {
  vendedor: PontosBase;
  gestor: PontosBase;
}

/** Limite de desconto sem aprovação de cada papel. Dono: sem limite (10000 = 100%). */
export function limiteDoPapel(papel: Papel, limites: LimitesDesconto): PontosBase {
  return papel === 'dono' ? 10000 : limites[papel];
}

/** 750 → "7,5%". */
export function formatarPercentual(bp: number): string {
  return `${(bp / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
}

/** "7,5", "7.5%", "10" → 750, 1000. Null se não entender ou passar de 100%. */
export function lerPercentual(texto: string): number | null {
  const t = texto.replace(/[%\s]/g, '').replace(',', '.');
  if (!t) return 0;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n * 100);
}

/** "2,5" → 2.5. Até 3 casas (m², metros). Null se não for número positivo. */
export function lerQuantidade(texto: string): number | null {
  const bruto = texto.trim();
  const t = (bruto.includes(',') ? bruto.replace(/\./g, '') : bruto).replace(',', '.');
  const n = Number(t);
  if (!t || !Number.isFinite(n) || n <= 0 || n > 1_000_000) return null;
  return Math.round(n * 1000) / 1000;
}

export function formatarQuantidade(q: number): string {
  return q.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
}

export interface Produto {
  id: string;
  codigo: string;
  nome: string;
  unidade: string;
  precoCentavos: number;
  categoria: string;
  descricao: string;
  ativo: boolean;
  atualizadoEm: string;
  /** Largura útil da peça em mm (réguas, painéis). Null quando não se aplica. */
  larguraMm: number | null;
  /** Comprimento padrão da peça em mm. */
  comprimentoMm: number | null;
  /** Código (no catálogo) do clipe da fixação oculta. Vazio = sem fixação automática. */
  clipeCodigo: string;
  /** Código (no catálogo) do parafuso do clipe (um por clipe). */
  parafusoCodigo: string;
  /** Junta entre peças (mm). */
  juntaMm: number;
  /** Espaçamento entre os apoios da estrutura (mm). */
  apoioMm: number;
}

export const STATUS_ORCAMENTO = ['rascunho', 'aguardando', 'enviado', 'aceito', 'recusado'] as const;
export type StatusOrcamento = (typeof STATUS_ORCAMENTO)[number];

export const NOME_STATUS_ORCAMENTO: Record<StatusOrcamento, string> = {
  rascunho: 'Pronto para enviar',
  aguardando: 'Aguardando aprovação',
  enviado: 'Enviado',
  aceito: 'Aceito',
  recusado: 'Recusado pelo cliente',
};

/** Item como chega do app (antes de calcular). */
export interface ItemEntrada {
  produtoId: string | null;
  codigo: string;
  descricao: string;
  unidade: string;
  quantidade: number;
  precoUnitarioCentavos: number;
  /** Preço do catálogo no momento (para medir o desconto real). Item avulso: igual ao preço unitário. */
  precoTabelaCentavos: number;
  /** Item calculado pelo Cellos (clipes e parafusos da fixação). O editor recalcula sozinho. */
  automatico?: boolean;
}

export interface ItemOrcamento extends ItemEntrada {
  id: string;
  totalCentavos: number;
  automatico: boolean;
  /** Informação extra calculada (ex.: "≈ 23 peças de 3,66 m"). Sai no PDF. */
  detalhe: string;
}

export interface Totais {
  /** Soma dos itens com o preço praticado. */
  subtotalCentavos: number;
  descontoCentavos: number;
  totalCentavos: number;
  /** Soma dos itens a preço de tabela. */
  tabelaCentavos: number;
  /** Desconto real sobre a tabela (preço mexido + desconto geral). É ele que decide se precisa de aprovação. */
  descontoEfetivoBp: number;
}

export const totalItem = (quantidade: number, precoCentavos: number) => Math.round(quantidade * precoCentavos);

export function calcularTotais(itens: Pick<ItemEntrada, 'quantidade' | 'precoUnitarioCentavos' | 'precoTabelaCentavos'>[], descontoBp: number): Totais {
  const subtotal = itens.reduce((s, i) => s + totalItem(i.quantidade, i.precoUnitarioCentavos), 0);
  const tabela = itens.reduce((s, i) => s + totalItem(i.quantidade, i.precoTabelaCentavos), 0);
  const desconto = Math.round((subtotal * descontoBp) / 10000);
  const total = subtotal - desconto;
  const efetivo = tabela > 0 ? Math.max(0, Math.round(((tabela - total) * 10000) / tabela)) : 0;
  return { subtotalCentavos: subtotal, descontoCentavos: desconto, totalCentavos: total, tabelaCentavos: tabela, descontoEfetivoBp: efetivo };
}

export type StatusAprovacao = 'pendente' | 'aprovada' | 'recusada' | 'cancelada';

export interface AprovacaoDesconto {
  id: string;
  orcamentoId: string;
  orcamentoNumero: number;
  clienteNome: string;
  solicitanteNome: string;
  descontoBp: number;
  totalCentavos: number;
  status: StatusAprovacao;
  decididoPorNome: string | null;
  decididoEm: string | null;
  criadoEm: string;
}

export interface OrcamentoResumo {
  id: string;
  numero: number;
  clienteId: string;
  clienteNome: string;
  oportunidadeId: string | null;
  oportunidadeTitulo: string | null;
  responsavelId: string;
  responsavelNome: string;
  status: StatusOrcamento;
  totalCentavos: number;
  descontoEfetivoBp: number;
  validade: string;
  enviadoEm: string | null;
  atualizadoEm: string;
  criadoEm: string;
}

export interface Orcamento extends OrcamentoResumo, Totais {
  descontoBp: number;
  /** Maior desconto efetivo já aprovado para este orçamento (0 se nenhum). */
  descontoAprovadoBp: number;
  observacoes: string;
  itens: ItemOrcamento[];
  aprovacao: AprovacaoDesconto | null;
  /** Endereço público do PDF (para mandar ao cliente). */
  linkPdf: string;
}

/** Configuração de WhatsApp da empresa como o app vê (o token nunca volta). */
export interface WhatsappEmpresa {
  configurado: boolean;
  phoneNumberId: string;
  template: string;
}

/** Colunas reconhecidas na importação do catálogo. */
export type CampoProduto = keyof Pick<Produto, 'codigo' | 'nome' | 'unidade' | 'precoCentavos' | 'categoria' | 'descricao' | 'larguraMm' | 'comprimentoMm' | 'clipeCodigo' | 'parafusoCodigo' | 'juntaMm' | 'apoioMm'>;
export const COLUNAS_PRODUTO: Record<string, CampoProduto> = {
  codigo: 'codigo',
  cod: 'codigo',
  sku: 'codigo',
  referencia: 'codigo',
  ref: 'codigo',
  nome: 'nome',
  produto: 'nome',
  item: 'nome',
  descricao: 'nome',
  unidade: 'unidade',
  un: 'unidade',
  und: 'unidade',
  medida: 'unidade',
  preco: 'precoCentavos',
  'preco unitario': 'precoCentavos',
  'preco de venda': 'precoCentavos',
  valor: 'precoCentavos',
  'valor unitario': 'precoCentavos',
  categoria: 'categoria',
  grupo: 'categoria',
  linha: 'categoria',
  detalhes: 'descricao',
  observacao: 'descricao',
  observacoes: 'descricao',
  largura: 'larguraMm',
  'largura (mm)': 'larguraMm',
  'largura mm': 'larguraMm',
  comprimento: 'comprimentoMm',
  'comprimento (mm)': 'comprimentoMm',
  'comprimento mm': 'comprimentoMm',
  clipe: 'clipeCodigo',
  'codigo do clipe': 'clipeCodigo',
  parafuso: 'parafusoCodigo',
  'codigo do parafuso': 'parafusoCodigo',
  junta: 'juntaMm',
  'junta (mm)': 'juntaMm',
  apoio: 'apoioMm',
  'apoio (mm)': 'apoioMm',
  'espacamento dos apoios': 'apoioMm',
};

export interface ResultadoImportacaoProdutos {
  criados: number;
  atualizados: number;
  erros: { linha: number; motivo: string }[];
}

/** Texto da mensagem de WhatsApp com a proposta (usado no envio pelo celular do vendedor). */
export function textoPropostaWhatsapp(p: { contato: string; empresa: string; numero: number; total: number; link: string }): string {
  const primeiro = p.contato.trim().split(/\s+/)[0] || '';
  return `Olá${primeiro ? `, ${primeiro}` : ''}! Segue a proposta nº ${p.numero} da ${p.empresa}, no valor de ${formatarMoeda(p.total)}.\n\n${p.link}\n\nQualquer dúvida, estou à disposição.`;
}

// ---------------------------------------------------------------------------
// Fase D: medidas e fixação por produto, painel de vendas, Omie e implantação.
// ---------------------------------------------------------------------------

/** Medidas e fixação de um produto (o que o cálculo precisa). */
export type MedidasProduto = Pick<Produto, 'unidade' | 'larguraMm' | 'comprimentoMm' | 'clipeCodigo' | 'parafusoCodigo' | 'juntaMm' | 'apoioMm'>;

/** Unidade de área ("m²", "m2", "M2"). */
export const ehUnidadeArea = (u: string) => /^m(²|2)$/i.test(u.trim());

/**
 * Área em m² coberta por uma quantidade: na unidade m² é a própria quantidade;
 * por peça, quantidade × largura × comprimento. Null quando não dá para saber.
 */
export function areaDoItem(p: MedidasProduto, quantidade: number): number | null {
  if (ehUnidadeArea(p.unidade)) return quantidade;
  if (p.larguraMm && p.comprimentoMm && /^(p[çc]|pe[çc]a|un|unid|barra|r[ée]gua)/i.test(p.unidade.trim())) {
    return (quantidade * p.larguraMm * p.comprimentoMm) / 1e6;
  }
  return null;
}

/** Peças inteiras para cobrir a área (sem perda). Null sem largura e comprimento. */
export function pecasNecessarias(areaM2: number, larguraMm: number | null, comprimentoMm: number | null): number | null {
  if (!larguraMm || !comprimentoMm || areaM2 <= 0) return null;
  return Math.ceil(areaM2 / ((larguraMm * comprimentoMm) / 1e6) - 1e-9);
}

/** Clipes por m²: um em cada cruzamento peça × apoio da estrutura. (1 ÷ (largura + junta)) × (1 ÷ apoio), em metros. */
export function clipesPorM2(p: Pick<MedidasProduto, 'larguraMm' | 'juntaMm' | 'apoioMm'>): number | null {
  if (!p.larguraMm || p.larguraMm <= 0 || !p.apoioMm || p.apoioMm <= 0) return null;
  return 1 / ((p.larguraMm + (p.juntaMm || 0)) / 1000) / (p.apoioMm / 1000);
}

/** "≈ 23 peças de 3,66 m" para itens vendidos por m² com medida conhecida. */
export function detalheDoItem(p: MedidasProduto, quantidade: number): string {
  if (!ehUnidadeArea(p.unidade)) return '';
  const pecas = pecasNecessarias(quantidade, p.larguraMm, p.comprimentoMm);
  if (!pecas) return '';
  const comp = (p.comprimentoMm! / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  return `≈ ${pecas} peça${pecas > 1 ? 's' : ''} de ${comp} m`;
}

export interface LinhaFixacao {
  /** Código do clipe ou parafuso no catálogo. */
  codigo: string;
  tipo: 'clipe' | 'parafuso';
  quantidade: number;
}

/**
 * Fixação oculta somada para o orçamento todo: para cada peça com clipe definido,
 * clipes = arredonda para cima (área × clipes por m²) e um parafuso por clipe. Itens iguais se somam.
 */
export function calcularFixacao(itens: { produto: MedidasProduto | null | undefined; quantidade: number }[]): LinhaFixacao[] {
  const soma = new Map<string, LinhaFixacao>();
  const somar = (codigo: string, tipo: LinhaFixacao['tipo'], q: number) => {
    const chave = `${tipo}:${codigo}`;
    const atual = soma.get(chave);
    if (atual) atual.quantidade += q;
    else soma.set(chave, { codigo, tipo, quantidade: q });
  };
  for (const { produto: p, quantidade } of itens) {
    if (!p?.clipeCodigo) continue;
    const area = areaDoItem(p, quantidade);
    const porM2 = clipesPorM2(p);
    if (area === null || porM2 === null || area <= 0) continue;
    const clipes = Math.ceil(area * porM2 - 1e-9);
    somar(p.clipeCodigo, 'clipe', clipes);
    if (p.parafusoCodigo) somar(p.parafusoCodigo, 'parafuso', clipes);
  }
  return [...soma.values()];
}

/** Lê um número inteiro de milímetros ("155", "155 mm", "0,155 m" não). Null se vazio. */
export function lerMilimetros(v: unknown): number | null | undefined {
  if (v === undefined || v === null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/mm/i, '').trim().replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0 || n > 100_000) return undefined;
  return Math.round(n);
}

// --- Painel de vendas ---------------------------------------------------------

/** "2026-12" → limites do mês em UTC, considerando o horário de Brasília. */
export function limitesDoMes(mes: string): { de: string; ate: string } {
  const [a, m] = mes.split('-').map(Number);
  const de = new Date(Date.UTC(a, m - 1, 1) - FUSO_MINUTOS * 60_000);
  const ate = new Date(Date.UTC(a, m, 1) - FUSO_MINUTOS * 60_000);
  return { de: de.toISOString(), ate: ate.toISOString() };
}

export const mesValido = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);

/** "2026-12" → "dezembro de 2026". */
export function nomeDoMes(mes: string): string {
  const [a, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, 15)).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export interface PainelVendas {
  mes: string;
  /** Oportunidades abertas agora, por etapa. */
  funil: { etapaId: string; nome: string; quantidade: number; valorCentavos: number }[];
  /** Das oportunidades criadas no mês: quantas chegaram a cada etapa (ou foram ganhas). */
  conversao: { etapaId: string; nome: string; chegaram: number; taxaBp: number }[];
  resumo: {
    criadas: number;
    ganhas: number;
    perdidas: number;
    valorGanhoCentavos: number;
    ticketMedioCentavos: number;
    /** Ganhas ÷ (ganhas + perdidas) no mês. */
    taxaFechamentoBp: number;
  };
  previsao: {
    /** Já ganho no mês. */
    ganhoCentavos: number;
    /** Abertas com previsão de fechamento no mês. */
    abertoCentavos: number;
    abertas: number;
    /** Abertas com previsão vencida (antes de hoje) e ainda sem fechar. */
    atrasadas: number;
  };
  ranking: { usuarioId: string; nome: string; ganhas: number; valorCentavos: number; abertas: number; valorAbertoCentavos: number }[];
  motivosPerda: { motivo: string; quantidade: number }[];
  /** Só nos planos com orçamentos. */
  propostas: { enviadas: number; aceitas: number; valorEnviadoCentavos: number } | null;
  /** Meses anteriores (para o gráfico de barras): valor ganho por mês. */
  historico: { mes: string; valorCentavos: number; ganhas: number }[];
}

// --- Integração Omie ----------------------------------------------------------

export type EntidadeEnvio = 'cliente' | 'oportunidade' | 'pedido';
export type StatusEnvio = 'pendente' | 'ok' | 'erro';

export interface ConfigOmie {
  /** Conta corrente padrão do pedido de venda (nCodCC). */
  contaCorrente: number | null;
  /** Categoria de receita do pedido (ex.: "1.01.01"). */
  categoria: string;
  /** Envia o pedido de venda ao ganhar (senão, só cliente e oportunidade). */
  enviarPedido: boolean;
  /** Etapa do pedido no Omie ("10" = proposta/orçamento, "20" = separar estoque...). */
  etapaPedido: string;
}

export const CONFIG_OMIE_PADRAO: ConfigOmie = { contaCorrente: null, categoria: '1.01.01', enviarPedido: true, etapaPedido: '10' };

export interface IntegracaoOmie {
  configurada: boolean;
  ativo: boolean;
  /** App key (mostrada pela metade). */
  chave: string;
  config: ConfigOmie;
  pendentes: number;
  erros: number;
}

export interface EnvioIntegracao {
  id: string;
  entidade: EntidadeEnvio;
  entidadeId: string;
  descricao: string;
  status: StatusEnvio;
  tentativas: number;
  codigoExterno: string | null;
  erro: string | null;
  atualizadoEm: string;
}

export const NOME_ENTIDADE_ENVIO: Record<EntidadeEnvio, string> = { cliente: 'Cliente', oportunidade: 'Oportunidade', pedido: 'Pedido de venda' };

// --- Implantação e configuração (Painel FloripaShort) --------------------------

export interface ItemChecklist {
  chave: string;
  titulo: string;
  ok: boolean;
  /** Obrigatório para o piloto (false = recomendado). */
  obrigatorio: boolean;
  detalhe: string;
}

export interface ResultadoImportacaoEquipe {
  criados: number;
  atualizados: number;
  erros: { linha: number; motivo: string }[];
}
