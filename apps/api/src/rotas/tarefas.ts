// Tarefas e follow-up: agenda do dia, tarefas por pessoa, cliente e oportunidade.
import { dataValida, hojeLocal, horaValida, somarDias, type Agenda } from '@crm/core';
import { Hono } from 'hono';
import { corpoJson, exigeEmpresa, textoObrigatorio, type AppTipos, type Ctx } from '../contexto';
import {
  agoraIso,
  evento,
  exigeCliente,
  exigeOportunidade,
  oportunidadeDaLinha,
  responsavelPedido,
  SELECT_OPORTUNIDADE,
  SELECT_TAREFA,
  tarefaDaLinha,
  textoOpcional,
  tocarOportunidade,
  veTudo,
  type LinhaOportunidade,
  type LinhaTarefa,
} from '../crm';
import { HttpErro } from '../env';

export const rotasTarefas = new Hono<AppTipos>();

/** Filtro de visibilidade: vendedor só as dele; dono/gestor todas ou de uma pessoa (?responsavel=). */
function filtroResponsavel(c: Ctx, coluna: string): { sql: string; params: unknown[] } {
  const { papel } = c.get('ctx');
  const resp = c.req.query('responsavel');
  if (!veTudo(papel)) return { sql: ` AND ${coluna} = ?`, params: [c.get('usuario').id] };
  if (resp === 'todos') return { sql: '', params: [] };
  return { sql: ` AND ${coluna} = ?`, params: [resp || c.get('usuario').id] };
}

/** Agenda: atrasadas, do dia, próximos 7 dias e oportunidades paradas. */
rotasTarefas.get('/agenda', exigeEmpresa(), async (c) => {
  const { empresaId } = c.get('ctx');
  const db = c.env.DB;
  const hoje = dataValida(c.req.query('dia')) ? c.req.query('dia')! : hojeLocal();
  const ft = filtroResponsavel(c, 't.responsavel_id');
  const fo = filtroResponsavel(c, 'o.responsavel_id');
  const diasAlerta = (await db.prepare('SELECT dias_alerta FROM empresas WHERE id = ?').bind(empresaId).first<number>('dias_alerta')) ?? 7;
  const limite = new Date(Date.now() - diasAlerta * 86_400_000).toISOString();
  const [tarefas, paradas] = await Promise.all([
    db.prepare(`${SELECT_TAREFA} WHERE t.empresa_id = ? AND t.concluida_em IS NULL AND t.data <= ?${ft.sql} ORDER BY t.data, t.hora IS NULL, t.hora`)
      .bind(empresaId, somarDias(hoje, 7), ...ft.params)
      .all<LinhaTarefa>(),
    db.prepare(`${SELECT_OPORTUNIDADE} WHERE o.empresa_id = ? AND o.status = 'aberta' AND o.ultima_atividade_em < ?${fo.sql} ORDER BY o.ultima_atividade_em`)
      .bind(empresaId, limite, ...fo.params)
      .all<LinhaOportunidade>(),
  ]);
  const lista = tarefas.results.map(tarefaDaLinha);
  const agenda: Agenda = {
    hoje,
    atrasadas: lista.filter((t) => t.data < hoje),
    doDia: lista.filter((t) => t.data === hoje),
    proximas: lista.filter((t) => t.data > hoje),
    paradas: paradas.results.map(oportunidadeDaLinha),
    diasAlerta,
  };
  return c.json(agenda);
});

/** Lista de tarefas: ?situacao=abertas|concluidas&responsavel=... */
rotasTarefas.get('/', exigeEmpresa(), async (c) => {
  const { empresaId } = c.get('ctx');
  const f = filtroResponsavel(c, 't.responsavel_id');
  const concluidas = c.req.query('situacao') === 'concluidas';
  const { results } = await c.env.DB.prepare(
    `${SELECT_TAREFA} WHERE t.empresa_id = ? AND t.concluida_em IS ${concluidas ? 'NOT NULL' : 'NULL'}${f.sql}
      ORDER BY ${concluidas ? 't.concluida_em DESC' : 't.data, t.hora IS NULL, t.hora'} LIMIT 200`,
  )
    .bind(empresaId, ...f.params)
    .all<LinhaTarefa>();
  return c.json(results.map(tarefaDaLinha));
});

async function exigeTarefa(c: Ctx, id: string) {
  const { empresaId, papel } = c.get('ctx');
  const l = await c.env.DB.prepare(`${SELECT_TAREFA} WHERE t.empresa_id = ? AND t.id = ?`).bind(empresaId, id).first<LinhaTarefa>();
  if (!l || (!veTudo(papel) && l.responsavel_id !== c.get('usuario').id)) throw new HttpErro(404, 'Tarefa não encontrada.');
  return tarefaDaLinha(l);
}

function lerHora(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return null;
  if (!horaValida(v)) throw new HttpErro(400, 'Hora inválida (use HH:MM).');
  return v;
}

