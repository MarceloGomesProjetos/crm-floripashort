/** CORS_ORIGINS separadas por vírgula; "*" vale como curinga no início do host. */
export function origensPermitidas(valor: string | undefined): RegExp[] {
  return (valor ?? 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean)
    .map((origem) => {
      const esc = origem.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[a-z0-9-]+');
      return new RegExp(`^${esc}$`, 'i');
    });
}

export function origemPermitida(origem: string | undefined, regras: RegExp[]): boolean {
  return Boolean(origem) && regras.some((r) => r.test(origem!));
}
