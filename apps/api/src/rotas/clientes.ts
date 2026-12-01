// Clientes e contatos: cadastro, busca, aviso de duplicado, importação de planilha e linha do tempo.
import {
  apenasDigitos,
  documentoValido,
  normalizarTelefone,
  telefoneValido,
  type ClienteDetalhe,
  type EventoLinhaTempo,
  type ResultadoImportacao,
  type TipoCliente,
} from '@crm/core';
import { Hono } from 'hono';
import { corpoJson, exigeEmpresa, textoObrigatorio, type AppTipos, type Ctx } from '../contexto';
import {
  clienteDaLinha,
  clientePorId,
  contatosDoCliente,
  duplicados,
  evento,
  exigeCliente,
  exigeMembroAtivo,
  oportunidadeDaLinha,
  paraBusca,
  reindexarCliente,
  SELECT_CLIENTE,
  SELECT_OPORTUNIDADE,
  SELECT_TAREFA,
  tarefaDaLinha,
  textoOpcional,
  veTudo,
  type LinhaCliente,
  type LinhaOportunidade,
  type LinhaTarefa,
} from '../crm';
import { HttpErro } from '../env';

export const rotasClientes = new Hono<AppTipos>();

interface DadosCliente {
  tipo: TipoCliente;
  nome: string;
  documento: string;
  telefone: string;
  email: string;
  cidade: string;
  uf: string;
  observacoes: string;
}

function telefoneOpcional(v: unknown): string {
  if (v === undefined || v === null || v === '') return '';
  if (!telefoneValido(v)) throw new HttpErro(400, 'Telefone inválido. Use DDD + número.');
  return normalizarTelefone(v);
}

function emailOpcional(v: unknown): string {
  const e = textoOpcional(v, 'E-mail', 120).toLowerCase();
  if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new HttpErro(400, 'E-mail inválido.');
  return e;
}

/** Valida os campos do cliente. Em edição, campos ausentes ficam como estão. */
function lerCliente(corpo: Record<string, unknown>, atual?: DadosCliente): DadosCliente {
  const pega = <K extends keyof DadosCliente>(k: K, f: (v: unknown) => DadosCliente[K]) =>
    atual && corpo[k] === undefined ? atual[k] : f(corpo[k]);
  const tipo = pega('tipo', (v) => (v === undefined ? 'pj' : v === 'pj' || v === 'pf' ? v : (() => { throw new HttpErro(400, 'Tipo inválido.'); })()));
  const documento = pega('documento', (v) => {
    const d = apenasDigitos(textoOpcional(v, 'CPF/CNPJ', 30));
    if (d && !documentoValido(d)) throw new HttpErro(400, 'CPF ou CNPJ inválido.');
    return d;
  });
  const uf = pega('uf', (v) => {
    const u = textoOpcional(v, 'UF', 2).toUpperCase();
    if (u && !/^[A-Z]{2}$/.test(u)) throw new HttpErro(400, 'UF inválida.');
    return u;
  });
  return {
    tipo,
    nome: pega('nome', (v) => textoObrigatorio(v, 'o nome do cliente', 160)),
    documento,
    telefone: pega('telefone', telefoneOpcional),
    email: pega('email', emailOpcional),
    cidade: pega('cidade', (v) => textoOpcional(v, 'Cidade', 80)),
    uf,
    observacoes: pega('observacoes', (v) => textoOpcional(v, 'Observações', 2000)),
  };
}

async function detalhe(db: D1Database, empresaId: string, id: string): Promise<ClienteDetalhe> {
  const c = (await clientePorId(db, empresaId, id))!;
  return { ...c, contatos: await contatosDoCliente(db, empresaId, id) };
}

/** Busca por nome, CPF/CNPJ, telefone, e-mail, cidade ou contato. */
rotasClientes.get('/', exigeEmpresa(), async (c) => {
  const { empresaId } = c.get('ctx');
  const q = (c.req.query('q') ?? '').trim().slice(0, 80);
  const limite = Math.min(Number(c.req.query('limite')) || 50, 200);
  const pular = Math.max(Number(c.req.query('pular')) || 0, 0);
  const filtros = ['c.empresa_id = ?'];
  const params: unknown[] = [empresaId];
  if (q) {
    const termo = paraBusca(q);
    const digitos = apenasDigitos(q);
    if (digitos.length >= 3 && digitos.length === q.replace(/[\s().\-/+]/g, '').length) {
      filtros.push('(c.busca LIKE ? OR c.busca LIKE ?)');
      params.push(`%${termo}%`, `%${digitos}%`);
    } else {
      filtros.push('c.busca LIKE ?');
      params.push(`%${termo}%`);
    }
  }
  const where = filtros.join(' AND ');
  const [{ results }, total] = await Promise.all([
    c.env.DB.prepare(`${SELECT_CLIENTE} WHERE ${where} ORDER BY c.nome COLLATE NOCASE LIMIT ? OFFSET ?`)
      .bind(...params, limite, pular)
      .all<LinhaCliente>(),
    c.env.DB.prepare(`SELECT COUNT(*) AS n FROM clientes c WHERE ${where}`).bind(...params).first<number>('n'),
  ]);
  return c.json({ clientes: results.map(clienteDaLinha), total: total ?? 0 });
});

