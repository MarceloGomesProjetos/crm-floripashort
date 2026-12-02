/**
 * URL da API (Worker crm-api). VITE_API_URL sobrescreve. Sem ela, em produção o app deduz a API pelo próprio endereço:
 * - crm-web.<conta>.workers.dev (ou <versão>-crm-web.<conta>.workers.dev) → crm-api.<conta>.workers.dev;
 * - domínio próprio: <nome>.<domínio> → <nome>-api.<domínio> (cellos.floripashort.com.br → cellos-api.floripashort.com.br).
 */
export function urlDaApi(host: string, origem: string): string {
  const m = /^(?:[a-z0-9-]+-)?crm-web\.([a-z0-9-]+\.workers\.dev)$/i.exec(host);
  if (m) return `https://crm-api.${m[1]}`;
  const d = /^([a-z0-9-]+)\.([a-z0-9-]+\.[a-z0-9.-]+)$/i.exec(host);
  if (d && !/workers\.dev$|pages\.dev$/i.test(host) && !/^\d+\./.test(host)) return `https://${d[1]}-api.${d[2]}`;
  return origem;
}
function urlPadrao(): string {
  if (!import.meta.env.PROD) return 'http://localhost:8787';
  return urlDaApi(location.hostname, location.origin);
}
export const BASE_URL = (import.meta.env.VITE_API_URL || urlPadrao()).replace(/\/$/, '');

const CHAVE_TOKEN = 'crm.token';
const CHAVE_EMPRESA = 'crm.empresa';

function ler(chave: string): string | null {
  try {
    return localStorage.getItem(chave);
  } catch {
    return null;
  }
}
function gravar(chave: string, valor: string | null) {
  try {
    if (valor) localStorage.setItem(chave, valor);
    else localStorage.removeItem(chave);
  } catch {
    // armazenamento bloqueado: vale só nesta aba
  }
}

let token = ler(CHAVE_TOKEN);
let empresaId = ler(CHAVE_EMPRESA);
let aoExpirar: () => void = () => {};

export const sessao = {
  get token() {
    return token;
  },
  get empresaId() {
    return empresaId;
  },
  entrar(t: string) {
    token = t;
    gravar(CHAVE_TOKEN, t);
  },
  escolherEmpresa(id: string | null) {
    empresaId = id;
    gravar(CHAVE_EMPRESA, id);
  },
  sair() {
    token = null;
    gravar(CHAVE_TOKEN, null);
  },
  aoExpirar(fn: () => void) {
    aoExpirar = fn;
  },
};

export class ErroApi extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Corpo completo da resposta de erro (ex.: lista de duplicados no 409 de clientes). */
    readonly dados: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export async function api<T>(metodo: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', rota: string, corpo?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (corpo !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (empresaId) headers['X-Empresa'] = empresaId;
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${rota}`, { method: metodo, headers, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
  } catch {
    throw new ErroApi(0, 'Sem conexão com o servidor. Verifique a internet.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = Array.isArray(data.message) ? data.message.join(' ') : data.message;
    if (res.status === 401 && token) {
      sessao.sair();
      aoExpirar();
    }
    throw new ErroApi(res.status, msg || 'Falha de comunicação com o servidor.', data);
  }
  return data as T;
}
