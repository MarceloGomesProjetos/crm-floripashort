import {
  formatarMoeda,
  formatarPercentual,
  formatarQuantidade,
  formatarTelefone,
  NOME_STATUS_ORCAMENTO,
  normalizarTelefone,
  telefoneValido,
  textoPropostaWhatsapp,
  type ClienteDetalhe,
  type Orcamento,
  type StatusOrcamento,
} from '@crm/core';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Aviso, botaoClass, botaoSecundarioClass, Campo, Cartao, dataCurta, inputClass, Janela, quando, Selo } from '../ui';
import type { Sessao } from './dados';

export const COR_STATUS: Record<StatusOrcamento, 'neutro' | 'alerta' | 'ok' | 'perigo'> = {
  rascunho: 'neutro',
  aguardando: 'alerta',
  enviado: 'neutro',
  aceito: 'ok',
  recusado: 'perigo',
};

export function SeloStatus({ status }: { status: StatusOrcamento }) {
  return (
    <Selo cor={COR_STATUS[status]}>
      {status === 'enviado' && <span className="mr-1 h-1.5 w-1.5 rounded-full bg-cellos-terracota inline-block" />}
      {NOME_STATUS_ORCAMENTO[status]}
    </Selo>
  );
}

interface Props {
  sessao: Sessao;
  orcamento: Orcamento;
  meuLimiteBp: number;
  whatsappEmpresa: boolean;
  onVoltar: () => void;
  onEditar: () => void;
  onMudou: (o: Orcamento | null) => void;
}

