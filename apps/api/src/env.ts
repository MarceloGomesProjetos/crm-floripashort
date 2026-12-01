export interface Env {
  DB: D1Database;
  CODIGOS: KVNamespace;
  AUTH_SECRET?: string;
  /** Telefones da equipe FloripaShort com acesso ao painel de empresas, separados por vírgula. */
  SUPERADMINS?: string;
  CORS_ORIGINS?: string;
  WHATSAPP_TOKEN?: string;
  WHATSAPP_PHONE_NUMBER_ID?: string;
  WHATSAPP_TEMPLATE?: string;
  WHATSAPP_TEMPLATE_LANG?: string;
  WHATSAPP_TEMPLATE_BOTAO?: string;
  WHATSAPP_API_VERSION?: string;
  /** Template (Utilidade) do lembrete de tarefa: {{1}} tarefa, {{2}} hora. */
  WHATSAPP_TEMPLATE_LEMBRETE?: string;
  /** Template (Utilidade) do resumo das 8h: {{1}} nome, {{2}} tarefas de hoje, {{3}} atrasadas, {{4}} oportunidades paradas. */
  WHATSAPP_TEMPLATE_RESUMO?: string;
  /** "true" só em desenvolvimento: sem WhatsApp configurado, o código vai para o log. */
  DEV?: string;
}

type StatusErro = 400 | 401 | 403 | 404 | 409 | 429 | 502 | 503;

/** Erro com status HTTP e mensagem para a pessoa usando o app. */
export class HttpErro extends Error {
  readonly detalhes: string[];
  constructor(
    readonly status: StatusErro,
    message: string | string[],
  ) {
    super(Array.isArray(message) ? message.join(' ') : message);
    this.detalhes = Array.isArray(message) ? message : [message];
  }
}
