const enc = new TextEncoder();

export function base64url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (const b of arr) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function deBase64url(texto: string): Uint8Array {
  const b64 = texto.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((texto.length + 3) % 4);
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function chave(segredo: string) {
  return crypto.subtle.importKey('raw', enc.encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ]);
}

export async function hmac(segredo: string, dado: string): Promise<string> {
  return base64url(await crypto.subtle.sign('HMAC', await chave(segredo), enc.encode(dado)));
}

/** Verificação em tempo constante (crypto.subtle.verify). */
export async function hmacConfere(segredo: string, dado: string, assinatura: string): Promise<boolean> {
  try {
    return await crypto.subtle.verify('HMAC', await chave(segredo), deBase64url(assinatura), enc.encode(dado));
  } catch {
    return false;
  }
}

export function codigoAleatorio(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  return n.toString().padStart(6, '0');
}

/** Compara duas strings em tempo constante. */
export function iguais(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// --- Cifra de segredos guardados no banco (token do WhatsApp de cada empresa) ---------------------
// AES-GCM com chave derivada do AUTH_SECRET: quem lê o banco sem o segredo do Worker não lê o token.

async function chaveCifra(segredo: string) {
  const bruto = await crypto.subtle.digest('SHA-256', enc.encode(`cellos-cifra:${segredo}`));
  return crypto.subtle.importKey('raw', bruto, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function cifrar(segredo: string, texto: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await chaveCifra(segredo), enc.encode(texto));
  return `${base64url(iv)}.${base64url(ct)}`;
}

export async function decifrar(segredo: string, cifrado: string): Promise<string | null> {
  try {
    const [iv, ct] = cifrado.split('.');
    const claro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deBase64url(iv) }, await chaveCifra(segredo), deBase64url(ct));
    return new TextDecoder().decode(claro);
  } catch {
    return null;
  }
}

/** HMAC-SHA256 em hexadecimal (assinatura dos webhooks da Meta). */
export async function hmacHex(segredo: string, dado: ArrayBuffer): Promise<string> {
  const sig = await crypto.subtle.sign('HMAC', await chave(segredo), dado);
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Texto aleatório para links públicos (32 bytes). */
export function tokenAleatorio(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}
