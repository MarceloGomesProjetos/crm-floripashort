import { diasDesde, formatarMoeda, type Agenda as DadosAgenda, type EtapaFunil, type Tarefa } from '@crm/core';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { veTudo, type Sessao } from '../componentes/dados';
import { FormTarefa } from '../componentes/FormTarefa';
import { JanelaOportunidade } from '../componentes/JanelaOportunidade';
import { Aviso, botaoClass, Cartao, Carregando, dataCurta, selectPequenoClass, Selo, Vazio } from '../ui';

/** Tela inicial: o que fazer hoje, o que está atrasado e as oportunidades paradas. */
export function Agenda({ sessao, nome }: { sessao: Sessao; nome: string }) {
  const [dados, setDados] = useState<DadosAgenda | null>(null);
  const [etapas, setEtapas] = useState<EtapaFunil[]>([]);
  const [erro, setErro] = useState('');
  const [responsavel, setResponsavel] = useState(sessao.meuId);
  const [editando, setEditando] = useState<Tarefa | 'nova' | null>(null);
  const [oportId, setOportId] = useState<string | null>(null);
  const [desfazer, setDesfazer] = useState<Tarefa | null>(null);

  const carregar = useCallback(() => {
    api<DadosAgenda>('GET', `/api/tarefas/agenda?responsavel=${responsavel}`)
      .then(setDados)
      .catch((e) => setErro(e.message));
  }, [responsavel]);
  useEffect(carregar, [carregar]);
  useEffect(() => {
    api<{ etapas: EtapaFunil[] }>('GET', '/api/funil').then((d) => setEtapas(d.etapas)).catch(() => {});
  }, []);

  async function concluir(t: Tarefa, concluida: boolean) {
    setErro('');
    try {
      await api('PATCH', `/api/tarefas/${t.id}`, { concluida });
      setDesfazer(concluida ? t : null);
      carregar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  if (!dados) return erro ? <Aviso>{erro}</Aviso> : <Carregando />;
  const todos = responsavel === 'todos';

  const linhaTarefa = (t: Tarefa, atrasada = false) => (
    <li key={t.id} className="py-2.5 flex items-start gap-3">
      <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-cellos-azul" checked={false} onChange={() => concluir(t, true)} aria-label={`Concluir ${t.titulo}`} />
      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setEditando(t)}>
        <span className="block text-sm font-medium leading-snug">{t.titulo}</span>
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-neutral-500 mt-0.5">
          {t.hora && <span className="font-medium text-neutral-700">{t.hora}</span>}
          {atrasada && <Selo cor="perigo">{dataCurta(t.data)}</Selo>}
          {t.clienteNome && <span className="truncate">{t.clienteNome}</span>}
          {todos && <span className="text-neutral-400">· {t.responsavelNome.split(' ')[0]}</span>}
        </span>
      </button>
      {t.clienteId && (
        <button type="button" className="text-xs text-neutral-400 hover:text-neutral-700 shrink-0 pt-0.5" onClick={() => sessao.abrirCliente(t.clienteId!)}>
          ficha
        </button>
      )}
    </li>
  );

  const aberta = dados.paradas.find((o) => o.id === oportId);
  const proximasPorDia = dados.proximas.reduce<Record<string, Tarefa[]>>((acc, t) => ((acc[t.data] ??= []).push(t), acc), {});
  const diaSemana = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <p className="text-lg font-semibold">Olá, {nome.split(' ')[0]}</p>
          <p className="text-xs text-neutral-500 first-letter:uppercase">{diaSemana(dados.hoje)}</p>
        </div>
        {veTudo(sessao.papel) && sessao.equipe.length > 1 && (
          <select className={selectPequenoClass} value={responsavel} onChange={(e) => setResponsavel(e.target.value)} aria-label="De quem">
            <option value={sessao.meuId}>Minha agenda</option>
            <option value="todos">Toda a equipe</option>
            {sessao.equipe
              .filter((m) => m.usuarioId !== sessao.meuId)
              .map((m) => (
                <option key={m.usuarioId} value={m.usuarioId}>
                  {m.nome}
                </option>
              ))}
          </select>
        )}
        <button type="button" className={`${botaoClass} h-9`} onClick={() => setEditando('nova')}>
          + Tarefa
        </button>
      </div>
      {erro && <Aviso>{erro}</Aviso>}
      {desfazer && (
        <div className="flex items-center justify-between gap-2 text-sm p-2.5 rounded-xl border bg-emerald-50 border-emerald-200 text-emerald-800">
          <span className="truncate">Concluída: {desfazer.titulo}</span>
          <button type="button" className="underline shrink-0" onClick={() => concluir(desfazer, false)}>
            desfazer
          </button>
        </div>
      )}

      <div className="space-y-4 md:space-y-0 md:grid md:grid-cols-2 md:gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] md:items-start">
        <div className="space-y-4">
          <Cartao titulo={`Hoje (${dados.doDia.length + dados.atrasadas.length})`}>
            {dados.atrasadas.length + dados.doDia.length === 0 ? (
              <Vazio>Nada para hoje. Que tal agendar um follow-up?</Vazio>
            ) : (
              <ul className="divide-y divide-neutral-100 -my-1">
                {dados.atrasadas.map((t) => linhaTarefa(t, true))}
                {dados.doDia.map((t) => linhaTarefa(t))}
              </ul>
            )}
          </Cartao>
          <Cartao titulo="Próximos 7 dias">
            {dados.proximas.length === 0 ? (
              <Vazio>Nenhuma tarefa nos próximos dias.</Vazio>
            ) : (
              Object.entries(proximasPorDia).map(([dia, lista]) => (
                <div key={dia}>
                  <p className="text-xs font-semibold text-neutral-500 first-letter:uppercase">{diaSemana(dia)}</p>
                  <ul className="divide-y divide-neutral-100">{lista.map((t) => linhaTarefa(t))}</ul>
                </div>
              ))
            )}
          </Cartao>
        </div>

        <Cartao titulo={`Oportunidades paradas (${dados.paradas.length})`}>
          <p className="text-xs text-neutral-500 -mt-1">Sem atividade há {dados.diasAlerta} dias ou mais. Todo dia às 8h elas viram tarefa de "Retomar contato".</p>
          {dados.paradas.length === 0 ? (
            <Vazio>Nenhuma parada. Bom trabalho!</Vazio>
          ) : (
            <ul className="divide-y divide-neutral-100">
              {dados.paradas.map((o) => (
                <li key={o.id}>
                  <button type="button" className="w-full text-left py-2.5 flex items-center gap-3" onClick={() => setOportId(o.id)}>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium truncate">{o.titulo}</span>
                      <span className="block text-xs text-neutral-500 truncate">
                        {o.clienteNome}
                        {todos && ` · ${o.responsavelNome.split(' ')[0]}`}
                      </span>
                    </span>
                    <span className="text-right shrink-0">
                      <Selo cor="alerta">{diasDesde(o.ultimaAtividadeEm)} dias</Selo>
                      {o.valorCentavos > 0 && <span className="block text-xs font-semibold mt-1">{formatarMoeda(o.valorCentavos)}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Cartao>
      </div>

      {editando && (
        <FormTarefa
          sessao={sessao}
          tarefa={editando === 'nova' ? undefined : editando}
          onFechar={() => setEditando(null)}
          onSalvo={() => {
            setEditando(null);
            carregar();
          }}
        />
      )}
      {aberta && <JanelaOportunidade key={aberta.id} sessao={sessao} oportunidade={aberta} etapas={etapas} diasAlerta={dados.diasAlerta} onFechar={() => setOportId(null)} onAlterada={carregar} />}
    </div>
  );
}
