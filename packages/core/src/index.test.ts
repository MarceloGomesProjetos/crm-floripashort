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

import { calcularTotais, formatarPercentual, lerPercentual, lerQuantidade, limiteDoPapel, textoPropostaWhatsapp } from './index';

describe('orçamentos', () => {
  it('totais e desconto efetivo sobre a tabela', () => {
    const t = calcularTotais(
      [
        { quantidade: 2.5, precoUnitarioCentavos: 10000, precoTabelaCentavos: 10000 },
        { quantidade: 1, precoUnitarioCentavos: 9000, precoTabelaCentavos: 10000 },
      ],
      500,
    );
    expect(t.subtotalCentavos).toBe(34000);
    expect(t.descontoCentavos).toBe(1700);
    expect(t.totalCentavos).toBe(32300);
    expect(t.tabelaCentavos).toBe(35000);
    expect(t.descontoEfetivoBp).toBe(771); // 7,71%: preço baixado + 5% geral
    expect(calcularTotais([], 1000).totalCentavos).toBe(0);
  });
  it('percentual, quantidade e limites', () => {
    expect(lerPercentual('7,5')).toBe(750);
    expect(lerPercentual('10%')).toBe(1000);
    expect(lerPercentual('120')).toBeNull();
    expect(formatarPercentual(750)).toBe('7,5%');
    expect(lerQuantidade('2,5')).toBe(2.5);
    expect(lerQuantidade('1.234,5')).toBe(1234.5);
    expect(lerQuantidade('0')).toBeNull();
    expect(limiteDoPapel('dono', { vendedor: 500, gestor: 1000 })).toBe(10000);
    expect(limiteDoPapel('vendedor', { vendedor: 500, gestor: 1000 })).toBe(500);
  });
  it('texto da proposta no WhatsApp', () => {
    const t = textoPropostaWhatsapp({ contato: 'Carlos Pereira', empresa: 'Madeiras Alfa', numero: 12, total: 123456, link: 'https://x/p/abc' });
    expect(t).toContain('Olá, Carlos!');
    expect(t).toContain('nº 12');
    expect(t).toContain('https://x/p/abc');
  });
});
