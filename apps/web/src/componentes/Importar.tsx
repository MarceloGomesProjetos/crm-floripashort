import { COLUNAS_IMPORTACAO, lerPlanilha, normalizarCabecalho, type ResultadoImportacao } from '@crm/core';
import { useState } from 'react';
import { api } from '../api';
import { Aviso, botaoClass, botaoSecundarioClass, Janela, textareaClass } from '../ui';

const NOME_CAMPO: Record<string, string> = {
  nome: 'Nome',
  documento: 'CPF/CNPJ',
  telefone: 'Telefone',
  email: 'E-mail',
  cidade: 'Cidade',
  uf: 'UF',
  observacoes: 'Observações',
  contato: 'Contato',
};

/** Importação de clientes: arquivo CSV ou linhas coladas do Excel / Google Planilhas. */
export function Importar({ onFechar, onFeito }: { onFechar: () => void; onFeito: () => void }) {
  const [texto, setTexto] = useState('');
  const [resultado, setResultado] = useState<ResultadoImportacao | null>(null);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  const tabela = texto.trim() ? lerPlanilha(texto) : [];
  const cabecalho = tabela[0] ?? [];
  const mapa = cabecalho.map((c) => COLUNAS_IMPORTACAO[normalizarCabecalho(c)] ?? null);
  const linhas = tabela.slice(1).map((l) => {
    const o: Record<string, string> = {};
    mapa.forEach((campo, i) => {
      if (campo && l[i] && !o[campo]) o[campo] = l[i];
    });
    return o;
  });
  const temNome = mapa.includes('nome');

  async function ler(arquivo: File) {
    setResultado(null);
    const buf = await arquivo.arrayBuffer();
    // Excel no Brasil costuma salvar CSV em Windows-1252; se não for UTF-8 válido, relê assim.
    let t = new TextDecoder('utf-8').decode(buf);
    if (t.includes('�')) t = new TextDecoder('windows-1252').decode(buf);
    setTexto(t);
  }

  async function importar() {
    setErro('');
    setEnviando(true);
    try {
      const total: ResultadoImportacao = { criados: 0, duplicados: [], erros: [] };
      for (let i = 0; i < linhas.length; i += 1000) {
        const r = await api<ResultadoImportacao>('POST', '/api/clientes/importar', { linhas: linhas.slice(i, i + 1000) });
        total.criados += r.criados;
        total.duplicados.push(...r.duplicados.map((d) => ({ ...d, linha: d.linha + i })));
        total.erros.push(...r.erros.map((d) => ({ ...d, linha: d.linha + i })));
      }
      setResultado(total);
      onFeito();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  if (resultado) {
    return (
      <Janela titulo="Importação concluída" onFechar={onFechar}>
        <Aviso tipo="ok">{resultado.criados} cliente(s) importado(s).</Aviso>
        {resultado.duplicados.length > 0 && (
          <details className="text-sm" open={resultado.duplicados.length <= 10}>
            <summary className="font-medium cursor-pointer">{resultado.duplicados.length} pulado(s) por já existirem</summary>
            <ul className="mt-1 text-xs text-neutral-600 space-y-0.5 max-h-48 overflow-y-auto">
              {resultado.duplicados.map((d) => (
                <li key={d.linha}>
                  Linha {d.linha}: {d.nome} ({d.motivo})
                </li>
              ))}
            </ul>
          </details>
        )}
        {resultado.erros.length > 0 && (
          <details className="text-sm" open>
            <summary className="font-medium cursor-pointer text-red-700">{resultado.erros.length} linha(s) com problema</summary>
            <ul className="mt-1 text-xs text-neutral-600 space-y-0.5 max-h-48 overflow-y-auto">
              {resultado.erros.map((d) => (
                <li key={d.linha}>
                  Linha {d.linha}: {d.motivo}
                </li>
              ))}
            </ul>
          </details>
        )}
        <button type="button" className={`${botaoClass} w-full`} onClick={onFechar}>
          Fechar
        </button>
      </Janela>
    );
  }

  return (
    <Janela titulo="Importar clientes" onFechar={onFechar} largura="md:max-w-2xl">
      <p className="text-sm text-neutral-600">
        A primeira linha precisa ter os títulos das colunas. Reconhecemos: <strong>Nome</strong> (obrigatório), CNPJ ou CPF, Telefone, E-mail, Cidade, UF, Contato e Observações.
      </p>
      <p className="text-xs text-neutral-500">
        No Excel ou Google Planilhas, selecione as linhas (com o título), copie e cole abaixo. Ou salve como CSV e escolha o arquivo. Clientes com telefone ou CPF/CNPJ já cadastrado são pulados.
      </p>
      <label className={`${botaoSecundarioClass} h-10 inline-flex items-center cursor-pointer`}>
        Escolher arquivo CSV
        <input type="file" accept=".csv,.txt,text/csv,text/plain" className="hidden" onChange={(e) => e.target.files?.[0] && void ler(e.target.files[0])} />
      </label>
      <textarea className={`${textareaClass} font-mono text-xs`} rows={6} value={texto} onChange={(e) => { setTexto(e.target.value); setResultado(null); }} placeholder={'Nome\tTelefone\tCNPJ\tCidade\nConstrutora Exemplo\t(48) 99999-0000\t11.222.333/0001-81\tFlorianópolis'} />
      {cabecalho.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5 text-xs">
            {cabecalho.map((c, i) => (
              <span key={i} className={`px-2 py-0.5 rounded-full ${mapa[i] ? 'bg-emerald-100 text-emerald-800' : 'bg-neutral-100 text-neutral-400 line-through'}`}>
                {c || '(vazio)'}
                {mapa[i] && ` → ${NOME_CAMPO[mapa[i]!]}`}
              </span>
            ))}
          </div>
          <div className="overflow-x-auto border border-neutral-200 rounded-xl">
            <table className="text-xs w-full">
              <thead className="bg-neutral-50 text-neutral-500">
                <tr>
                  {Object.keys(NOME_CAMPO)
                    .filter((k) => mapa.includes(k as never))
                    .map((k) => (
                      <th key={k} className="text-left font-medium px-2 py-1.5 whitespace-nowrap">
                        {NOME_CAMPO[k]}
                      </th>
                    ))}
                </tr>
              </thead>
              <tbody>
                {linhas.slice(0, 5).map((l, i) => (
                  <tr key={i} className="border-t border-neutral-100">
                    {Object.keys(NOME_CAMPO)
                      .filter((k) => mapa.includes(k as never))
                      .map((k) => (
                        <td key={k} className="px-2 py-1.5 whitespace-nowrap max-w-48 truncate">
                          {l[k]}
                        </td>
                      ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-neutral-500">{linhas.length} linha(s) encontradas{linhas.length > 5 ? ', mostrando as 5 primeiras' : ''}.</p>
        </div>
      )}
      {cabecalho.length > 0 && !temNome && <Aviso>Não achamos a coluna Nome. Confira a primeira linha da planilha.</Aviso>}
      {erro && <Aviso>{erro}</Aviso>}
      <button type="button" className={`${botaoClass} w-full`} disabled={enviando || !temNome || linhas.length === 0} onClick={importar}>
        {enviando ? 'Importando...' : `Importar ${linhas.length || ''} cliente(s)`}
      </button>
    </Janela>
  );
}