/** Aviso de duplicado enquanto a pessoa digita: ?telefone=...&documento=...&ignorar=id */
rotasClientes.get('/duplicados', exigeEmpresa(), async (c) => {
  const tel = c.req.query('telefone') ?? '';
  const doc = apenasDigitos(c.req.query('documento') ?? '');
  return c.json(
    await duplicados(c.env.DB, c.get('ctx').empresaId, {
      telefone: telefoneValido(tel) ? normalizarTelefone(tel) : undefined,
      documento: doc.length === 11 || doc.length === 14 ? doc : undefined,
      ignorarId: c.req.query('ignorar'),
    }),
  );
});

rotasClientes.post('/', exigeEmpresa(), async (c) => {
  const { empresaId } = c.get('ctx');
  const corpo = await corpoJson(c);
  const dados = lerCliente(corpo);
  const db = c.env.DB;
  if (corpo.ignorarDuplicado !== true) {
    const dup = await duplicados(db, empresaId, { telefone: dados.telefone, documento: dados.documento });
    if (dup.length) {
      return c.json({ statusCode: 409, message: [`Já existe ${dup[0].nome} com ${dup[0].motivo}.`], duplicados: dup }, 409);
    }
  }
  const responsavelId = corpo.responsavelId ? await exigeMembroAtivo(db, empresaId, corpo.responsavelId) : c.get('usuario').id;
  const id = crypto.randomUUID();
  await db.batch([
    db
      .prepare(
        `INSERT INTO clientes (id, empresa_id, tipo, nome, documento, telefone, email, cidade, uf, observacoes, responsavel_id, busca)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, empresaId, dados.tipo, dados.nome, dados.documento, dados.telefone, dados.email, dados.cidade, dados.uf, dados.observacoes, responsavelId,
        paraBusca(dados.nome, dados.documento, dados.telefone, dados.email, dados.cidade)),
    evento(db, { empresaId, clienteId: id, usuarioId: c.get('usuario').id, tipo: 'cliente.criado', texto: 'Cliente cadastrado' }),
  ]);
  return c.json(await detalhe(db, empresaId, id), 201);
});

/** Importação de planilha: o app lê o arquivo e manda as linhas já separadas por coluna. Duplicados são pulados. */
rotasClientes.post('/importar', exigeEmpresa('dono', 'gestor'), async (c) => {
  const { empresaId } = c.get('ctx');
  const corpo = await corpoJson(c);
  const linhas = corpo.linhas;
  if (!Array.isArray(linhas) || linhas.length === 0) throw new HttpErro(400, 'Nenhuma linha para importar.');
  if (linhas.length > 1000) throw new HttpErro(400, 'Importe até 1.000 clientes por vez.');
  const db = c.env.DB;
  const eu = c.get('usuario').id;
  const resultado: ResultadoImportacao = { criados: 0, duplicados: [], erros: [] };
  // Telefones e documentos que já existem na empresa, lidos de uma vez (evita uma consulta por linha).
  const [cliTel, conTel] = await Promise.all([
    db.prepare("SELECT nome, telefone, documento FROM clientes WHERE empresa_id = ?").bind(empresaId).all<{ nome: string; telefone: string; documento: string }>(),
    db.prepare("SELECT c.nome, k.telefone FROM contatos k JOIN clientes c ON c.id = k.cliente_id WHERE k.empresa_id = ? AND k.telefone <> ''")
      .bind(empresaId)
      .all<{ nome: string; telefone: string }>(),
  ]);
  const existentesTel = new Map<string, string>();
  const existentesDoc = new Map<string, string>();
  for (const r of cliTel.results) {
    if (r.telefone) existentesTel.set(r.telefone, r.nome);
    if (r.documento) existentesDoc.set(r.documento, r.nome);
  }
  for (const r of conTel.results) if (!existentesTel.has(r.telefone)) existentesTel.set(r.telefone, r.nome);
  const vistosTel = new Set<string>();
  const vistosDoc = new Set<string>();
  const ops: D1PreparedStatement[] = [];

  for (let i = 0; i < linhas.length; i++) {
    const n = i + 2; // linha 1 é o cabeçalho
    const bruto = linhas[i] as Record<string, unknown>;
    if (!bruto || typeof bruto !== 'object') {
      resultado.erros.push({ linha: n, motivo: 'Linha inválida.' });
      continue;
    }
    let dados: DadosCliente;
    try {
      const doc = apenasDigitos(String(bruto.documento ?? ''));
      dados = lerCliente({
        ...bruto,
        tipo: doc.length === 11 ? 'pf' : 'pj',
        telefone: bruto.telefone ? String(bruto.telefone) : '',
      });
    } catch (e) {
      resultado.erros.push({ linha: n, motivo: (e as Error).message });
      continue;
    }
    let motivo = '';
    if (dados.documento && existentesDoc.has(dados.documento)) motivo = `${dados.documento.length === 14 ? 'mesmo CNPJ' : 'mesmo CPF'} de ${existentesDoc.get(dados.documento)}`;
    else if (dados.telefone && existentesTel.has(dados.telefone)) motivo = `mesmo telefone de ${existentesTel.get(dados.telefone)}`;
    else if ((dados.telefone && vistosTel.has(dados.telefone)) || (dados.documento && vistosDoc.has(dados.documento))) motivo = 'repetido na planilha';
    if (motivo) {
      resultado.duplicados.push({ linha: n, nome: dados.nome, motivo });
      continue;
    }
    if (dados.telefone) vistosTel.add(dados.telefone);
    if (dados.documento) vistosDoc.add(dados.documento);
    const id = crypto.randomUUID();
    const contato = typeof bruto.contato === 'string' ? bruto.contato.trim().slice(0, 120) : '';
    ops.push(
      db
        .prepare(
          `INSERT INTO clientes (id, empresa_id, tipo, nome, documento, telefone, email, cidade, uf, observacoes, responsavel_id, busca)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, empresaId, dados.tipo, dados.nome, dados.documento, dados.telefone, dados.email, dados.cidade, dados.uf, dados.observacoes, eu,
          paraBusca(dados.nome, dados.documento, dados.telefone, dados.email, dados.cidade, contato)),
      evento(db, { empresaId, clienteId: id, usuarioId: eu, tipo: 'cliente.importado', texto: 'Cliente importado de planilha' }),
    );
    if (contato) {
      ops.push(
        db.prepare('INSERT INTO contatos (id, empresa_id, cliente_id, nome) VALUES (?, ?, ?, ?)').bind(crypto.randomUUID(), empresaId, id, contato),
      );
    }
    resultado.criados++;
  }
  // D1 aceita lotes grandes, mas dividimos para não estourar o limite por chamada.
  for (let i = 0; i < ops.length; i += 300) await db.batch(ops.slice(i, i + 300));
  return c.json(resultado);
});

