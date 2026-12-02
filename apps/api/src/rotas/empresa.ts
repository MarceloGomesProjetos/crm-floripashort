// Rotas da empresa de quem está logado: configurações, equipe e auditoria.
import {
  corValida,
  ehPapel,
  normalizarTelefone,
  podeGerenciar,
  PLANOS,
  telefoneValido,
  TEXTOS_PROPOSTA_PADRAO,
  type Papel,
  type RegistroAuditoria,
  type TextosProposta,
  type WhatsappEmpresa,
} from '@crm/core';
import { Hono } from 'hono';
import { registro } from '../auditoria';
import { corpoJson, exigeEmpresa, textoObrigatorio, type AppTipos } from '../contexto';
import { contarAtivos, empresaPorId, membro, membrosDaEmpresa, usuarioPorTelefone } from '../dados';
import { cifrar } from '../cripto';
import { HttpErro } from '../env';
import { apagarLogo, gravarLogo, lerDataUrl, TAMANHO_MAX_LOGO, tipoImagem } from '../logo';
import { limitesDaEmpresa } from '../orcamentos';

export const rotasEmpresa = new Hono<AppTipos>();

rotasEmpresa.get('/', exigeEmpresa(), async (c) => {
  return c.json(await empresaPorId(c.env.DB, c.get('ctx').empresaId));
});

rotasEmpresa.put('/', exigeEmpresa('dono'), async (c) => {
  const { empresaId } = c.get('ctx');
  const corpo = await corpoJson(c);
  const atual = (await empresaPorId(c.env.DB, empresaId))!;

  const nome = corpo.nome === undefined ? atual.nome : textoObrigatorio(corpo.nome, 'o nome da empresa');
  const cor = corpo.cor === undefined ? atual.cor : corpo.cor;
  if (!corValida(cor)) throw new HttpErro(400, 'Cor inválida. Use o formato #RRGGBB.');
  let logoUrl = corpo.logoUrl === undefined ? atual.logoUrl : corpo.logoUrl;
  if (logoUrl === '') logoUrl = null;
  if (logoUrl !== null && (typeof logoUrl !== 'string' || !/^https:\/\/\S+$/.test(logoUrl) || logoUrl.length > 500)) {
    throw new HttpErro(400, 'O endereço do logo precisa começar com https://.');
  }
  const textos: TextosProposta = { ...atual.textosProposta };
  if (corpo.textosProposta !== undefined) {
    if (!corpo.textosProposta || typeof corpo.textosProposta !== 'object') throw new HttpErro(400, 'Textos da proposta inválidos.');
    const novos = corpo.textosProposta as Record<string, unknown>;
    for (const campo of Object.keys(TEXTOS_PROPOSTA_PADRAO) as (keyof TextosProposta)[]) {
      const v = novos[campo];
      if (v === undefined) continue;
      if (typeof v !== 'string' || v.length > 1000) throw new HttpErro(400, `Texto "${campo}" inválido (até 1000 caracteres).`);
      textos[campo] = v.trim();
    }
  }

  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE empresas SET nome = ?, cor = ?, logo_url = ?, textos_proposta = ? WHERE id = ?').bind(
      nome,
      cor,
      logoUrl,
      JSON.stringify(textos),
      empresaId,
    ),
    registro(c.env.DB, { empresaId, usuarioId: c.get('usuario').id, acao: 'empresa.atualizada', detalhes: { nome, cor } }),
  ]);
  return c.json(await empresaPorId(c.env.DB, empresaId));
});

rotasEmpresa.get('/membros', exigeEmpresa('dono', 'gestor'), async (c) => {
  const { empresaId, plano } = c.get('ctx');
  return c.json({ membros: await membrosDaEmpresa(c.env.DB, empresaId), limiteUsuarios: PLANOS[plano].usuarios });
});

async function conferirLimite(db: D1Database, empresaId: string, plano: keyof typeof PLANOS) {
  const limite = PLANOS[plano].usuarios;
  if ((await contarAtivos(db, empresaId)) >= limite) {
    throw new HttpErro(409, `O plano ${PLANOS[plano].nome} permite até ${limite} usuários ativos. Fale com a FloripaShort para mudar de plano.`);
  }
}

