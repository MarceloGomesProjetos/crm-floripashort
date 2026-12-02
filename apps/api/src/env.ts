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
  /** Template (Utilidade) do pedido de desconto ao dono, com botões Aprovar e Recusar: {{1}} quem pediu, {{2}} desconto, {{3}} nº, {{4}} cliente, {{5}} total. */
  WHATSAPP_TEMPLATE_APROVACAO?: string;
  /** Template (Utilidade) da resposta ao vendedor: {{1}} nº do orçamento, {{2}} cliente, {{3}} resultado. */
  WHATSAPP_TEMPLATE_RESULTADO?: string;
  /** Chave secreta do app na Meta: confere a assinatura das mensagens que chegam no webhook. */
  WHATSAPP_APP_SECRET?: string;
  /** Texto combinado com a Meta na hora de cadastrar o webhook. */
  WHATSAPP_VERIFY_TOKEN?: string;
  /** Endereço da API do Omie (padrão https://app.omie.com.br/api/v1). Só muda em teste. */
  OMIE_BASE_URL?: string;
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