rotasClientes.get('/:id', exigeEmpresa(), async (c) => {
  const { empresaId } = c.get('ctx');
  const cli = await exigeCliente(c.env.DB, empresaId, c.req.param('id'));
  return c.json(await detalhe(c.env.DB, empresaId, cli.id));
});

rotasClientes.patch('/:id', exigeEmpresa(), async (c) => {
  const { empresaId } = c.get('ctx');
  const db = c.env.DB;
  const atual = await exigeCliente(db, empresaId, c.req.param('id'));
  const corpo = await corpoJson(c);
  const dados = lerCliente(corpo, atual);
  if (corpo.ignorarDuplicado !== true && (dados.telefone !== atual.telefone || dados.documento !== atual.documento)) {
    const dup = await duplicados(db, empresaId, {
      telefone: dados.telefone !== atual.telefone ? dados.telefone : undefined,
      documento: dados.documento !== atual.documento ? dados.documento : undefined,
      ignorarId: atual.id,
    });
    if (dup.length) return c.json({ statusCode: 409, message: [`Já existe ${dup[0].nome} com ${dup[0].motivo}.`], duplicados: dup }, 409);
  }
  const responsavelId = corpo.responsavelId === undefined ? atual.responsavelId : await exigeMembroAtivo(db, empresaId, corpo.responsavelId);
  await db.batch([
    db
      .prepare(
        `UPDATE clientes SET tipo = ?, nome = ?, documento = ?, telefone = ?, email = ?, cidade = ?, uf = ?, observacoes = ?, responsavel_id = ?
          WHERE empresa_id = ? AND id = ?`,
      )
      .bind(dados.tipo, dados.nome, dados.documento, dados.telefone, dados.email, dados.cidade, dados.uf, dados.observacoes, responsavelId, empresaId, atual.id),
    evento(db, { empresaId, clienteId: atual.id, usuarioId: c.get('usuario').id, tipo: 'cliente.alterado', texto: 'Dados do cliente alterados' }),
  ]);
  await reindexarCliente(db, empresaId, atual.id);
  return c.json(await detalhe(db, empresaId, atual.id));
});

