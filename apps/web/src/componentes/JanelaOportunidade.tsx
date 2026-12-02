import { diasDesde, formatarMoeda, lerMoeda, MOTIVOS_PERDA, type EnvioIntegracao, type EtapaFunil, type Oportunidade } from '@crm/core';
import { useState } from 'react';
import { api } from '../api';
import { Aviso, botaoClass, botaoSecundarioClass, Campo, dataCurta, inputClass, Janela, Selo, textareaClass } from '../ui';
import { veTudo, type Sessao } from './dados';
import { FormTarefa } from './FormTarefa';

interface Props {
  sessao: Sessao;
  oportunidade: Oportunidade;
  etapas: EtapaFunil[];
  diasAlerta: number;
  onFechar: () => void;
  onAlterada: () => void;
}

/** Detalhe da oportunidade: mover de etapa, editar valor e previsão, ganhar, perder com motivo, agendar e anotar. */
export function JanelaOportunidade({ sessao, oportunidade: o, etapas, diasAlerta, onFechar, onAlterada }: Props) {
  const [form, setForm] = useState({
    titulo: o.titulo,
    valor: o.valorCentavos ? (o.valorCentavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '',
    previsaoFechamento: o.previsaoFechamento ?? '',
    responsavelId: o.responsavelId,
  });
  const [perdendo, setPerdendo] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [outro, setOutro] = useState('');
  const [nota, setNota] = useState('');
  const [agendando, setAgendando] = useState(false);
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [salvando, setSalvando] = useState(false);
  const parada = o.status === 'aberta' ? diasDesde(o.ultimaAtividadeEm) : 0;
  const valor = form.valor ? lerMoeda(form.valor) : 0;

  async function alterar(corpo: Record<string, unknown>, fechar = false) {
    setErro('');
    setOk('');
    setSalvando(true);
    try {
      await api('PATCH', `/api/funil/oportunidades/${o.id}`, corpo);
      onAlterada();
      if (fechar) onFechar();
      else setOk('Salvo.');
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  async function anotar() {
    setErro('');
    try {
      await api('POST', `/api/clientes/${o.clienteId}/notas`, { texto: nota, oportunidadeId: o.id });
      setNota('');
      setOk('Anotação registrada na linha do tempo.');
      onAlterada();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function enviarOmie() {
    setErro('');
    setOk('');
    try {
      const r = await api<{ envios: EnvioIntegracao[] }>('POST', `/api/integracoes/omie/oportunidades/${o.id}`);
      const falhas = r.envios.filter((v) => v.status === 'erro');
      if (falhas.length) setErro(`Omie: ${falhas.map((v) => v.erro).join(' ')}`);
      else setOk('Enviado ao Omie. Acompanhe em Empresa → Omie.');
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  if (agendando) {
    return <FormTarefa sessao={sessao} oportunidadeId={o.id} sugestao={`Follow-up: ${o.titulo}`} onFechar={() => setAgendando(false)} onSalvo={() => { setAgendando(false); setOk('Tarefa agendada.'); onAlterada(); }} />;
  }

  return (
    <Janela titulo={o.titulo} onFechar={onFechar}>
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-neutral-500">
        <button type="button" className="font-medium text-cellos-azul underline" onClick={() => sessao.abrirCliente(o.clienteId)}>
          {o.clienteNome}
        </button>
        <span>· {o.responsavelNome}</span>
        {o.status === 'ganha' && <Selo cor="ok">Ganha {o.fechadoEm && dataCurta(o.fechadoEm.slice(0, 10))}</Selo>}
        {o.status === 'perdida' && <Selo cor="perigo">Perdida: {o.motivoPerda}</Selo>}
        {parada >= diasAlerta && <Selo cor="alerta">Parada há {parada} dias</Selo>}
      </div>

      {o.status === 'aberta' && (
        <Campo rotulo="Etapa">
          <div className="flex flex-wrap gap-1.5">
            {etapas.map((e) => (
              <button
                key={e.id}
                type="button"
                disabled={salvando}
                onClick={() => e.id !== o.etapaId && alterar({ etapaId: e.id })}
                className={`px-3 py-1.5 rounded-full text-xs border ${e.id === o.etapaId ? 'text-white border-transparent' : 'border-neutral-300 text-neutral-600 hover:bg-neutral-50'}`}
                style={e.id === o.etapaId ? { background: sessao.cor } : undefined}
              >
                {e.nome}
              </button>
            ))}
          </div>
        </Campo>
      )}

      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void alterar({ titulo: form.titulo, valorCentavos: valor ?? 0, previsaoFechamento: form.previsaoFechamento || null, responsavelId: form.responsavelId });
        }}
      >
        <Campo rotulo="Título">
          <input className={inputClass} value={form.titulo} onChange={(e) => setForm({ ...form, titulo: e.target.value })} />
        </Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Valor (R$)" dica={valor ? formatarMoeda(valor) : undefined}>
            <input className={inputClass} inputMode="decimal" value={form.valor} onChange={(e) => setForm({ ...form, valor: e.target.value })} />
          </Campo>
          <Campo rotulo="Previsão de fechamento">
            <input type="date" className={inputClass} value={form.previsaoFechamento} onChange={(e) => setForm({ ...form, previsaoFechamento: e.target.value })} />
          </Campo>
        </div>
        {veTudo(sessao.papel) && sessao.equipe.length > 1 && (
          <Campo rotulo="Responsável">
            <select className={inputClass} value={form.responsavelId} onChange={(e) => setForm({ ...form, responsavelId: e.target.value })}>
              {sessao.equipe.map((m) => (
                <option key={m.usuarioId} value={m.usuarioId}>
                  {m.nome}
                </option>
              ))}
            </select>
          </Campo>
        )}
        <button type="submit" className={`${botaoSecundarioClass} w-full h-10`} disabled={salvando || valor === null || !form.titulo.trim()}>
          Salvar alterações
        </button>
      </form>

      <div className="flex gap-2">
        <input className={inputClass} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Anotar: liguei, visitei, mandei proposta..." />
        <button type="button" className={`${botaoSecundarioClass} h-11 shrink-0`} disabled={!nota.trim()} onClick={anotar}>
          Anotar
        </button>
      </div>
      {o.status === 'aberta' && (
        <div className={`grid gap-2 ${sessao.temOrcamentos ? 'grid-cols-2' : ''}`}>
          <button type="button" className={`${botaoSecundarioClass} w-full h-10`} onClick={() => setAgendando(true)}>
            Agendar próximo passo
          </button>
          {sessao.temOrcamentos && (
            <button type="button" className={`${botaoSecundarioClass} w-full h-10`} onClick={() => sessao.novoOrcamento({ cliente: { id: o.clienteId, nome: o.clienteNome }, oportunidadeId: o.id })}>
              Fazer orçamento
            </button>
          )}
        </div>
      )}

      {erro && <Aviso>{erro}</Aviso>}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}

      {o.status === 'aberta' && !perdendo && (
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button type="button" className={`${botaoClass} bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-700`} disabled={salvando} onClick={() => alterar({ status: 'ganha' }, true)}>
            Ganhou
          </button>
          <button type="button" className={`${botaoClass} bg-red-600 hover:bg-red-700 active:bg-red-700`} disabled={salvando} onClick={() => setPerdendo(true)}>
            Perdeu
          </button>
        </div>
      )}
      {perdendo && (
        <div className="space-y-2 border border-red-200 bg-red-50/50 rounded-xl p-3">
          <p className="text-sm font-medium">Por que perdeu?</p>
          <div className="flex flex-wrap gap-1.5">
            {MOTIVOS_PERDA.map((m) => (
              <button key={m} type="button" onClick={() => setMotivo(m)} className={`px-3 py-1.5 rounded-full text-xs border ${motivo === m ? 'bg-red-600 text-white border-red-600' : 'bg-white border-neutral-300 text-neutral-600'}`}>
                {m}
              </button>
            ))}
          </div>
          {motivo === 'Outro' && <textarea className={textareaClass} rows={2} value={outro} onChange={(e) => setOutro(e.target.value)} placeholder="Conte o motivo" />}
          <div className="flex gap-2">
            <button type="button" className={`${botaoSecundarioClass} h-11`} onClick={() => setPerdendo(false)}>
              Voltar
            </button>
            <button
              type="button"
              className={`${botaoClass} flex-1 bg-red-600 hover:bg-red-700`}
              disabled={salvando || !motivo || (motivo === 'Outro' && !outro.trim())}
              onClick={() => alterar({ status: 'perdida', motivoPerda: motivo === 'Outro' ? outro.trim() : motivo }, true)}
            >
              Marcar como perdida
            </button>
          </div>
        </div>
      )}
      {o.status === 'ganha' && sessao.plano === 'integrado' && veTudo(sessao.papel) && (
        <button type="button" className={`${botaoSecundarioClass} w-full h-10`} disabled={salvando} onClick={enviarOmie}>
          Enviar ao Omie de novo
        </button>
      )}
      {o.status !== 'aberta' && (
        <button type="button" className={`${botaoSecundarioClass} w-full h-10`} disabled={salvando} onClick={() => alterar({ status: 'aberta' })}>
          Reabrir oportunidade
        </button>
      )}
    </Janela>
  );
}
