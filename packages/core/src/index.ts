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
