import { hojeLocal, somarDias, type Tarefa } from '@crm/core';
import { useState } from 'react';
import { api } from '../api';
import { Aviso, botaoClass, botaoSecundarioClass, Campo, inputClass, Janela, textareaClass } from '../ui';
import { veTudo, type Sessao } from './dados';

interface Props {
  sessao: Sessao;
  tarefa?: Tarefa;
  clienteId?: string;
  oportunidadeId?: string;
  sugestao?: string;
  onFechar: () => void;
  onSalvo: () => void;
}

const ATALHOS: [string, number][] = [
  ['Hoje', 0],
  ['Amanhã', 1],
  ['Em 3 dias', 3],
  ['Em 1 semana', 7],
];

/** Nova tarefa ou edição (remarcar, trocar responsável, excluir). */
export function FormTarefa({ sessao, tarefa, clienteId, oportunidadeId, sugestao, onFechar, onSalvo }: Props) {
  const hoje = hojeLocal();
  const [form, setForm] = useState({
    titulo: tarefa?.titulo ?? sugestao ?? '',
    descricao: tarefa?.descricao ?? '',
    data: tarefa?.data ?? hoje,
    hora: tarefa?.hora ?? '',
    responsavelId: tarefa?.responsavelId ?? sessao.meuId,
  });
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  async function salvar() {
    setErro('');
    setSalvando(true);
    try {
      if (tarefa) await api('PATCH', `/api/tarefas/${tarefa.id}`, form);
      else await api('POST', '/api/tarefas', { ...form, clienteId, oportunidadeId });
      onSalvo();
    } catch (e) {
      setErro((e as Error).message);
      setSalvando(false);
    }
  }

  async function excluir() {
    if (!tarefa) return;
    setSalvando(true);
    try {
      await api('DELETE', `/api/tarefas/${tarefa.id}`);
      onSalvo();
    } catch (e) {
      setErro((e as Error).message);
      setSalvando(false);
    }
  }

  return (
    <Janela titulo={tarefa ? 'Tarefa' : 'Nova tarefa'} onFechar={onFechar}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void salvar();
        }}
      >
        {(tarefa?.clienteNome || tarefa?.oportunidadeTitulo) && (
          <p className="text-xs text-neutral-500">
            {tarefa.clienteNome}
            {tarefa.oportunidadeTitulo && ` · ${tarefa.oportunidadeTitulo}`}
          </p>
        )}
        <Campo rotulo="O que fazer">
          <input className={inputClass} value={form.titulo} onChange={(e) => setForm({ ...form, titulo: e.target.value })} placeholder="Ex.: Ligar para confirmar a visita" autoFocus={!tarefa} />
        </Campo>
        <div className="flex flex-wrap gap-1.5">
          {ATALHOS.map(([nome, dias]) => {
            const d = somarDias(hoje, dias);
            return (
              <button key={nome} type="button" onClick={() => setForm({ ...form, data: d })} className={`px-3 py-1 rounded-full text-xs border ${form.data === d ? 'bg-cellos-azul text-white border-cellos-azul' : 'border-neutral-300 text-neutral-600'}`}>
                {nome}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Data">
            <input type="date" className={inputClass} value={form.data} onChange={(e) => setForm({ ...form, data: e.target.value })} />
          </Campo>
          <Campo rotulo="Hora (opcional)" dica="Com hora, chega lembrete no WhatsApp.">
            <input type="time" className={inputClass} value={form.hora} onChange={(e) => setForm({ ...form, hora: e.target.value })} />
          </Campo>
        </div>
        {veTudo(sessao.papel) && sessao.equipe.length > 1 && (
          <Campo rotulo="Responsável">
            <select className={inputClass} value={form.responsavelId} onChange={(e) => setForm({ ...form, responsavelId: e.target.value })}>
              {sessao.equipe.map((m) => (
                <option key={m.usuarioId} value={m.usuarioId}>
                  {m.nome}
                  {m.usuarioId === sessao.meuId ? ' (você)' : ''}
                </option>
              ))}
            </select>
          </Campo>
        )}
        <Campo rotulo="Detalhes (opcional)">
          <textarea className={textareaClass} rows={2} value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} />
        </Campo>
        {erro && <Aviso>{erro}</Aviso>}
        <div className="flex gap-2">
          {tarefa && (
            <button type="button" className={`${botaoSecundarioClass} h-11`} onClick={excluir} disabled={salvando}>
              Excluir
            </button>
          )}
          <button type="submit" className={`${botaoClass} flex-1`} disabled={salvando || !form.titulo.trim() || !form.data}>
            {salvando ? 'Salvando...' : 'Salvar'}
          </button>
        </div>
      </form>
    </Janela>
  );
}