/** Exclusão (LGPD): só dono ou gestor, e só se o cliente não tiver oportunidades. */
rotasClientes.delete('/:id', exigeEmpresa('dono', 'gestor'), async (c) => {
  const { empresaId } = c.get('ctx');
  const db = c.env.DB;
  const cli = await exigeCliente(db, empresaId, c.req.param('id'));
  const temOport = await db.prepare('SELECT 1 AS x FROM oportunidades WHERE empresa_id = ? AND cliente_id = ? LIMIT 1').bind(empresaId, cli.id).first('x');
  if (temOport) throw new HttpErro(409, 'Este cliente tem oportunidades. Exclua ou mova as oportunidades antes.');
  await db.batch([
    db.prepare('DELETE FROM tarefas WHERE empresa_id = ? AND cliente_id = ?').bind(empresaId, cli.id),
    db.prepare('DELETE FROM eventos WHERE empresa_id = ? AND cliente_id = ?').bind(empresaId, cli.id),
    db.prepare('DELETE FROM contatos WHERE empresa_id = ? AND cliente_id = ?').bind(empresaId, cli.id),
    db.prepare('DELETE FROM clientes WHERE empresa_id = ? AND id = ?').bind(empresaId, cli.id),
  ]);
  return c.json({ ok: true });
});

// --- Contatos ----------------------------------------------------------------

function lerContato(corpo: Record<string, unknown>) {
  return {
    nome: textoObrigatorio(corpo.nome, 'o nome do contato'),
    cargo: textoOpcional(corpo.cargo, 'Cargo', 80),
    telefone: telefoneOpcional(corpo.telefone),
    email: emailOpcional(corpo.email),
  };
}

async function exigeContato(c: Ctx, clienteId: string, contatoId: string) {
  const { empresaId } = c.get('ctx');
  const k = await c.env.DB.prepare('SELECT id, nome FROM contatos WHERE empresa_id = ? AND cliente_id = ? AND id = ?')
    .bind(empresaId, clienteId, contatoId)
    .first<{ id: string; nome: string }>();
  if (!k) throw new HttpErro(404, 'Contato não encontrado.');
  return k;
}

