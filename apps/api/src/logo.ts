// Logo enviado pelo dono, guardado no KV (imagens pequenas, sem precisar de R2). Servido em /logo/<empresaId>.
import { deBase64url } from './cripto';
import type { Env } from './env';

export const TAMANHO_MAX_LOGO = 400_000;
const chave = (empresaId: string) => `logo:${empresaId}`;

/** Tipo da imagem pelos primeiros bytes (só PNG e JPEG, que entram no PDF). */
export function tipoImagem(bytes: Uint8Array): 'image/png' | 'image/jpeg' | null {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  return null;
}

/** "data:image/png;base64,...." → bytes. */
export function lerDataUrl(v: unknown): Uint8Array | null {
  if (typeof v !== 'string') return null;
  const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(v);
  if (!m) return null;
  try {
    return deBase64url(m[2].replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_'));
  } catch {
    return null;
  }
}

export async function gravarLogo(env: Env, empresaId: string, bytes: Uint8Array, tipo: string) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  await env.CODIGOS.put(chave(empresaId), JSON.stringify({ tipo, b64: btoa(bin) }));
}

export async function lerLogo(env: Env, empresaId: string): Promise<{ tipo: string; bytes: Uint8Array } | null> {
  const v = await env.CODIGOS.get<{ tipo: string; b64: string }>(chave(empresaId), 'json');
  if (!v) return null;
  return { tipo: v.tipo, bytes: Uint8Array.from(atob(v.b64), (ch) => ch.charCodeAt(0)) };
}

export const apagarLogo = (env: Env, empresaId: string) => env.CODIGOS.delete(chave(empresaId));
