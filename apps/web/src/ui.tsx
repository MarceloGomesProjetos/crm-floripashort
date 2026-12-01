// Peças visuais repetidas nas telas.
import type { ReactNode } from 'react';

export const inputBaseClass =
  'h-11 px-3 border border-neutral-300 rounded-xl text-base bg-white placeholder:text-neutral-400 focus:outline-none focus:border-cellos-azul focus:ring-2 focus:ring-cellos-azul/15';
export const inputClass = `w-full ${inputBaseClass}`;
/** Seleção compacta das barras de filtro. */
export const selectPequenoClass = inputBaseClass.replace('h-11', 'h-9') + ' text-sm';
export const botaoClass =
  'h-11 px-4 bg-cellos-botao hover:bg-cellos-botao-escuro active:bg-cellos-botao-escuro disabled:opacity-40 text-white font-semibold rounded-xl text-sm transition';
export const botaoSecundarioClass =
  'h-9 px-3 bg-white border border-neutral-300 text-cellos-azul font-medium rounded-lg text-sm hover:bg-neutral-50 active:bg-neutral-100 disabled:opacity-40';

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

export const textareaClass =
  'w-full px-3 py-2.5 border border-neutral-300 rounded-xl text-base bg-white placeholder:text-neutral-400 focus:outline-none focus:border-cellos-azul focus:ring-2 focus:ring-cellos-azul/15';

/**
 * Janela por cima da tela. No celular sobe de baixo (ocupa a largura); no tablet e PC fica centralizada.
 */
export function Janela({ titulo, children, onFechar, largura = 'md:max-w-lg' }: { titulo: string; children: ReactNode; onFechar: () => void; largura?: string }) {
  return (
    <div className="fixed inset-0 z-40 flex items-end md:items-center justify-center bg-black/40 md:p-6" onClick={onFechar} role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        className={`bg-white w-full ${largura} max-h-[92vh] overflow-y-auto rounded-t-2xl md:rounded-2xl shadow-xl pb-[env(safe-area-inset-bottom)]`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-white/95 backdrop-blur px-4 pt-4 pb-3 flex items-center justify-between gap-2 border-b border-neutral-100 z-10">
          <h2 className="text-base font-semibold truncate">{titulo}</h2>
          <button type="button" onClick={onFechar} className="h-8 w-8 rounded-full hover:bg-neutral-100 text-neutral-500 text-lg leading-none shrink-0" aria-label="Fechar">
            ×
          </button>
        </div>
        <div className="p-4 space-y-3">{children}</div>
      </div>
    </div>
  );
}

export function Selo({ children, cor = 'neutro' }: { children: ReactNode; cor?: 'neutro' | 'alerta' | 'ok' | 'perigo' }) {
  const cls = {
    neutro: 'bg-neutral-100 text-neutral-600',
    alerta: 'bg-amber-100 text-amber-800',
    ok: 'bg-emerald-100 text-emerald-800',
    perigo: 'bg-red-100 text-red-700',
  }[cor];
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${cls}`}>{children}</span>;
}

export function Vazio({ children }: { children: ReactNode }) {
  return <p className="text-sm text-neutral-400 text-center py-6">{children}</p>;
}

/** "2026-12-01" → "01/12"; com ano se for de outro ano. */
export function dataCurta(data: string): string {
  const [a, m, d] = data.split('-');
  return a === String(new Date().getFullYear()) ? `${d}/${m}` : `${d}/${m}/${a.slice(2)}`;
}

/** Instante ISO → "01/12 14:30" no horário do aparelho. */
export function quando(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}
