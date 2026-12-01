import { describe, expect, it } from 'vitest';
import { formatarTelefone, gerarSlug, normalizarTelefone, podeGerenciar, telefoneValido } from './index';

describe('core', () => {
  it('telefones', () => {
    expect(normalizarTelefone('(48) 99999-0000')).toBe('5548999990000');
    expect(normalizarTelefone('+55 48 3333-0000')).toBe('554833330000');
    expect(telefoneValido('(48) 99999-0000')).toBe(true);
    expect(telefoneValido('123')).toBe(false);
    expect(formatarTelefone('5548999990000')).toBe('(48) 99999-0000');
  });
  it('slug', () => {
    expect(gerarSlug('Madeiras São João Ltda.')).toBe('madeiras-sao-joao-ltda');
  });
  it('permissões', () => {
    expect(podeGerenciar('dono', 'dono')).toBe(true);
    expect(podeGerenciar('gestor', 'vendedor')).toBe(true);
    expect(podeGerenciar('gestor', 'gestor')).toBe(false);
    expect(podeGerenciar('vendedor', 'vendedor')).toBe(false);
  });
});