export function VerOrcamento({ sessao, orcamento: o, meuLimiteBp, whatsappEmpresa, onVoltar, onEditar, onMudou }: Props) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const podeDecidir = o.aprovacao?.status === 'pendente' && sessao.papel !== 'vendedor' && meuLimiteBp >= o.aprovacao.descontoBp;
  const fechado = o.status === 'aceito' || o.status === 'recusado';

  async function acao(fn: () => Promise<Orcamento | null>, msg: string) {
    setErro('');
    setOk('');
    setOcupado(true);
    try {
      const r = await fn();
      onMudou(r);
      setOk(msg);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  const decidir = (decisao: 'aprovar' | 'recusar') =>
    acao(async () => {
      await api('POST', `/api/orcamentos/aprovacoes/${o.aprovacao!.id}`, { decisao });
      return api<Orcamento>('GET', `/api/orcamentos/${o.id}`);
    }, decisao === 'aprovar' ? 'Desconto aprovado.' : 'Desconto recusado.');

  const situacao = (status: 'aceito' | 'recusado') =>
    acao(() => api<Orcamento>('POST', `/api/orcamentos/${o.id}/situacao`, { status }), status === 'aceito' ? 'Marcado como aceito. A oportunidade foi marcada como ganha.' : 'Marcado como recusado.');

  async function excluir() {
    if (!window.confirm(`Excluir o orçamento nº ${o.numero}?`)) return;
    setErro('');
    try {
      await api('DELETE', `/api/orcamentos/${o.id}`);
      onMudou(null);
      onVoltar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  return (
    <div className="space-y-4 lg:space-y-0 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6 lg:items-start">
      <div className="space-y-4 min-w-0">
        <button type="button" onClick={onVoltar} className="text-sm text-neutral-500">
          ‹ Orçamentos
        </button>
        <Cartao>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="text-xs text-neutral-500">Orçamento nº {o.numero}</p>
              <button type="button" className="block text-lg font-semibold leading-tight text-left hover:underline" onClick={() => sessao.abrirCliente(o.clienteId)}>
                {o.clienteNome}
              </button>
              <p className="text-xs text-neutral-500">
                {o.responsavelNome} · válido até {dataCurta(o.validade)}
                {o.oportunidadeTitulo && ` · ${o.oportunidadeTitulo}`}
              </p>
            </div>
            <SeloStatus status={o.status} />
          </div>
        </Cartao>

        <Cartao titulo={`Itens (${o.itens.length})`}>
          <ul className="divide-y divide-neutral-100 -my-2">
            {o.itens.map((i) => (
              <li key={i.id} className="py-2.5 flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-snug">
                    {i.descricao}
                    {i.automatico && <span className="ml-1.5 align-middle"><Selo>calculado</Selo></span>}
                  </p>
                  {i.detalhe && <p className="text-xs text-cellos-azul/80">{i.detalhe}</p>}
                  <p className="text-xs text-neutral-500">
                    {formatarQuantidade(i.quantidade)} {i.unidade} × {formatarMoeda(i.precoUnitarioCentavos)}
                    {i.precoUnitarioCentavos < i.precoTabelaCentavos && <span className="text-amber-700"> (tabela {formatarMoeda(i.precoTabelaCentavos)})</span>}
                  </p>
                </div>
                <span className="text-sm font-semibold shrink-0">{formatarMoeda(i.totalCentavos)}</span>
              </li>
            ))}
          </ul>
          {o.observacoes && <p className="text-xs text-neutral-600 whitespace-pre-wrap border-t border-neutral-100 pt-3">{o.observacoes}</p>}
        </Cartao>
      </div>

      <div className="space-y-4 lg:sticky lg:top-20">
        <Cartao titulo="Total">
          <dl className="text-sm space-y-1.5">
            {o.descontoCentavos > 0 && (
              <>
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Subtotal</dt>
                  <dd>{formatarMoeda(o.subtotalCentavos)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Desconto ({formatarPercentual(o.descontoBp)})</dt>
                  <dd>- {formatarMoeda(o.descontoCentavos)}</dd>
                </div>
              </>
            )}
            <div className="flex justify-between items-baseline">
              <dt className="font-semibold">Total</dt>
              <dd className="text-2xl font-semibold text-cellos-azul">{formatarMoeda(o.totalCentavos)}</dd>
            </div>
          </dl>
          {o.descontoEfetivoBp > 0 && <p className="text-xs text-neutral-500">Desconto sobre a tabela: {formatarPercentual(o.descontoEfetivoBp)}</p>}
        </Cartao>

        {o.aprovacao && (
          <div
            className={`rounded-2xl border p-4 space-y-2 text-sm ${o.aprovacao.status === 'pendente' ? 'bg-amber-50 border-amber-200' : o.aprovacao.status === 'aprovada' ? 'bg-emerald-50 border-emerald-200' : 'bg-red-50 border-red-200'}`}
          >
            {o.aprovacao.status === 'pendente' ? (
              <p>
                <strong>Aguardando aprovação</strong> do desconto de {formatarPercentual(o.aprovacao.descontoBp)}, pedido por {o.aprovacao.solicitanteNome.split(' ')[0]} em {quando(o.aprovacao.criadoEm)}. O dono recebeu no WhatsApp.
              </p>
            ) : (
              <p>
                Desconto de {formatarPercentual(o.aprovacao.descontoBp)} <strong>{o.aprovacao.status === 'aprovada' ? 'aprovado' : 'recusado'}</strong> por {o.aprovacao.decididoPorNome} em {o.aprovacao.decididoEm && quando(o.aprovacao.decididoEm)}.
                {o.aprovacao.status === 'recusada' && ' Ajuste o desconto para poder enviar.'}
              </p>
            )}
            {podeDecidir && (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className={`${botaoClass} bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-700`} disabled={ocupado} onClick={() => decidir('aprovar')}>
                  Aprovar
                </button>
                <button type="button" className={`${botaoClass} bg-red-600 hover:bg-red-700 active:bg-red-700`} disabled={ocupado} onClick={() => decidir('recusar')}>
                  Recusar
                </button>
              </div>
            )}
          </div>
        )}

        {erro && <Aviso>{erro}</Aviso>}
        {ok && <Aviso tipo="ok">{ok}</Aviso>}

        <div className="space-y-2">
          {!fechado && o.status !== 'aguardando' && (
            <button type="button" className={`${botaoClass} w-full bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-700`} onClick={() => setEnviando(true)}>
              {o.status === 'enviado' ? 'Reenviar pelo WhatsApp' : 'Enviar pelo WhatsApp'}
            </button>
          )}
          {o.status === 'enviado' && (
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className={`${botaoSecundarioClass} h-11`} disabled={ocupado} onClick={() => situacao('aceito')}>
                Cliente aceitou
              </button>
              <button type="button" className={`${botaoSecundarioClass} h-11`} disabled={ocupado} onClick={() => situacao('recusado')}>
                Cliente recusou
              </button>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <a className={`${botaoSecundarioClass} h-11 inline-flex items-center justify-center`} href={o.linkPdf} target="_blank" rel="noreferrer">
              Ver PDF
            </a>
            {!fechado && (
              <button type="button" className={`${botaoSecundarioClass} h-11`} onClick={onEditar}>
                Editar
              </button>
            )}
          </div>
          {(o.status === 'rascunho' || o.status === 'aguardando' || sessao.papel !== 'vendedor') && (
            <button type="button" className="w-full text-xs text-neutral-400 hover:text-red-600 py-2" onClick={excluir}>
              Excluir orçamento
            </button>
          )}
          {o.enviadoEm && <p className="text-xs text-neutral-400 text-center">Enviado em {quando(o.enviadoEm)}</p>}
        </div>
      </div>

      {enviando && (
        <JanelaEnvio
          sessao={sessao}
          orcamento={o}
          whatsappEmpresa={whatsappEmpresa}
          onFechar={() => setEnviando(false)}
          onEnviado={(r, msg) => {
            setEnviando(false);
            onMudou(r);
            setOk(msg);
          }}
        />
      )}
    </div>
  );
}

/** Escolhe para qual WhatsApp mandar (do cliente ou de um contato) e por onde: número da empresa ou celular do vendedor. */
function JanelaEnvio({ sessao, orcamento: o, whatsappEmpresa, onFechar, onEnviado }: { sessao: Sessao; orcamento: Orcamento; whatsappEmpresa: boolean; onFechar: () => void; onEnviado: (o: Orcamento, msg: string) => void }) {
  const [cliente, setCliente] = useState<ClienteDetalhe | null>(null);
  const [destino, setDestino] = useState({ nome: '', telefone: '' });
  const [pelaEmpresa, setPelaEmpresa] = useState(whatsappEmpresa);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    api<ClienteDetalhe>('GET', `/api/clientes/${o.clienteId}`)
      .then((c) => {
        setCliente(c);
        const k = c.contatos.find((x) => x.telefone);
        if (k) setDestino({ nome: k.nome, telefone: formatarTelefone(k.telefone) });
        else if (c.telefone) setDestino({ nome: c.nome, telefone: formatarTelefone(c.telefone) });
      })
      .catch(() => {});
  }, [o.clienteId]);

  const opcoes = cliente ? [...(cliente.telefone ? [{ nome: cliente.nome, telefone: cliente.telefone }] : []), ...cliente.contatos.filter((k) => k.telefone).map((k) => ({ nome: k.nome, telefone: k.telefone }))] : [];
  const valido = telefoneValido(destino.telefone);
  const texto = textoPropostaWhatsapp({ contato: destino.nome || o.clienteNome, empresa: sessao.empresaNome, numero: o.numero, total: o.totalCentavos, link: o.linkPdf });
  const linkCelular = valido ? `https://wa.me/${normalizarTelefone(destino.telefone)}?text=${encodeURIComponent(texto)}` : '#';

  async function registrar(via: 'whatsapp' | 'celular') {
    setErro('');
    setEnviando(true);
    try {
      const r = await api<{ orcamento: Orcamento }>('POST', `/api/orcamentos/${o.id}/enviar`, { telefone: destino.telefone, nome: destino.nome, via });
      onEnviado(r.orcamento, via === 'whatsapp' ? 'Proposta enviada pelo WhatsApp da empresa.' : 'Envio registrado na linha do tempo e no funil.');
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Janela titulo={`Enviar orçamento nº ${o.numero}`} onFechar={onFechar}>
      {opcoes.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {opcoes.map((p) => (
            <button
              key={p.telefone + p.nome}
              type="button"
              onClick={() => setDestino({ nome: p.nome, telefone: formatarTelefone(p.telefone) })}
              className={`px-3 py-1.5 rounded-full text-xs border ${normalizarTelefone(destino.telefone) === p.telefone && destino.nome === p.nome ? 'bg-cellos-azul text-white border-cellos-azul' : 'border-neutral-300 text-neutral-600'}`}
            >
              {p.nome.split(' ')[0]} · {formatarTelefone(p.telefone)}
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Campo rotulo="Para">
          <input className={inputClass} value={destino.nome} onChange={(e) => setDestino({ ...destino, nome: e.target.value })} placeholder="Nome" />
        </Campo>
        <Campo rotulo="WhatsApp">
          <input className={inputClass} inputMode="tel" value={destino.telefone} onChange={(e) => setDestino({ ...destino, telefone: e.target.value })} placeholder="(48) 99999-0000" />
        </Campo>
      </div>
      <div className="rounded-xl bg-[#e7f6e9] border border-emerald-200 p-3 text-sm whitespace-pre-wrap break-words">{pelaEmpresa ? `Modelo da empresa: Olá ${destino.nome.split(' ')[0] || ''}, proposta nº ${o.numero}, ${formatarMoeda(o.totalCentavos)}, com o link do PDF.` : texto}</div>
      {whatsappEmpresa && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-cellos-azul" checked={pelaEmpresa} onChange={(e) => setPelaEmpresa(e.target.checked)} />
          Enviar pelo WhatsApp da empresa (sem abrir o meu celular)
        </label>
      )}
      {erro && <Aviso>{erro}</Aviso>}
      {pelaEmpresa ? (
        <button type="button" className={`${botaoClass} w-full bg-emerald-600 hover:bg-emerald-700`} disabled={!valido || enviando} onClick={() => registrar('whatsapp')}>
          {enviando ? 'Enviando...' : 'Enviar agora'}
        </button>
      ) : (
        <>
          <a
            className={`${botaoClass} w-full bg-emerald-600 hover:bg-emerald-700 inline-flex items-center justify-center ${valido && !enviando ? '' : 'pointer-events-none opacity-40'}`}
            href={linkCelular}
            target="_blank"
            rel="noreferrer"
            onClick={() => void registrar('celular')}
          >
            Abrir no meu WhatsApp
          </a>
          <p className="text-xs text-neutral-500">O WhatsApp abre com a mensagem pronta; é só tocar em enviar. O envio fica registrado na linha do tempo do cliente.</p>
        </>
      )}
    </Janela>
  );
}
