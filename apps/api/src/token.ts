import { base64url, deBase64url, hmac, hmacConfere } from './cripto';

/** Sessão: base64url(payload).HMAC-SHA256. A empresa não vai no token: vem no cabeçalho X-Empresa e é conferida a cada chamada. */
export interface PayloadToken {
  uid: string;
  exp: number; // epoch em segundos
}

export async function assinarToken(uid: string, segredo: string, validadeSeg: number, agora = Date.now()) {
  const payload: PayloadToken = { uid, exp: Math.floor(agora / 1000) + validadeSeg };
  const corpo = base64url(new TextEncoder().encode(JSON.stringify(payload)));
  return `${corpo}.${await hmac(segredo, corpo)}`;
}

export async function verificarToken(token: string, segredo: string, agora = Date.now()): Promise<PayloadToken | null> {
  const [corpo, assinatura, ...resto] = token.split('.');
  if (!corpo || !assinatura || resto.length) return null;
  if (!(await hmacConfere(segredo, corpo, assinatura))) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(deBase64url(corpo))) as PayloadToken;
    if (typeof payload.uid !== 'string' || typeof payload.exp !== 'number' || payload.exp * 1000 <= agora) return null;
    return payload;
  } catch {
    return null;
  }
}
