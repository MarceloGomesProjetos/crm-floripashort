import { apenasDigitos, documentoValido, type ClienteDetalhe, type TipoCliente } from '@crm/core';
import { useEffect, useState } from 'react';
import { api, ErroApi } from '../api';
import { Aviso, botaoClass, Campo, inputClass, Janela, textareaClass } from '../ui';
import { useAtrasado } from './dados';

interface Duplicado {
  id: string;
  nome: string;
  motivo: string;
}

/** Cadastro e edição de cliente, com aviso de duplicado enquanto digita telefone ou CPF/CNPJ. */
export function FormCliente({ cliente, onFechar, onSalvo, onAbrir }: { cliente?: ClienteDetalhe; onFechar: () => void; onSalvo: (c: ClienteDetalhe) => void; onAbrir: (id: string) => void }) {
  const [form, setForm] = useState({
    tipo: (cliente?.tipo ?? 'pj') as TipoCliente,
    nome: cliente?.nome ?? '',
    documento: cliente?.documento ?? '',
    telefone: cliente?.telefone ? cliente.telefone.replace(/^55/, '') : '',
    email: cliente?.email ?? '',
    cidade: cliente?.cidade ?? '',
    uf: cliente?.uf ?? '',
    observacoes: cliente?.observacoes ?? '',
  });
  const [dups, setDups] = useState<Duplicado[]>([]);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const chave = useAtrasado(`${form.telefone}|${form.documento}`, 400);

  useEffect(() => {
    const [tel, doc] = chave.split('|');
    const d = apenasDigitos(doc);
    const t = apenasDigitos(tel);
    if (t.length < 10 && d.length !== 11 && d.length !== 14) return setDups([]);
    const qs = new URLSearchParams({ telefone: t, documento: d, ...(cliente ? { ignorar: cliente.id } : {}) });
    api<Duplicado[]>('GET', `/api/clientes/duplicados?${qs}`).then(setDups).catch(() => setDups([]));
  }, [chave, cliente]);

  const docDig = apenasDigitos(form.documento);
  const docInvalido = docDig.length > 0 && (docDig.length === 11 || docDig.length === 14) && !documentoValido(docDig);

  async function salvar(ignorarDuplicado = false) {
    setErro('');
    setSalvando(true);
    try {
      const corpo = { ...form, ignorarDuplicado };
      const c = cliente ? await api<ClienteDetalhe>('PATCH', `/api/clientes/${cliente.id}`, corpo) : await api<ClienteDetalhe>('POST', '/api/clientes', corpo);
      onSalvo(c);
    } catch (e) {
      if (e instanceof ErroApi && e.status === 409 && Array.isArray(e.dados.duplicados)) setDups(e.dados.duplicados as Duplicado[]);
      setErro((e as Error).message);
      setSalvando(false);
    }
  }

  return (
    <Janela titulo={cliente ? 'Editar cliente' : 'Novo cliente'} onFechar={onFechar} largura="md:max-w-2xl">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void salvar(dups.length > 0);
        }}
      >
        <div className="flex bg-neutral-200/70 rounded-full p-0.5 text-xs font-medium w-fit">
          {(
            [
              ['pj', 'Empresa (CNPJ)'],
              ['pf', 'Pessoa (CPF)'],
            ] as [TipoCliente, string][]
          ).map(([t, nome]) => (
            <button key={t} type="button" onClick={() => setForm({ ...form, tipo: t })} className={`px-3 py-1.5 rounded-full ${form.tipo === t ? 'bg-white shadow-sm' : 'text-neutral-500'}`}>
              {nome}
            </button>
          ))}
        </div>
        <div className="space-y-3 md:space-y-0 md:grid md:grid-cols-2 md:gap-3">
          <Campo rotulo={form.tipo === 'pj' ? 'Razão social ou nome fantasia' : 'Nome completo'}>
            <input className={inputClass} value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} autoFocus={!cliente} />
          </Campo>
          <Campo rotulo={form.tipo === 'pj' ? 'CNPJ' : 'CPF'}>
            <input className={inputClass} inputMode="numeric" value={form.documento} onChange={(e) => setForm({ ...form, documento: e.target.value })} />
          </Campo>
          <Campo rotulo="Telefone / WhatsApp">
            <input className={inputClass} type="tel" inputMode="tel" value={form.telefone} onChange={(e) => setForm({ ...form, telefone: e.target.value })} placeholder="(48) 99999-0000" />
          </Campo>
          <Campo rotulo="E-mail">
            <input className={inputClass} type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Campo>
          <div className="grid grid-cols-[1fr_5rem] gap-3">
            <Campo rotulo="Cidade">
              <input className={inputClass} value={form.cidade} onChange={(e) => setForm({ ...form, cidade: e.target.value })} />
            </Campo>
            <Campo rotulo="UF">
              <input className={`${inputClass} uppercase`} maxLength={2} value={form.uf} onChange={(e) => setForm({ ...form, uf: e.target.value })} />
            </Campo>
          </div>
          <Campo rotulo="Observações">
            <textarea className={textareaClass} rows={1} value={form.observacoes} onChange={(e) => setForm({ ...form, observacoes: e.target.value })} />
          </Campo>
        </div>
        {docInvalido && <Aviso>{form.tipo === 'pj' ? 'CNPJ' : 'CPF'} inválido. Confira os números.</Aviso>}
        {dups.length > 0 && (
          <div className="text-sm p-2.5 rounded-xl border bg-amber-50 border-amber-200 text-amber-900 space-y-1">
            <p className="font-medium">Atenção: pode ser um cliente repetido.</p>
            {dups.map((d) => (
              <p key={d.id}>
                <button type="button" className="underline" onClick={() => onAbrir(d.id)}>
                  {d.nome}
                </button>{' '}
                ({d.motivo})
              </p>
            ))}
          </div>
        )}
        {erro && dups.length === 0 && <Aviso>{erro}</Aviso>}
        <button type="submit" className={`${botaoClass} w-full`} disabled={salvando || !form.nome.trim() || docInvalido}>
          {salvando ? 'Salvando...' : dups.length ? 'Salvar mesmo assim' : 'Salvar'}
        </button>
      </form>
    </Janela>
  );
}