rotasEmpresa.post('/membros', exigeEmpresa('dono', 'gestor'), async (c) => {
  const { empresaId, papel: meuPapel, plano } = c.get('ctx');
  const corpo = await corpoJson(c);
  if (!telefoneValido(corpo.telefone)) throw new HttpErro(400, 'Informe o celular com DDD.');
  const nome = textoObrigatorio(corpo.nome, 'o nome');
  if (!ehPapel(corpo.papel)) throw new HttpErro(400, 'Perfil inválido.');
  const papel: Papel = corpo.papel;
  if (!podeGerenciar(meuPapel, papel)) throw new HttpErro(403, 'Seu perfil não pode cadastrar este tipo de usuário.');
  const telefone = normalizarTelefone(corpo.telefone);

  const db = c.env.DB;
  const existente = await usuarioPorTelefone(db, telefone);
  const usuarioId = existente?.id ?? crypto.randomUUID();
  const jaMembro = existente ? await membro(db, empresaId, existente.id) : null;
  if (jaMembro?.ativo) throw new HttpErro(409, `${jaMembro.nome} já faz parte da equipe.`);
  await conferirLimite(db, empresaId, plano);

  const ops: D1PreparedStatement[] = [];
  if (!existente) ops.push(db.prepare('INSERT INTO usuarios (id, telefone, nome) VALUES (?, ?, ?)').bind(usuarioId, telefone, nome));
  ops.push(
    jaMembro
      ? db.prepare('UPDATE membros SET ativo = 1, papel = ? WHERE empresa_id = ? AND usuario_id = ?').bind(papel, empresaId, usuarioId)
      : db.prepare('INSERT INTO membros (empresa_id, usuario_id, papel) VALUES (?, ?, ?)').bind(empresaId, usuarioId, papel),
    registro(db, { empresaId, usuarioId: c.get('usuario').id, acao: 'membro.adicionado', detalhes: { usuarioId, nome, papel } }),
  );
  await db.batch(ops);
  return c.json(await membro(db, empresaId, usuarioId), 201);
});

rotasEmpresa.patch('/membros/:usuarioId', exigeEmpresa('dono', 'gestor'), async (c) => {
  const { empresaId, papel: meuPapel, plano } = c.get('ctx');
  const usuarioId = c.req.param('usuarioId');
  const db = c.env.DB;
  const alvo = await membro(db, empresaId, usuarioId);
  if (!alvo) throw new HttpErro(404, 'Usuário não encontrado nesta empresa.');
  if (!podeGerenciar(meuPapel, alvo.papel)) throw new HttpErro(403, 'Seu perfil não pode alterar este usuário.');

  const corpo = await corpoJson(c);
  const papel = corpo.papel === undefined ? alvo.papel : corpo.papel;
  if (!ehPapel(papel)) throw new HttpErro(400, 'Perfil inválido.');
  if (!podeGerenciar(meuPapel, papel)) throw new HttpErro(403, 'Seu perfil não pode dar este perfil.');
  const ativo = corpo.ativo === undefined ? alvo.ativo : corpo.ativo;
  if (typeof ativo !== 'boolean') throw new HttpErro(400, 'Campo "ativo" inválido.');
  let codigoOmie = corpo.codigoOmie === undefined ? alvo.codigoOmie : corpo.codigoOmie;
  if (codigoOmie === '' ) codigoOmie = null;
  if (codigoOmie !== null && (typeof codigoOmie !== 'number' || !Number.isInteger(codigoOmie) || codigoOmie <= 0)) {
    throw new HttpErro(400, 'Código do vendedor no Omie inválido.');
  }

  const mudaAcesso = papel !== alvo.papel || ativo !== alvo.ativo;
  if (mudaAcesso && usuarioId === c.get('usuario').id) {
    throw new HttpErro(400, 'Você não pode mudar o próprio perfil nem se desativar. Peça a outro dono.');
  }
  if (alvo.ativo && alvo.papel === 'dono' && (!ativo || papel !== 'dono') && (await contarAtivos(db, empresaId, 'dono')) <= 1) {
    throw new HttpErro(400, 'A empresa precisa de pelo menos um dono ativo.');
  }
  if (ativo && !alvo.ativo) await conferirLimite(db, empresaId, plano);

  await db.batch([
    db
      .prepare('UPDATE membros SET papel = ?, ativo = ?, codigo_omie = ? WHERE empresa_id = ? AND usuario_id = ?')
      .bind(papel, ativo ? 1 : 0, codigoOmie, empresaId, usuarioId),
    registro(db, {
      empresaId,
      usuarioId: c.get('usuario').id,
      acao: 'membro.alterado',
      detalhes: { usuarioId, nome: alvo.nome, papel, ativo, codigoOmie },
    }),
  ]);
  return c.json(await membro(db, empresaId, usuarioId));
});

