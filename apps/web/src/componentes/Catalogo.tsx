import { clipesPorM2, COLUNAS_PRODUTO, formatarMoeda, lerMoeda, lerPlanilha, normalizarCabecalho, type Produto, type ResultadoImportacaoProdutos } from '@crm/core';
import { useMemo, useState } from 'react';
import { api } from '../api';
import { Aviso, botaoClass, botaoSecundarioClass, Campo, Cartao, inputClass, Janela, Selo, textareaClass, Vazio } from '../ui';
import { useCatalogo, veTudo, type Sessao } from './dados';

const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Catálogo da empresa: busca para todos; cadastro, edição e importação para dono e gestor. */
export function Catalogo({ sessao }: { sessao: Sessao }) {
  const [versao, setVersao] = useState(0);
  const [todos, setTodos] = useState<Produto[] | null>(null);
  const catalogo = useCatalogo(sessao.empresaId, versao);
  const [q, setQ] = useState('');
  const [editando, setEditando] = useState<Produto | 'novo' | null>(null);
  const [importando, setImportando] = useState(false);
  const pode = veTudo(sessao.papel);
  const lista = todos ?? catalogo.produtos;

  const filtrados = useMemo(() => {
    const partes = semAcento(q).split(/\s+/).filter(Boolean);
    return lista.filter((p) => partes.every((t) => semAcento(`${p.codigo} ${p.nome} ${p.categoria}`).includes(t)));
  }, [q, lista]);

  const recarregar = () => {
    setVersao((v) => v + 1);
    if (todos) void verInativos(true);
  };
  async function verInativos(sim: boolean) {
    if (!sim) return setTodos(null);
    const r = await api<{ produtos: Produto[] }>('GET', '/api/catalogo?todos=1');
    setTodos(r.produtos);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <input className={`${inputClass} flex-1 min-w-48`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nome, código ou categoria" />
        {pode && (
          <div className="flex gap-2">
            <button type="button" className={`${botaoSecundarioClass} h-11`} onClick={() => setImportando(true)}>
              Importar planilha
            </button>
            <button type="button" className={botaoClass} onClick={() => setEditando('novo')}>
              + Produto
            </button>
          </div>
        )}
      </div>
      <div className="flex items-center justify-between text-xs text-neutral-500">
        <span>
          {filtrados.length} de {lista.length} produto(s)
          {catalogo.offline && ' · sem internet, mostrando a cópia guardada'}
        </span>
        {pode && (
          <label className="flex items-center gap-1.5">
            <input type="checkbox" className="accent-cellos-azul" checked={Boolean(todos)} onChange={(e) => void verInativos(e.target.checked)} />
            Mostrar inativos
          </label>
        )}
      </div>

      <Cartao>
        {lista.length === 0 ? (
          <Vazio>{pode ? 'Catálogo vazio. Importe a planilha de preços ou cadastre os produtos.' : 'Catálogo vazio. Peça ao dono ou gestor para cadastrar os produtos.'}</Vazio>
        ) : (
          <table className="w-full text-sm -my-1">
            <thead className="hidden md:table-header-group text-xs text-neutral-500">
              <tr>
                <th className="text-left font-medium py-2 w-24">Código</th>
                <th className="text-left font-medium py-2">Produto</th>
                <th className="text-left font-medium py-2 hidden lg:table-cell">Categoria</th>
                <th className="text-right font-medium py-2 w-36">Preço</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {filtrados.slice(0, 300).map((p) => (
                <tr key={p.id} className={`${pode ? 'cursor-pointer hover:bg-neutral-50' : ''} ${p.ativo ? '' : 'opacity-50'}`} onClick={() => pode && setEditando(p)}>
                  <td className="hidden md:table-cell py-2.5 pr-2 text-xs text-neutral-500 font-mono">{p.codigo}</td>
                  <td className="py-2.5 pr-2">
                    <span className="block font-medium leading-snug">{p.nome}</span>
                    <span className="block text-xs text-neutral-500 md:hidden">{[p.codigo, p.categoria].filter(Boolean).join(' · ')}</span>
                    {!p.ativo && <Selo>inativo</Selo>}
                  </td>
                  <td className="hidden lg:table-cell py-2.5 pr-2 text-neutral-500">{p.categoria}</td>
                  <td className="py-2.5 text-right whitespace-nowrap font-semibold">
                    {formatarMoeda(p.precoCentavos)}
                    <span className="font-normal text-neutral-500 text-xs">/{p.unidade}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {filtrados.length > 300 && <p className="text-xs text-neutral-500 text-center">Mostrando 300. Refine a busca.</p>}
      </Cartao>

      {editando && <FormProduto produto={editando === 'novo' ? null : editando} onFechar={() => setEditando(null)} onSalvo={() => { setEditando(null); recarregar(); }} />}
      {importando && <ImportarProdutos onFechar={() => setImportando(false)} onFeito={recarregar} />}
    </div>
  );
}

function FormProduto({ produto, onFechar, onSalvo }: { produto: Produto | null; onFechar: () => void; onSalvo: () => void }) {
  const [form, setForm] = useState({
    codigo: produto?.codigo ?? '',
    nome: produto?.nome ?? '',
    unidade: produto?.unidade ?? 'un',
    preco: produto ? (produto.precoCentavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '',
    categoria: produto?.categoria ?? '',
    descricao: produto?.descricao ?? '',
    larguraMm: produto?.larguraMm ? String(produto.larguraMm) : '',
    comprimentoMm: produto?.comprimentoMm ? String(produto.comprimentoMm) : '',
    clipeCodigo: produto?.clipeCodigo ?? '',
    parafusoCodigo: produto?.parafusoCodigo ?? '',
    juntaMm: produto?.juntaMm ? String(produto.juntaMm) : '',
    apoioMm: String(produto?.apoioMm ?? 400),
  });
  const [medidas, setMedidas] = useState(Boolean(produto?.larguraMm || produto?.clipeCodigo));
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const preco = lerMoeda(form.preco);
  const porM2 = form.clipeCodigo ? clipesPorM2({ larguraMm: Number(form.larguraMm) || null, juntaMm: Number(form.juntaMm) || 0, apoioMm: Number(form.apoioMm) || 0 }) : null;

  async function salvar(extra: Record<string, unknown> = {}) {
    setErro('');
    setSalvando(true);
    try {
      const corpo = {
        codigo: form.codigo,
        nome: form.nome,
        unidade: form.unidade,
        precoCentavos: preco,
        categoria: form.categoria,
        descricao: form.descricao,
        larguraMm: form.larguraMm,
        comprimentoMm: form.comprimentoMm,
        clipeCodigo: form.clipeCodigo,
        parafusoCodigo: form.parafusoCodigo,
        juntaMm: form.juntaMm || 0,
        apoioMm: form.apoioMm,
        ...extra,
      };
      await api(produto ? 'PATCH' : 'POST', produto ? `/api/catalogo/${produto.id}` : '/api/catalogo', corpo);
      onSalvo();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Janela titulo={produto ? 'Editar produto' : 'Novo produto'} onFechar={onFechar}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void salvar();
        }}
      >
        <Campo rotulo="Nome">
          <input className={inputClass} value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} autoFocus />
        </Campo>
        <div className="grid grid-cols-3 gap-3">
          <Campo rotulo="Código">
            <input className={inputClass} value={form.codigo} onChange={(e) => setForm({ ...form, codigo: e.target.value })} />
          </Campo>
          <Campo rotulo="Unidade">
            <input className={inputClass} value={form.unidade} onChange={(e) => setForm({ ...form, unidade: e.target.value })} placeholder="un, m², m" />
          </Campo>
          <Campo rotulo="Preço (R$)" dica={preco ? formatarMoeda(preco) : undefined}>
            <input className={`${inputClass} ${preco === null ? 'border-red-400' : ''}`} inputMode="decimal" value={form.preco} onChange={(e) => setForm({ ...form, preco: e.target.value })} />
          </Campo>
        </div>
        <Campo rotulo="Categoria">
          <input className={inputClass} value={form.categoria} onChange={(e) => setForm({ ...form, categoria: e.target.value })} placeholder="Decks, Acessórios..." />
        </Campo>
        <Campo rotulo="Detalhes (uso interno)">
          <textarea className={textareaClass} rows={2} value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} />
        </Campo>
        {!medidas ? (
          <button type="button" className="text-sm text-cellos-azul underline" onClick={() => setMedidas(true)}>
            + Medidas da peça e fixação (régua, deck, revestimento)
          </button>
        ) : (
          <fieldset className="border border-neutral-200 rounded-xl p-3 space-y-3">
            <legend className="px-1 text-xs font-semibold text-neutral-600">Medidas e fixação</legend>
            <p className="text-xs text-neutral-500">
              Com unidade <strong>m²</strong>, largura e comprimento, o orçamento mostra quantas peças dão a área. Com o clipe, calcula sozinho os clipes (1 em cada cruzamento peça × apoio) e um parafuso por clipe.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Campo rotulo="Largura útil (mm)">
                <input className={inputClass} inputMode="numeric" value={form.larguraMm} onChange={(e) => setForm({ ...form, larguraMm: e.target.value })} placeholder="155" />
              </Campo>
              <Campo rotulo="Comprimento (mm)">
                <input className={inputClass} inputMode="numeric" value={form.comprimentoMm} onChange={(e) => setForm({ ...form, comprimentoMm: e.target.value })} placeholder="3660" />
              </Campo>
              <Campo rotulo="Código do clipe">
                <input className={inputClass} value={form.clipeCodigo} onChange={(e) => setForm({ ...form, clipeCodigo: e.target.value })} placeholder="do catálogo" />
              </Campo>
              <Campo rotulo="Código do parafuso">
                <input className={inputClass} value={form.parafusoCodigo} onChange={(e) => setForm({ ...form, parafusoCodigo: e.target.value })} placeholder="1 por clipe" />
              </Campo>
              <Campo rotulo="Junta entre peças (mm)">
                <input className={inputClass} inputMode="numeric" value={form.juntaMm} onChange={(e) => setForm({ ...form, juntaMm: e.target.value })} placeholder="0" />
              </Campo>
              <Campo rotulo="Apoios a cada (mm)">
                <input className={inputClass} inputMode="numeric" value={form.apoioMm} onChange={(e) => setForm({ ...form, apoioMm: e.target.value })} placeholder="400" />
              </Campo>
            </div>
            {porM2 !== null && <p className="text-xs text-cellos-azul">≈ {porM2.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} clipes por m²</p>}
          </fieldset>
        )}
        {erro && <Aviso>{erro}</Aviso>}
        <div className="flex gap-2">
          {produto && (
            <button type="button" className={`${botaoSecundarioClass} h-11`} disabled={salvando} onClick={() => salvar({ ativo: !produto.ativo })}>
              {produto.ativo ? 'Desativar' : 'Reativar'}
            </button>
          )}
          <button type="submit" className={`${botaoClass} flex-1`} disabled={salvando || !form.nome.trim() || preco === null}>
            {salvando ? 'Salvando...' : 'Salvar'}
          </button>
        </div>
      </form>
    </Janela>
  );
}

const NOME_CAMPO: Record<string, string> = {
  codigo: 'Código',
  nome: 'Produto',
  unidade: 'Unidade',
  precoCentavos: 'Preço',
  categoria: 'Categoria',
  descricao: 'Detalhes',
  larguraMm: 'Largura',
  comprimentoMm: 'Comprimento',
  clipeCodigo: 'Clipe',
  parafusoCodigo: 'Parafuso',
  juntaMm: 'Junta',
  apoioMm: 'Apoio',
};

function ImportarProdutos({ onFechar, onFeito }: { onFechar: () => void; onFeito: () => void }) {
  const [texto, setTexto] = useState('');
  const [resultado, setResultado] = useState<ResultadoImportacaoProdutos | null>(null);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  const tabela = texto.trim() ? lerPlanilha(texto) : [];
  const cabecalho = tabela[0] ?? [];
  const mapa = cabecalho.map((c) => COLUNAS_PRODUTO[normalizarCabecalho(c)] ?? null);
  const linhas = tabela.slice(1).map((l) => {
    const o: Record<string, string> = {};
    mapa.forEach((campo, i) => {
      if (campo && l[i] && !o[campo]) o[campo] = l[i];
    });
    return o;
  });
  const pronto = mapa.includes('nome') && mapa.includes('precoCentavos');

  async function ler(arquivo: File) {
    const buf = await arquivo.arrayBuffer();
    let t = new TextDecoder('utf-8').decode(buf);
    if (t.includes('�')) t = new TextDecoder('windows-1252').decode(buf);
    setTexto(t);
  }

  async function importar() {
    setErro('');
    setEnviando(true);
    try {
      const total: ResultadoImportacaoProdutos = { criados: 0, atualizados: 0, erros: [] };
      for (let i = 0; i < linhas.length; i += 1000) {
        const r = await api<ResultadoImportacaoProdutos>('POST', '/api/catalogo/importar', { linhas: linhas.slice(i, i + 1000) });
        total.criados += r.criados;
        total.atualizados += r.atualizados;
        total.erros.push(...r.erros.map((e) => ({ ...e, linha: e.linha + i })));
      }
      setResultado(total);
      onFeito();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  if (resultado) {
    return (
      <Janela titulo="Catálogo importado" onFechar={onFechar}>
        <Aviso tipo="ok">
          {resultado.criados} produto(s) novo(s) e {resultado.atualizados} atualizado(s).
        </Aviso>
        {resultado.erros.length > 0 && (
          <ul className="text-xs text-neutral-600 space-y-0.5 max-h-48 overflow-y-auto">
            {resultado.erros.map((e) => (
              <li key={e.linha}>
                Linha {e.linha}: {e.motivo}
              </li>
            ))}
          </ul>
        )}
        <button type="button" className={`${botaoClass} w-full`} onClick={onFechar}>
          Fechar
        </button>
      </Janela>
    );
  }

  return (
    <Janela titulo="Importar catálogo" onFechar={onFechar} largura="md:max-w-2xl">
      <p className="text-sm text-neutral-600">
        A primeira linha precisa ter os títulos. Reconhecemos: <strong>Produto</strong> (ou Nome/Descrição) e <strong>Preço</strong> (obrigatórios), Código, Unidade e Categoria.
      </p>
      <p className="text-xs text-neutral-500">
        Para peças vendidas por m² com clipes: Largura (mm), Comprimento (mm), Clipe e Parafuso (códigos do próprio catálogo), Junta (mm) e Apoio (mm, espaçamento da estrutura). Sem essas colunas, o que já estava no produto fica como está.
      </p>
      <p className="text-xs text-neutral-500">Produto com código que já existe tem o preço e o nome atualizados. Copie as linhas do Excel e cole abaixo, ou escolha um arquivo CSV.</p>
      <label className={`${botaoSecundarioClass} h-10 inline-flex items-center cursor-pointer`}>
        Escolher arquivo CSV
        <input type="file" accept=".csv,.txt,text/csv,text/plain" className="hidden" onChange={(e) => e.target.files?.[0] && void ler(e.target.files[0])} />
      </label>
      <textarea className={`${textareaClass} font-mono text-xs`} rows={6} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={'Código\tProduto\tUnidade\tPreço\nD01\tDeck de cumaru 21mm\tm²\t210,00'} />
      {cabecalho.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5 text-xs">
            {cabecalho.map((c, i) => (
              <span key={i} className={`px-2 py-0.5 rounded-full ${mapa[i] ? 'bg-emerald-100 text-emerald-800' : 'bg-neutral-100 text-neutral-400 line-through'}`}>
                {c || '(vazio)'}
                {mapa[i] && ` → ${NOME_CAMPO[mapa[i]!]}`}
              </span>
            ))}
          </div>
          <p className="text-xs text-neutral-500">{linhas.length} linha(s) encontradas.</p>
        </div>
      )}
      {cabecalho.length > 0 && !pronto && <Aviso>Precisamos das colunas Produto e Preço. Confira a primeira linha.</Aviso>}
      {erro && <Aviso>{erro}</Aviso>}
      <button type="button" className={`${botaoClass} w-full`} disabled={enviando || !pronto || linhas.length === 0} onClick={importar}>
        {enviando ? 'Importando...' : `Importar ${linhas.length || ''} produto(s)`}
      </button>
    </Janela>
  );
}
