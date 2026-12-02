// Tarefas agendadas (Cron Triggers do Worker). Horários em UTC no wrangler.jsonc; Brasília = UTC-3.
//  - "*/15 * * * *": lembrete no WhatsApp das tarefas com hora marcada nos próximos 30 minutos.
//  - "0 11 * * *" (8h em Brasília): oportunidades paradas viram alerta + resumo do dia no WhatsApp de cada pessoa.
import { FUSO_MINUTOS, hojeLocal } from '@crm/core';
import { agoraIso, evento } from './crm';
import type { Env } from './env';
import { processarFilaOmie } from './omie';
import { enviarTemplateWhatsapp } from './whatsapp';

export const CRON_LEMBRETES = '*/15 * * * *';
export const CRON_DIARIO = '0 11 * * *';

/** "HH:MM" local daqui a `minutos`. */
function horaLocal(agora: Date, minutos = 0): string {
  return new Date(agora.getTime() + (FUSO_MINUTOS + minutos) * 60_000).toISOString().slice(11, 16);
}

/** Lembra as tarefas de hoje com hora entre agora e daqui a 30 min (e as que passaram há pouco sem lembrete). */
export async function enviarLembretes(env: Env, agora = new Date()): Promise<number> {
  const db = env.DB;
  const hoje = hojeLocal(agora);
  const de = horaLocal(agora, -30);
  const ate = horaLocal(agora, 30);
  // Perto da meia-noite a janela vira o dia; nesse caso só olha até 23:59.
  const fim = ate < de ? '23:59' : ate;
  const { results } = await db
    .prepare(
      `SELECT t.id, t.empresa_id, t.titulo, t.hora, u.telefone, c.nome AS cliente_nome
         FROM tarefas t
         JOIN usuarios u ON u.id = t.responsavel_id
         JOIN membros m ON m.empresa_id = t.empresa_id AND m.usuario_id = t.responsavel_id AND m.ativo = 1
         JOIN empresas e ON e.id = t.empresa_id AND e.status = 'ativa'
         LEFT JOIN clientes c ON c.id = t.cliente_id AND c.empresa_id = t.empresa_id
        WHERE t.data = ? AND t.hora IS NOT NULL AND t.hora >= ? AND t.hora <= ?
          AND t.concluida_em IS NULL AND t.lembrete_enviado_em IS NULL
        LIMIT 500`,
    )
    .bind(hoje, de, fim)
    .all<{ id: string; empresa_id: string; titulo: string; hora: string; telefone: string; cliente_nome: string | null }>();
  const modelo = env.WHATSAPP_TEMPLATE_LEMBRETE || 'lembrete_tarefa';
  for (const t of results) {
    const oQue = t.cliente_nome ? `${t.titulo} (${t.cliente_nome})` : t.titulo;
    await enviarTemplateWhatsapp(env, t.telefone, modelo, [oQue, t.hora]);
    // Marca mesmo se o envio falhar, para não repetir a cada 15 minutos.
    await db.prepare('UPDATE tarefas SET lembrete_enviado_em = ? WHERE empresa_id = ? AND id = ?').bind(agoraIso(), t.empresa_id, t.id).run();
  }
  return results.length;
}

