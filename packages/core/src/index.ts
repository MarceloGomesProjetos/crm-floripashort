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
