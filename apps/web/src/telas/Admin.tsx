import { PLANOS, type EmpresaAdmin, type ItemChecklist, type Plano, type ResultadoImportacaoEquipe } from '@crm/core';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Aviso, botaoClass, botaoSecundarioClass, Campo, Cartao, Carregando, inputBaseClass, inputClass, Selo, textareaClass } from '../ui';

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

/** Painel da equipe FloripaShort: criar empresas, mudar plano, suspender. */
export function Admin() {
  const [empresas, setEmpresas] = useState<EmpresaAdmin[] | null>(null);
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [nova, setNova] = useState({ nome: '', plano: 'essencial' as Plano, donoNome: '', donoTelefone: '' });
  const [salvando, setSalvando] = useState(false);
  const [aberta, setAberta] = useState<string | null>(null);

  const carregar = () =>
    api<EmpresaAdmin[]>('GET', '/api/admin/empresas')
      .then(setEmpresas)
      .catch((e) => setErro(e.message));
  useEffect(() => {
    void carregar();
  }, []);

  async function criar() {
    setErro('');
    setOk('');
    setSalvando(true);
    try {
      await api('POST', '/api/admin/empresas', { nome: nova.nome, plano: nova.plano, dono: { nome: nova.donoNome, telefone: nova.donoTelefone } });
      setOk(`${nova.nome} criada. ${nova.donoNome} já pode entrar com o celular.`);
      setNova({ nome: '', plano: 'essencial', donoNome: '', donoTelefone: '' });
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  async function alterar(id: string, mudanca: { plano?: Plano; status?: 'ativa' | 'suspensa' }) {
    setErro('');
    setOk('');
    try {
      await api('PATCH', `/api/admin/empresas/${id}`, mudanca);
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  if (!empresas) return erro ? <Aviso>{erro}</Aviso> : <Carregando />;
  const receita = empresas.filter((e) => e.status === 'ativa').reduce((s, e) => s + PLANOS[e.plano].mensalidade, 0);

  return (
    <div className="space-y-4 lg:space-y-0 lg:grid lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] lg:gap-6 lg:items-start">
      <div className="space-y-4 lg:sticky lg:top-20">
      <Cartao>
        <div className="grid grid-cols-2 gap-3 text-center">
          <div>
            <p className="text-2xl font-semibold">{empresas.filter((e) => e.status === 'ativa').length}</p>
            <p className="text-xs text-neutral-500">empresas ativas</p>
          </div>
          <div>
            <p className="text-2xl font-semibold">{brl(receita)}</p>
            <p className="text-xs text-neutral-500">mensalidades (tabela)</p>
          </div>
        </div>
      </Cartao>

      <Cartao titulo="Nova empresa">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void criar();
          }}
        >
          <Campo rotulo="Nome da empresa">
            <input className={inputClass} value={nova.nome} onChange={(e) => setNova({ ...nova, nome: e.target.value })} />
          </Campo>
          <Campo rotulo="Plano">
            <select className={inputClass} value={nova.plano} onChange={(e) => setNova({ ...nova, plano: e.target.value as Plano })}>
              {(Object.keys(PLANOS) as Plano[]).map((p) => (
                <option key={p} value={p}>
                  {PLANOS[p].nome} · até {PLANOS[p].usuarios} usuários · {brl(PLANOS[p].mensalidade)}
                </option>
              ))}
            </select>
          </Campo>
          <div className="space-y-3 md:space-y-0 md:grid md:grid-cols-2 md:gap-3 lg:block lg:space-y-3">
          <Campo rotulo="Nome do dono">
            <input className={inputClass} value={nova.donoNome} onChange={(e) => setNova({ ...nova, donoNome: e.target.value })} />
          </Campo>
          <Campo rotulo="Celular do dono (WhatsApp)">
            <input className={inputClass} type="tel" inputMode="tel" value={nova.donoTelefone} onChange={(e) => setNova({ ...nova, donoTelefone: e.target.value })} placeholder="(48) 99999-0000" />
          </Campo>
          </div>
          <button type="submit" className={`${botaoClass} w-full`} disabled={salvando || !nova.nome.trim() || !nova.donoNome.trim() || nova.donoTelefone.replace(/\D/g, '').length < 10}>
            {salvando ? 'Criando...' : 'Criar empresa'}
          </button>
        </form>
      </Cartao>

      {erro && <Aviso>{erro}</Aviso>}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      <ConfiguracaoServidor />
      </div>

      <Cartao titulo="Empresas">
        <ul className="divide-y divide-neutral-100">
          {empresas.map((e) => (
            <li key={e.id} className="py-3 space-y-3">
              <div className="flex flex-wrap items-center gap-2 md:flex-nowrap md:gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium truncate">{e.nome}</p>
                <p className="text-xs text-neutral-500">
                  {e.usuariosAtivos} de {PLANOS[e.plano].usuarios} usuários · desde {new Date(e.criadoEm).toLocaleDateString('pt-BR')}
                  {e.status === 'suspensa' && <span className="text-red-600 font-medium"> · suspensa</span>}
                </p>
              </div>
              <button type="button" className={`${botaoSecundarioClass} md:order-last shrink-0`} onClick={() => alterar(e.id, { status: e.status === 'ativa' ? 'suspensa' : 'ativa' })}>
                {e.status === 'ativa' ? 'Suspender' : 'Reativar'}
              </button>
              <select className={`${inputBaseClass} h-9 text-sm basis-full md:basis-auto md:w-44 md:shrink-0`} value={e.plano} onChange={(ev) => alterar(e.id, { plano: ev.target.value as Plano })}>
                {(Object.keys(PLANOS) as Plano[]).map((p) => (
                  <option key={p} value={p}>
                    Plano {PLANOS[p].nome}
                  </option>
                ))}
              </select>
              <button type="button" className={`${botaoSecundarioClass} shrink-0 md:order-last`} onClick={() => setAberta(aberta === e.id ? null : e.id)} aria-expanded={aberta === e.id}>
                Implantação
              </button>
              </div>
              {aberta === e.id && <Implantacao empresaId={e.id} onEquipe={carregar} />}
            </li>
          ))}
          {empresas.length === 0 && <li className="text-sm text-neutral-500 py-2">Nenhuma empresa ainda.</li>}
        </ul>
      </Cartao>
    </div>
  );
}

function ListaChecklist({ itens }: { itens: ItemChecklist[] }) {
  return (
    <ul className="space-y-1.5">
      {itens.map((i) => (
        <li key={i.chave} className="flex items-start gap-2 text-sm">
          <span className={`mt-0.5 h-5 w-5 rounded-full grid place-items-center text-[11px] font-bold shrink-0 ${i.ok ? 'bg-emerald-100 text-emerald-700' : i.obrigatorio ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'}`} aria-label={i.ok ? 'ok' : i.obrigatorio ? 'falta' : 'recomendado'}>
            {i.ok ? '✓' : i.obrigatorio ? '!' : '•'}
          </span>
          <span className="min-w-0">
            <span className="block leading-snug">{i.titulo}</span>
            <span className="block text-xs text-neutral-500">{i.detalhe}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** O que falta para a empresa usar o Cellos no dia a dia, e a importação da equipe do app antigo. */
function Implantacao({ empresaId, onEquipe }: { empresaId: string; onEquipe: () => void }) {
  const [itens, setItens] = useState<ItemChecklist[] | null>(null);
  const [texto, setTexto] = useState('');
  const [resultado, setResultado] = useState<ResultadoImportacaoEquipe | null>(null);
  const [erro, setErro] = useState('');
  const carregar = () =>
    api<{ itens: ItemChecklist[] }>('GET', `/api/admin/empresas/${empresaId}/implantacao`)
      .then((r) => setItens(r.itens))
      .catch((e) => setErro(e.message));
  useEffect(() => {
    void carregar();
  }, [empresaId]);
  async function importar() {
    setErro('');
    try {
      setResultado(await api<ResultadoImportacaoEquipe>('POST', `/api/admin/empresas/${empresaId}/equipe`, { texto }));
      setTexto('');
      await carregar();
      onEquipe();
    } catch (e) {
      setErro((e as Error).message);
    }
  }
  if (!itens) return erro ? <Aviso>{erro}</Aviso> : <Carregando />;
  const faltam = itens.filter((i) => i.obrigatorio && !i.ok).length;
  return (
    <div className="rounded-xl bg-cellos-fundo border border-neutral-200 p-3 space-y-3 md:grid md:grid-cols-2 md:gap-4 md:space-y-0">
      <div className="space-y-2">
        <p className="text-xs font-semibold text-neutral-600">{faltam ? `Faltam ${faltam} item(ns) obrigatório(s) para o piloto` : 'Pronta para o piloto'}</p>
        <ListaChecklist itens={itens} />
      </div>
      <div className="space-y-2">
        <p className="text-xs font-semibold text-neutral-600">Importar equipe</p>
        <p className="text-xs text-neutral-500">Cole a variável VENDEDORES do app antigo, ou uma pessoa por linha: <span className="font-mono">celular|nome|código Omie</span>. Entram como vendedores.</p>
        <textarea className={`${textareaClass} font-mono text-xs`} rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={'5548999990000|Ana Souza|123456\n5548988887777|Bruno Lima|'} />
        <button type="button" className={botaoSecundarioClass} disabled={!texto.trim()} onClick={importar}>
          Importar
        </button>
        {resultado && (
          <Aviso tipo={resultado.erros.length ? 'erro' : 'ok'}>
            {resultado.criados} cadastrada(s), {resultado.atualizados} atualizada(s).
            {resultado.erros.map((e) => ` Linha ${e.linha}: ${e.motivo}`).join('')}
          </Aviso>
        )}
        {erro && <Aviso>{erro}</Aviso>}
      </div>
    </div>
  );
}

/** Variáveis do crm-api e modelos do WhatsApp: o que falta configurar (nunca mostra os valores). */
function ConfiguracaoServidor() {
  const [dados, setDados] = useState<{ itens: ItemChecklist[]; modelos: { nome: string; categoria: string; uso: string }[]; filaOmie: { pendentes: number; erros: number } } | null>(null);
  useEffect(() => {
    api<typeof dados>('GET', '/api/admin/configuracao').then(setDados).catch(() => {});
  }, []);
  if (!dados) return null;
  const faltam = dados.itens.filter((i) => !i.ok).length;
  return (
    <Cartao titulo="Configuração do servidor" acao={faltam ? <Selo cor="alerta">{faltam} pendente(s)</Selo> : <Selo cor="ok">tudo ok</Selo>}>
      <ListaChecklist itens={dados.itens} />
      <details className="text-xs text-neutral-600">
        <summary className="cursor-pointer font-medium">Modelos do WhatsApp para aprovar na Meta ({dados.modelos.length})</summary>
        <ul className="mt-2 space-y-1">
          {dados.modelos.map((m) => (
            <li key={m.nome}>
              <span className="font-mono">{m.nome}</span> · {m.categoria} · {m.uso}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-neutral-500">O Cellos não consegue ver se a Meta já aprovou: confira no WhatsApp Manager → Modelos de mensagem.</p>
      </details>
      {(dados.filaOmie.pendentes > 0 || dados.filaOmie.erros > 0) && (
        <p className="text-xs text-neutral-600">
          Fila do Omie (todas as empresas): {dados.filaOmie.pendentes} na fila, {dados.filaOmie.erros} com erro.
        </p>
      )}
    </Cartao>
  );
}
