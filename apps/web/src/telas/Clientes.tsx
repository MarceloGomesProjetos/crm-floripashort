import {
  formatarDocumento,
  formatarMoeda,
  formatarTelefone,
  type Cliente,
  type ClienteDetalhe,
  type Contato,
  type EtapaFunil,
  type EventoLinhaTempo,
  type Oportunidade,
  type OrcamentoResumo,
  type Tarefa,
} from '@crm/core';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useAtrasado, veTudo, type Sessao } from '../componentes/dados';
import { FormCliente } from '../componentes/FormCliente';
import { FormOportunidade } from '../componentes/FormOportunidade';
import { SeloStatus } from '../componentes/VerOrcamento';
import { FormTarefa } from '../componentes/FormTarefa';
import { Importar } from '../componentes/Importar';
import { JanelaOportunidade } from '../componentes/JanelaOportunidade';
import { Aviso, botaoClass, botaoSecundarioClass, Campo, Cartao, Carregando, dataCurta, inputClass, Janela, quando, Selo, Vazio } from '../ui';

/** Lista com busca; no PC a ficha do cliente abre ao lado, no celular e tablet ocupa a tela. */
export function Clientes({ sessao, clienteId, onAbrir }: { sessao: Sessao; clienteId: string | null; onAbrir: (id: string | null) => void }) {
  const [q, setQ] = useState('');
  const termo = useAtrasado(q);
  const [dados, setDados] = useState<{ clientes: Cliente[]; total: number } | null>(null);
  const [erro, setErro] = useState('');
  const [novo, setNovo] = useState(false);
  const [importando, setImportando] = useState(false);
  const [versao, setVersao] = useState(0);

  const carregar = useCallback(() => {
    api<{ clientes: Cliente[]; total: number }>('GET', `/api/clientes?limite=100&q=${encodeURIComponent(termo)}`)
      .then(setDados)
      .catch((e) => setErro(e.message));
  }, [termo]);
  useEffect(carregar, [carregar, versao]);

  const lista = (
    <div className={`space-y-3 ${clienteId ? 'hidden lg:block' : ''} lg:sticky lg:top-20`}>
      <div className="flex gap-2">
        <input className={inputClass} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar nome, telefone, CNPJ, contato..." />
        <button type="button" className={`${botaoClass} shrink-0`} onClick={() => setNovo(true)}>
          + Novo
        </button>
      </div>
      {veTudo(sessao.papel) && (
        <button type="button" className="text-xs text-neutral-500 underline" onClick={() => setImportando(true)}>
          Importar planilha
        </button>
      )}
      {erro && <Aviso>{erro}</Aviso>}
      {!dados ? (
        <Carregando />
      ) : (
        <Cartao>
          {dados.clientes.length === 0 ? (
            <Vazio>{termo ? 'Nenhum cliente encontrado.' : 'Nenhum cliente ainda. Cadastre ou importe uma planilha.'}</Vazio>
          ) : (
            <ul className="divide-y divide-neutral-100 -my-2 lg:max-h-[calc(100vh-15rem)] lg:overflow-y-auto">
              {dados.clientes.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => onAbrir(c.id)} className={`w-full text-left py-2.5 px-1 -mx-1 rounded-lg flex items-center gap-3 ${clienteId === c.id ? 'bg-neutral-100' : 'hover:bg-neutral-50'}`}>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium truncate">{c.nome}</span>
                      <span className="block text-xs text-neutral-500 truncate">
                        {[c.telefone && formatarTelefone(c.telefone), c.cidade && `${c.cidade}${c.uf ? `/${c.uf}` : ''}`].filter(Boolean).join(' · ') || ' '}
                      </span>
                    </span>
                    <span className="text-neutral-300">›</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {dados.total > dados.clientes.length && <p className="text-xs text-neutral-400 text-center">Mostrando {dados.clientes.length} de {dados.total}. Use a busca para achar os outros.</p>}
        </Cartao>
      )}
    </div>
  );

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] lg:gap-6 lg:items-start">
      {lista}
      {clienteId ? (
        <FichaCliente key={clienteId} sessao={sessao} id={clienteId} onVoltar={() => onAbrir(null)} onMudou={() => setVersao((v) => v + 1)} />
      ) : (
        <div className="hidden lg:block">
          <Cartao>
            <Vazio>Escolha um cliente na lista para ver a ficha e a linha do tempo.</Vazio>
          </Cartao>
        </div>
      )}
      {novo && (
        <FormCliente
          onFechar={() => setNovo(false)}
          onAbrir={(id) => {
            setNovo(false);
            onAbrir(id);
          }}
          onSalvo={(c) => {
            setNovo(false);
            setVersao((v) => v + 1);
            onAbrir(c.id);
          }}
        />
      )}
      {importando && <Importar onFechar={() => setImportando(false)} onFeito={() => setVersao((v) => v + 1)} />}
    </div>
  );
}

