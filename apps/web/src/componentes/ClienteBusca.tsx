import type { Cliente } from '@crm/core';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { inputClass } from '../ui';
import { useAtrasado } from './dados';

/** Escolher cliente digitando parte do nome, telefone ou CNPJ. Se não achar, cadastra só com o nome. */
export function ClienteBusca({ valor, onEscolher }: { valor: { id: string; nome: string } | null; onEscolher: (c: { id: string; nome: string } | null) => void }) {
  const [q, setQ] = useState('');
  const termo = useAtrasado(q);
  const [lista, setLista] = useState<Cliente[]>([]);
  const [criando, setCriando] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    if (!termo.trim()) return setLista([]);
    api<{ clientes: Cliente[] }>('GET', `/api/clientes?limite=8&q=${encodeURIComponent(termo)}`)
      .then((r) => setLista(r.clientes))
      .catch(() => setLista([]));
  }, [termo]);

  if (valor) {
    return (
      <div className="flex items-center gap-2 h-11 px-3 border border-neutral-300 rounded-xl bg-neutral-50">
        <span className="flex-1 truncate text-sm font-medium">{valor.nome}</span>
        <button type="button" className="text-xs text-neutral-500 underline" onClick={() => onEscolher(null)}>
          trocar
        </button>
      </div>
    );
  }

  async function cadastrar() {
    setErro('');
    setCriando(true);
    try {
      const c = await api<Cliente>('POST', '/api/clientes', { nome: q.trim() });
      onEscolher({ id: c.id, nome: c.nome });
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setCriando(false);
    }
  }

  return (
    <div className="space-y-1.5">
      <input className={inputClass} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Busque por nome, telefone ou CNPJ" autoFocus />
      {q.trim() && (
        <ul className="border border-neutral-200 rounded-xl divide-y divide-neutral-100 max-h-56 overflow-y-auto">
          {lista.map((c) => (
            <li key={c.id}>
              <button type="button" className="w-full text-left px-3 py-2.5 hover:bg-neutral-50" onClick={() => onEscolher({ id: c.id, nome: c.nome })}>
                <span className="block text-sm font-medium truncate">{c.nome}</span>
                {c.cidade && <span className="block text-xs text-neutral-500">{c.cidade}{c.uf ? `/${c.uf}` : ''}</span>}
              </button>
            </li>
          ))}
          <li>
            <button type="button" className="w-full text-left px-3 py-2.5 text-sm text-neutral-600 hover:bg-neutral-50" onClick={cadastrar} disabled={criando}>
              + Cadastrar novo cliente "{q.trim()}"
            </button>
          </li>
        </ul>
      )}
      {erro && <p className="text-xs text-red-600">{erro}</p>}
    </div>
  );
}
