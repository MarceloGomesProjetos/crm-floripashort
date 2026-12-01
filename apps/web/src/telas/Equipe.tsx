import { formatarTelefone, NOME_PAPEL, PAPEIS, podeGerenciar, type Membro, type Papel } from '@crm/core';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Aviso, botaoClass, botaoSecundarioClass, Campo, Cartao, Carregando, inputBaseClass, inputClass } from '../ui';

interface Resposta {
  membros: Membro[];
  limiteUsuarios: number;
}

export function Equipe({ meuPapel, meuId }: { meuPapel: Papel; meuId: string }) {
  const [dados, setDados] = useState<Resposta | null>(null);
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const papeisPermitidos = PAPEIS.filter((p) => podeGerenciar(meuPapel, p));
  const [novo, setNovo] = useState({ nome: '', telefone: '', papel: 'vendedor' as Papel });
  const [salvando, setSalvando] = useState(false);

  const carregar = () =>
    api<Resposta>('GET', '/api/empresa/membros')
      .then(setDados)
      .catch((e) => setErro(e.message));
  useEffect(() => {
    void carregar();
  }, []);

  async function adicionar() {
    setErro('');
    setOk('');
    setSalvando(true);
    try {
      const m = await api<Membro>('POST', '/api/empresa/membros', novo);
      setOk(`${m.nome} cadastrado. Ele já pode entrar com o celular ${formatarTelefone(m.telefone)}.`);
      setNovo({ nome: '', telefone: '', papel: 'vendedor' });
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  async function alterar(m: Membro, mudanca: Partial<Pick<Membro, 'papel' | 'ativo' | 'codigoOmie'>>) {
    setErro('');
    setOk('');
    try {
      await api('PATCH', `/api/empresa/membros/${m.usuarioId}`, mudanca);
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  if (!dados) return erro ? <Aviso>{erro}</Aviso> : <Carregando />;
  const ativos = dados.membros.filter((m) => m.ativo).length;

  return (
    <div className="space-y-4 lg:space-y-0 lg:grid lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] lg:gap-6 lg:items-start">
      <div className="space-y-4 lg:sticky lg:top-20">
      <Cartao titulo="Cadastrar pessoa" acao={<span className="text-xs text-neutral-500">{ativos} de {dados.limiteUsuarios} usuários</span>}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void adicionar();
          }}
        >
          <div className="space-y-3 md:space-y-0 md:grid md:grid-cols-2 md:gap-3 lg:block lg:space-y-3">
          <Campo rotulo="Nome">
            <input className={inputClass} value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} placeholder="Nome e sobrenome" />
          </Campo>
          <Campo rotulo="Celular (WhatsApp)" dica="É com este número que a pessoa vai entrar.">
            <input className={inputClass} type="tel" inputMode="tel" value={novo.telefone} onChange={(e) => setNovo({ ...novo, telefone: e.target.value })} placeholder="(48) 99999-0000" />
          </Campo>
          </div>
          <Campo rotulo="Perfil">
            <select className={inputClass} value={novo.papel} onChange={(e) => setNovo({ ...novo, papel: e.target.value as Papel })}>
              {papeisPermitidos.map((p) => (
                <option key={p} value={p}>
                  {NOME_PAPEL[p]}
                </option>
              ))}
            </select>
          </Campo>
          <button type="submit" className={`${botaoClass} w-full`} disabled={salvando || !novo.nome.trim() || novo.telefone.replace(/\D/g, '').length < 10}>
            {salvando ? 'Salvando...' : 'Cadastrar'}
          </button>
        </form>
      </Cartao>

      {erro && <Aviso>{erro}</Aviso>}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      </div>

      <Cartao titulo="Equipe">
        <ul className="divide-y divide-neutral-100">
          {dados.membros.map((m) => {
            const editavel = podeGerenciar(meuPapel, m.papel) && m.usuarioId !== meuId;
            return (
              <li key={m.usuarioId} className={`py-3 flex flex-wrap items-center gap-2 md:flex-nowrap md:gap-3 ${m.ativo ? '' : 'opacity-50'}`}>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate">
                    {m.nome}
                    {m.usuarioId === meuId && <span className="text-neutral-400 font-normal"> (você)</span>}
                  </p>
                  <p className="text-xs text-neutral-500">
                    {formatarTelefone(m.telefone)} · {NOME_PAPEL[m.papel]}
                    {!m.ativo && ' · desativado'}
                  </p>
                </div>
                {editavel && (
                  <button type="button" className={`${botaoSecundarioClass} md:order-last shrink-0`} onClick={() => alterar(m, { ativo: !m.ativo })}>
                    {m.ativo ? 'Desativar' : 'Reativar'}
                  </button>
                )}
                {editavel && m.ativo && (
                  <div className="flex gap-2 basis-full md:basis-auto md:shrink-0">
                    <select className={`${inputBaseClass} h-9 text-sm flex-1 min-w-0 md:w-36 md:flex-none`} value={m.papel} onChange={(e) => alterar(m, { papel: e.target.value as Papel })}>
                      {papeisPermitidos.map((p) => (
                        <option key={p} value={p}>
                          {NOME_PAPEL[p]}
                        </option>
                      ))}
                    </select>
                    {meuPapel === 'dono' && (
                      <input
                        className={`${inputBaseClass} h-9 text-sm w-32 shrink-0`}
                        inputMode="numeric"
                        placeholder="Cód. Omie"
                        defaultValue={m.codigoOmie ?? ''}
                        onBlur={(e) => {
                          const v = e.target.value.replace(/\D/g, '');
                          const novoCodigo = v ? Number(v) : null;
                          if (novoCodigo !== m.codigoOmie) void alterar(m, { codigoOmie: novoCodigo });
                        }}
                      />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </Cartao>
    </div>
  );
}
