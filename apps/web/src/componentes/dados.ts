// Dados usados em várias telas.
import type { Membro, Papel } from '@crm/core';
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
}

export const veTudo = (papel: Papel) => papel !== 'vendedor';
