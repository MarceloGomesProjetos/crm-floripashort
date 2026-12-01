// Peças visuais repetidas nas telas.
import type { ReactNode } from 'react';

export const inputBaseClass =
  'h-11 px-3 border border-neutral-300 rounded-xl text-base bg-white placeholder:text-neutral-400 focus:outline-none focus:border-[#111111]';
export const inputClass = `w-full ${inputBaseClass}`;
export const botaoClass =
  'h-11 px-4 bg-[#262626] hover:bg-[#111111] active:bg-[#111111] disabled:opacity-40 text-white font-semibold rounded-xl text-sm transition';
export const botaoSecundarioClass =
  'h-9 px-3 bg-white border border-neutral-300 text-[#111111] font-medium rounded-lg text-sm hover:bg-neutral-50 active:bg-neutral-100 disabled:opacity-40';

export function Cartao({ titulo, children, acao }: { titulo?: string; children: ReactNode; acao?: ReactNode }) {
  return (
    <section className="bg-white rounded-2xl border border-neutral-200/80 p-4 space-y-3">
      {(titulo || acao) && (
        <div className="flex items-center justify-between gap-2">
          {titulo && <h2 className="text-sm font-semibold">{titulo}</h2>}
          {acao}
        </div>
      )}
      {children}
    </section>
  );
}

export function Campo({ rotulo, children, dica }: { rotulo: string; children: ReactNode; dica?: string }) {
  return (
    <label className="block text-xs font-medium text-neutral-500 space-y-1">
      <span>{rotulo}</span>
      {children}
      {dica && <span className="block font-normal text-neutral-400">{dica}</span>}
    </label>
  );
}

export function Aviso({ tipo = 'erro', children }: { tipo?: 'erro' | 'ok'; children: ReactNode }) {
  const cor = tipo === 'erro' ? 'bg-red-50 border-red-200 text-red-700' : 'bg-emerald-50 border-emerald-200 text-emerald-800';
  return <p className={`text-sm p-2.5 rounded-xl border ${cor}`}>{children}</p>;
}

export function Carregando() {
  return <p className="text-sm text-neutral-500 text-center py-8">Carregando...</p>;
}
