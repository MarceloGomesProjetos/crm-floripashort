import { HttpErro, type Env } from './env';

export function whatsappConfigurado(env: Env): boolean {
  return Boolean(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);
}

/** Envia o código pelo template de autenticação da WhatsApp Cloud API (Meta). */
export async function enviarCodigoWhatsapp(env: Env, telefone: string, codigo: string): Promise<void> {
  if (!whatsappConfigurado(env)) {
    if (env.DEV === 'true') {
      console.warn(`[DEV] WhatsApp não configurado. Código para ${telefone}: ${codigo}`);
      return;
    }
    throw new HttpErro(503, 'Envio pelo WhatsApp não configurado no servidor.');
  }
  const components: Record<string, unknown>[] = [{ type: 'body', parameters: [{ type: 'text', text: codigo }] }];
  if (env.WHATSAPP_TEMPLATE_BOTAO !== 'false') {
    components.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: codigo }] });
  }
  const versao = env.WHATSAPP_API_VERSION || 'v25.0';
  const res = await fetch(`https://graph.facebook.com/${versao}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: telefone,
      type: 'template',
      template: {
        name: env.WHATSAPP_TEMPLATE || 'codigo_acesso',
        language: { code: env.WHATSAPP_TEMPLATE_LANG || 'pt_BR' },
        components,
      },
    }),
  });
  if (!res.ok) {
    const corpo = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    console.error(`Falha ao enviar código pelo WhatsApp: ${corpo.error?.message ?? res.status}`);
    throw new HttpErro(502, 'Não foi possível enviar o código pelo WhatsApp. Tente de novo.');
  }
}

/** Número e token usados num envio: o da FloripaShort (padrão) ou o da empresa. */
export interface CredenciaisWhatsapp {
  phoneNumberId: string;
  token: string;
}

export interface ResultadoEnvio {
  ok: boolean;
  /** Id da mensagem na Meta. */
  id?: string;
  erro?: string;
}

/** POST na Cloud API. Nunca lança erro: devolve ok=false com a mensagem da Meta. */
async function postarMeta(env: Env, cred: CredenciaisWhatsapp, corpo: Record<string, unknown>): Promise<ResultadoEnvio> {
  const versao = env.WHATSAPP_API_VERSION || 'v25.0';
  try {
    const res = await fetch(`https://graph.facebook.com/${versao}/${cred.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cred.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', ...corpo }),
    });
    const dados = (await res.json().catch(() => ({}))) as { error?: { message?: string }; messages?: { id?: string }[] };
    if (!res.ok) return { ok: false, erro: dados.error?.message ?? `HTTP ${res.status}` };
    return { ok: true, id: dados.messages?.[0]?.id };
  } catch (e) {
    return { ok: false, erro: (e as Error).message };
  }
}

const credFloripa = (env: Env): CredenciaisWhatsapp | null =>
  whatsappConfigurado(env) ? { phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID!, token: env.WHATSAPP_TOKEN! } : null;

/**
 * Envia um template. Sem `cred`, sai pelo número da FloripaShort (avisos para a equipe da empresa).
 * `botoes`: payload de cada botão de resposta rápida do template, na ordem (ex.: Aprovar, Recusar).
 */
export async function enviarTemplate(
  env: Env,
  m: { telefone: string; template: string; parametros: string[]; botoes?: string[]; cred?: CredenciaisWhatsapp },
): Promise<ResultadoEnvio> {
  const cred = m.cred ?? credFloripa(env);
  if (!cred) {
    if (env.DEV === 'true') console.warn(`[DEV] WhatsApp "${m.template}" para ${m.telefone}: ${m.parametros.join(' | ')}`);
    return { ok: false, erro: 'WhatsApp não configurado.' };
  }
  const components: Record<string, unknown>[] = [
    { type: 'body', parameters: m.parametros.map((text) => ({ type: 'text', text: text.replace(/\s*\n\s*/g, ' ').slice(0, 200) || '-' })) },
  ];
  (m.botoes ?? []).forEach((payload, i) =>
    components.push({ type: 'button', sub_type: 'quick_reply', index: String(i), parameters: [{ type: 'payload', payload }] }),
  );
  const r = await postarMeta(env, cred, {
    to: m.telefone,
    type: 'template',
    template: { name: m.template, language: { code: env.WHATSAPP_TEMPLATE_LANG || 'pt_BR' }, components },
  });
  if (!r.ok) console.error(`WhatsApp "${m.template}" falhou: ${r.erro}`);
  return r;
}

/** Texto livre (só vale dentro das 24h depois de a pessoa ter escrito). Sem `cred`, pelo número da FloripaShort. */
export async function enviarTexto(env: Env, telefone: string, texto: string, cred?: CredenciaisWhatsapp): Promise<ResultadoEnvio> {
  const c = cred ?? credFloripa(env);
  if (!c) {
    if (env.DEV === 'true') console.warn(`[DEV] WhatsApp texto para ${telefone}: ${texto}`);
    return { ok: false, erro: 'WhatsApp não configurado.' };
  }
  const r = await postarMeta(env, c, { to: telefone, type: 'text', text: { body: texto.slice(0, 4000), preview_url: true } });
  if (!r.ok) console.error(`WhatsApp texto falhou: ${r.erro}`);
  return r;
}

/**
 * Envia um template de categoria Utilidade (lembretes do CRM). Devolve true se a Meta aceitou.
 * Sem WhatsApp configurado não faz nada (com DEV=true, mostra no log). Nunca lança erro: o Cron segue com os próximos.
 */
export async function enviarTemplateWhatsapp(env: Env, telefone: string, template: string, parametros: string[]): Promise<boolean> {
  if (!whatsappConfigurado(env)) {
    if (env.DEV === 'true') console.warn(`[DEV] WhatsApp "${template}" para ${telefone}: ${parametros.join(' | ')}`);
    return false;
  }
  const versao = env.WHATSAPP_API_VERSION || 'v25.0';
  try {
    const res = await fetch(`https://graph.facebook.com/${versao}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: telefone,
        type: 'template',
        template: {
          name: template,
          language: { code: env.WHATSAPP_TEMPLATE_LANG || 'pt_BR' },
          components: [{ type: 'body', parameters: parametros.map((text) => ({ type: 'text', text: text.slice(0, 200) || '-' })) }],
        },
      }),
    });
    if (!res.ok) {
      const corpo = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      console.error(`WhatsApp "${template}" falhou: ${corpo.error?.message ?? res.status}`);
      return false;
    }
    return true;
  } catch (e) {
    console.error(`WhatsApp "${template}" falhou: ${(e as Error).message}`);
    return false;
  }
}
