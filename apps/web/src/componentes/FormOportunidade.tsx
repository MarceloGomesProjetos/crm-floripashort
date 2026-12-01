import { formatarMoeda, lerMoeda, type EtapaFunil, type Oportunidade } from '@crm/core';
import { useState } from 'react';
import { api } from '../api';
import { Aviso, botaoClass, Campo, inputClass, Janela } from '../ui';
import { ClienteBusca } from './ClienteBusca';
import { veTudo, type Sessao } from './dados';

interface Props {
  sessao: Sessao;
  etapas: EtapaFunil[];
  cliente?: { id: string; nome: string };
  etapaId?: string;
  onFechar: () => void;
  onSalvo: (o: Oportunidade) => void;
}

/** Nova oportunidade: cliente, título, valor, previsão, etapa e responsável. */
export function FormOportunidade({ sessao, etapas, cliente: clienteInicial, etapaId, onFechar, onSalvo }: Props) {
  const [cliente, setCliente] = useState<{ id: string; nome: string } | null>(clienteInicial ?? null);
  const [form, setForm] = useState({ titulo: '', valor: '', previsaoFechamento: '', etapaId: etapaId ?? etapas[0]?.id ?? '', responsavelId: sessao.meuId });
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const valor = form.valor ? lerMoeda(form.valor) : 0;

  async function salvar() {
    if (!cliente) return;
    setErro('');
    setSalvando(true);
    try {
      const o = await api<Oportunidade>('POST', '/api/funil/oportunidades', {
        clienteId: cliente.id,
        titulo: form.titulo,
        valorCentavos: valor ?? 0,
        previsaoFechamento: form.previsaoFechamento || null,
        etapaId: form.etapaId,
        responsavelId: form.responsavelId,
      });
      onSalvo(o);
    } catch (e) {
      setErro((e as Error).message);
      setSalvando(false);
    }
  }

  return (
    <Janela titulo="Nova oportunidade" onFechar={onFechar}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void salvar();
        }}
      >
        <Campo rotulo="Cliente">
          <ClienteBusca valor={cliente} onEscolher={setCliente} />
        </Campo>
        <Campo rotulo="O que está sendo vendido">
          <input className={inputClass} value={form.titulo} onChange={(e) => setForm({ ...form, titulo: e.target.value })} placeholder="Ex.: Deck da piscina 40 m²" />
        </Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Valor (R$)" dica={valor ? formatarMoeda(valor) : undefined}>
            <input className={inputClass} inputMode="decimal" value={form.valor} onChange={(e) => setForm({ ...form, valor: e.target.value })} placeholder="0,00" />
          </Campo>
          <Campo rotulo="Previsão de fechamento">
            <input type="date" className={inputClass} value={form.previsaoFechamento} onChange={(e) => setForm({ ...form, previsaoFechamento: e.target.value })} />
          </Campo>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Etapa">
            <select className={inputClass} value={form.etapaId} onChange={(e) => setForm({ ...form, etapaId: e.target.value })}>
              {etapas.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nome}
                </option>
              ))}
            </select>
          </Campo>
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
        </div>
        {valor === null && <Aviso>Valor não entendido. Use, por exemplo, 12.500,00.</Aviso>}
        {erro && <Aviso>{erro}</Aviso>}
        <button type="submit" className={`${botaoClass} w-full`} disabled={salvando || !cliente || !form.titulo.trim() || valor === null}>
          {salvando ? 'Salvando...' : 'Criar oportunidade'}
        </button>
      </form>
    </Janela>
  );
}
