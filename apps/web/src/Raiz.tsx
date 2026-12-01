import type { Empresa, Eu, MinhaEmpresa } from '@crm/core';
import { useCallback, useEffect, useState } from 'react';
import { api, sessao } from './api';
import { Admin } from './telas/Admin';
import { ConfigEmpresa } from './telas/ConfigEmpresa';
import { Equipe } from './telas/Equipe';
import { EscolherEmpresa } from './telas/EscolherEmpresa';
import { Inicio } from './telas/Inicio';
import { Login } from './telas/Login';
import { Aviso, Carregando } from './ui';

type Aba = 'inicio' | 'equipe' | 'empresa';

/** Largura do conteúdo: celular (coluna única), tablet (md, 768px+) e PC (lg, 1024px+). */
const LARGURA = 'max-w-md md:max-w-3xl lg:max-w-6xl';
type Tela = { tipo: 'carregando' } | { tipo: 'escolher' } | { tipo: 'admin' } | { tipo: 'empresa'; minha: MinhaEmpresa; empresa: Empresa };

export function Raiz() {
  const [logado, setLogado] = useState(Boolean(sessao.token));
  const [eu, setEu] = useState<Eu | null>(null);
  const [tela, setTela] = useState<Tela>({ tipo: 'carregando' });
  const [aba, setAba] = useState<Aba>('inicio');
  const [erro, setErro] = useState('');

  useEffect(() => sessao.aoExpirar(() => setLogado(false)), []);

  const abrirEmpresa = useCallback(async (minha: MinhaEmpresa) => {
    setErro('');
    sessao.escolherEmpresa(minha.id);
    setTela({ tipo: 'carregando' });
    try {
      const empresa = await api<Empresa>('GET', '/api/empresa');
      setAba('inicio');
      setTela({ tipo: 'empresa', minha, empresa });
    } catch (e) {
      setErro((e as Error).message);
      sessao.escolherEmpresa(null);
      setTela({ tipo: 'escolher' });
    }
  }, []);

  useEffect(() => {
    if (!logado) return;
    api<Eu>('GET', '/api/eu')
      .then((dados) => {
        setEu(dados);
        const salva = dados.empresas.find((e) => e.id === sessao.empresaId);
        if (salva) void abrirEmpresa(salva);
        else if (dados.empresas.length === 1 && !dados.superadmin) void abrirEmpresa(dados.empresas[0]);
        else setTela({ tipo: dados.superadmin && dados.empresas.length === 0 ? 'admin' : 'escolher' });
      })
      .catch((e) => setErro(e.message));
  }, [logado, abrirEmpresa]);

  function sair() {
    sessao.sair();
    sessao.escolherEmpresa(null);
    setEu(null);
    setTela({ tipo: 'carregando' });
    setLogado(false);
  }

  if (!logado) return <Login onEntrar={(t) => { sessao.entrar(t); setLogado(true); }} />;
  if (!eu || tela.tipo === 'carregando') return <div className="p-4 max-w-md md:max-w-xl mx-auto">{erro ? <Aviso>{erro}</Aviso> : <Carregando />}</div>;

  if (tela.tipo === 'escolher') {
    return (
      <>
        {erro && <div className="p-4 max-w-sm md:max-w-md mx-auto"><Aviso>{erro}</Aviso></div>}
        <EscolherEmpresa eu={eu} onEscolher={(id) => void abrirEmpresa(eu.empresas.find((e) => e.id === id)!)} onAdmin={eu.superadmin ? () => setTela({ tipo: 'admin' }) : undefined} onSair={sair} />
      </>
    );
  }

  const podeTrocar = eu.empresas.length > 1 || eu.superadmin;
  const cor = tela.tipo === 'empresa' ? tela.empresa.cor : '#111111';
  const titulo = tela.tipo === 'empresa' ? tela.empresa.nome : 'Painel FloripaShort';
  const papel = tela.tipo === 'empresa' ? tela.minha.papel : null;
  const abas: [Aba, string][] = [
    ['inicio', 'Início'],
    ...(papel === 'dono' || papel === 'gestor' ? [['equipe', 'Equipe'] as [Aba, string]] : []),
    ...(papel === 'dono' ? [['empresa', 'Empresa'] as [Aba, string]] : []),
  ];

  return (
    <div className={`min-h-screen md:pb-8 ${tela.tipo === 'empresa' && abas.length > 1 ? 'pb-24' : 'pb-8'}`}>
      <header className="text-white px-4 md:px-6 py-3 sticky top-0 z-20 shadow-sm" style={{ background: cor }}>
        <div className={`${LARGURA} mx-auto flex items-center justify-between gap-2 md:gap-6`}>
          <div className="flex items-center gap-2.5 min-w-0">
            {tela.tipo === 'empresa' && tela.empresa.logoUrl && <img src={tela.empresa.logoUrl} alt="" className="h-8 w-8 rounded-lg bg-white object-contain" />}
            <h1 className="text-base md:text-lg font-semibold truncate">{titulo}</h1>
          </div>
          {tela.tipo === 'empresa' && abas.length > 1 && (
            <nav className="hidden md:flex gap-1 mr-auto" aria-label="Seções">
              {abas.map(([id, nome]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setAba(id)}
                  aria-current={aba === id ? 'page' : undefined}
                  className={`px-3.5 py-1.5 rounded-full text-sm font-medium transition ${aba === id ? 'bg-white text-[#111111]' : 'text-white/80 hover:bg-white/15 hover:text-white'}`}
                >
                  {nome}
                </button>
              ))}
            </nav>
          )}
          <div className="flex gap-1.5 shrink-0">
            {podeTrocar && (
              <button type="button" onClick={() => { sessao.escolherEmpresa(null); setTela({ tipo: 'escolher' }); }} className="text-[11px] md:text-xs bg-white/15 hover:bg-white/25 border border-white/20 px-2.5 md:px-3 py-1 rounded-full">
                Trocar
              </button>
            )}
            <button type="button" onClick={sair} className="text-[11px] md:text-xs bg-white/15 hover:bg-white/25 border border-white/20 px-2.5 md:px-3 py-1 rounded-full">
              Sair
            </button>
          </div>
        </div>
      </header>

      <main className={`${LARGURA} mx-auto p-4 md:p-6`}>
        {tela.tipo === 'admin' && <Admin />}
        {tela.tipo === 'empresa' && aba === 'inicio' && <Inicio eu={eu} empresa={tela.empresa} papel={tela.minha.papel} />}
        {tela.tipo === 'empresa' && aba === 'equipe' && <Equipe meuPapel={tela.minha.papel} meuId={eu.id} />}
        {tela.tipo === 'empresa' && aba === 'empresa' && (
          <ConfigEmpresa empresa={tela.empresa} onSalvo={(empresa) => setTela({ ...tela, empresa })} />
        )}
      </main>

      {tela.tipo === 'empresa' && abas.length > 1 && (
        <nav className="md:hidden fixed bottom-0 inset-x-0 bg-white border-t border-neutral-200 pb-[env(safe-area-inset-bottom)]">
          <div className="max-w-md mx-auto flex">
            {abas.map(([id, nome]) => (
              <button
                key={id}
                type="button"
                onClick={() => setAba(id)}
                className={`flex-1 py-3.5 text-sm font-medium ${aba === id ? 'text-[#111111]' : 'text-neutral-400'}`}
                style={aba === id ? { boxShadow: `inset 0 3px 0 ${cor}` } : undefined}
              >
                {nome}
              </button>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}