rotasTarefas.post('/', exigeEmpresa(), async (c) => {
  const { empresaId } = c.get('ctx');
  const db = c.env.DB;
  const corpo = await corpoJson(c);
  const titulo = textoObrigatorio(corpo.titulo, 'o que fazer', 160);
  const descricao = textoOpcional(corpo.descricao, 'Descrição', 2000);
  if (!dataValida(corpo.data)) throw new HttpErro(400, 'Informe a data.');
  const data = corpo.data;
  const hora = lerHora(corpo.hora);
  const responsavelId = await responsavelPedido(c, corpo.responsavelId);
  let clienteId: string | null = null;
  let oportunidadeId: string | null = null;
  if (corpo.oportunidadeId) {
    const o = await exigeOportunidade(c, corpo.oportunidadeId);
    oportunidadeId = o.id;
    clienteId = o.clienteId;
  } else if (corpo.clienteId) {
    clienteId = (await exigeCliente(db, empresaId, corpo.clienteId)).id;
  }
  const id = crypto.randomUUID();
  const eu = c.get('usuario').id;
  const ops: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO tarefas (id, empresa_id, titulo, descricao, data, hora, responsavel_id, cliente_id, oportunidade_id, criado_por)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, empresaId, titulo, descricao, data, hora, responsavelId, clienteId, oportunidadeId, eu),
  ];
  if (clienteId) {
    const quando = `${data.split('-').reverse().join('/')}${hora ? ` às ${hora}` : ''}`;
    ops.push(evento(db, { empresaId, clienteId, oportunidadeId, usuarioId: eu, tipo: 'tarefa.criada', texto: `Tarefa agendada para ${quando}: ${titulo}` }));
  }
  if (oportunidadeId) ops.push(tocarOportunidade(db, empresaId, oportunidadeId));
  await db.batch(ops);
  return c.json(await exigeTarefa(c, id), 201);
});

/** Edita, remarca, conclui (concluida: true) ou reabre (concluida: false). */
rotasTarefas.patch('/:id', exigeEmpresa(), async (c) => {
  const { empresaId } = c.get('ctx');
  const db = c.env.DB;
  const atual = await exigeTarefa(c, c.req.param('id'));
  const corpo = await corpoJson(c);
  const titulo = corpo.titulo === undefined ? atual.titulo : textoObrigatorio(corpo.titulo, 'o que fazer', 160);
  const descricao = corpo.descricao === undefined ? atual.descricao : textoOpcional(corpo.descricao, 'Descrição', 2000);
  if (corpo.data !== undefined && !dataValida(corpo.data)) throw new HttpErro(400, 'Data inválida.');
  const data = (corpo.data as string | undefined) ?? atual.data;
  const hora = corpo.hora === undefined ? atual.hora : lerHora(corpo.hora);
  const responsavelId = corpo.responsavelId === undefined ? atual.responsavelId : await responsavelPedido(c, corpo.responsavelId, atual.responsavelId);
  if (corpo.concluida !== undefined && typeof corpo.concluida !== 'boolean') throw new HttpErro(400, 'Campo "concluida" inválido.');
  const concluidaEm = corpo.concluida === undefined ? atual.concluidaEm : corpo.concluida ? (atual.concluidaEm ?? agoraIso()) : null;
  const remarcou = data !== atual.data || hora !== atual.hora;
  const eu = c.get('usuario').id;

  const ops: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE tarefas SET titulo = ?, descricao = ?, data = ?, hora = ?, responsavel_id = ?, concluida_em = ?,
           lembrete_enviado_em = CASE WHEN ? THEN NULL ELSE lembrete_enviado_em END
          WHERE empresa_id = ? AND id = ?`,
      )
      .bind(titulo, descricao, data, hora, responsavelId, concluidaEm, remarcou ? 1 : 0, empresaId, atual.id),
  ];
  if (atual.clienteId && concluidaEm && !atual.concluidaEm) {
    const obs = textoOpcional(corpo.resultado, 'Resultado', 2000);
    ops.push(
      evento(db, { empresaId, clienteId: atual.clienteId, oportunidadeId: atual.oportunidadeId, usuarioId: eu, tipo: 'tarefa.concluida', texto: `Tarefa concluída: ${titulo}${obs ? `. ${obs}` : ''}` }),
    );
  }
  if (atual.oportunidadeId && (concluidaEm !== atual.concluidaEm || remarcou)) ops.push(tocarOportunidade(db, empresaId, atual.oportunidadeId));
  await db.batch(ops);
  return c.json(await exigeTarefa(c, atual.id));
});

rotasTarefas.delete('/:id', exigeEmpresa(), async (c) => {
  const { empresaId } = c.get('ctx');
  const t = await exigeTarefa(c, c.req.param('id'));
  await c.env.DB.prepare('DELETE FROM tarefas WHERE empresa_id = ? AND id = ?').bind(empresaId, t.id).run();
  return c.json({ ok: true });
});

