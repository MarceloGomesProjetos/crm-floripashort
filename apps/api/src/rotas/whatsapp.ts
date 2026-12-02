// Webhook da WhatsApp Cloud API (Meta). Um endereço só para todos os números:
//  - botões Aprovar/Recusar do pedido de desconto (respostas ao número da FloripaShort);
//  - mensagens que clientes mandam para o número de uma empresa (entram na linha do tempo do cliente).
import { formatarTelefone, normalizarTelefone, type Papel } from '@crm/core';
import { Hono } from 'hono';
import type { AppTipos } from '../contexto';
import { hmacHex, iguais } from '../cripto';
import { evento } from '../crm';
import { HttpErro, type Env } from '../env';
import { decidirAprovacao, PREFIXO_BOTAO } from '../orcamentos';
import { enviarTexto } from '../whatsapp';

export const rotasWhatsapp = new Hono<AppTipos>();

/** Verificação feita pela Meta ao cadastrar o webhook. */
rotasWhatsapp.get('/webhook', (c) => {
  const modo = c.req.query('hub.mode');
  const token = c.req.query('hub.verify_token') ?? '';
  const desafio = c.req.query('hub.challenge') ?? '';
  const esperado = c.env.WHATSAPP_VERIFY_TOKEN ?? '';
  if (modo === 'subscribe' && esperado && iguais(token, esperado)) return c.text(desafio);
  return c.text('Token inválido', 403);
});

interface MensagemMeta {
  from: string;
  id: string;
  type: string;
  text?: { body?: string };
  button?: { payload?: string; text?: string };
  interactive?: { button_reply?: { id?: string; title?: string } };
  image?: { caption?: string };
  document?: { caption?: string; filename?: string };
  video?: { caption?: string };
  location?: { name?: string; address?: string };
}

interface ValorMeta {
  metadata?: { phone_number_id?: string };
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
  messages?: MensagemMeta[];
}

rotasWhatsapp.post('/webhook', async (c) => {
  const bruto = await c.req.arrayBuffer();
  const segredo = c.env.WHATSAPP_APP_SECRET;
  if (segredo) {
    const assinatura = (c.req.header('X-Hub-Signature-256') ?? '').replace(/^sha256=/, '');
    if (!iguais(assinatura, await hmacHex(segredo, bruto))) throw new HttpErro(401, 'Assinatura inválida.');
  } else if (c.env.DEV !== 'true') {
    throw new HttpErro(503, 'WHATSAPP_APP_SECRET não configurado no servidor.');
  }
  let corpo: { entry?: { changes?: { value?: ValorMeta }[] }[] };
  try {
    corpo = JSON.parse(new TextDecoder().decode(bruto));
  } catch {
    throw new HttpErro(400, 'JSON inválido.');
  }
  for (const entrada of corpo.entry ?? []) {
    for (const mudanca of entrada.changes ?? []) {
      const valor = mudanca.value;
      for (const m of valor?.messages ?? []) {
        try {
          await tratarMensagem(c.env, valor!, m);
        } catch (e) {
          console.error(`Webhook WhatsApp: ${(e as Error).message}`);
        }
      }
    }
  }
  // A Meta reenvia se não receber 200: responde sempre que a assinatura confere.
  return c.json({ ok: true });
});

function textoDaMensagem(m: MensagemMeta): string {
  switch (m.type) {
    case 'text':
      return m.text?.body ?? '';
    case 'button':
      return m.button?.text ?? '';
    case 'interactive':
      return m.interactive?.button_reply?.title ?? '';
    case 'image':
      return `[imagem]${m.image?.caption ? ` ${m.image.caption}` : ''}`;
    case 'document':
      return `[arquivo${m.document?.filename ? ` ${m.document.filename}` : ''}]${m.document?.caption ? ` ${m.document.caption}` : ''}`;
    case 'audio':
      return '[áudio]';
    case 'video':
      return `[vídeo]${m.video?.caption ? ` ${m.video.caption}` : ''}`;
    case 'location':
      return `[localização] ${[m.location?.name, m.location?.address].filter(Boolean).join(' - ')}`;
    case 'sticker':
      return '[figurinha]';
    default:
      return `[${m.type}]`;
  }
}

