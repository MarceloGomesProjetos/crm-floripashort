// Catálogo de produtos da empresa: lista, cadastro e importação de planilha (CSV ou colado do Excel).
import { lerMilimetros, lerMoeda, type ResultadoImportacaoProdutos } from '@crm/core';
import { Hono } from 'hono';
import { registro } from '../auditoria';
import { corpoJson, exigeEmpresa, textoObrigatorio, type AppTipos } from '../contexto';
import { agoraIso, paraBusca, textoOpcional } from '../crm';
import { HttpErro } from '../env';
import { exigePapel, planoComOrcamentos, produtoDaLinha, produtoPorId, SELECT_PRODUTO, type LinhaProduto } from '../orcamentos';

export const rotasCatalogo = new Hono<AppTipos>();
rotasCatalogo.use('*', exigeEmpresa(), planoComOrcamentos);

interface DadosProduto {
  codigo: string;
  nome: string;
  unidade: string;
  precoCentavos: number;
  categoria: string;
  descricao: string;
  larguraMm: number | null;
  comprimentoMm: number | null;
  clipeCodigo: string;
  parafusoCodigo: string;
  juntaMm: number;
  apoioMm: number;
}

function lerMm(v: unknown, campo: string): number | null {
  const n = lerMilimetros(v);
  if (n === undefined) throw new HttpErro(400, `${campo} inválido(a): informe em milímetros.`);
  return n;
}

function lerPreco(v: unknown): number {
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1e11) return v;
  if (typeof v === 'string') {
    const n = lerMoeda(v);
    if (n !== null && n <= 1e11) return n;
  }
  throw new HttpErro(400, 'Preço inválido.');
}

function lerProduto(x: Record<string, unknown>): DadosProduto {
  return {
    codigo: textoOpcional(x.codigo, 'Código', 40),
    nome: textoObrigatorio(x.nome, 'o nome do produto', 200),
    unidade: textoOpcional(x.unidade, 'Unidade', 10) || 'un',
    precoCentavos: lerPreco(x.precoCentavos),
    categoria: textoOpcional(x.categoria, 'Categoria', 60),
    descricao: textoOpcional(x.descricao, 'Descrição', 500),
    larguraMm: lerMm(x.larguraMm, 'Largura'),
    comprimentoMm: lerMm(x.comprimentoMm, 'Comprimento'),
    clipeCodigo: textoOpcional(x.clipeCodigo, 'Código do clipe', 40),
    parafusoCodigo: textoOpcional(x.parafusoCodigo, 'Código do parafuso', 40),
    juntaMm: x.juntaMm === undefined || x.juntaMm === null || x.juntaMm === '' || x.juntaMm === 0 || x.juntaMm === '0' ? 0 : (lerMm(x.juntaMm, 'Junta') ?? 0),
    apoioMm: lerMm(x.apoioMm, 'Espaçamento dos apoios') ?? 400,
  };
}

/** Clipe e parafuso precisam existir no catálogo (pelo código) para a conta funcionar. */
async function conferirFixacao(db: D1Database, empresaId: string, p: DadosProduto, extras: Set<string> = new Set()) {
  if (p.parafusoCodigo && !p.clipeCodigo) throw new HttpErro(400, 'Informe o clipe antes do parafuso.');
  if (p.clipeCodigo && !p.larguraMm) throw new HttpErro(400, 'Para calcular os clipes, informe a largura da peça.');
  for (const cod of [p.clipeCodigo, p.parafusoCodigo].filter(Boolean)) {
    if (cod === p.codigo) throw new HttpErro(400, 'O clipe ou parafuso não pode ser o próprio produto.');
    if (extras.has(cod)) continue;
    const ok = await db.prepare('SELECT 1 AS x FROM produtos WHERE empresa_id = ? AND codigo = ?').bind(empresaId, cod).first('x');
    if (!ok) throw new HttpErro(400, `Código ${cod} (fixação) não está no catálogo.`);
  }
}

