import { normalizarTelefone } from '@crm/core';
import { registro } from './auditoria';
import { codigoAleatorio, hmac, iguais } from './cripto';
import { temAcessoAlgum, usuarioPorId, usuarioPorTelefone, type LinhaUsuario } from './dados';
import { HttpErro, type Env } from './env';
import { assinarToken, verificarToken } from './token';
import { enviarCodigoWhatsapp } from './whatsapp';

export const VALIDADE_CODIGO_SEG = 5 * 60;
export const INTERVALO_REENVIO_MS = 60_000;
export const MAX_TENTATIVAS = 5;
export const VALIDADE_SESSAO_SEG = 7 * 24 * 60 * 60;

interface CodigoPendente {
  hash: string;
  expiraEm: number;
  enviadoEm: number;
  tentativas: number;
}

export interface UsuarioLogado extends LinhaUsuario {
  superadmin: boolean;
}

const chaveKv = (tel: string) => `otp:${tel}`;

function segredo(env: Env): string {
  if (!env.AUTH_SECRET) throw new HttpErro(503, 'AUTH_SECRET não configurado no servidor.');
  return env.AUTH_SECRET;
}

export function ehSuperadmin(env: Env, telefone: string): boolean {
  return (env.SUPERADMINS ?? '')
    .split(',')
    .map((t) => normalizarTelefone(t.trim()))
    .filter(Boolean)
    .includes(telefone);
}

/** Pode entrar quem é da equipe FloripaShort ou tem vínculo ativo com alguma empresa. */
async function podeEntrar(env: Env, telefone: string): Promise<boolean> {
  if (ehSuperadmin(env, telefone)) return true;
  const u = await usuarioPorTelefone(env.DB, telefone);
  return Boolean(u && (await temAcessoAlgum(env.DB, u.id)));
}

export async function solicitarCodigo(env: Env, telefoneDigitado: string, agora = Date.now()) {
  const telefone = normalizarTelefone(telefoneDigitado);
  if (!(await podeEntrar(env, telefone))) {
    throw new HttpErro(403, 'Este número não tem acesso. Peça ao responsável da sua empresa para cadastrar você.');
  }
  const atual = await env.CODIGOS.get<CodigoPendente>(chaveKv(telefone), 'json');
  if (atual && agora - atual.enviadoEm < INTERVALO_REENVIO_MS) {
    throw new HttpErro(429, 'Aguarde um minuto para pedir um novo código.');
  }
  const codigo = codigoAleatorio();
  await enviarCodigoWhatsapp(env, telefone, codigo);
  const pendente: CodigoPendente = {
    hash: await hmac(segredo(env), `${telefone}:${codigo}`),
    expiraEm: agora + VALIDADE_CODIGO_SEG * 1000,
    enviadoEm: agora,
    tentativas: 0,
  };
  await env.CODIGOS.put(chaveKv(telefone), JSON.stringify(pendente), { expirationTtl: VALIDADE_CODIGO_SEG });
  return { enviado: true as const, expiraEmSeg: VALIDADE_CODIGO_SEG };
}

export async function verificarCodigo(env: Env, telefoneDigitado: string, codigo: string, agora = Date.now()) {
  const telefone = normalizarTelefone(telefoneDigitado);
  const chave = chaveKv(telefone);
  const pendente = await env.CODIGOS.get<CodigoPendente>(chave, 'json');
  if (!pendente || pendente.expiraEm <= agora || !(await podeEntrar(env, telefone))) {
    await env.CODIGOS.delete(chave);
    throw new HttpErro(401, 'Código expirado. Peça um novo.');
  }
  const confere = iguais(await hmac(segredo(env), `${telefone}:${codigo}`), pendente.hash);
  if (!confere) {
    pendente.tentativas += 1;
    if (pendente.tentativas >= MAX_TENTATIVAS) {
      await env.CODIGOS.delete(chave);
      throw new HttpErro(401, 'Muitas tentativas. Peça um novo código.');
    }
    const restanteSeg = Math.max(60, Math.ceil((pendente.expiraEm - agora) / 1000));
    await env.CODIGOS.put(chave, JSON.stringify(pendente), { expirationTtl: restanteSeg });
    throw new HttpErro(401, 'Código incorreto.');
  }
  await env.CODIGOS.delete(chave);

  let usuario = await usuarioPorTelefone(env.DB, telefone);
  if (!usuario) {
    // Só chega aqui quem é superadmin e ainda não tinha cadastro.
    usuario = { id: crypto.randomUUID(), telefone, nome: 'Equipe FloripaShort' };
    await env.DB.prepare('INSERT INTO usuarios (id, telefone, nome) VALUES (?, ?, ?)')
      .bind(usuario.id, usuario.telefone, usuario.nome)
      .run();
  }
  await registro(env.DB, { empresaId: null, usuarioId: usuario.id, acao: 'login' }).run();
  return {
    token: await assinarToken(usuario.id, segredo(env), VALIDADE_SESSAO_SEG, agora),
    expiraEmSeg: VALIDADE_SESSAO_SEG,
  };
}

/** Valida o token e confere que a pessoa ainda existe e ainda tem acesso. */
export async function usuarioDoToken(env: Env, token: string): Promise<UsuarioLogado | null> {
  const payload = await verificarToken(token, segredo(env));
  if (!payload) return null;
  const u = await usuarioPorId(env.DB, payload.uid);
  if (!u) return null;
  const superadmin = ehSuperadmin(env, u.telefone);
  if (!superadmin && !(await temAcessoAlgum(env.DB, u.id))) return null;
  return { ...u, superadmin };
}