/** Oportunidades abertas sem atividade há X dias (X da empresa) viram alerta: tarefa "Retomar contato" para o responsável. */
export async function gerarAlertasParadas(env: Env, agora = new Date()): Promise<number> {
  const db = env.DB;
  const hoje = hojeLocal(agora);
  const { results } = await db
    .prepare(
      `SELECT o.id, o.empresa_id, o.cliente_id, o.titulo, o.responsavel_id, o.ultima_atividade_em
         FROM oportunidades o
         JOIN empresas e ON e.id = o.empresa_id AND e.status = 'ativa'
        WHERE o.status = 'aberta' AND o.alerta_em IS NULL
          AND o.ultima_atividade_em < strftime('%Y-%m-%dT%H:%M:%fZ', ?, '-' || e.dias_alerta || ' days')
        LIMIT 1000`,
    )
    .bind(agora.toISOString())
    .all<{ id: string; empresa_id: string; cliente_id: string; titulo: string; responsavel_id: string; ultima_atividade_em: string }>();
  const ops: D1PreparedStatement[] = [];
  const ts = agora.toISOString();
  for (const o of results) {
    const dias = Math.floor((agora.getTime() - Date.parse(o.ultima_atividade_em)) / 86_400_000);
    ops.push(
      db.prepare('UPDATE oportunidades SET alerta_em = ? WHERE empresa_id = ? AND id = ?').bind(ts, o.empresa_id, o.id),
      db
        .prepare(
          `INSERT INTO tarefas (id, empresa_id, titulo, data, responsavel_id, cliente_id, oportunidade_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(crypto.randomUUID(), o.empresa_id, `Retomar contato: ${o.titulo}`, hoje, o.responsavel_id, o.cliente_id, o.id),
      evento(db, {
        empresaId: o.empresa_id,
        clienteId: o.cliente_id,
        oportunidadeId: o.id,
        usuarioId: null,
        tipo: 'oportunidade.parada',
        texto: `Alerta: ${o.titulo} está parada há ${dias} dias`,
      }),
    );
  }
  for (let i = 0; i < ops.length; i += 300) await db.batch(ops.slice(i, i + 300));
  return results.length;
}

/** Resumo do dia no WhatsApp de cada pessoa que tem tarefa hoje, atrasada ou oportunidade parada. */
export async function enviarResumos(env: Env, agora = new Date()): Promise<number> {
  const db = env.DB;
  const hoje = hojeLocal(agora);
  const { results } = await db
    .prepare(
      `SELECT u.id, u.nome, u.telefone,
              (SELECT COUNT(*) FROM tarefas t JOIN membros m2 ON m2.empresa_id = t.empresa_id AND m2.usuario_id = t.responsavel_id AND m2.ativo = 1
                 JOIN empresas e2 ON e2.id = t.empresa_id AND e2.status = 'ativa'
                WHERE t.responsavel_id = u.id AND t.concluida_em IS NULL AND t.data = ?) AS hoje,
              (SELECT COUNT(*) FROM tarefas t JOIN membros m2 ON m2.empresa_id = t.empresa_id AND m2.usuario_id = t.responsavel_id AND m2.ativo = 1
                 JOIN empresas e2 ON e2.id = t.empresa_id AND e2.status = 'ativa'
                WHERE t.responsavel_id = u.id AND t.concluida_em IS NULL AND t.data < ?) AS atrasadas,
              (SELECT COUNT(*) FROM oportunidades o JOIN membros m2 ON m2.empresa_id = o.empresa_id AND m2.usuario_id = o.responsavel_id AND m2.ativo = 1
                 JOIN empresas e2 ON e2.id = o.empresa_id AND e2.status = 'ativa'
                WHERE o.responsavel_id = u.id AND o.status = 'aberta' AND o.alerta_em IS NOT NULL) AS paradas
         FROM usuarios u
        WHERE EXISTS (SELECT 1 FROM membros m JOIN empresas e ON e.id = m.empresa_id AND e.status = 'ativa' WHERE m.usuario_id = u.id AND m.ativo = 1)`,
    )
    .bind(hoje, hoje)
    .all<{ id: string; nome: string; telefone: string; hoje: number; atrasadas: number; paradas: number }>();
  const modelo = env.WHATSAPP_TEMPLATE_RESUMO || 'resumo_dia';
  let enviados = 0;
  for (const p of results) {
    if (!p.hoje && !p.atrasadas && !p.paradas) continue;
    await enviarTemplateWhatsapp(env, p.telefone, modelo, [p.nome.split(' ')[0], String(p.hoje), String(p.atrasadas), String(p.paradas)]);
    enviados++;
  }
  return enviados;
}

export async function rodarCron(cron: string, env: Env, agora = new Date()) {
  if (cron === CRON_DIARIO) {
    await gerarAlertasParadas(env, agora);
    await enviarResumos(env, agora);
  } else {
    await enviarLembretes(env, agora);
    // Reenvio ao Omie do que falhou (ou ficou esperando).
    await processarFilaOmie(env, undefined, agora);
  }
}
