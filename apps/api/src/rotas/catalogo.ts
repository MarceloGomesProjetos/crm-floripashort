// Catálogo de produtos da empresa: lista, cadastro e importação de planilha (CSV ou colado do Excel).
import { lerMoeda, type ResultadoImportacaoProdutos } from '@crm/core';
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
  };
}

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
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO produtos (id, empresa_id, codigo, nome, unidade, preco_centavos, categoria, descricao, busca)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, empresaId, p.codigo, p.nome, p.unidade, p.precoCentavos, p.categoria, p.descricao, buscaProduto(p))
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
  await db
    .prepare(
      `UPDATE produtos SET codigo = ?, nome = ?, unidade = ?, preco_centavos = ?, categoria = ?, descricao = ?, ativo = ?, busca = ?, atualizado_em = ?
        WHERE empresa_id = ? AND id = ?`,
    )
    .bind(p.codigo, p.nome, p.unidade, p.precoCentavos, p.categoria, p.descricao, ativo ? 1 : 0, buscaProduto(p), agoraIso(), empresaId, atual.id)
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
  const { results } = await db.prepare("SELECT id, codigo FROM produtos WHERE empresa_id = ? AND codigo <> ''").bind(empresaId).all<{ id: string; codigo: string }>();
  const porCodigo = new Map(results.map((r) => [r.codigo, r.id]));
  const vistos = new Set<string>();
  const resultado: ResultadoImportacaoProdutos = { criados: 0, atualizados: 0, erros: [] };
  const ops: D1PreparedStatement[] = [];
  const agora = agoraIso();
  linhas.forEach((bruto: unknown, i: number) => {
    const n = i + 2;
    try {
      if (!bruto || typeof bruto !== 'object') throw new HttpErro(400, 'Linha inválida.');
      const p = lerProduto(bruto as Record<string, unknown>);
      if (p.codigo && vistos.has(p.codigo)) throw new HttpErro(400, `Código ${p.codigo} repetido na planilha.`);
      if (p.codigo) vistos.add(p.codigo);
      const existente = p.codigo ? porCodigo.get(p.codigo) : undefined;
      if (existente) {
        ops.push(
          db
            .prepare(
              `UPDATE produtos SET nome = ?, unidade = ?, preco_centavos = ?, categoria = ?, descricao = ?, ativo = 1, busca = ?, atualizado_em = ?
                WHERE empresa_id = ? AND id = ?`,
            )
            .bind(p.nome, p.unidade, p.precoCentavos, p.categoria, p.descricao, buscaProduto(p), agora, empresaId, existente),
        );
        resultado.atualizados++;
      } else {
        ops.push(
          db
            .prepare(
              `INSERT INTO produtos (id, empresa_id, codigo, nome, unidade, preco_centavos, categoria, descricao, busca)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(crypto.randomUUID(), empresaId, p.codigo, p.nome, p.unidade, p.precoCentavos, p.categoria, p.descricao, buscaProduto(p)),
        );
        resultado.criados++;
      }
    } catch (e) {
      resultado.erros.push({ linha: n, motivo: (e as Error).message });
    }
  });
  for (let i = 0; i < ops.length; i += 200) await db.batch(ops.slice(i, i + 200));
  await registro(db, { empresaId, usuarioId: c.get('usuario').id, acao: 'catalogo.importado', detalhes: { criados: resultado.criados, atualizados: resultado.atualizados } }).run();
  return c.json(resultado);
});