rotasClientes.post('/:id/contatos', exigeEmpresa(), async (c) => {
  const { empresaId } = c.get('ctx');
  const db = c.env.DB;
  const cli = await exigeCliente(db, empresaId, c.req.param('id'));
  const k = lerContato(await corpoJson(c));
  await db.batch([
    db
      .prepare('INSERT INTO contatos (id, empresa_id, cliente_id, nome, cargo, telefone, email) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), empresaId, cli.id, k.nome, k.cargo, k.telefone, k.email),
    evento(db, { empresaId, clienteId: cli.id, usuarioId: c.get('usuario').id, tipo: 'contato.criado', texto: `Contato adicionado: ${k.nome}` }),
  ]);
  await reindexarCliente(db, empresaId, cli.id);
  return c.json(await detalhe(db, empresaId, cli.id), 201);
});

rotasClientes.patch('/:id/contatos/:contatoId', exigeEmpresa(), async (c) => {
  const { empresaId } = c.get('ctx');
  const db = c.env.DB;
  const cli = await exigeCliente(db, empresaId, c.req.param('id'));
  const atual = await exigeContato(c, cli.id, c.req.param('contatoId'));
  const k = lerContato(await corpoJson(c));
  await db
    .prepare('UPDATE contatos SET nome = ?, cargo = ?, telefone = ?, email = ? WHERE empresa_id = ? AND id = ?')
    .bind(k.nome, k.cargo, k.telefone, k.email, empresaId, atual.id)
    .run();
  await reindexarCliente(db, empresaId, cli.id);
  return c.json(await detalhe(db, empresaId, cli.id));
});

rotasClientes.delete('/:id/contatos/:contatoId', exigeEmpresa(), async (c) => {
  const { empresaId } = c.get('ctx');
  const db = c.env.DB;
  const cli = await exigeCliente(db, empresaId, c.req.param('id'));
  const atual = await exigeContato(c, cli.id, c.req.param('contatoId'));
  await db.batch([
    db.prepare('DELETE FROM contatos WHERE empresa_id = ? AND id = ?').bind(empresaId, atual.id),
    evento(db, { empresaId, clienteId: cli.id, usuarioId: c.get('usuario').id, tipo: 'contato.removido', texto: `Contato removido: ${atual.nome}` }),
  ]);
  await reindexarCliente(db, empresaId, cli.id);
  return c.json(await detalhe(db, empresaId, cli.id));
});

// --- Linha do tempo, oportunidades e tarefas do cliente ----------------------

rotasClientes.get('/:id/linha-do-tempo', exigeEmpresa(), async (c) => {
  const { empresaId } = c.get('ctx');
  const cli = await exigeCliente(c.env.DB, empresaId, c.req.param('id'));
  const { results } = await c.env.DB.prepare(
    `SELECT e.id, e.tipo, e.texto, u.nome AS usuarioNome, e.oportunidade_id AS oportunidadeId, e.criado_em AS criadoEm
       FROM eventos e LEFT JOIN usuarios u ON u.id = e.usuario_id
      WHERE e.empresa_id = ? AND e.cliente_id = ?
      ORDER BY e.id DESC LIMIT 200`,
  )
    .bind(empresaId, cli.id)
    .all<EventoLinhaTempo>();
  return c.json(results);
});

/** Anotação manual na linha do tempo (ligação, visita, conversa). Conta como atividade na oportunidade. */
rotasClientes.post('/:id/notas', exigeEmpresa(), async (c) => {
  const { empresaId } = c.get('ctx');
  const db = c.env.DB;
  const cli = await exigeCliente(db, empresaId, c.req.param('id'));
  const corpo = await corpoJson(c);
  const texto = textoObrigatorio(corpo.texto, 'o texto da anotação', 2000);
  let oportunidadeId: string | null = null;
  if (corpo.oportunidadeId) {
    const o = await db
      .prepare('SELECT id FROM oportunidades WHERE empresa_id = ? AND cliente_id = ? AND id = ?')
      .bind(empresaId, cli.id, corpo.oportunidadeId)
      .first<{ id: string }>();
    if (!o) throw new HttpErro(404, 'Oportunidade não encontrada.');
    oportunidadeId = o.id;
  }
  const ops = [evento(db, { empresaId, clienteId: cli.id, oportunidadeId, usuarioId: c.get('usuario').id, tipo: 'nota', texto })];
  // Uma anotação no cliente mostra que alguém está cuidando dele: tira do alerta as oportunidades abertas.
  ops.push(
    oportunidadeId
      ? db.prepare('UPDATE oportunidades SET ultima_atividade_em = ?, alerta_em = NULL WHERE empresa_id = ? AND id = ?').bind(new Date().toISOString(), empresaId, oportunidadeId)
      : db
          .prepare("UPDATE oportunidades SET ultima_atividade_em = ?, alerta_em = NULL WHERE empresa_id = ? AND cliente_id = ? AND status = 'aberta'")
          .bind(new Date().toISOString(), empresaId, cli.id),
  );
  await db.batch(ops);
  return c.json({ ok: true }, 201);
});

rotasClientes.get('/:id/resumo', exigeEmpresa(), async (c) => {
  const { empresaId, papel } = c.get('ctx');
  const db = c.env.DB;
  const cli = await exigeCliente(db, empresaId, c.req.param('id'));
  const eu = c.get('usuario').id;
  const soMeu = veTudo(papel) ? '' : ' AND o.responsavel_id = ?';
  const soMinha = veTudo(papel) ? '' : ' AND t.responsavel_id = ?';
  const extra = veTudo(papel) ? [] : [eu];
  const [oport, tarefas] = await Promise.all([
    db.prepare(`${SELECT_OPORTUNIDADE} WHERE o.empresa_id = ? AND o.cliente_id = ?${soMeu} ORDER BY o.criado_em DESC`)
      .bind(empresaId, cli.id, ...extra)
      .all<LinhaOportunidade>(),
    db.prepare(`${SELECT_TAREFA} WHERE t.empresa_id = ? AND t.cliente_id = ? AND t.concluida_em IS NULL${soMinha} ORDER BY t.data, t.hora`)
      .bind(empresaId, cli.id, ...extra)
      .all<LinhaTarefa>(),
  ]);
  return c.json({ oportunidades: oport.results.map(oportunidadeDaLinha), tarefas: tarefas.results.map(tarefaDaLinha) });
});
