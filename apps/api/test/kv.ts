/** KV em memória para os testes. */
export function kvFalso() {
  const dados = new Map<string, string>();
  return {
    dados,
    async get(chave: string, tipo?: string) {
      const v = dados.get(chave);
      if (v === undefined) return null;
      return tipo === 'json' ? JSON.parse(v) : v;
    },
    async put(chave: string, valor: string) {
      dados.set(chave, valor);
    },
    async delete(chave: string) {
      dados.delete(chave);
    },
  } as unknown as KVNamespace & { dados: Map<string, string> };
}
