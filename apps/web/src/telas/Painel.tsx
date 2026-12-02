import { formatarMoeda, formatarPercentual, hojeLocal, nomeDoMes, type PainelVendas } from '@crm/core';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { veTudo, type Sessao } from '../componentes/dados';
import { Aviso, Cartao, Carregando, selectPequenoClass, Vazio } from '../ui';

const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

function somarMes(mes: string, n: number) {
  const [a, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** Valor curto para os blocos: R$ 12,3 mil / R$ 1,2 mi. */
function moedaCurta(c: number) {
  const r = c / 100;
  if (Math.abs(r) >= 1_000_000) return `R$ ${(r / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (Math.abs(r) >= 10_000) return `R$ ${(r / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
  return formatarMoeda(c);
}

function Numero({ rotulo, valor, sub, destaque }: { rotulo: string; valor: string; sub?: string; destaque?: boolean }) {
  return (
    <div className={`rounded-2xl border p-3.5 md:p-4 ${destaque ? 'bg-cellos-azul border-cellos-azul text-white' : 'bg-white border-neutral-200/80'}`}>
      <p className={`text-xs ${destaque ? 'text-white/75' : 'text-neutral-500'}`}>{rotulo}</p>
      <p className="text-xl md:text-2xl font-semibold mt-0.5 tabular-nums">{valor}</p>
      {sub && <p className={`text-[11px] mt-0.5 ${destaque ? 'text-white/70' : 'text-neutral-500'}`}>{sub}</p>}
    </div>
  );
}

/** Barra horizontal de uma série só (azul do Cellos), com a ponta arredondada e o valor em texto ao lado. */
function Barra({ rotulo, fracao, texto, dica }: { rotulo: string; fracao: number; texto: string; dica: string }) {
  return (
    <li className="grid grid-cols-[minmax(0,7.5rem)_1fr_auto] md:grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-2.5 text-sm" title={dica}>
      <span className="truncate text-neutral-600">{rotulo}</span>
      <span className="h-3 bg-neutral-100 rounded-full overflow-hidden">
        <span className="block h-full rounded-r-[4px] bg-cellos-azul" style={{ width: `${Math.max(fracao > 0 ? 2 : 0, Math.min(100, fracao * 100))}%` }} />
      </span>
      <span className="tabular-nums text-xs text-neutral-700 whitespace-nowrap">{texto}</span>
    </li>
  );
}

/** Painel de vendas: o vendedor vê os próprios números; dono e gestor veem a empresa (ou uma pessoa). */
export function Painel({ sessao }: { sessao: Sessao }) {
  const atual = hojeLocal().slice(0, 7);
  const [mes, setMes] = useState(atual);
  const [pessoa, setPessoa] = useState('');
  const [dados, setDados] = useState<PainelVendas | null>(null);
  const [erro, setErro] = useState('');
  const gestor = veTudo(sessao.papel);

  useEffect(() => {
    setErro('');
    api<PainelVendas>('GET', `/api/painel?mes=${mes}${pessoa ? `&responsavel=${pessoa}` : ''}`)
      .then(setDados)
      .catch((e) => setErro(e.message));
  }, [mes, pessoa]);

  const barraFiltros = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center bg-white border border-neutral-300 rounded-lg h-9">
        <button type="button" className="px-3 h-full text-neutral-500 hover:text-cellos-azul" onClick={() => setMes(somarMes(mes, -1))} aria-label="Mês anterior">
          ‹
        </button>
        <span className="px-1 text-sm font-medium min-w-36 text-center">{maiuscula(nomeDoMes(mes))}</span>
        <button type="button" className="px-3 h-full text-neutral-500 hover:text-cellos-azul disabled:opacity-30" disabled={mes >= atual} onClick={() => setMes(somarMes(mes, 1))} aria-label="Próximo mês">
          ›
        </button>
      </div>
      {gestor && (
        <select className={selectPequenoClass} value={pessoa} onChange={(e) => setPessoa(e.target.value)} aria-label="Pessoa">
          <option value="">Empresa toda</option>
          {sessao.equipe.map((m) => (
            <option key={m.usuarioId} value={m.usuarioId}>
              {m.nome}
            </option>
          ))}
        </select>
      )}
      {!gestor && <span className="text-xs text-neutral-500">Seus números</span>}
    </div>
  );

  if (erro) return <div className="space-y-4">{barraFiltros}<Aviso>{erro}</Aviso></div>;
  if (!dados) return <div className="space-y-4">{barraFiltros}<Carregando /></div>;

  const r = dados.resumo;
  const maxFunil = Math.max(1, ...dados.funil.map((f) => f.valorCentavos));
  const maxHist = Math.max(1, ...dados.historico.map((h) => h.valorCentavos));
  const totalAberto = dados.funil.reduce((s, f) => s + f.valorCentavos, 0);
  const qtdAberta = dados.funil.reduce((s, f) => s + f.quantidade, 0);
  const ehMesAtual = mes === atual;

  return (
    <div className="space-y-4">
      {barraFiltros}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Numero destaque rotulo="Vendido no mês" valor={moedaCurta(r.valorGanhoCentavos)} sub={`${r.ganhas} venda(s) fechada(s)`} />
        <Numero rotulo="Ticket médio" valor={r.ganhas ? moedaCurta(r.ticketMedioCentavos) : '—'} sub="valor médio por venda" />
        <Numero rotulo="Taxa de fechamento" valor={r.ganhas + r.perdidas ? formatarPercentual(r.taxaFechamentoBp) : '—'} sub={`${r.ganhas} ganha(s) de ${r.ganhas + r.perdidas} fechada(s)`} />
        <Numero
          rotulo={ehMesAtual ? 'Previsão do mês' : 'Previsto para o mês'}
          valor={moedaCurta(dados.previsao.ganhoCentavos + dados.previsao.abertoCentavos)}
          sub={`${moedaCurta(dados.previsao.abertoCentavos)} em ${dados.previsao.abertas} aberta(s)${dados.previsao.atrasadas ? `, ${dados.previsao.atrasadas} com data vencida` : ''}`}
        />
      </div>

      <div className="space-y-4 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-4 lg:items-start">
        <Cartao titulo="Funil agora" acao={<span className="text-xs text-neutral-500">{qtdAberta} aberta(s) · {moedaCurta(totalAberto)}</span>}>
          {qtdAberta === 0 ? (
            <Vazio>Nenhuma oportunidade aberta.</Vazio>
          ) : (
            <ul className="space-y-2.5">
              {dados.funil.map((f) => (
                <Barra key={f.etapaId} rotulo={f.nome} fracao={f.valorCentavos / maxFunil} texto={`${f.quantidade} · ${moedaCurta(f.valorCentavos)}`} dica={`${f.nome}: ${f.quantidade} oportunidade(s), ${formatarMoeda(f.valorCentavos)}`} />
              ))}
            </ul>
          )}
        </Cartao>

        <Cartao titulo="Conversão por etapa" acao={<span className="text-xs text-neutral-500">{r.criadas} criada(s) no mês</span>}>
          {r.criadas === 0 ? (
            <Vazio>Nenhuma oportunidade criada neste mês.</Vazio>
          ) : (
            <>
              <ul className="space-y-2.5">
                {dados.conversao.map((c) => (
                  <Barra key={c.etapaId} rotulo={c.nome} fracao={c.taxaBp / 10000} texto={`${formatarPercentual(c.taxaBp)} (${c.chegaram})`} dica={`${c.chegaram} de ${r.criadas} chegaram a ${c.nome}`} />
                ))}
              </ul>
              <p className="text-[11px] text-neutral-500">Das oportunidades criadas no mês, quantas chegaram a cada etapa (ou já foram ganhas).</p>
            </>
          )}
        </Cartao>

        <Cartao titulo={gestor ? 'Ranking de vendedores' : 'Sua carteira'}>
          {dados.ranking.length === 0 ? (
            <Vazio>Sem vendas no mês.</Vazio>
          ) : (
            <table className="w-full text-sm -my-1">
              <thead className="text-xs text-neutral-500">
                <tr>
                  <th className="text-left font-medium py-1.5">Pessoa</th>
                  <th className="text-right font-medium py-1.5">Vendido</th>
                  <th className="text-right font-medium py-1.5 hidden md:table-cell">Vendas</th>
                  <th className="text-right font-medium py-1.5">Em aberto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {dados.ranking.map((p, i) => (
                  <tr key={p.usuarioId}>
                    <td className="py-2 pr-2">
                      <span className="inline-flex items-center gap-2 min-w-0">
                        {gestor && <span className={`h-5 w-5 rounded-full text-[11px] font-semibold grid place-items-center shrink-0 ${i === 0 && p.valorCentavos > 0 ? 'bg-cellos-ocre text-white' : 'bg-neutral-100 text-neutral-500'}`}>{i + 1}</span>}
                        <span className="truncate">{p.nome}</span>
                      </span>
                    </td>
                    <td className="py-2 pl-2 text-right font-semibold tabular-nums whitespace-nowrap">{moedaCurta(p.valorCentavos)}</td>
                    <td className="py-2 text-right tabular-nums hidden md:table-cell">{p.ganhas}</td>
                    <td className="py-2 pl-3 text-right tabular-nums text-neutral-500 whitespace-nowrap text-xs md:text-sm">
                      {moedaCurta(p.valorAbertoCentavos)} <span className="hidden md:inline text-[11px]">({p.abertas})</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Cartao>

        <Cartao titulo="Vendido nos últimos 6 meses">
          <div className="flex items-end gap-2 md:gap-3 h-36" role="img" aria-label={dados.historico.map((h) => `${nomeDoMes(h.mes)}: ${formatarMoeda(h.valorCentavos)}`).join('; ')}>
            {dados.historico.map((h) => (
              <div key={h.mes} className="flex-1 min-w-0 h-full flex flex-col justify-end items-center gap-1" title={`${nomeDoMes(h.mes)}: ${formatarMoeda(h.valorCentavos)} em ${h.ganhas} venda(s)`}>
                <span className="text-[10px] text-neutral-600 tabular-nums whitespace-nowrap">{h.valorCentavos ? moedaCurta(h.valorCentavos).replace('R$ ', '') : ''}</span>
                <span className={`w-full max-w-10 rounded-t-[4px] ${h.mes === mes ? 'bg-cellos-azul' : 'bg-cellos-azul/35'}`} style={{ height: `${Math.max(h.valorCentavos ? 3 : 0, (h.valorCentavos / maxHist) * 100)}%` }} />
              </div>
            ))}
          </div>
          <div className="flex gap-2 md:gap-3 border-t border-neutral-200 pt-1">
            {dados.historico.map((h) => (
              <span key={h.mes} className={`flex-1 text-center text-[11px] capitalize ${h.mes === mes ? 'font-semibold text-cellos-azul' : 'text-neutral-500'}`}>
                {nomeDoMes(h.mes).slice(0, 3)}
              </span>
            ))}
          </div>
        </Cartao>

        {(dados.motivosPerda.length > 0 || dados.propostas) && (
          <div className="space-y-4 lg:col-span-2 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-4">
            {dados.propostas && (
              <Cartao titulo="Propostas enviadas no mês">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div>
                    <p className="text-xl font-semibold tabular-nums">{dados.propostas.enviadas}</p>
                    <p className="text-[11px] text-neutral-500">enviadas</p>
                  </div>
                  <div>
                    <p className="text-xl font-semibold tabular-nums">{dados.propostas.aceitas}</p>
                    <p className="text-[11px] text-neutral-500">aceitas</p>
                  </div>
                  <div>
                    <p className="text-base md:text-xl font-semibold tabular-nums whitespace-nowrap leading-7">{moedaCurta(dados.propostas.valorEnviadoCentavos)}</p>
                    <p className="text-[11px] text-neutral-500">em propostas</p>
                  </div>
                </div>
              </Cartao>
            )}
            {dados.motivosPerda.length > 0 && (
              <Cartao titulo="Por que perdemos">
                <ul className="space-y-2.5">
                  {dados.motivosPerda.map((m) => (
                    <Barra key={m.motivo} rotulo={m.motivo} fracao={m.quantidade / Math.max(1, r.perdidas)} texto={String(m.quantidade)} dica={`${m.motivo}: ${m.quantidade}`} />
                  ))}
                </ul>
              </Cartao>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
