import { PLANOS, type Empresa, type RegistroAuditoria, type TextosProposta } from '@crm/core';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Aviso, botaoClass, Campo, Cartao, inputClass } from '../ui';

const CAMPOS_TEXTO: [keyof TextosProposta, string][] = [
  ['validade', 'Validade'],
  ['prazoEntrega', 'Prazo de entrega'],
  ['condicoesPagamento', 'Condições de pagamento'],
  ['garantia', 'Garantia'],
];

const NOME_ACAO: Record<string, string> = {
  'empresa.criada': 'Empresa criada',
  'empresa.atualizada': 'Dados da empresa alterados',
  'membro.adicionado': 'Pessoa cadastrada',
  'membro.alterado': 'Pessoa alterada',
};

export function ConfigEmpresa({ empresa, onSalvo }: { empresa: Empresa; onSalvo: (e: Empresa) => void }) {
  const [form, setForm] = useState(empresa);
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [auditoria, setAuditoria] = useState<RegistroAuditoria[]>([]);

  useEffect(() => {
    api<RegistroAuditoria[]>('GET', '/api/empresa/auditoria').then(setAuditoria).catch(() => {});
  }, [empresa]);

  async function salvar() {
    setErro('');
    setOk('');
    setSalvando(true);
    try {
      const e = await api<Empresa>('PUT', '/api/empresa', {
        nome: form.nome,
        cor: form.cor,
        logoUrl: form.logoUrl ?? '',
        textosProposta: form.textosProposta,
      });
      onSalvo(e);
      setOk('Salvo.');
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form
      className="space-y-4 lg:space-y-0 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6 lg:items-start"
      onSubmit={(e) => {
        e.preventDefault();
        void salvar();
      }}
    >
      <div className="space-y-4">
      <Cartao titulo="Empresa" acao={<span className="text-xs text-neutral-500">Plano {PLANOS[empresa.plano].nome}</span>}>
        <Campo rotulo="Nome">
          <input className={inputClass} value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
        </Campo>
        <div className="flex gap-3">
          <div className="shrink-0">
          <Campo rotulo="Cor">
            <input type="color" className="block h-11 w-16 rounded-xl border border-neutral-300 bg-white p-1" value={form.cor} onChange={(e) => setForm({ ...form, cor: e.target.value })} />
          </Campo>
          </div>
          <div className="flex-1">
            <Campo rotulo="Endereço do logo" dica="Link https de uma imagem. Envio de arquivo chega na Fase C.">
              <input className={inputClass} value={form.logoUrl ?? ''} onChange={(e) => setForm({ ...form, logoUrl: e.target.value })} placeholder="https://..." />
            </Campo>
          </div>
        </div>
      </Cartao>

      <Cartao titulo="Textos fixos da proposta">
        <div className="space-y-3 md:space-y-0 md:grid md:grid-cols-2 md:gap-3">
        {CAMPOS_TEXTO.map(([campo, rotulo]) => (
          <Campo key={campo} rotulo={rotulo}>
            <textarea
              className={`${inputClass} h-auto py-2 min-h-16`}
              value={form.textosProposta[campo]}
              onChange={(e) => setForm({ ...form, textosProposta: { ...form.textosProposta, [campo]: e.target.value } })}
            />
          </Campo>
        ))}
        </div>
      </Cartao>

      {erro && <Aviso>{erro}</Aviso>}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      <button type="submit" className={`${botaoClass} w-full md:w-auto md:px-8`} disabled={salvando}>
        {salvando ? 'Salvando...' : 'Salvar alterações'}
      </button>
      </div>

      {auditoria.length > 0 && (
        <div className="lg:sticky lg:top-20">
        <Cartao titulo="Histórico de alterações">
          <ul className="space-y-2">
            {auditoria.slice(0, 20).map((a) => (
              <li key={a.id} className="text-xs">
                <span className="font-medium">{NOME_ACAO[a.acao] ?? a.acao}</span>
                {typeof a.detalhes.nome === 'string' && a.acao.startsWith('membro') && <span>: {a.detalhes.nome}</span>}
                <span className="block text-neutral-500">
                  {a.usuarioNome ?? 'Sistema'} · {new Date(a.criadoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
                </span>
              </li>
            ))}
          </ul>
        </Cartao>
        </div>
      )}
    </form>
  );
}