rotasEmpresa.get('/auditoria', exigeEmpresa('dono'), async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT a.id, a.acao, u.nome AS usuarioNome, a.detalhes, a.criado_em AS criadoEm
       FROM auditoria a LEFT JOIN usuarios u ON u.id = a.usuario_id
      WHERE a.empresa_id = ?
      ORDER BY a.id DESC LIMIT 100`,
  )
    .bind(c.get('ctx').empresaId)
    .all<Omit<RegistroAuditoria, 'detalhes'> & { detalhes: string }>();
  return c.json(results.map((r) => ({ ...r, detalhes: JSON.parse(r.detalhes) as Record<string, unknown> })));
});

// --- Fase C: logo, limites de desconto e WhatsApp da empresa --------------------------------------

/** Envia o logo (PNG ou JPEG em data URL, até 400 KB). O app já reduz a imagem antes de mandar. */
rotasEmpresa.put('/logo', exigeEmpresa('dono'), async (c) => {
  const { empresaId } = c.get('ctx');
  const { imagem } = await corpoJson(c);
  const bytes = lerDataUrl(imagem);
  const tipo = bytes && tipoImagem(bytes);
  if (!bytes || !tipo) throw new HttpErro(400, 'Envie uma imagem PNG ou JPG.');
  if (bytes.length > TAMANHO_MAX_LOGO) throw new HttpErro(400, 'O logo pode ter até 400 KB.');
  await gravarLogo(c.env, empresaId, bytes, tipo);
  const url = `${new URL(c.req.url).origin}/logo/${empresaId}?v=${Date.now()}`;
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE empresas SET logo_url = ? WHERE id = ?').bind(url, empresaId),
    registro(c.env.DB, { empresaId, usuarioId: c.get('usuario').id, acao: 'empresa.logo', detalhes: { bytes: bytes.length } }),
  ]);
  return c.json(await empresaPorId(c.env.DB, empresaId));
});

rotasEmpresa.delete('/logo', exigeEmpresa('dono'), async (c) => {
  const { empresaId } = c.get('ctx');
  await apagarLogo(c.env, empresaId);
  await c.env.DB.prepare('UPDATE empresas SET logo_url = NULL WHERE id = ?').bind(empresaId).run();
  return c.json(await empresaPorId(c.env.DB, empresaId));
});

/** Desconto máximo sem aprovação: { vendedorBp, gestorBp } (500 = 5%). Só o dono muda. */
rotasEmpresa.get('/descontos', exigeEmpresa('dono', 'gestor'), async (c) => c.json(await limitesDaEmpresa(c.env.DB, c.get('ctx').empresaId)));

rotasEmpresa.put('/descontos', exigeEmpresa('dono'), async (c) => {
  const { empresaId } = c.get('ctx');
  const { vendedor, gestor } = await corpoJson(c);
  const ok = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 10000;
  if (!ok(vendedor) || !ok(gestor)) throw new HttpErro(400, 'Informe os limites de 0% a 100%.');
  if (vendedor > gestor) throw new HttpErro(400, 'O limite do vendedor não pode passar o do gestor.');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE empresas SET desconto_max_vendedor = ?, desconto_max_gestor = ? WHERE id = ?').bind(vendedor, gestor, empresaId),
    registro(c.env.DB, { empresaId, usuarioId: c.get('usuario').id, acao: 'empresa.descontos', detalhes: { vendedor, gestor } }),
  ]);
  return c.json({ vendedor, gestor });
});

async function whatsappDaEmpresa(db: D1Database, empresaId: string): Promise<WhatsappEmpresa> {
  const l = await db
    .prepare('SELECT whatsapp_phone_number_id AS id, whatsapp_token_cifrado AS tok, whatsapp_template_proposta AS template FROM empresas WHERE id = ?')
    .bind(empresaId)
    .first<{ id: string | null; tok: string | null; template: string }>();
  return { configurado: Boolean(l?.id && l.tok), phoneNumberId: l?.id ?? '', template: l?.template ?? 'proposta_cellos' };
}

rotasEmpresa.get('/whatsapp', exigeEmpresa('dono'), async (c) => c.json(await whatsappDaEmpresa(c.env.DB, c.get('ctx').empresaId)));

/** Liga o WhatsApp próprio da empresa: { phoneNumberId, token?, template }. Token vazio mantém o atual. */
rotasEmpresa.put('/whatsapp', exigeEmpresa('dono'), async (c) => {
  const { empresaId } = c.get('ctx');
  const db = c.env.DB;
  const corpo = await corpoJson(c);
  const phoneNumberId = typeof corpo.phoneNumberId === 'string' ? corpo.phoneNumberId.trim() : '';
  if (!/^\d{6,30}$/.test(phoneNumberId)) throw new HttpErro(400, 'Identificação do número inválida (só números, copiada da Meta).');
  const template = typeof corpo.template === 'string' && corpo.template.trim() ? corpo.template.trim() : 'proposta_cellos';
  if (!/^[a-z0-9_]{1,512}$/.test(template)) throw new HttpErro(400, 'Nome do modelo inválido: use letras minúsculas, números e _.');
  const outra = await db.prepare('SELECT id FROM empresas WHERE whatsapp_phone_number_id = ? AND id <> ?').bind(phoneNumberId, empresaId).first('id');
  if (outra) throw new HttpErro(409, 'Este número de WhatsApp já está ligado a outra empresa.');
  const atual = await whatsappDaEmpresa(db, empresaId);
  const token = typeof corpo.token === 'string' ? corpo.token.trim() : '';
  if (!token && !atual.configurado) throw new HttpErro(400, 'Informe o token de acesso.');
  if (token && (token.length < 20 || token.length > 1000 || /\s/.test(token))) throw new HttpErro(400, 'Token de acesso inválido.');
  if (token && !c.env.AUTH_SECRET) throw new HttpErro(503, 'AUTH_SECRET não configurado no servidor.');
  const ops = [
    token
      ? db.prepare('UPDATE empresas SET whatsapp_phone_number_id = ?, whatsapp_token_cifrado = ?, whatsapp_template_proposta = ? WHERE id = ?').bind(phoneNumberId, await cifrar(c.env.AUTH_SECRET!, token), template, empresaId)
      : db.prepare('UPDATE empresas SET whatsapp_phone_number_id = ?, whatsapp_template_proposta = ? WHERE id = ?').bind(phoneNumberId, template, empresaId),
    registro(db, { empresaId, usuarioId: c.get('usuario').id, acao: 'empresa.whatsapp', detalhes: { phoneNumberId, template, tokenNovo: Boolean(token) } }),
  ];
  await db.batch(ops);
  return c.json(await whatsappDaEmpresa(db, empresaId));
});

rotasEmpresa.delete('/whatsapp', exigeEmpresa('dono'), async (c) => {
  const { empresaId } = c.get('ctx');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE empresas SET whatsapp_phone_number_id = NULL, whatsapp_token_cifrado = NULL WHERE id = ?').bind(empresaId),
    registro(c.env.DB, { empresaId, usuarioId: c.get('usuario').id, acao: 'empresa.whatsapp', detalhes: { desligado: true } }),
  ]);
  return c.json(await whatsappDaEmpresa(c.env.DB, empresaId));
});
