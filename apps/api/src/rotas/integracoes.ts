// Integração com o Omie (plano Integrado): chaves da empresa, conferência, fila de envios e reenvio.
import { CONFIG_OMIE_PADRAO, type ConfigOmie } from '@crm/core';
import { Hono, type MiddlewareHandler } from 'hono';
import { registro } from '../auditoria';
import { corpoJson, exigeEmpresa, type AppTipos } from '../contexto';
import { cifrar } from '../cripto';
import { agoraIso, exigeOportunidade } from '../crm';
import { HttpErro } from '../env';
import { credenciaisOmie, enfileirarGanho, enviosDaEmpresa, ErroOmie, integracaoOmie, processarFilaOmie, testarOmie } from '../omie';

export const rotasIntegracoes = new Hono<AppTipos>();

const planoIntegrado: MiddlewareHandler<AppTipos> = async (c, next) => {
  if (c.get('ctx').plano !== 'integrado') throw new HttpErro(403, 'A integração com o Omie faz parte do plano Integrado. Fale com a FloripaShort para mudar de plano.');
  await next();
};

rotasIntegracoes.use('/omie/*', exigeEmpresa('dono', 'gestor'), planoIntegrado);
rotasIntegracoes.use('/omie', exigeEmpresa('dono', 'gestor'), planoIntegrado);

function exigeDono(papel: string) {
  if (papel !== 'dono') throw new HttpErro(403, 'Só o dono mexe nas chaves do Omie.');
}

function lerConfig(v: unknown, atual: ConfigOmie): ConfigOmie {
  const x = (v ?? {}) as Record<string, unknown>;
  const conta = x.contaCorrente === undefined ? atual.contaCorrente : x.contaCorrente === null || x.contaCorrente === '' ? null : Number(x.contaCorrente);
  if (conta !== null && (!Number.isInteger(conta) || conta <= 0)) throw new HttpErro(400, 'Conta corrente inválida.');
  const categoria = x.categoria === undefined ? atual.categoria : String(x.categoria).trim();
  if (categoria && !/^\d(\.\d{1,3}){1,4}$/.test(categoria)) throw new HttpErro(400, 'Categoria inválida (ex.: 1.01.01).');
  const etapa = x.etapaPedido === undefined ? atual.etapaPedido : String(x.etapaPedido).trim();
  if (!/^\d{2}$/.test(etapa)) throw new HttpErro(400, 'Etapa do pedido inválida (ex.: 10).');
  const enviarPedido = x.enviarPedido === undefined ? atual.enviarPedido : x.enviarPedido === true;
  return { contaCorrente: conta, categoria: categoria || CONFIG_OMIE_PADRAO.categoria, etapaPedido: etapa, enviarPedido };
}

rotasIntegracoes.get('/omie', async (c) => c.json(await integracaoOmie(c.env.DB, c.get('ctx').empresaId)));

/** Liga ou altera: { appKey, appSecret?, config? }. Segredo vazio mantém o atual. */
rotasIntegracoes.put('/omie', async (c) => {
  const { empresaId, papel } = c.get('ctx');
  exigeDono(papel);
  const db = c.env.DB;
  const corpo = await corpoJson(c);
  const atual = await integracaoOmie(db, empresaId);
  const appKey = typeof corpo.appKey === 'string' ? corpo.appKey.trim() : '';
  const appSecret = typeof corpo.appSecret === 'string' ? corpo.appSecret.trim() : '';
  const credAtual = atual.configurada ? await credenciaisOmie(c.env, empresaId, true) : null;
  const chave = appKey || credAtual?.appKey || '';
  if (!/^\d{6,20}$/.test(chave)) throw new HttpErro(400, 'App Key inválida (só números, copiada do Omie).');
  if (!appSecret && !credAtual) throw new HttpErro(400, 'Informe o App Secret.');
  if (appSecret && (appSecret.length < 10 || appSecret.length > 100 || /\s/.test(appSecret))) throw new HttpErro(400, 'App Secret inválido.');
  if (!c.env.AUTH_SECRET) throw new HttpErro(503, 'AUTH_SECRET não configurado no servidor.');
  const config = lerConfig(corpo.config, atual.config);
  const ativo = corpo.ativo === undefined ? true : corpo.ativo === true;
  const segredo = await cifrar(c.env.AUTH_SECRET, appSecret || credAtual!.appSecret);
  await db.batch([
    db
      .prepare(
        `INSERT INTO integracoes (empresa_id, tipo, ativo, chave, segredo_cifrado, config, atualizado_em) VALUES (?, 'omie', ?, ?, ?, ?, ?)
         ON CONFLICT (empresa_id, tipo) DO UPDATE SET ativo = excluded.ativo, chave = excluded.chave, segredo_cifrado = excluded.segredo_cifrado,
           config = excluded.config, atualizado_em = excluded.atualizado_em`,
      )
      .bind(empresaId, ativo ? 1 : 0, chave, segredo, JSON.stringify(config), agoraIso()),
    registro(db, { empresaId, usuarioId: c.get('usuario').id, acao: 'empresa.omie', detalhes: { ativo, chaveNova: Boolean(appKey), segredoNovo: Boolean(appSecret), ...config } }),
  ]);
  return c.json(await integracaoOmie(db, empresaId));
});