const CAMPOS_MEDIDA = ['larguraMm', 'comprimentoMm', 'clipeCodigo', 'parafusoCodigo', 'juntaMm', 'apoioMm'] as const;
const CAMPOS_GRAVAR = 'nome = ?, unidade = ?, preco_centavos = ?, categoria = ?, descricao = ?, largura_mm = ?, comprimento_mm = ?, clipe_codigo = ?, parafuso_codigo = ?, junta_mm = ?, apoio_mm = ?';
const valoresGravar = (p: DadosProduto) => [p.nome, p.unidade, p.precoCentavos, p.categoria, p.descricao, p.larguraMm, p.comprimentoMm, p.clipeCodigo, p.parafusoCodigo, p.juntaMm, p.apoioMm];
const SQL_INSERIR = `INSERT INTO produtos (id, empresa_id, codigo, nome, unidade, preco_centavos, categoria, descricao, largura_mm, comprimento_mm,
  clipe_codigo, parafuso_codigo, junta_mm, apoio_mm, busca) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

const buscaProduto = (p: DadosProduto) => paraBusca(p.codigo, p.nome, p.categoria);

async function codigoLivre(db: D1Database, empresaId: string, codigo: string, ignorarId?: string) {
  if (!codigo) return;
  const outro = await db.prepare('SELECT id, nome FROM produtos WHERE empresa_id = ? AND codigo = ?').bind(empresaId, codigo).first<{ id: string; nome: string }>();
  if (outro && outro.id !== ignorarId) throw new HttpErro(409, `O código ${codigo} já é de "${outro.nome}".`);
}

/** Lista do catálogo. ?q= busca por nome, código ou categoria; ?todos=1 inclui os inativos. */
rotasCatalogo.get('/', async (c) => {
  const { empresaId } = c.get('ctx');
  const filtros = ['empresa_id = ?'];
  const params: unknown[] = [empresaId];
  if (c.req.query('todos') !== '1') filtros.push('ativo = 1');
  const q = paraBusca(c.req.query('q') ?? '').trim();
  for (const parte of q.split(/\s+/).filter(Boolean).slice(0, 5)) {
    filtros.push('busca LIKE ?');
    params.push(`%${parte}%`);
  }
  const limite = Math.min(Number(c.req.query('limite')) || 3000, 3000);
  const { results } = await c.env.DB.prepare(`${SELECT_PRODUTO} WHERE ${filtros.join(' AND ')} ORDER BY categoria, nome LIMIT ?`)
    .bind(...params, limite)
    .all<LinhaProduto>();
  return c.json({ produtos: results.map(produtoDaLinha) });
});

rotasCatalogo.post('/', async (c) => {
  exigePapel(c, 'dono', 'gestor');
  const { empresaId } = c.get('ctx');
  const db = c.env.DB;
  const p = lerProduto(await corpoJson(c));
  await codigoLivre(db, empresaId, p.codigo);
  await conferirFixacao(db, empresaId, p);
  const id = crypto.randomUUID();
  await db
    .prepare(SQL_INSERIR)
    .bind(id, empresaId, p.codigo, ...valoresGravar(p), buscaProduto(p))
    .run();
  return c.json(await produtoPorId(db, empresaId, id), 201);
});

rotasCatalogo.patch('/:id', async (c) => {
  exigePapel(c, 'dono', 'gestor');
  const { empresaId } = c.get('ctx');
  const db = c.env.DB;
  const atual = await produtoPorId(db, empresaId, c.req.param('id'));
  if (!atual) throw new HttpErro(404, 'Produto não encontrado.');
  const corpo = await corpoJson(c);
  const p = lerProduto({ ...atual, ...corpo });
  const ativo = corpo.ativo === undefined ? atual.ativo : corpo.ativo;
  if (typeof ativo !== 'boolean') throw new HttpErro(400, 'Campo "ativo" inválido.');
  await codigoLivre(db, empresaId, p.codigo, atual.id);
  await conferirFixacao(db, empresaId, p);
  // Código mudou: o código do Omie descoberto antes deixa de valer.
  await db
    .prepare(
      `UPDATE produtos SET codigo = ?, ${CAMPOS_GRAVAR}, ativo = ?, busca = ?, atualizado_em = ?,
         codigo_omie = CASE WHEN codigo = ? THEN codigo_omie ELSE NULL END
        WHERE empresa_id = ? AND id = ?`,
    )
    .bind(p.codigo, ...valoresGravar(p), ativo ? 1 : 0, buscaProduto(p), agoraIso(), p.codigo, empresaId, atual.id)
    .run();
  return c.json(await produtoPorId(db, empresaId, atual.id));
});

/**
 * Importa a planilha: [{ codigo?, nome, unidade?, precoCentavos (número ou "1.234,56"), categoria?, descricao? }].
 * Produto com código que já existe é atualizado (preço, nome...); sem código, sempre cria.
 */
rotasCatalogo.post('/importar', async (c) => {
  exigePapel(c, 'dono', 'gestor');
  const { empresaId } = c.get('ctx');
  const db = c.env.DB;
  const { linhas } = await corpoJson(c);
  if (!Array.isArray(linhas) || linhas.length === 0) throw new HttpErro(400, 'Nenhuma linha para importar.');
  if (linhas.length > 1000) throw new HttpErro(400, 'Importe até 1.000 produtos por vez.');
  const { results } = await db.prepare(`${SELECT_PRODUTO} WHERE empresa_id = ? AND codigo <> ''`).bind(empresaId).all<LinhaProduto>();
  const existentes = new Map(results.map((r) => [r.codigo, produtoDaLinha(r)]));
  const porCodigo = new Map(results.map((r) => [r.codigo, r.id]));
  const vistos = new Set<string>();
  const resultado: ResultadoImportacaoProdutos = { criados: 0, atualizados: 0, erros: [] };
  const ops: D1PreparedStatement[] = [];
  const agora = agoraIso();
  // Primeiro lê tudo: o clipe pode vir numa linha depois da régua que o usa.
  const lidas: { n: number; p: DadosProduto }[] = [];
  linhas.forEach((bruto: unknown, i: number) => {
    const n = i + 2;
    try {
      if (!bruto || typeof bruto !== 'object') throw new HttpErro(400, 'Linha inválida.');
      const linha = bruto as Record<string, unknown>;
      // Planilha sem as colunas de medida/fixação não apaga o que já estava no produto.
      const atual = typeof linha.codigo === 'string' ? existentes.get(linha.codigo.trim()) : undefined;
      const medidas = atual ? Object.fromEntries(CAMPOS_MEDIDA.filter((k) => !(k in linha)).map((k) => [k, atual[k]])) : {};
      const p = lerProduto({ ...medidas, ...linha });
      if (p.codigo && vistos.has(p.codigo)) throw new HttpErro(400, `Código ${p.codigo} repetido na planilha.`);
      if (p.codigo) vistos.add(p.codigo);
      lidas.push({ n, p });
    } catch (e) {
      resultado.erros.push({ linha: n, motivo: (e as Error).message });
    }
  });
  for (const { n, p } of lidas) {
    try {
      await conferirFixacao(db, empresaId, p, vistos);
      const existente = p.codigo ? porCodigo.get(p.codigo) : undefined;
      if (existente) {
        ops.push(
          db
            .prepare(`UPDATE produtos SET ${CAMPOS_GRAVAR}, ativo = 1, busca = ?, atualizado_em = ? WHERE empresa_id = ? AND id = ?`)
            .bind(...valoresGravar(p), buscaProduto(p), agora, empresaId, existente),
        );
        resultado.atualizados++;
      } else {
        ops.push(db.prepare(SQL_INSERIR).bind(crypto.randomUUID(), empresaId, p.codigo, ...valoresGravar(p), buscaProduto(p)));
        resultado.criados++;
      }
    } catch (e) {
      resultado.erros.push({ linha: n, motivo: (e as Error).message });
    }
  }
  resultado.erros.sort((a, b) => a.linha - b.linha);
  for (let i = 0; i < ops.length; i += 200) await db.batch(ops.slice(i, i + 200));
  await registro(db, { empresaId, usuarioId: c.get('usuario').id, acao: 'catalogo.importado', detalhes: { criados: resultado.criados, atualizados: resultado.atualizados } }).run();
  return c.json(resultado);
});