async function tratarMensagem(env: Env, valor: ValorMeta, m: MensagemMeta) {
  const db = env.DB;
  const telefone = normalizarTelefone(m.from ?? '');
  const payload = m.button?.payload ?? m.interactive?.button_reply?.id ?? '';
  if (payload.startsWith(PREFIXO_BOTAO)) return tratarBotaoDesconto(env, telefone, payload);

  // Mensagem para o número de uma empresa: guarda e, se for de um cliente conhecido, põe na linha do tempo.
  const phoneId = valor.metadata?.phone_number_id;
  if (!phoneId) return;
  const empresa = await db.prepare("SELECT id FROM empresas WHERE whatsapp_phone_number_id = ? AND status = 'ativa'").bind(phoneId).first<string>('id');
  if (!empresa) return;
  const jaTem = await db.prepare('SELECT 1 AS x FROM mensagens WHERE wa_id = ?').bind(m.id).first('x');
  if (jaTem) return;
  const cliente = await db
    .prepare(
      `SELECT id, nome FROM clientes WHERE empresa_id = ? AND telefone = ?
       UNION ALL
       SELECT c.id, k.nome FROM contatos k JOIN clientes c ON c.id = k.cliente_id AND c.empresa_id = k.empresa_id WHERE k.empresa_id = ? AND k.telefone = ?
       LIMIT 1`,
    )
    .bind(empresa, telefone, empresa, telefone)
    .first<{ id: string; nome: string }>();
  const texto = textoDaMensagem(m).slice(0, 2000);
  const ops: D1PreparedStatement[] = [
    db
      .prepare("INSERT INTO mensagens (empresa_id, cliente_id, direcao, telefone, tipo, texto, wa_id) VALUES (?, ?, 'entrada', ?, ?, ?, ?)")
      .bind(empresa, cliente?.id ?? null, telefone, m.type, texto, m.id),
  ];
  if (cliente) {
    const quem = valor.contacts?.find((k) => k.wa_id === m.from)?.profile?.name || cliente.nome;
    ops.push(evento(db, { empresaId: empresa, clienteId: cliente.id, usuarioId: null, tipo: 'whatsapp.recebida', texto: `WhatsApp de ${quem} (${formatarTelefone(telefone)}): ${texto}` }));
  }
  await db.batch(ops);
}

/** Botão do pedido de desconto: só vale se quem apertou for dono ativo da empresa do pedido. */
async function tratarBotaoDesconto(env: Env, telefone: string, payload: string) {
  const [, aprovacaoId, acao] = payload.split(':');
  const db = env.DB;
  const quem = await db
    .prepare(
      `SELECT a.empresa_id, u.id AS usuario_id, m.papel
         FROM aprovacoes_desconto a
         JOIN membros m ON m.empresa_id = a.empresa_id AND m.ativo = 1
         JOIN usuarios u ON u.id = m.usuario_id AND u.telefone = ?
        WHERE a.id = ?`,
    )
    .bind(telefone, aprovacaoId ?? '')
    .first<{ empresa_id: string; usuario_id: string; papel: Papel }>();
  if (!quem || (acao !== 'aprovar' && acao !== 'recusar')) return;
  let resposta: string;
  try {
    const a = await decidirAprovacao(env, { empresaId: quem.empresa_id, aprovacaoId: aprovacaoId!, decisorId: quem.usuario_id, papel: quem.papel, aprovar: acao === 'aprovar' });
    resposta = `Pronto: desconto do orçamento nº ${a.orcamentoNumero} (${a.clienteNome}) ${a.status === 'aprovada' ? 'aprovado' : 'recusado'}. Avisamos ${a.solicitanteNome.split(' ')[0]}.`;
  } catch (e) {
    resposta = e instanceof HttpErro ? e.message : 'Não foi possível registrar sua resposta. Tente pelo app.';
  }
  // Quem apertou o botão acabou de falar com o número: dá para responder com texto livre.
  await enviarTexto(env, telefone, resposta);
}
