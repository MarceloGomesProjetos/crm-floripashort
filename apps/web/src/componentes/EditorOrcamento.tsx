import {
  calcularFixacao,
  calcularTotais,
  detalheDoItem,
  formatarMoeda,
  formatarPercentual,
  hojeLocal,
  lerMoeda,
  lerPercentual,
  lerQuantidade,
  somarDias,
  totalItem,
  type Oportunidade,
  type Orcamento,
  type Produto,
} from '@crm/core';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { Aviso, botaoClass, botaoSecundarioClass, Campo, Cartao, inputClass, textareaClass } from '../ui';
import { ClienteBusca } from './ClienteBusca';
import { gravarLocal, lerLocal, useAtrasado, useCatalogo, type PresetOrcamento, type Sessao } from './dados';

interface ItemForm {
  chave: string;
  produtoId: string | null;
  codigo: string;
  descricao: string;
  unidade: string;
  quantidade: string;
  preco: string;
  /** Preço do catálogo (null = item avulso, a tabela é o próprio preço). */
  precoTabela: number | null;
}

interface Form {
  cliente: { id: string; nome: string } | null;
  oportunidadeId: string;
  itens: ItemForm[];
  desconto: string;
  validade: string;
  observacoes: string;
}

const novaChave = () => Math.random().toString(36).slice(2);
const precoTexto = (c: number) => (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function formDoOrcamento(o: Orcamento): Form {
  return {
    cliente: { id: o.clienteId, nome: o.clienteNome },
    oportunidadeId: o.oportunidadeId ?? '',
    // Clipes e parafusos calculados não entram no formulário: o editor recalcula pela área.
    itens: o.itens.filter((i) => !i.automatico).map((i) => ({
      chave: i.id,
      produtoId: i.produtoId,
      codigo: i.codigo,
      descricao: i.descricao,
      unidade: i.unidade,
      quantidade: i.quantidade.toLocaleString('pt-BR', { maximumFractionDigits: 3 }),
      preco: precoTexto(i.precoUnitarioCentavos),
      precoTabela: i.produtoId ? i.precoTabelaCentavos : null,
    })),
    desconto: o.descontoBp ? (o.descontoBp / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : '',
    validade: o.validade,
    observacoes: o.observacoes,
  };
}

interface Props {
  sessao: Sessao;
  /** Orçamento existente (editar) ou nada (novo). */
  orcamento: Orcamento | null;
  preset?: PresetOrcamento;
  meuLimiteBp: number;
  onCancelar: () => void;
  onSalvo: (o: Orcamento) => void;
}

/** Montagem do orçamento: cliente, itens do catálogo ou avulsos, desconto e validade. O rascunho fica guardado no aparelho. */
export function EditorOrcamento({ sessao, orcamento, preset, meuLimiteBp, onCancelar, onSalvo }: Props) {
  const chaveRascunho = `crm.rascunho.${sessao.empresaId}.${orcamento?.id ?? 'novo'}`;
  const [form, setForm] = useState<Form>(() => {
    const salvo = lerLocal<Form>(chaveRascunho);
    if (salvo && !preset?.cliente) return salvo;
    if (orcamento) return formDoOrcamento(orcamento);
    return { cliente: preset?.cliente ?? null, oportunidadeId: preset?.oportunidadeId ?? '', itens: [], desconto: '', validade: somarDias(hojeLocal(), 15), observacoes: '' };
  });
  const [restaurado] = useState(() => Boolean(lerLocal<Form>(chaveRascunho)) && !preset?.cliente);
  const catalogo = useCatalogo(sessao.empresaId);
  const [busca, setBusca] = useState('');
  const termo = useAtrasado(busca, 120);
  const [oportunidades, setOportunidades] = useState<Oportunidade[]>([]);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  // Guarda o rascunho a cada alteração (vale sem internet e se o app fechar).
  useEffect(() => gravarLocal(chaveRascunho, form), [chaveRascunho, form]);

  useEffect(() => {
    setOportunidades([]);
    if (!form.cliente) return;
    api<{ oportunidades: Oportunidade[] }>('GET', `/api/clientes/${form.cliente.id}/resumo`)
      .then((r) => setOportunidades(r.oportunidades.filter((o) => o.status === 'aberta' || o.id === form.oportunidadeId)))
      .catch(() => {});
  }, [form.cliente, form.oportunidadeId]);

  const resultados = useMemo(() => {
    const partes = semAcento(termo).split(/\s+/).filter(Boolean);
    if (!partes.length) return [];
    return catalogo.produtos.filter((p) => partes.every((t) => semAcento(`${p.codigo} ${p.nome} ${p.categoria}`).includes(t))).slice(0, 12);
  }, [termo, catalogo.produtos]);

  const lidos = form.itens.map((i) => ({ q: lerQuantidade(i.quantidade), p: lerMoeda(i.preco) }));
  const itensValidos = lidos.every((l) => l.q !== null && l.p !== null);
  const descontoBp = lerPercentual(form.desconto);

  // Fixação oculta (clipes e parafusos) calculada pela área das peças que têm clipe no cadastro.
  const porId = useMemo(() => new Map(catalogo.produtos.map((p) => [p.id, p])), [catalogo.produtos]);
  const porCodigo = useMemo(() => new Map(catalogo.produtos.filter((p) => p.codigo).map((p) => [p.codigo, p])), [catalogo.produtos]);
  const manuais = new Set(form.itens.map((i) => i.produtoId).filter(Boolean));
  const linhasFixacao = calcularFixacao(form.itens.map((i, k) => ({ produto: i.produtoId ? porId.get(i.produtoId) : null, quantidade: lidos[k].q ?? 0 })));
  const fixacao = linhasFixacao.flatMap((l) => {
    const p = porCodigo.get(l.codigo);
    return p && !manuais.has(p.id) ? [{ produto: p, quantidade: l.quantidade, tipo: l.tipo }] : [];
  });
  const fixacaoFaltando = linhasFixacao.filter((l) => !porCodigo.has(l.codigo)).map((l) => l.codigo);

  const totais = calcularTotais(
    [
      ...form.itens.map((i, k) => ({ quantidade: lidos[k].q ?? 0, precoUnitarioCentavos: lidos[k].p ?? 0, precoTabelaCentavos: i.precoTabela ?? lidos[k].p ?? 0 })),
      ...fixacao.map((f) => ({ quantidade: f.quantidade, precoUnitarioCentavos: f.produto.precoCentavos, precoTabelaCentavos: f.produto.precoCentavos })),
    ],
    descontoBp ?? 0,
  );
  const aprovado = orcamento?.descontoAprovadoBp ?? 0;
  const precisaAprovar = totais.descontoEfetivoBp > Math.max(meuLimiteBp, aprovado);

  const mudarItem = (chave: string, campo: Partial<ItemForm>) => setForm((f) => ({ ...f, itens: f.itens.map((i) => (i.chave === chave ? { ...i, ...campo } : i)) }));
  const tirarItem = (chave: string) => setForm((f) => ({ ...f, itens: f.itens.filter((i) => i.chave !== chave) }));
  /** Passa um item calculado para a lista normal, para mudar a quantidade à mão. */
  function ajustarFixacao(p: Produto, quantidade: number) {
    setForm((f) => ({
      ...f,
      itens: [...f.itens, { chave: novaChave(), produtoId: p.id, codigo: p.codigo, descricao: p.nome, unidade: p.unidade, quantidade: String(quantidade), preco: precoTexto(p.precoCentavos), precoTabela: p.precoCentavos }],
    }));
  }

  function adicionar(p: Produto | null) {
    setForm((f) => ({
      ...f,
      itens: [
        ...f.itens,
        p
          ? { chave: novaChave(), produtoId: p.id, codigo: p.codigo, descricao: p.nome, unidade: p.unidade, quantidade: '1', preco: precoTexto(p.precoCentavos), precoTabela: p.precoCentavos }
          : { chave: novaChave(), produtoId: null, codigo: '', descricao: '', unidade: 'un', quantidade: '1', preco: '', precoTabela: null },
      ],
    }));
    setBusca('');
  }

  async function salvar() {
    setErro('');
    if (!form.cliente) return setErro('Escolha o cliente.');
    if (!form.itens.length) return setErro('Inclua pelo menos um item.');
    if (!itensValidos) return setErro('Confira quantidade e preço dos itens.');
    if (descontoBp === null) return setErro('Desconto inválido (de 0 a 100%).');
    setSalvando(true);
    try {
      const corpo = {
        clienteId: form.cliente.id,
        oportunidadeId: form.oportunidadeId || null,
        itens: [
          ...form.itens.map((i, k) => ({ produtoId: i.produtoId, codigo: i.codigo, descricao: i.descricao, unidade: i.unidade, quantidade: lidos[k].q, precoUnitarioCentavos: lidos[k].p })),
          ...fixacao.map((f) => ({ produtoId: f.produto.id, codigo: f.produto.codigo, descricao: f.produto.nome, unidade: f.produto.unidade, quantidade: f.quantidade, precoUnitarioCentavos: f.produto.precoCentavos, automatico: true })),
        ],
        descontoBp,
        validade: form.validade,
        observacoes: form.observacoes,
      };
      const o = await api<Orcamento>(orcamento ? 'PUT' : 'POST', orcamento ? `/api/orcamentos/${orcamento.id}` : '/api/orcamentos', corpo);
      gravarLocal(chaveRascunho, null);
      onSalvo(o);
    } catch (e) {
      const msg = (e as Error).message;
      setErro(msg.startsWith('Sem conexão') ? 'Sem internet agora. O orçamento ficou guardado neste aparelho: abra de novo e salve quando a conexão voltar.' : msg);
    } finally {
      setSalvando(false);
    }
  }

  function cancelar() {
    gravarLocal(chaveRascunho, null);
    onCancelar();
  }

  return (
    <form
      className="space-y-4 lg:space-y-0 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6 lg:items-start"
      onSubmit={(e) => {
        e.preventDefault();
        void salvar();
      }}
    >
      <div className="space-y-4 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <button type="button" onClick={cancelar} className="text-sm text-neutral-500">
            ‹ {orcamento ? `Orçamento nº ${orcamento.numero}` : 'Orçamentos'}
          </button>
          <h2 className="text-base font-semibold">{orcamento ? `Editar orçamento nº ${orcamento.numero}` : 'Novo orçamento'}</h2>
        </div>
        {restaurado && <Aviso tipo="ok">Continuando o rascunho guardado neste aparelho.</Aviso>}
        {orcamento?.status === 'enviado' && <Aviso tipo="ok">Este orçamento já foi enviado. Ao salvar, ele vira uma nova versão e precisa ser enviado de novo.</Aviso>}

        <Cartao titulo="Cliente">
          <ClienteBusca valor={form.cliente} onEscolher={(c) => setForm({ ...form, cliente: c, oportunidadeId: '' })} />
          {form.cliente && (
            <Campo rotulo="Oportunidade" dica="Sem oportunidade, uma é criada no funil quando a proposta for enviada.">
              <select className={inputClass} value={form.oportunidadeId} onChange={(e) => setForm({ ...form, oportunidadeId: e.target.value })}>
                <option value="">Nenhuma (criar ao enviar)</option>
                {oportunidades.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.titulo}
                  </option>
                ))}
              </select>
            </Campo>
          )}
        </Cartao>

        <Cartao titulo={`Itens${form.itens.length ? ` (${form.itens.length})` : ''}`}>
          {form.itens.length > 0 && (
            <div className="hidden md:grid grid-cols-[minmax(0,1fr)_84px_72px_110px_100px_28px] gap-2 text-[11px] font-medium text-neutral-500 px-1">
              <span>Descrição</span>
              <span className="text-right">Qtd.</span>
              <span>Un.</span>
              <span className="text-right">Preço un. (R$)</span>
              <span className="text-right">Total</span>
              <span />
            </div>
          )}
          <ul className="space-y-3 md:space-y-2">
            {form.itens.map((i, k) => {
              const l = lidos[k];
              const abaixo = i.precoTabela !== null && l.p !== null && l.p < i.precoTabela;
              return (
                <li key={i.chave} className="border border-neutral-200 rounded-xl p-3 space-y-2 md:border-0 md:p-0 md:space-y-0 md:grid md:grid-cols-[minmax(0,1fr)_84px_72px_110px_100px_28px] md:gap-2 md:items-center">
                  <div className="flex items-start gap-2 md:block min-w-0">
                    <input
                      className={`${inputClass} md:h-10 md:text-sm`}
                      value={i.descricao}
                      onChange={(e) => mudarItem(i.chave, { descricao: e.target.value })}
                      placeholder="Descrição do item"
                      aria-label="Descrição"
                      readOnly={Boolean(i.produtoId)}
                      title={i.codigo ? `Código ${i.codigo}` : undefined}
                    />
                    <button type="button" className="md:hidden h-11 w-9 shrink-0 text-neutral-400 text-xl" onClick={() => tirarItem(i.chave)} aria-label="Tirar item">
                      ×
                    </button>
                    {(() => {
                      const prod = i.produtoId ? porId.get(i.produtoId) : undefined;
                      const det = prod && l.q ? detalheDoItem(prod, l.q) : '';
                      return det ? <span className="hidden md:block text-[11px] text-cellos-azul/80 px-1 pt-0.5">{det}</span> : null;
                    })()}
                  </div>
                  {(() => {
                    const prod = i.produtoId ? porId.get(i.produtoId) : undefined;
                    const det = prod && l.q ? detalheDoItem(prod, l.q) : '';
                    return det ? <p className="md:hidden text-xs text-cellos-azul/80 -mt-1">{det}</p> : null;
                  })()}
                  <div className="grid grid-cols-[1fr_76px_1.3fr] gap-2 md:contents">
                    <label className="text-[11px] text-neutral-500 md:contents">
                      <span className="md:hidden">Qtd.</span>
                      <input className={`${inputClass} text-right md:h-10 md:text-sm ${l.q === null ? 'border-red-400' : ''}`} inputMode="decimal" value={i.quantidade} onChange={(e) => mudarItem(i.chave, { quantidade: e.target.value })} aria-label="Quantidade" />
                    </label>
                    <label className="text-[11px] text-neutral-500 md:contents">
                      <span className="md:hidden">Un.</span>
                      <input className={`${inputClass} px-2 md:h-10 md:text-sm`} value={i.unidade} onChange={(e) => mudarItem(i.chave, { unidade: e.target.value })} readOnly={Boolean(i.produtoId)} aria-label="Unidade" />
                    </label>
                    <label className="text-[11px] text-neutral-500 md:contents">
                      <span className="md:hidden">Preço un. (R$)</span>
                      <input className={`${inputClass} text-right md:h-10 md:text-sm ${l.p === null ? 'border-red-400' : abaixo ? 'border-amber-400' : ''}`} inputMode="decimal" value={i.preco} onChange={(e) => mudarItem(i.chave, { preco: e.target.value })} aria-label="Preço unitário" />
                    </label>
                  </div>
                  <div className="flex items-center justify-between text-sm md:block md:text-right">
                    <span className="text-xs text-neutral-500 md:hidden">{abaixo ? `Tabela ${formatarMoeda(i.precoTabela!)}` : i.codigo ? `Cód. ${i.codigo}` : ''}</span>
                    <span className="font-semibold">{formatarMoeda(totalItem(l.q ?? 0, l.p ?? 0))}</span>
                  </div>
                  <button type="button" className="hidden md:block h-10 text-neutral-400 hover:text-red-600 text-lg" onClick={() => tirarItem(i.chave)} aria-label="Tirar item">
                    ×
                  </button>
                </li>
              );
            })}
          </ul>

          {fixacao.length > 0 && (
            <div className="rounded-xl bg-cellos-fundo border border-cellos-areia/60 p-3 space-y-2">
              <p className="text-xs font-semibold text-cellos-azul">Fixação calculada pela área</p>
              <ul className="space-y-1.5">
                {fixacao.map((f) => (
                  <li key={f.produto.id} className="flex items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{f.produto.nome}</span>
                      <span className="block text-xs text-neutral-500">
                        {f.quantidade} {f.produto.unidade} × {formatarMoeda(f.produto.precoCentavos)}
                      </span>
                    </span>
                    <span className="font-semibold shrink-0">{formatarMoeda(totalItem(f.quantidade, f.produto.precoCentavos))}</span>
                    <button type="button" className="text-xs text-cellos-azul underline shrink-0" onClick={() => ajustarFixacao(f.produto, f.quantidade)}>
                      ajustar
                    </button>
                  </li>
                ))}
              </ul>
              <p className="text-[11px] text-neutral-500">Um clipe em cada cruzamento da peça com o apoio da estrutura, e um parafuso por clipe. Muda sozinho quando a área muda; toque em ajustar para definir à mão.</p>
            </div>
          )}
          {fixacaoFaltando.length > 0 && <Aviso>Fixação sem produto no catálogo: {fixacaoFaltando.join(', ')}. Cadastre (ou reative) para entrar no orçamento.</Aviso>}

          <div className="space-y-1.5 pt-1">
            <input className={inputClass} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={catalogo.produtos.length ? `Buscar no catálogo (${catalogo.produtos.length} produtos)` : 'Catálogo vazio: use item avulso'} aria-label="Buscar produto" />
            {busca.trim() && (
              <ul className="border border-neutral-200 rounded-xl divide-y divide-neutral-100 max-h-72 overflow-y-auto">
                {resultados.map((p) => (
                  <li key={p.id}>
                    <button type="button" className="w-full text-left px-3 py-2.5 hover:bg-neutral-50 flex items-center gap-3" onClick={() => adicionar(p)}>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium truncate">{p.nome}</span>
                        <span className="block text-xs text-neutral-500">{[p.codigo, p.categoria].filter(Boolean).join(' · ')}</span>
                      </span>
                      <span className="text-sm font-semibold shrink-0">
                        {formatarMoeda(p.precoCentavos)}
                        <span className="font-normal text-neutral-500">/{p.unidade}</span>
                      </span>
                    </button>
                  </li>
                ))}
                {resultados.length === 0 && <li className="px-3 py-2.5 text-sm text-neutral-500">Nada encontrado no catálogo.</li>}
              </ul>
            )}
            <div className="flex flex-wrap items-center gap-2 justify-between">
              <button type="button" className={botaoSecundarioClass} onClick={() => adicionar(null)}>
                + Item avulso
              </button>
              {catalogo.offline && catalogo.em && <span className="text-[11px] text-amber-700">Sem internet: catálogo guardado em {new Date(catalogo.em).toLocaleDateString('pt-BR')}</span>}
            </div>
          </div>
        </Cartao>
      </div>

      <div className="space-y-4 lg:sticky lg:top-20">
        <Cartao titulo="Resumo">
          <div className="grid grid-cols-2 gap-3">
            <Campo rotulo="Desconto geral (%)">
              <input className={`${inputClass} ${descontoBp === null ? 'border-red-400' : ''}`} inputMode="decimal" value={form.desconto} onChange={(e) => setForm({ ...form, desconto: e.target.value })} placeholder="0" />
            </Campo>
            <Campo rotulo="Válido até">
              <input type="date" className={inputClass} value={form.validade} onChange={(e) => setForm({ ...form, validade: e.target.value })} />
            </Campo>
          </div>
          <dl className="text-sm space-y-1.5 pt-1">
            <div className="flex justify-between">
              <dt className="text-neutral-500">Subtotal</dt>
              <dd>{formatarMoeda(totais.subtotalCentavos)}</dd>
            </div>
            {totais.descontoCentavos > 0 && (
              <div className="flex justify-between">
                <dt className="text-neutral-500">Desconto ({formatarPercentual(descontoBp ?? 0)})</dt>
                <dd>- {formatarMoeda(totais.descontoCentavos)}</dd>
              </div>
            )}
            <div className="flex justify-between items-baseline border-t border-neutral-100 pt-2">
              <dt className="font-semibold">Total</dt>
              <dd className="text-xl font-semibold text-cellos-azul">{formatarMoeda(totais.totalCentavos)}</dd>
            </div>
          </dl>
          {totais.descontoEfetivoBp > 0 && (
            <p className={`text-xs rounded-lg px-2.5 py-2 ${precisaAprovar ? 'bg-amber-50 text-amber-800 border border-amber-200' : 'bg-neutral-50 text-neutral-600'}`}>
              Desconto sobre a tabela: <strong>{formatarPercentual(totais.descontoEfetivoBp)}</strong>.{' '}
              {precisaAprovar
                ? `Passa do seu limite de ${formatarPercentual(meuLimiteBp)}: ao salvar, o dono recebe o pedido no WhatsApp para aprovar.`
                : meuLimiteBp < 10000
                  ? `Dentro do seu limite de ${formatarPercentual(Math.max(meuLimiteBp, aprovado))}.`
                  : ''}
            </p>
          )}
          <Campo rotulo="Observações (saem no PDF)">
            <textarea className={textareaClass} rows={3} value={form.observacoes} onChange={(e) => setForm({ ...form, observacoes: e.target.value })} placeholder="Frete, instalação, prazo combinado..." />
          </Campo>
        </Cartao>
        {erro && <Aviso>{erro}</Aviso>}
        <div className="flex gap-2">
          <button type="button" className={`${botaoSecundarioClass} h-11`} onClick={cancelar}>
            Cancelar
          </button>
          <button type="submit" className={`${botaoClass} flex-1`} disabled={salvando}>
            {salvando ? 'Salvando...' : precisaAprovar ? 'Salvar e pedir aprovação' : 'Salvar orçamento'}
          </button>
        </div>
      </div>
    </form>
  );
}
