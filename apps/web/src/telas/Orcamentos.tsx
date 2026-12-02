import { formatarMoeda, formatarPercentual, type AprovacaoDesconto, type LimitesDesconto, type Orcamento, type OrcamentoResumo, type StatusOrcamento } from '@crm/core';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { Catalogo } from '../componentes/Catalogo';
import { useAtrasado, veTudo, type PresetOrcamento, type Sessao } from '../componentes/dados';
import { EditorOrcamento } from '../componentes/EditorOrcamento';
import { SeloStatus, VerOrcamento } from '../componentes/VerOrcamento';
import { Aviso, botaoClass, Carregando, dataCurta, inputClass, quando, selectPequenoClass, Vazio } from '../ui';

/** Para onde a tela de orçamentos deve abrir (vindo do funil, da ficha do cliente ou da lista). */
export type AlvoOrcamento = { id: string } | { novo: PresetOrcamento } | null;

interface Config {
  meuLimiteBp: number;
  limites: LimitesDesconto;
  whatsappEmpresa: boolean;
}

type Secao = 'lista' | 'catalogo' | 'aprovacoes';

export function Orcamentos({ sessao, alvo, onAlvo }: { sessao: Sessao; alvo: AlvoOrcamento; onAlvo: (a: AlvoOrcamento) => void }) {
  const [secao, setSecao] = useState<Secao>('lista');
  const [config, setConfig] = useState<Config | null>(null);
  const [aprovacoes, setAprovacoes] = useState<AprovacaoDesconto[]>([]);
  const [aberto, setAberto] = useState<Orcamento | null>(null);
  const [editando, setEditando] = useState(false);
  const [versao, setVersao] = useState(0);
  const [erro, setErro] = useState('');
  const gestor = veTudo(sessao.papel);

  useEffect(() => {
    api<Config>('GET', '/api/orcamentos/config').then(setConfig).catch((e) => setErro(e.message));
  }, []);
  const carregarAprovacoes = useCallback(() => {
    if (gestor) api<{ aprovacoes: AprovacaoDesconto[] }>('GET', '/api/orcamentos/aprovacoes').then((r) => setAprovacoes(r.aprovacoes)).catch(() => {});
  }, [gestor]);
  useEffect(carregarAprovacoes, [carregarAprovacoes, versao]);

  // Abre o orçamento pedido.
  useEffect(() => {
    setErro('');
    setEditando(false);
    if (!alvo) return setAberto(null);
    if ('novo' in alvo) {
      setAberto(null);
      setEditando(true);
      setSecao('lista');
      return;
    }
    setSecao('lista');
    if (aberto?.id === alvo.id) return;
    api<Orcamento>('GET', `/api/orcamentos/${alvo.id}`)
      .then(setAberto)
      .catch((e) => setErro(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alvo]);

  if (!config) return erro ? <Aviso>{erro}</Aviso> : <Carregando />;

  if (editando) {
    return (
      <EditorOrcamento
        key={aberto?.id ?? 'novo'}
        sessao={sessao}
        orcamento={aberto}
        preset={alvo && 'novo' in alvo ? alvo.novo : undefined}
        meuLimiteBp={config.meuLimiteBp}
        onCancelar={() => (aberto ? setEditando(false) : onAlvo(null))}
        onSalvo={(o) => {
          setAberto(o);
          setEditando(false);
          setVersao((v) => v + 1);
          onAlvo({ id: o.id });
        }}
      />
    );
  }

  if (alvo && 'id' in alvo) {
    if (!aberto || aberto.id !== alvo.id) return erro ? <Aviso>{erro}</Aviso> : <Carregando />;
    return (
      <VerOrcamento
        sessao={sessao}
        orcamento={aberto}
        meuLimiteBp={config.meuLimiteBp}
        whatsappEmpresa={config.whatsappEmpresa}
        onVoltar={() => onAlvo(null)}
        onEditar={() => setEditando(true)}
        onMudou={(o) => {
          if (o) setAberto(o);
          setVersao((v) => v + 1);
        }}
      />
    );
  }

  const secoes: [Secao, string][] = [
    ['lista', 'Orçamentos'],
    ['catalogo', 'Catálogo'],
    ...(gestor ? [['aprovacoes', `Aprovações${aprovacoes.length ? ` (${aprovacoes.length})` : ''}`] as [Secao, string]] : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 justify-between flex-wrap">
        <div className="inline-flex bg-white border border-neutral-200 rounded-full p-1" role="tablist">
          {secoes.map(([id, nome]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={secao === id}
              onClick={() => setSecao(id)}
              className={`px-3.5 py-1.5 rounded-full text-sm font-medium ${secao === id ? 'bg-cellos-azul text-white' : 'text-neutral-600'} ${id === 'aprovacoes' && aprovacoes.length && secao !== id ? 'text-amber-700' : ''}`}
            >
              {nome}
            </button>
          ))}
        </div>
        {secao === 'lista' && (
          <button type="button" className={botaoClass} onClick={() => onAlvo({ novo: {} })}>
            + Novo orçamento
          </button>
        )}
      </div>

      {secao === 'lista' && gestor && aprovacoes.length > 0 && (
        <button type="button" onClick={() => setSecao('aprovacoes')} className="w-full text-left text-sm rounded-xl bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2.5">
          {aprovacoes.length} pedido(s) de desconto esperando sua decisão. Ver aprovações ›
        </button>
      )}
      {secao === 'lista' && <ListaOrcamentos sessao={sessao} versao={versao} onAbrir={(id) => onAlvo({ id })} />}
      {secao === 'catalogo' && <Catalogo sessao={sessao} />}
      {secao === 'aprovacoes' && (
        <Aprovacoes
          aprovacoes={aprovacoes}
          meuLimiteBp={config.meuLimiteBp}
          onAbrir={(id) => onAlvo({ id })}
          onDecidido={() => {
            setVersao((v) => v + 1);
          }}
        />
      )}
    </div>
  );
}

const FILTROS: ['' | StatusOrcamento, string][] = [
  ['', 'Todos'],
  ['rascunho', 'Prontos'],
  ['aguardando', 'Aguardando'],
  ['enviado', 'Enviados'],
  ['aceito', 'Aceitos'],
  ['recusado', 'Recusados'],
];

function ListaOrcamentos({ sessao, versao, onAbrir }: { sessao: Sessao; versao: number; onAbrir: (id: string) => void }) {
  const [lista, setLista] = useState<OrcamentoResumo[] | null>(null);
  const [status, setStatus] = useState<'' | StatusOrcamento>('');
  const [responsavel, setResponsavel] = useState('');
  const [q, setQ] = useState('');
  const termo = useAtrasado(q);
  const [erro, setErro] = useState('');

  useEffect(() => {
    const p = new URLSearchParams();
    if (status) p.set('status', status);
    if (responsavel) p.set('responsavel', responsavel);
    if (termo.trim()) p.set('q', termo.trim());
    api<{ orcamentos: OrcamentoResumo[] }>('GET', `/api/orcamentos?${p}`)
      .then((r) => {
        setLista(r.orcamentos);
        setErro('');
      })
      .catch((e) => setErro(e.message));
  }, [status, responsavel, termo, versao]);

  const totalAbertos = (lista ?? []).filter((o) => o.status === 'enviado').reduce((s, o) => s + o.totalCentavos, 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 items-center">
        <input className={`${inputClass} md:max-w-xs h-9 text-sm`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cliente ou nº do orçamento" />
        <select className={selectPequenoClass} value={status} onChange={(e) => setStatus(e.target.value as StatusOrcamento | '')} aria-label="Situação">
          {FILTROS.map(([v, n]) => (
            <option key={v} value={v}>
              {n}
            </option>
          ))}
        </select>
        {veTudo(sessao.papel) && sessao.equipe.length > 1 && (
          <select className={selectPequenoClass} value={responsavel} onChange={(e) => setResponsavel(e.target.value)} aria-label="Responsável">
            <option value="">Toda a equipe</option>
            {sessao.equipe.map((m) => (
              <option key={m.usuarioId} value={m.usuarioId}>
                {m.nome}
              </option>
            ))}
          </select>
        )}
        {totalAbertos > 0 && <span className="text-xs text-neutral-500 md:ml-auto">Enviados esperando resposta: <strong className="text-neutral-700">{formatarMoeda(totalAbertos)}</strong></span>}
      </div>
      {erro && <Aviso>{erro}</Aviso>}
      {!lista ? (
        <Carregando />
      ) : lista.length === 0 ? (
        <div className="bg-white rounded-2xl border border-neutral-200/80">
          <Vazio>{status || termo ? 'Nenhum orçamento com esse filtro.' : 'Nenhum orçamento ainda. Toque em "+ Novo orçamento".'}</Vazio>
        </div>
      ) : (
        <ul className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
          {lista.map((o) => (
            <li key={o.id}>
              <button type="button" onClick={() => onAbrir(o.id)} className="w-full h-full text-left bg-white rounded-2xl border border-neutral-200/80 p-3.5 space-y-1.5 hover:border-neutral-400 transition">
                <span className="flex items-start justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block text-xs text-neutral-500">nº {o.numero} · {dataCurta(o.atualizadoEm.slice(0, 10))}</span>
                    <span className="block text-sm font-semibold truncate">{o.clienteNome}</span>
                  </span>
                  <span className="text-sm font-semibold text-cellos-azul whitespace-nowrap">{formatarMoeda(o.totalCentavos)}</span>
                </span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <SeloStatus status={o.status} />
                  {o.descontoEfetivoBp > 0 && <span className="text-[11px] text-neutral-500">desc. {formatarPercentual(o.descontoEfetivoBp)}</span>}
                  {veTudo(sessao.papel) && <span className="text-[11px] text-neutral-400 ml-auto">{o.responsavelNome.split(' ')[0]}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Aprovacoes({ aprovacoes, meuLimiteBp, onAbrir, onDecidido }: { aprovacoes: AprovacaoDesconto[]; meuLimiteBp: number; onAbrir: (id: string) => void; onDecidido: () => void }) {
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState<string | null>(null);

  async function decidir(a: AprovacaoDesconto, decisao: 'aprovar' | 'recusar') {
    setErro('');
    setOcupado(a.id);
    try {
      await api('POST', `/api/orcamentos/aprovacoes/${a.id}`, { decisao });
      onDecidido();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado(null);
    }
  }

  if (aprovacoes.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-neutral-200/80">
        <Vazio>Nenhum pedido de desconto esperando decisão.</Vazio>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {erro && <Aviso>{erro}</Aviso>}
      <ul className="grid gap-3 md:grid-cols-2">
        {aprovacoes.map((a) => {
          const pode = meuLimiteBp >= a.descontoBp;
          return (
            <li key={a.id} className="bg-white rounded-2xl border border-amber-200 p-4 space-y-3">
              <button type="button" className="w-full text-left space-y-1" onClick={() => onAbrir(a.orcamentoId)}>
                <span className="flex items-start justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block text-xs text-neutral-500">Orçamento nº {a.orcamentoNumero} · {quando(a.criadoEm)}</span>
                    <span className="block text-sm font-semibold truncate">{a.clienteNome}</span>
                  </span>
                  <span className="text-lg font-semibold text-amber-700 whitespace-nowrap">{formatarPercentual(a.descontoBp)}</span>
                </span>
                <span className="block text-xs text-neutral-600">
                  Pedido por {a.solicitanteNome} · total {formatarMoeda(a.totalCentavos)} · <span className="underline">ver orçamento</span>
                </span>
              </button>
              {pode ? (
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className={`${botaoClass} bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-700`} disabled={ocupado === a.id} onClick={() => decidir(a, 'aprovar')}>
                    Aprovar
                  </button>
                  <button type="button" className={`${botaoClass} bg-red-600 hover:bg-red-700 active:bg-red-700`} disabled={ocupado === a.id} onClick={() => decidir(a, 'recusar')}>
                    Recusar
                  </button>
                </div>
              ) : (
                <p className="text-xs text-neutral-500">Acima do seu limite ({formatarPercentual(meuLimiteBp)}): só o dono decide.</p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

