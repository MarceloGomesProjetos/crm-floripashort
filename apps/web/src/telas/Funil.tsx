import { diasDesde, formatarMoeda, type EtapaFunil, type Oportunidade } from '@crm/core';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { veTudo, type Sessao } from '../componentes/dados';
import { FormOportunidade } from '../componentes/FormOportunidade';
import { JanelaOportunidade } from '../componentes/JanelaOportunidade';
import { Aviso, botaoClass, botaoSecundarioClass, Carregando, dataCurta, inputBaseClass, selectPequenoClass, inputClass, Janela, Selo, Vazio } from '../ui';

interface DadosFunil {
  etapas: EtapaFunil[];
  oportunidades: Oportunidade[];
  diasAlerta: number;
}

type Visao = 'aberta' | 'ganha' | 'perdida';

const soma = (l: Oportunidade[]) => l.reduce((s, o) => s + o.valorCentavos, 0);

export function Funil({ sessao }: { sessao: Sessao }) {
  const [dados, setDados] = useState<DadosFunil | null>(null);
  const [erro, setErro] = useState('');
  const [visao, setVisao] = useState<Visao>('aberta');
  const [responsavel, setResponsavel] = useState('');
  const [etapaCelular, setEtapaCelular] = useState<string | null>(null);
  const [abertaId, setAbertaId] = useState<string | null>(null);
  const [nova, setNova] = useState<{ etapaId?: string } | null>(null);
  const [configurando, setConfigurando] = useState(false);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);

  const carregar = useCallback(() => {
    api<DadosFunil>('GET', `/api/funil${responsavel ? `?responsavel=${responsavel}` : ''}`)
      .then((d) => {
        setDados(d);
        setErro('');
      })
      .catch((e) => setErro(e.message));
  }, [responsavel]);
  useEffect(carregar, [carregar]);

  if (!dados) return erro ? <Aviso>{erro}</Aviso> : <Carregando />;

  const abertas = dados.oportunidades.filter((o) => o.status === 'aberta');
  const fechadas = dados.oportunidades.filter((o) => o.status === visao);
  const etapaSel = etapaCelular && dados.etapas.some((e) => e.id === etapaCelular) ? etapaCelular : dados.etapas[0]?.id;
  const aberta = dados.oportunidades.find((o) => o.id === abertaId);

  async function mover(id: string, etapaId: string) {
    const o = dados!.oportunidades.find((x) => x.id === id);
    if (!o || o.etapaId === etapaId) return;
    setDados({ ...dados!, oportunidades: dados!.oportunidades.map((x) => (x.id === id ? { ...x, etapaId, ultimaAtividadeEm: new Date().toISOString() } : x)) });
    try {
      await api('PATCH', `/api/funil/oportunidades/${id}`, { etapaId });
    } catch (e) {
      setErro((e as Error).message);
    }
    carregar();
  }

  const cartao = (o: Oportunidade) => {
    const parada = o.status === 'aberta' ? diasDesde(o.ultimaAtividadeEm) : 0;
    return (
      <button
        key={o.id}
        type="button"
        draggable={o.status === 'aberta'}
        onDragStart={(e) => {
          e.dataTransfer.setData('text/plain', o.id);
          setArrastando(o.id);
        }}
        onDragEnd={() => {
          setArrastando(null);
          setSobre(null);
        }}
        onClick={() => setAbertaId(o.id)}
        className={`w-full text-left bg-white rounded-xl border border-neutral-200 p-3 space-y-1 hover:border-neutral-400 transition ${arrastando === o.id ? 'opacity-40' : ''}`}
      >
        <span className="block text-sm font-medium leading-snug">{o.titulo}</span>
        <span className="block text-xs text-neutral-500 truncate">{o.clienteNome}</span>
        <span className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {o.valorCentavos > 0 && <span className="text-xs font-semibold">{formatarMoeda(o.valorCentavos)}</span>}
          {o.previsaoFechamento && <Selo>até {dataCurta(o.previsaoFechamento)}</Selo>}
          {parada >= dados.diasAlerta && <Selo cor="alerta">parada {parada}d</Selo>}
          {o.status === 'perdida' && <Selo cor="perigo">{o.motivoPerda}</Selo>}
          {veTudo(sessao.papel) && <span className="text-[11px] text-neutral-400 ml-auto">{o.responsavelNome.split(' ')[0]}</span>}
        </span>
      </button>
    );
  };

  return (
    <div className="space-y-3 md:space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex bg-neutral-200/70 rounded-full p-0.5 text-xs font-medium">
          {(
            [
              ['aberta', `Abertas (${abertas.length})`],
              ['ganha', 'Ganhas'],
              ['perdida', 'Perdidas'],
            ] as [Visao, string][]
          ).map(([v, nome]) => (
            <button key={v} type="button" onClick={() => setVisao(v)} className={`px-3 py-1.5 rounded-full ${visao === v ? 'bg-white shadow-sm' : 'text-neutral-500'}`}>
              {nome}
            </button>
          ))}
        </div>
        <div className="flex gap-2 w-full md:w-auto md:ml-auto order-last md:order-none">
          {veTudo(sessao.papel) && sessao.equipe.length > 1 && (
            <select className={`${selectPequenoClass} flex-1 md:flex-none min-w-0`} value={responsavel} onChange={(e) => setResponsavel(e.target.value)} aria-label="Responsável">
              <option value="">Toda a equipe</option>
              {sessao.equipe.map((m) => (
                <option key={m.usuarioId} value={m.usuarioId}>
                  {m.nome}
                </option>
              ))}
            </select>
          )}
          {veTudo(sessao.papel) && (
            <button type="button" className={`${botaoSecundarioClass} shrink-0`} onClick={() => setConfigurando(true)}>
              Etapas
            </button>
          )}
        </div>
        <button type="button" className={`${botaoClass} h-9 ml-auto md:ml-0`} onClick={() => setNova({})}>
          + Oportunidade
        </button>
      </div>
      {visao === 'aberta' && (
        <p className="text-xs text-neutral-500">
          {abertas.length} em aberto · {formatarMoeda(soma(abertas))} no funil
          <span className="hidden lg:inline"> · arraste os cartões entre as colunas para mudar de etapa</span>
        </p>
      )}
      {erro && <Aviso>{erro}</Aviso>}

      {visao !== 'aberta' ? (
        <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
          {fechadas.length ? fechadas.map(cartao) : <Vazio>Nenhuma oportunidade {visao} nos últimos 30 dias.</Vazio>}
          {fechadas.length > 0 && <p className="text-xs text-neutral-500 md:col-span-2 lg:col-span-3">Total nos últimos 30 dias: {formatarMoeda(soma(fechadas))}</p>}
        </div>
      ) : (
        <>
          {/* Celular: uma etapa por vez, escolhida nas abas roláveis. */}
          <div className="md:hidden space-y-3">
            <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 pb-1">
              {dados.etapas.map((e) => {
                const n = abertas.filter((o) => o.etapaId === e.id).length;
                return (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => setEtapaCelular(e.id)}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-medium border ${etapaSel === e.id ? 'text-white border-transparent' : 'bg-white border-neutral-300 text-neutral-600'}`}
                    style={etapaSel === e.id ? { background: sessao.cor } : undefined}
                  >
                    {e.nome} · {n}
                  </button>
                );
              })}
            </div>
            <div className="space-y-2">
              {abertas.filter((o) => o.etapaId === etapaSel).map(cartao)}
              {!abertas.some((o) => o.etapaId === etapaSel) && <Vazio>Nenhuma oportunidade nesta etapa.</Vazio>}
            </div>
          </div>

          {/* Tablet e PC: colunas lado a lado; no tablet rolam para o lado. */}
          <div className="hidden md:flex gap-3 overflow-x-auto snap-x pb-2 -mx-6 px-6 lg:mx-0 lg:px-0">
            {dados.etapas.map((e) => {
              const lista = abertas.filter((o) => o.etapaId === e.id);
              return (
                <section
                  key={e.id}
                  onDragOver={(ev) => {
                    ev.preventDefault();
                    setSobre(e.id);
                  }}
                  onDragLeave={() => setSobre((s) => (s === e.id ? null : s))}
                  onDrop={(ev) => {
                    ev.preventDefault();
                    setSobre(null);
                    void mover(ev.dataTransfer.getData('text/plain'), e.id);
                  }}
                  className={`snap-start shrink-0 w-72 lg:w-auto lg:flex-1 lg:min-w-[210px] rounded-2xl p-2.5 space-y-2 transition ${sobre === e.id ? 'bg-neutral-300/70' : 'bg-neutral-200/50'}`}
                >
                  <header className="px-1 flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold truncate">{e.nome}</h3>
                    <span className="text-xs text-neutral-500 shrink-0">{lista.length}</span>
                  </header>
                  <p className="px-1 text-[11px] text-neutral-500 -mt-1">{formatarMoeda(soma(lista))}</p>
                  <div className="space-y-2 min-h-12">{lista.map(cartao)}</div>
                  <button type="button" onClick={() => setNova({ etapaId: e.id })} className="w-full text-xs text-neutral-500 hover:text-neutral-800 py-1.5 rounded-lg hover:bg-white/60">
                    + adicionar
                  </button>
                </section>
              );
            })}
          </div>
        </>
      )}

      {nova && (
        <FormOportunidade
          sessao={sessao}
          etapas={dados.etapas}
          etapaId={nova.etapaId ?? (visao === 'aberta' ? etapaSel : undefined)}
          onFechar={() => setNova(null)}
          onSalvo={() => {
            setNova(null);
            setVisao('aberta');
            carregar();
          }}
        />
      )}
      {aberta && <JanelaOportunidade key={aberta.id} sessao={sessao} oportunidade={aberta} etapas={dados.etapas} diasAlerta={dados.diasAlerta} onFechar={() => setAbertaId(null)} onAlterada={carregar} />}
      {configurando && <ConfigEtapas etapas={dados.etapas} diasAlerta={dados.diasAlerta} onFechar={() => setConfigurando(false)} onSalvo={() => { setConfigurando(false); carregar(); }} />}
    </div>
  );
}

/** Dono/gestor: renomear, reordenar, criar e remover etapas; dias para alerta de parada. */
function ConfigEtapas({ etapas, diasAlerta, onFechar, onSalvo }: { etapas: EtapaFunil[]; diasAlerta: number; onFechar: () => void; onSalvo: () => void }) {
  const [lista, setLista] = useState<{ id?: string; nome: string }[]>(etapas.map((e) => ({ id: e.id, nome: e.nome })));
  const [dias, setDias] = useState(String(diasAlerta));
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  const trocar = (i: number, j: number) => {
    const l = [...lista];
    [l[i], l[j]] = [l[j], l[i]];
    setLista(l);
  };

  async function salvar() {
    setErro('');
    setSalvando(true);
    try {
      await api('PUT', '/api/funil/etapas', { etapas: lista });
      await api('PUT', '/api/funil/alerta', { dias: Number(dias) });
      onSalvo();
    } catch (e) {
      setErro((e as Error).message);
      setSalvando(false);
    }
  }

  return (
    <Janela titulo="Etapas do funil" onFechar={onFechar}>
      <p className="text-xs text-neutral-500">Ganha e perdida não são etapas: são marcadas na própria oportunidade.</p>
      <ol className="space-y-2">
        {lista.map((e, i) => (
          <li key={e.id ?? `nova-${i}`} className="flex gap-1.5 items-center">
            <span className="w-5 text-xs text-neutral-400 text-right shrink-0">{i + 1}</span>
            <input className={`${inputClass} h-10`} value={e.nome} onChange={(ev) => setLista(lista.map((x, k) => (k === i ? { ...x, nome: ev.target.value } : x)))} />
            <button type="button" className={`${botaoSecundarioClass} px-2.5`} disabled={i === 0} onClick={() => trocar(i, i - 1)} aria-label="Subir">
              ↑
            </button>
            <button type="button" className={`${botaoSecundarioClass} px-2.5`} disabled={i === lista.length - 1} onClick={() => trocar(i, i + 1)} aria-label="Descer">
              ↓
            </button>
            <button type="button" className={`${botaoSecundarioClass} px-2.5`} disabled={lista.length === 1} onClick={() => setLista(lista.filter((_, k) => k !== i))} aria-label="Remover">
              ×
            </button>
          </li>
        ))}
      </ol>
      <button type="button" className={`${botaoSecundarioClass} w-full`} disabled={lista.length >= 12} onClick={() => setLista([...lista, { nome: '' }])}>
        + Nova etapa
      </button>
      <label className="flex items-center gap-2 text-sm pt-2">
        <span className="flex-1">Avisar quando uma oportunidade ficar parada por</span>
        <input className={`${inputBaseClass} w-16 text-center`} inputMode="numeric" value={dias} onChange={(e) => setDias(e.target.value.replace(/\D/g, ''))} />
        <span>dias</span>
      </label>
      {erro && <Aviso>{erro}</Aviso>}
      <button type="button" className={`${botaoClass} w-full`} disabled={salvando || lista.some((e) => !e.nome.trim()) || !dias} onClick={salvar}>
        {salvando ? 'Salvando...' : 'Salvar'}
      </button>
    </Janela>
  );
}
