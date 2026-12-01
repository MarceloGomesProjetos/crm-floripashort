import { PLANOS, type EmpresaAdmin, type Plano } from '@crm/core';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Aviso, botaoClass, botaoSecundarioClass, Campo, Cartao, Carregando, inputBaseClass, inputClass } from '../ui';

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

/** Painel da equipe FloripaShort: criar empresas, mudar plano, suspender. */
export function Admin() {
  const [empresas, setEmpresas] = useState<EmpresaAdmin[] | null>(null);
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [nova, setNova] = useState({ nome: '', plano: 'essencial' as Plano, donoNome: '', donoTelefone: '' });
  const [salvando, setSalvando] = useState(false);

  const carregar = () =>
    api<EmpresaAdmin[]>('GET', '/api/admin/empresas')
      .then(setEmpresas)
      .catch((e) => setErro(e.message));
  useEffect(() => {
    void carregar();
  }, []);

  async function criar() {
    setErro('');
    setOk('');
    setSalvando(true);
    try {
      await api('POST', '/api/admin/empresas', { nome: nova.nome, plano: nova.plano, dono: { nome: nova.donoNome, telefone: nova.donoTelefone } });
      setOk(`${nova.nome} criada. ${nova.donoNome} já pode entrar com o celular.`);
      setNova({ nome: '', plano: 'essencial', donoNome: '', donoTelefone: '' });
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  async function alterar(id: string, mudanca: { plano?: Plano; status?: 'ativa' | 'suspensa' }) {
    setErro('');
    setOk('');
    try {
      await api('PATCH', `/api/admin/empresas/${id}`, mudanca);
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  if (!empresas) return erro ? <Aviso>{erro}</Aviso> : <Carregando />;
  const receita = empresas.filter((e) => e.status === 'ativa').reduce((s, e) => s + PLANOS[e.plano].mensalidade, 0);

  return (
    <div className="space-y-4 lg:space-y-0 lg:grid lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] lg:gap-6 lg:items-start">
      <div className="space-y-4 lg:sticky lg:top-20">
      <Cartao>
        <div className="grid grid-cols-2 gap-3 text-center">
          <div>
            <p className="text-2xl font-semibold">{empresas.filter((e) => e.status === 'ativa').length}</p>
            <p className="text-xs text-neutral-500">empresas ativas</p>
          </div>
          <div>
            <p className="text-2xl font-semibold">{brl(receita)}</p>
            <p className="text-xs text-neutral-500">mensalidades (tabela)</p>
          </div>
        </div>
      </Cartao>

      <Cartao titulo="Nova empresa">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void criar();
          }}
        >
          <Campo rotulo="Nome da empresa">
            <input className={inputClass} value={nova.nome} onChange={(e) => setNova({ ...nova, nome: e.target.value })} />
          </Campo>
          <Campo rotulo="Plano">
            <select className={inputClass} value={nova.plano} onChange={(e) => setNova({ ...nova, plano: e.target.value as Plano })}>
              {(Object.keys(PLANOS) as Plano[]).map((p) => (
                <option key={p} value={p}>
                  {PLANOS[p].nome} · até {PLANOS[p].usuarios} usuários · {brl(PLANOS[p].mensalidade)}
                </option>
              ))}
            </select>
          </Campo>
          <div className="space-y-3 md:space-y-0 md:grid md:grid-cols-2 md:gap-3 lg:block lg:space-y-3">
          <Campo rotulo="Nome do dono">
            <input className={inputClass} value={nova.donoNome} onChange={(e) => setNova({ ...nova, donoNome: e.target.value })} />
          </Campo>
          <Campo rotulo="Celular do dono (WhatsApp)">
            <input className={inputClass} type="tel" inputMode="tel" value={nova.donoTelefone} onChange={(e) => setNova({ ...nova, donoTelefone: e.target.value })} placeholder="(48) 99999-0000" />
          </Campo>
          </div>
          <button type="submit" className={`${botaoClass} w-full`} disabled={salvando || !nova.nome.trim() || !nova.donoNome.trim() || nova.donoTelefone.replace(/\D/g, '').length < 10}>
            {salvando ? 'Criando...' : 'Criar empresa'}
          </button>
        </form>
      </Cartao>

      {erro && <Aviso>{erro}</Aviso>}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      </div>

      <Cartao titulo="Empresas">
        <ul className="divide-y divide-neutral-100">
          {empresas.map((e) => (
            <li key={e.id} className="py-3 flex flex-wrap items-center gap-2 md:flex-nowrap md:gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium truncate">{e.nome}</p>
                <p className="text-xs text-neutral-500">
                  {e.usuariosAtivos} de {PLANOS[e.plano].usuarios} usuários · desde {new Date(e.criadoEm).toLocaleDateString('pt-BR')}
                  {e.status === 'suspensa' && <span className="text-red-600 font-medium"> · suspensa</span>}
                </p>
              </div>
              <button type="button" className={`${botaoSecundarioClass} md:order-last shrink-0`} onClick={() => alterar(e.id, { status: e.status === 'ativa' ? 'suspensa' : 'ativa' })}>
                {e.status === 'ativa' ? 'Suspender' : 'Reativar'}
              </button>
              <select className={`${inputBaseClass} h-9 text-sm basis-full md:basis-auto md:w-44 md:shrink-0`} value={e.plano} onChange={(ev) => alterar(e.id, { plano: ev.target.value as Plano })}>
                {(Object.keys(PLANOS) as Plano[]).map((p) => (
                  <option key={p} value={p}>
                    Plano {PLANOS[p].nome}
                  </option>
                ))}
              </select>
            </li>
          ))}
          {empresas.length === 0 && <li className="text-sm text-neutral-500 py-2">Nenhuma empresa ainda.</li>}
        </ul>
      </Cartao>
    </div>
  );
}
