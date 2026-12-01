import { NOME_PAPEL, type Eu } from '@crm/core';

export function EscolherEmpresa({ eu, onEscolher, onAdmin, onSair }: { eu: Eu; onEscolher: (id: string) => void; onAdmin?: () => void; onSair: () => void }) {
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-sm md:max-w-md bg-white p-5 md:p-8 rounded-2xl md:shadow-sm border border-neutral-200/80 space-y-4">
        <div className="flex items-center gap-3">
          <img src="/marca/cellos-simbolo.png" alt="Cellos" className="w-10 h-10 object-contain" />
          <div>
            <h1 className="text-base font-semibold text-cellos-azul">Olá, {eu.nome.split(' ')[0]}</h1>
            <p className="text-xs text-neutral-500">Escolha a empresa</p>
          </div>
        </div>
        <ul className="space-y-2">
          {eu.empresas.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                onClick={() => onEscolher(e.id)}
                className="w-full flex items-center gap-3 p-3 rounded-xl border border-neutral-200 hover:bg-neutral-50 active:bg-neutral-50 text-left"
              >
                <span className="w-3 h-10 rounded-full shrink-0" style={{ background: e.cor }} />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-sm truncate">{e.nome}</span>
                  <span className="block text-xs text-neutral-500">
                    {NOME_PAPEL[e.papel]}
                    {e.status === 'suspensa' && ' · acesso suspenso'}
                  </span>
                </span>
              </button>
            </li>
          ))}
          {eu.empresas.length === 0 && <li className="text-sm text-neutral-500">Você ainda não participa de nenhuma empresa.</li>}
        </ul>
        {onAdmin && (
          <button type="button" onClick={onAdmin} className="w-full h-11 rounded-xl bg-cellos-azul hover:bg-cellos-azul-escuro text-white text-sm font-semibold">
            Painel FloripaShort
          </button>
        )}
        <button type="button" onClick={onSair} className="w-full text-xs text-neutral-500 hover:text-neutral-800 py-1">
          Sair
        </button>
      </div>
    </div>
  );
}