rotasIntegracoes.delete('/omie', async (c) => {
  const { empresaId, papel } = c.get('ctx');
  exigeDono(papel);
  const db = c.env.DB;
  await db.batch([
    db.prepare("DELETE FROM integracoes WHERE empresa_id = ? AND tipo = 'omie'").bind(empresaId),
    registro(db, { empresaId, usuarioId: c.get('usuario').id, acao: 'empresa.omie', detalhes: { desligado: true } }),
  ]);
  return c.json(await integracaoOmie(db, empresaId));
});

/** Confere as chaves (as do corpo ou as guardadas) e lista contas correntes e categorias. */
rotasIntegracoes.post('/omie/testar', async (c) => {
  const { empresaId, papel } = c.get('ctx');
  exigeDono(papel);
  const corpo = await corpoJson(c);
  const guardadas = await credenciaisOmie(c.env, empresaId, true);
  const appKey = (typeof corpo.appKey === 'string' && corpo.appKey.trim()) || guardadas?.appKey;
  const appSecret = (typeof corpo.appSecret === 'string' && corpo.appSecret.trim()) || guardadas?.appSecret;
  if (!appKey || !appSecret) throw new HttpErro(400, 'Informe App Key e App Secret.');
  try {
    return c.json({ ok: true, ...(await testarOmie(c.env, { appKey, appSecret })) });
  } catch (e) {
    if (e instanceof ErroOmie) throw new HttpErro(502, e.message);
    throw e;
  }
});

rotasIntegracoes.get('/omie/envios', async (c) => c.json({ envios: await enviosDaEmpresa(c.env.DB, c.get('ctx').empresaId) }));

/** Tenta de novo um envio com erro (zera as tentativas). */
rotasIntegracoes.post('/omie/envios/:id/tentar', async (c) => {
  const { empresaId } = c.get('ctx');
  const db = c.env.DB;
  const r = await db
    .prepare("UPDATE envios_integracao SET status = 'pendente', tentativas = 0, proximo_em = ?, atualizado_em = ? WHERE empresa_id = ? AND id = ? AND status <> 'ok'")
    .bind(agoraIso(), agoraIso(), empresaId, c.req.param('id'))
    .run();
  if (!r.meta.changes) throw new HttpErro(404, 'Envio não encontrado (ou já foi feito).');
  await processarFilaOmie(c.env, empresaId);
  return c.json({ envios: await enviosDaEmpresa(db, empresaId) });
});

/** Manda ao Omie uma oportunidade já ganha (ex.: ganha antes de ligar a integração). */
rotasIntegracoes.post('/omie/oportunidades/:id', async (c) => {
  const { empresaId } = c.get('ctx');
  const o = await exigeOportunidade(c, c.req.param('id'));
  if (o.status !== 'ganha') throw new HttpErro(409, 'Só oportunidade ganha vai para o Omie.');
  if (!(await enfileirarGanho(c.env, empresaId, o.id))) throw new HttpErro(409, 'Ligue a integração com o Omie na aba Empresa.');
  await processarFilaOmie(c.env, empresaId);
  return c.json({ envios: await enviosDaEmpresa(c.env.DB, empresaId) });
});

