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