const ICONE_EVENTO: Record<string, string> = {
  nota: '✎',
  'oportunidade.ganha': '★',
  'oportunidade.perdida': '✕',
  'oportunidade.parada': '!',
  'tarefa.concluida': '✓',
  'orcamento.enviado': '➚',
  'orcamento.aceito': '★',
  'orcamento.desconto_pedido': '%',
  'orcamento.desconto_aprovado': '%',
  'orcamento.desconto_recusado': '%',
  'whatsapp.recebida': '✉',
};

function FichaCliente({ sessao, id, onVoltar, onMudou }: { sessao: Sessao; id: string; onVoltar: () => void; onMudou: () => void }) {
  const [cliente, setCliente] = useState<ClienteDetalhe | null>(null);
  const [resumo, setResumo] = useState<{ oportunidades: Oportunidade[]; tarefas: Tarefa[] } | null>(null);
  const [linha, setLinha] = useState<EventoLinhaTempo[]>([]);
  const [etapas, setEtapas] = useState<{ etapas: EtapaFunil[]; diasAlerta: number } | null>(null);
  const [erro, setErro] = useState('');
  const [nota, setNota] = useState('');
  const [janela, setJanela] = useState<'editar' | 'contato' | 'oportunidade' | 'tarefa' | { contato: Contato } | { tarefa: Tarefa } | { oportunidade: string } | null>(null);

  const carregar = useCallback(() => {
    Promise.all([
      api<ClienteDetalhe>('GET', `/api/clientes/${id}`),
      api<{ oportunidades: Oportunidade[]; tarefas: Tarefa[] }>('GET', `/api/clientes/${id}/resumo`),
      api<EventoLinhaTempo[]>('GET', `/api/clientes/${id}/linha-do-tempo`),
    ])
      .then(([c, r, l]) => {
        setCliente(c);
        setResumo(r);
        setLinha(l);
      })
      .catch((e) => setErro(e.message));
  }, [id]);
  useEffect(carregar, [carregar]);
  useEffect(() => {
    api<{ etapas: EtapaFunil[]; diasAlerta: number }>('GET', '/api/funil').then(setEtapas).catch(() => {});
  }, []);

  async function anotar() {
    setErro('');
    try {
      await api('POST', `/api/clientes/${id}/notas`, { texto: nota });
      setNota('');
      carregar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function concluir(t: Tarefa) {
    await api('PATCH', `/api/tarefas/${t.id}`, { concluida: true }).catch((e) => setErro(e.message));
    carregar();
  }

  async function excluir() {
    if (!cliente || !confirm(`Excluir ${cliente.nome} e todo o histórico? Não dá para desfazer.`)) return;
    try {
      await api('DELETE', `/api/clientes/${id}`);
      onMudou();
      onVoltar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  if (!cliente || !resumo) return erro ? <Aviso>{erro}</Aviso> : <Carregando />;
  const etapaNome = (eid: string) => etapas?.etapas.find((e) => e.id === eid)?.nome ?? '';
  const oportAberta = typeof janela === 'object' && janela && 'oportunidade' in janela ? resumo.oportunidades.find((o) => o.id === janela.oportunidade) : undefined;
  const whats = cliente.telefone ? `https://wa.me/${cliente.telefone}` : null;
  const fechar = () => setJanela(null);
  const salvo = () => {
    setJanela(null);
    carregar();
    onMudou();
  };

  return (
    <div className="space-y-4">
      <button type="button" onClick={onVoltar} className="lg:hidden text-sm text-neutral-500">
        ‹ Clientes
      </button>
      <div className="space-y-4 md:space-y-0 md:grid md:grid-cols-2 md:gap-4 md:items-start">
        <div className="space-y-4">
          <Cartao>
            <div className="space-y-1">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-lg font-semibold leading-tight pt-1">{cliente.nome}</h2>
                <button type="button" className={`${botaoSecundarioClass} shrink-0`} onClick={() => setJanela('editar')}>
                  Editar
                </button>
              </div>
              <div className="text-sm text-neutral-600 space-y-0.5">
                {cliente.documento && <p>{formatarDocumento(cliente.documento)}</p>}
                {cliente.telefone && (
                  <p className="flex flex-wrap gap-x-3">
                    <a className="underline" href={`tel:+${cliente.telefone}`}>
                      {formatarTelefone(cliente.telefone)}
                    </a>
                    {whats && (
                      <a className="text-emerald-700 underline" href={whats} target="_blank" rel="noreferrer">
                        WhatsApp
                      </a>
                    )}
                  </p>
                )}
                {cliente.email && (
                  <p>
                    <a className="underline" href={`mailto:${cliente.email}`}>
                      {cliente.email}
                    </a>
                  </p>
                )}
                {cliente.cidade && <p>{cliente.cidade}{cliente.uf ? `/${cliente.uf}` : ''}</p>}
                {cliente.responsavelNome && <p className="text-xs text-neutral-400">Responsável: {cliente.responsavelNome}</p>}
                {cliente.observacoes && <p className="text-xs text-neutral-500 whitespace-pre-wrap pt-1">{cliente.observacoes}</p>}
              </div>
            </div>
          </Cartao>

          <Cartao titulo="Contatos" acao={<button type="button" className={botaoSecundarioClass} onClick={() => setJanela('contato')}>+ Contato</button>}>
            {cliente.contatos.length === 0 ? (
              <Vazio>Nenhum contato. Cadastre quem decide a compra.</Vazio>
            ) : (
              <ul className="divide-y divide-neutral-100 -my-2">
                {cliente.contatos.map((k) => (
                  <li key={k.id} className="py-2 flex items-center gap-2">
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setJanela({ contato: k })}>
                      <span className="block text-sm font-medium truncate">
                        {k.nome}
                        {k.cargo && <span className="font-normal text-neutral-500"> · {k.cargo}</span>}
                      </span>
                      <span className="block text-xs text-neutral-500 truncate">{[k.telefone && formatarTelefone(k.telefone), k.email].filter(Boolean).join(' · ')}</span>
                    </button>
                    {k.telefone && (
                      <a className="text-xs text-emerald-700 underline shrink-0" href={`https://wa.me/${k.telefone}`} target="_blank" rel="noreferrer">
                        WhatsApp
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Cartao>

          <Cartao titulo="Oportunidades" acao={<button type="button" className={botaoSecundarioClass} onClick={() => setJanela('oportunidade')} disabled={!etapas}>+ Oportunidade</button>}>
            {resumo.oportunidades.length === 0 ? (
              <Vazio>Nenhuma oportunidade.</Vazio>
            ) : (
              <ul className="divide-y divide-neutral-100 -my-2">
                {resumo.oportunidades.map((o) => (
                  <li key={o.id}>
                    <button type="button" className="w-full text-left py-2 flex items-center gap-2" onClick={() => setJanela({ oportunidade: o.id })}>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium truncate">{o.titulo}</span>
                        <span className="block text-xs text-neutral-500">{o.status === 'aberta' ? etapaNome(o.etapaId) : o.status === 'ganha' ? 'Ganha' : `Perdida: ${o.motivoPerda}`}</span>
                      </span>
                      {o.valorCentavos > 0 && <span className="text-xs font-semibold shrink-0">{formatarMoeda(o.valorCentavos)}</span>}
                      {o.status === 'ganha' && <Selo cor="ok">ganha</Selo>}
                      {o.status === 'perdida' && <Selo cor="perigo">perdida</Selo>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Cartao>

          {sessao.temOrcamentos && <OrcamentosDoCliente sessao={sessao} cliente={{ id, nome: cliente.nome }} />}

          <Cartao titulo="Tarefas abertas" acao={<button type="button" className={botaoSecundarioClass} onClick={() => setJanela('tarefa')}>+ Tarefa</button>}>
            {resumo.tarefas.length === 0 ? (
              <Vazio>Nenhuma tarefa aberta.</Vazio>
            ) : (
              <ul className="divide-y divide-neutral-100 -my-2">
                {resumo.tarefas.map((t) => (
                  <li key={t.id} className="py-2 flex items-start gap-3">
                    <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-cellos-azul" checked={false} onChange={() => concluir(t)} aria-label={`Concluir ${t.titulo}`} />
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setJanela({ tarefa: t })}>
                      <span className="block text-sm">{t.titulo}</span>
                      <span className="block text-xs text-neutral-500">
                        {dataCurta(t.data)}
                        {t.hora && ` às ${t.hora}`} · {t.responsavelNome.split(' ')[0]}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Cartao>
        </div>

        <Cartao titulo="Linha do tempo">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void anotar();
            }}
          >
            <input className={inputClass} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Anotar ligação, visita, conversa..." />
            <button type="submit" className={`${botaoSecundarioClass} h-11 shrink-0`} disabled={!nota.trim()}>
              Anotar
            </button>
          </form>
          {erro && <Aviso>{erro}</Aviso>}
          <ol className="relative border-l border-neutral-200 ml-2 space-y-3 pt-1">
            {linha.map((e) => (
              <li key={e.id} className="pl-4 relative">
                <span className="absolute -left-[9px] top-0.5 h-4 w-4 rounded-full bg-white border border-neutral-300 text-[9px] leading-[14px] text-center text-neutral-500">{ICONE_EVENTO[e.tipo] ?? '•'}</span>
                <p className={`text-sm leading-snug whitespace-pre-wrap ${e.tipo === 'nota' ? '' : 'text-neutral-700'}`}>{e.texto}</p>
                <p className="text-[11px] text-neutral-400">
                  {quando(e.criadoEm)}
                  {e.usuarioNome ? ` · ${e.usuarioNome}` : e.tipo === 'oportunidade.parada' ? ' · Cellos' : ''}
                </p>
              </li>
            ))}
          </ol>
        </Cartao>
      </div>

      {veTudo(sessao.papel) && (
        <button type="button" className="text-xs text-red-600 underline" onClick={excluir}>
          Excluir cliente
        </button>
      )}

      {janela === 'editar' && <FormCliente cliente={cliente} onFechar={fechar} onAbrir={fechar} onSalvo={salvo} />}
      {(janela === 'contato' || (typeof janela === 'object' && janela && 'contato' in janela)) && (
        <FormContato clienteId={id} contato={typeof janela === 'object' && janela && 'contato' in janela ? janela.contato : undefined} onFechar={fechar} onSalvo={salvo} />
      )}
      {janela === 'oportunidade' && etapas && <FormOportunidade sessao={sessao} etapas={etapas.etapas} cliente={{ id, nome: cliente.nome }} onFechar={fechar} onSalvo={salvo} />}
      {janela === 'tarefa' && <FormTarefa sessao={sessao} clienteId={id} onFechar={fechar} onSalvo={salvo} />}
      {typeof janela === 'object' && janela && 'tarefa' in janela && <FormTarefa sessao={sessao} tarefa={janela.tarefa} onFechar={fechar} onSalvo={salvo} />}
      {oportAberta && etapas && (
        <JanelaOportunidade key={oportAberta.id} sessao={sessao} oportunidade={oportAberta} etapas={etapas.etapas} diasAlerta={etapas.diasAlerta} onFechar={fechar} onAlterada={() => { carregar(); onMudou(); }} />
      )}
    </div>
  );
}

function FormContato({ clienteId, contato, onFechar, onSalvo }: { clienteId: string; contato?: Contato; onFechar: () => void; onSalvo: () => void }) {
  const [form, setForm] = useState({ nome: contato?.nome ?? '', cargo: contato?.cargo ?? '', telefone: contato?.telefone.replace(/^55/, '') ?? '', email: contato?.email ?? '' });
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  async function salvar() {
    setErro('');
    setSalvando(true);
    try {
      if (contato) await api('PATCH', `/api/clientes/${clienteId}/contatos/${contato.id}`, form);
      else await api('POST', `/api/clientes/${clienteId}/contatos`, form);
      onSalvo();
    } catch (e) {
      setErro((e as Error).message);
      setSalvando(false);
    }
  }

  async function remover() {
    if (!contato) return;
    setSalvando(true);
    await api('DELETE', `/api/clientes/${clienteId}/contatos/${contato.id}`).then(onSalvo, (e) => {
      setErro(e.message);
      setSalvando(false);
    });
  }

  return (
    <Janela titulo={contato ? 'Contato' : 'Novo contato'} onFechar={onFechar}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void salvar();
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Nome">
            <input className={inputClass} value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} autoFocus={!contato} />
          </Campo>
          <Campo rotulo="Cargo">
            <input className={inputClass} value={form.cargo} onChange={(e) => setForm({ ...form, cargo: e.target.value })} placeholder="Compras, arquiteto..." />
          </Campo>
          <Campo rotulo="Telefone / WhatsApp">
            <input className={inputClass} type="tel" inputMode="tel" value={form.telefone} onChange={(e) => setForm({ ...form, telefone: e.target.value })} />
          </Campo>
          <Campo rotulo="E-mail">
            <input className={inputClass} type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Campo>
        </div>
        {erro && <Aviso>{erro}</Aviso>}
        <div className="flex gap-2">
          {contato && (
            <button type="button" className={`${botaoSecundarioClass} h-11`} onClick={remover} disabled={salvando}>
              Remover
            </button>
          )}
          <button type="submit" className={`${botaoClass} flex-1`} disabled={salvando || !form.nome.trim()}>
            {salvando ? 'Salvando...' : 'Salvar'}
          </button>
        </div>
      </form>
    </Janela>
  );
}

/** Orçamentos do cliente na ficha (planos com orçamentos). */
function OrcamentosDoCliente({ sessao, cliente }: { sessao: Sessao; cliente: { id: string; nome: string } }) {
  const [lista, setLista] = useState<OrcamentoResumo[] | null>(null);
  useEffect(() => {
    api<{ orcamentos: OrcamentoResumo[] }>('GET', `/api/orcamentos?clienteId=${cliente.id}`)
      .then((r) => setLista(r.orcamentos))
      .catch(() => setLista([]));
  }, [cliente.id]);
  return (
    <Cartao titulo="Orçamentos" acao={<button type="button" className={botaoSecundarioClass} onClick={() => sessao.novoOrcamento({ cliente })}>+ Orçamento</button>}>
      {!lista ? null : lista.length === 0 ? (
        <Vazio>Nenhum orçamento.</Vazio>
      ) : (
        <ul className="divide-y divide-neutral-100 -my-2">
          {lista.map((o) => (
            <li key={o.id}>
              <button type="button" className="w-full text-left py-2 flex items-center gap-2" onClick={() => sessao.abrirOrcamento(o.id)}>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">Nº {o.numero}</span>
                  <span className="block text-xs text-neutral-500">{dataCurta(o.atualizadoEm.slice(0, 10))}</span>
                </span>
                <span className="text-xs font-semibold shrink-0">{formatarMoeda(o.totalCentavos)}</span>
                <SeloStatus status={o.status} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Cartao>
  );
}
