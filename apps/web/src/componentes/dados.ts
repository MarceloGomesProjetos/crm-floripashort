// Dados usados em várias telas.
import type { Membro, Papel, Plano, Produto } from '@crm/core';
import { useEffect, useState } from 'react';
import { api } from '../api';

/** Equipe ativa (só dono e gestor podem ler; para vendedor devolve lista vazia). */
export function useEquipe(papel: Papel | null, empresaId: string | null): Membro[] {
  const [membros, setMembros] = useState<Membro[]>([]);
  useEffect(() => {
    setMembros([]);
    if (!papel || !empresaId || papel === 'vendedor') return;
    api<{ membros: Membro[] }>('GET', '/api/empresa/membros')
      .then((r) => setMembros(r.membros.filter((m) => m.ativo)))
      .catch(() => {});
  }, [papel, empresaId]);
  return membros;
}

/** Valor que só muda depois que a pessoa para de digitar. */
export function useAtrasado<T>(valor: T, ms = 250): T {
  const [v, setV] = useState(valor);
  useEffect(() => {
    const t = setTimeout(() => setV(valor), ms);
    return () => clearTimeout(t);
  }, [valor, ms]);
  return v;
}

/** Contexto que as telas do CRM recebem da Raiz. */
export interface Sessao {
  meuId: string;
  papel: Papel;
  cor: string;
  equipe: Membro[];
  abrirCliente: (id: string) => void;
  empresaId: string;
  empresaNome: string;
  /** Plano com orçamentos (Profissional ou Integrado). */
  temOrcamentos: boolean;
  plano: Plano;
  abrirOrcamento: (id: string) => void;
  novoOrcamento: (preset: PresetOrcamento) => void;
}

export interface PresetOrcamento {
  cliente?: { id: string; nome: string };
  oportunidadeId?: string;
}

// --- Guardado no aparelho (funciona sem internet) --------------------------------

export function lerLocal<T>(chave: string): T | null {
  try {
    const v = localStorage.getItem(chave);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}

export function gravarLocal(chave: string, valor: unknown) {
  try {
    if (valor === null) localStorage.removeItem(chave);
    else localStorage.setItem(chave, JSON.stringify(valor));
  } catch {
    // armazenamento cheio ou bloqueado: segue sem guardar
  }
}

/**
 * Catálogo da empresa. Fica guardado no aparelho: sem internet, o orçamento continua sendo montado com a última cópia.
 * Devolve também a data da cópia e se ela veio do aparelho (offline).
 */
export function useCatalogo(empresaId: string, versao = 0) {
  const chave = `crm.catalogo.${empresaId}`;
  const [estado, setEstado] = useState<{ produtos: Produto[]; em: string | null; offline: boolean }>(() => {
    const salvo = lerLocal<{ produtos: Produto[]; em: string }>(chave);
    return { produtos: salvo?.produtos ?? [], em: salvo?.em ?? null, offline: false };
  });
  useEffect(() => {
    api<{ produtos: Produto[] }>('GET', '/api/catalogo')
      .then((r) => {
        const em = new Date().toISOString();
        gravarLocal(chave, { produtos: r.produtos, em });
        setEstado({ produtos: r.produtos, em, offline: false });
      })
      .catch(() => setEstado((e) => ({ ...e, offline: true })));
  }, [chave, versao]);
  return estado;
}

export const veTudo = (papel: Papel) => papel !== 'vendedor';
