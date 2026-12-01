// Middlewares que decidem quem acessa o quê. Toda rota de dados de empresa passa por exigeEmpresa.
import type { Papel, Plano } from '@crm/core';
import type { Context, MiddlewareHandler } from 'hono';
import { usuarioDoToken, type UsuarioLogado } from './auth';
import { vinculo } from './dados';
import { HttpErro, type Env } from './env';

export interface ContextoEmpresa {
  empresaId: string;
  papel: Papel;
  plano: Plano;
}

export type AppTipos = {
  Bindings: Env;
  Variables: { usuario: UsuarioLogado; ctx: ContextoEmpresa };
};
export type Ctx = Context<AppTipos>;

export const exigeLogin: MiddlewareHandler<AppTipos> = async (c, next) => {
  const [tipo, token] = (c.req.header('Authorization') ?? '').split(' ');
  const usuario = tipo === 'Bearer' && token ? await usuarioDoToken(c.env, token) : null;
  if (!usuario) throw new HttpErro(401, 'Sessão expirada. Entre de novo com seu celular.');
  c.set('usuario', usuario);
  await next();
};

/**
 * Exige login + vínculo ativo com a empresa do cabeçalho X-Empresa (+ papel, se informado).
 * Depois dele, c.get('ctx').empresaId é a ÚNICA fonte do empresa_id usado nas consultas.
 */
export function exigeEmpresa(...papeis: Papel[]): MiddlewareHandler<AppTipos> {
  return async (c, next) => {
    await exigeLogin(c, async () => {});
    const empresaId = c.req.header('X-Empresa');
    if (!empresaId) throw new HttpErro(400, 'Escolha a empresa.');
    const v = await vinculo(c.env.DB, empresaId, c.get('usuario').id);
    if (!v) throw new HttpErro(403, 'Você não tem acesso a esta empresa.');
    if (v.status === 'suspensa') throw new HttpErro(403, 'Acesso suspenso. Fale com a FloripaShort.');
    if (papeis.length && !papeis.includes(v.papel)) throw new HttpErro(403, 'Seu perfil não permite esta ação.');
    c.set('ctx', { empresaId, papel: v.papel, plano: v.plano });
    await next();
  };
}

export const exigeSuperadmin: MiddlewareHandler<AppTipos> = async (c, next) => {
  await exigeLogin(c, async () => {});
  if (!c.get('usuario').superadmin) throw new HttpErro(403, 'Área restrita à equipe FloripaShort.');
  await next();
};

export async function corpoJson(c: Ctx): Promise<Record<string, unknown>> {
  try {
    const v = await c.req.json();
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // cai no erro abaixo
  }
  throw new HttpErro(400, 'Corpo da requisição deve ser um objeto JSON.');
}

export function textoObrigatorio(v: unknown, campo: string, max = 120): string {
  if (typeof v !== 'string' || !v.trim()) throw new HttpErro(400, `Informe ${campo}.`);
  if (v.trim().length > max) throw new HttpErro(400, `${campo} pode ter até ${max} caracteres.`);
  return v.trim();
}
