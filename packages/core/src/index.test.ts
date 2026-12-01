import { describe, expect, it } from 'vitest';
import { dataValida, documentoValido, formatarDocumento, formatarTelefone, gerarSlug, hojeLocal, lerMoeda, lerPlanilha, normalizarTelefone, podeGerenciar, somarDias, telefoneValido } from './index';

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


describe('Fase B: utilitários', () => {
  it('valida CPF e CNPJ', () => {
    expect(documentoValido('11.222.333/0001-81')).toBe(true);
    expect(documentoValido('11.222.333/0001-80')).toBe(false);
    expect(documentoValido('529.982.247-25')).toBe(true);
    expect(documentoValido('111.111.111-11')).toBe(false);
    expect(formatarDocumento('11222333000181')).toBe('11.222.333/0001-81');
  });

  it('lê planilha colada do Excel, CSV com ; e com aspas', () => {
    expect(lerPlanilha('Nome\tTelefone\nAna\t48 9999-0000\n')).toEqual([['Nome', 'Telefone'], ['Ana', '48 9999-0000']]);
    expect(lerPlanilha('﻿Nome;Cidade\r\n"Silva; Filhos";Floripa\r\n;\r\n')).toEqual([['Nome', 'Cidade'], ['Silva; Filhos', 'Floripa']]);
    expect(lerPlanilha('nome,obs\n"Deck ""top""",ok')).toEqual([['nome', 'obs'], ['Deck "top"', 'ok']]);
  });

  it('entende valores em reais', () => {
    expect(lerMoeda('R$ 1.234,56')).toBe(123456);
    expect(lerMoeda('45.000')).toBe(4500000);
    expect(lerMoeda('1500.5')).toBe(150050);
    expect(lerMoeda('abc')).toBeNull();
  });

  it('datas no fuso de Brasília', () => {
    expect(hojeLocal(new Date('2026-12-02T02:00:00Z'))).toBe('2026-12-01');
    expect(hojeLocal(new Date('2026-12-02T03:00:00Z'))).toBe('2026-12-02');
    expect(somarDias('2026-12-31', 1)).toBe('2027-01-01');
    expect(dataValida('2026-02-30')).toBe(false);
  });
});
