import { formatarPercentual, lerPercentual, NOME_ENTIDADE_ENVIO, PLANOS, type EnvioIntegracao, type IntegracaoOmie, type Empresa, type LimitesDesconto, type RegistroAuditoria, type TextosProposta, type WhatsappEmpresa } from '@crm/core';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Aviso, botaoClass, botaoSecundarioClass, Campo, Cartao, inputClass, quando, Selo } from '../ui';

const CAMPOS_TEXTO: [keyof TextosProposta, string][] = [
  ['validade', 'Validade'],
  ['prazoEntrega', 'Prazo de entrega'],
  ['condicoesPagamento', 'Condições de pagamento'],
  ['garantia', 'Garantia'],
];

const NOME_ACAO: Record<string, string> = {
  'empresa.criada': 'Empresa criada',
  'empresa.atualizada': 'Dados da empresa alterados',
  'membro.adicionado': 'Pessoa cadastrada',
  'membro.alterado': 'Pessoa alterada',
  'empresa.logo': 'Logo trocado',
  'empresa.descontos': 'Limites de desconto alterados',
  'empresa.whatsapp': 'WhatsApp da empresa alterado',
  'catalogo.importado': 'Catálogo importado',
  'desconto.aprovado': 'Desconto aprovado',
  'desconto.recusado': 'Desconto recusado',
  'orcamento.aceito': 'Orçamento aceito',
  'orcamento.recusado': 'Orçamento recusado',
  'empresa.omie': 'Integração Omie alterada',
};

/** Reduz a imagem para no máximo 400 px (PNG) antes de enviar. */
async function prepararLogo(arquivo: File): Promise<string> {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, falha) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => falha(new Error('Não consegui abrir esta imagem. Use PNG ou JPG.'));
      i.src = url;
    });
    const escala = Math.min(1, 400 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * escala);
    canvas.height = Math.round(img.height * escala);
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ConfigEmpresa({ empresa, onSalvo }: { empresa: Empresa; onSalvo: (e: Empresa) => void }) {
  const [form, setForm] = useState(empresa);
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [auditoria, setAuditoria] = useState<RegistroAuditoria[]>([]);
  const [enviandoLogo, setEnviandoLogo] = useState(false);
  const temOrcamentos = empresa.plano !== 'essencial';

  async function enviarLogo(arquivo: File) {
    setErro('');
    setOk('');
    setEnviandoLogo(true);
    try {
      const e = await api<Empresa>('PUT', '/api/empresa/logo', { imagem: await prepararLogo(arquivo) });
      setForm((f) => ({ ...f, logoUrl: e.logoUrl }));
      onSalvo(e);
      setOk('Logo atualizado.');
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviandoLogo(false);
    }
  }
  async function tirarLogo() {
    setErro('');
    try {
      const e = await api<Empresa>('DELETE', '/api/empresa/logo');
      setForm((f) => ({ ...f, logoUrl: null }));
      onSalvo(e);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  useEffect(() => {
    api<RegistroAuditoria[]>('GET', '/api/empresa/auditoria').then(setAuditoria).catch(() => {});
  }, [empresa]);

  async function salvar() {
    setErro('');
    setOk('');
    setSalvando(true);
    try {
      const e = await api<Empresa>('PUT', '/api/empresa', {
        nome: form.nome,
        cor: form.cor,
        textosProposta: form.textosProposta,
      });
      onSalvo(e);
      setOk('Salvo.');
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form
      className="space-y-4 lg:space-y-0 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6 lg:items-start"
      onSubmit={(e) => {
        e.preventDefault();
        void salvar();
      }}
    >
      <div className="space-y-4">
      <Cartao titulo="Empresa" acao={<span className="text-xs text-neutral-500">Plano {PLANOS[empresa.plano].nome}</span>}>
        <Campo rotulo="Nome">
          <input className={inputClass} value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
        </Campo>
        <div className="flex gap-3">
          <div className="shrink-0">
          <Campo rotulo="Cor">
            <input type="color" className="block h-11 w-16 rounded-xl border border-neutral-300 bg-white p-1" value={form.cor} onChange={(e) => setForm({ ...form, cor: e.target.value })} />
          </Campo>
          </div>
          <div className="flex-1">
            <Campo rotulo="Logo" dica="PNG ou JPG. Aparece no topo do app e no PDF da proposta.">
              <div className="flex items-center gap-2">
                {form.logoUrl && <img src={form.logoUrl} alt="" className="h-11 w-11 rounded-xl border border-neutral-200 bg-white object-contain p-1 shrink-0" />}
                <label className={`${botaoSecundarioClass} h-11 inline-flex items-center cursor-pointer`}>
                  {enviandoLogo ? 'Enviando...' : form.logoUrl ? 'Trocar logo' : 'Enviar logo'}
                  <input type="file" accept="image/png,image/jpeg" className="hidden" disabled={enviandoLogo} onChange={(e) => e.target.files?.[0] && void enviarLogo(e.target.files[0])} />
                </label>
                {form.logoUrl && (
                  <button type="button" className="text-xs text-neutral-500 underline" onClick={tirarLogo}>
                    tirar
                  </button>
                )}
              </div>
            </Campo>
          </div>
        </div>
      </Cartao>

      <Cartao titulo="Textos fixos da proposta">
        <div className="space-y-3 md:space-y-0 md:grid md:grid-cols-2 md:gap-3">
        {CAMPOS_TEXTO.map(([campo, rotulo]) => (
          <Campo key={campo} rotulo={rotulo}>
            <textarea
              className={`${inputClass} h-auto py-2 min-h-16`}
              value={form.textosProposta[campo]}
              onChange={(e) => setForm({ ...form, textosProposta: { ...form.textosProposta, [campo]: e.target.value } })}
            />
          </Campo>
        ))}
        </div>
      </Cartao>

      {erro && <Aviso>{erro}</Aviso>}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      <button type="submit" className={`${botaoClass} w-full md:w-auto md:px-8`} disabled={salvando}>
        {salvando ? 'Salvando...' : 'Salvar alterações'}
      </button>
      {temOrcamentos && <LimitesDescontoCartao />}
      {temOrcamentos && <WhatsappCartao />}
      {empresa.plano === 'integrado' && <OmieCartao />}
      </div>

      {auditoria.length > 0 && (
        <div className="lg:sticky lg:top-20">
        <Cartao titulo="Histórico de alterações">
          <ul className="space-y-2">
            {auditoria.slice(0, 20).map((a) => (
              <li key={a.id} className="text-xs">
                <span className="font-medium">{NOME_ACAO[a.acao] ?? a.acao}</span>
                {typeof a.detalhes.nome === 'string' && a.acao.startsWith('membro') && <span>: {a.detalhes.nome}</span>}
                <span className="block text-neutral-500">
                  {a.usuarioNome ?? 'Sistema'} · {new Date(a.criadoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
                </span>
              </li>
            ))}
          </ul>
        </Cartao>
        </div>
      )}
    </form>
  );
}

/** Desconto máximo sem aprovação, por perfil. Acima disso, o dono recebe o pedido no WhatsApp. */
function LimitesDescontoCartao() {
  const [form, setForm] = useState<{ vendedor: string; gestor: string } | null>(null);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  useEffect(() => {
    api<LimitesDesconto>('GET', '/api/empresa/descontos')
      .then((l) => setForm({ vendedor: String(l.vendedor / 100).replace('.', ','), gestor: String(l.gestor / 100).replace('.', ',') }))
      .catch(() => {});
  }, []);
  if (!form) return null;
  const v = lerPercentual(form.vendedor);
  const g = lerPercentual(form.gestor);
  async function salvar() {
    setMsg(null);
    try {
      const l = await api<LimitesDesconto>('PUT', '/api/empresa/descontos', { vendedor: v, gestor: g });
      setMsg({ tipo: 'ok', texto: `Salvo: vendedor até ${formatarPercentual(l.vendedor)}, gestor até ${formatarPercentual(l.gestor)}.` });
    } catch (e) {
      setMsg({ tipo: 'erro', texto: (e as Error).message });
    }
  }
  return (
    <Cartao titulo="Desconto sem aprovação">
      <p className="text-xs text-neutral-500">Conta o desconto real sobre o preço de tabela (preço baixado no item + desconto geral). Acima do limite, o orçamento vai para você aprovar pelo WhatsApp ou pelo app.</p>
      <div className="grid grid-cols-2 gap-3 md:max-w-sm">
        <Campo rotulo="Vendedor até (%)">
          <input className={`${inputClass} ${v === null ? 'border-red-400' : ''}`} inputMode="decimal" value={form.vendedor} onChange={(e) => setForm({ ...form, vendedor: e.target.value })} />
        </Campo>
        <Campo rotulo="Gestor até (%)">
          <input className={`${inputClass} ${g === null ? 'border-red-400' : ''}`} inputMode="decimal" value={form.gestor} onChange={(e) => setForm({ ...form, gestor: e.target.value })} />
        </Campo>
      </div>
      {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
      <button type="button" className={botaoSecundarioClass} disabled={v === null || g === null} onClick={salvar}>
        Salvar limites
      </button>
    </Cartao>
  );
}

/** WhatsApp próprio da empresa (Meta Cloud API): envio das propostas e mensagens dos clientes na linha do tempo. */
function WhatsappCartao() {
  const [atual, setAtual] = useState<WhatsappEmpresa | null>(null);
  const [form, setForm] = useState({ phoneNumberId: '', token: '', template: 'proposta_cellos' });
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  useEffect(() => {
    api<WhatsappEmpresa>('GET', '/api/empresa/whatsapp')
      .then((w) => {
        setAtual(w);
        setForm({ phoneNumberId: w.phoneNumberId, token: '', template: w.template });
      })
      .catch(() => {});
  }, []);
  if (!atual) return null;
  async function salvar() {
    setMsg(null);
    try {
      const w = await api<WhatsappEmpresa>('PUT', '/api/empresa/whatsapp', form);
      setAtual(w);
      setForm({ ...form, token: '' });
      setMsg({ tipo: 'ok', texto: 'WhatsApp da empresa ligado. As propostas passam a sair por ele.' });
    } catch (e) {
      setMsg({ tipo: 'erro', texto: (e as Error).message });
    }
  }
  async function desligar() {
    setMsg(null);
    const w = await api<WhatsappEmpresa>('DELETE', '/api/empresa/whatsapp');
    setAtual(w);
    setMsg({ tipo: 'ok', texto: 'Desligado. As propostas voltam a abrir no WhatsApp de quem envia.' });
  }
  return (
    <Cartao titulo="WhatsApp da empresa" acao={<span className={`text-xs font-medium ${atual.configurado ? 'text-emerald-700' : 'text-neutral-400'}`}>{atual.configurado ? 'Ligado' : 'Desligado'}</span>}>
      <p className="text-xs text-neutral-500">
        Opcional. Sem ele, a proposta abre no WhatsApp do celular de quem envia, com a mensagem pronta. Com ele, sai direto pelo número da empresa e as respostas dos clientes aparecem na linha do tempo. Os dados vêm da conta da empresa na Meta (WhatsApp Manager).
      </p>
      <div className="space-y-3 md:space-y-0 md:grid md:grid-cols-2 md:gap-3">
        <Campo rotulo="Identificação do número (Phone number ID)">
          <input className={inputClass} inputMode="numeric" value={form.phoneNumberId} onChange={(e) => setForm({ ...form, phoneNumberId: e.target.value })} />
        </Campo>
        <Campo rotulo="Modelo da proposta" dica="Nome do modelo aprovado na Meta.">
          <input className={inputClass} value={form.template} onChange={(e) => setForm({ ...form, template: e.target.value })} />
        </Campo>
        <div className="md:col-span-2">
          <Campo rotulo="Token de acesso" dica={atual.configurado ? 'Guardado cifrado. Deixe em branco para manter o atual.' : 'Token permanente do usuário do sistema na Meta. Fica guardado cifrado.'}>
            <input className={inputClass} type="password" autoComplete="off" value={form.token} onChange={(e) => setForm({ ...form, token: e.target.value })} placeholder={atual.configurado ? '••••••••' : ''} />
          </Campo>
        </div>
      </div>
      {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
      <div className="flex gap-2">
        <button type="button" className={botaoSecundarioClass} onClick={salvar} disabled={!form.phoneNumberId.trim()}>
          {atual.configurado ? 'Salvar' : 'Ligar WhatsApp'}
        </button>
        {atual.configurado && (
          <button type="button" className="text-xs text-neutral-500 underline" onClick={desligar}>
            Desligar
          </button>
        )}
      </div>
    </Cartao>
  );
}

/** Integração Omie (plano Integrado): chaves, conta do pedido e acompanhamento dos envios. */
function OmieCartao() {
  const [atual, setAtual] = useState<IntegracaoOmie | null>(null);
  const [form, setForm] = useState({ appKey: '', appSecret: '', contaCorrente: '', categoria: '1.01.01', enviarPedido: true, etapaPedido: '10' });
  const [contas, setContas] = useState<{ codigo: number; descricao: string }[]>([]);
  const [categorias, setCategorias] = useState<{ codigo: string; descricao: string }[]>([]);
  const [envios, setEnvios] = useState<EnvioIntegracao[]>([]);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregarEnvios = () => api<{ envios: EnvioIntegracao[] }>('GET', '/api/integracoes/omie/envios').then((r) => setEnvios(r.envios)).catch(() => {});
  useEffect(() => {
    api<IntegracaoOmie>('GET', '/api/integracoes/omie')
      .then((o) => {
        setAtual(o);
        setForm((f) => ({ ...f, contaCorrente: o.config.contaCorrente ? String(o.config.contaCorrente) : '', categoria: o.config.categoria, enviarPedido: o.config.enviarPedido, etapaPedido: o.config.etapaPedido }));
      })
      .catch(() => {});
    void carregarEnvios();
  }, []);
  if (!atual) return null;

  async function rodar(fn: () => Promise<void>) {
    setMsg(null);
    setOcupado(true);
    try {
      await fn();
    } catch (e) {
      setMsg({ tipo: 'erro', texto: (e as Error).message });
    } finally {
      setOcupado(false);
    }
  }
  const testar = () =>
    rodar(async () => {
      const r = await api<{ contas: { codigo: number; descricao: string }[]; categorias: { codigo: string; descricao: string }[] }>('POST', '/api/integracoes/omie/testar', { appKey: form.appKey, appSecret: form.appSecret });
      setContas(r.contas);
      setCategorias(r.categorias);
      if (!form.contaCorrente && r.contas[0]) setForm((f) => ({ ...f, contaCorrente: String(r.contas[0].codigo) }));
      setMsg({ tipo: 'ok', texto: `Conexão ok: ${r.contas.length} conta(s) corrente(s) encontrada(s). Escolha a do pedido e salve.` });
    });
  const salvar = () =>
    rodar(async () => {
      const o = await api<IntegracaoOmie>('PUT', '/api/integracoes/omie', {
        appKey: form.appKey,
        appSecret: form.appSecret,
        config: { contaCorrente: form.contaCorrente || null, categoria: form.categoria, enviarPedido: form.enviarPedido, etapaPedido: form.etapaPedido },
      });
      setAtual(o);
      setForm((f) => ({ ...f, appKey: '', appSecret: '' }));
      setMsg({ tipo: 'ok', texto: 'Omie ligado. Toda oportunidade ganha vai para o Omie: cliente, oportunidade e pedido de venda.' });
    });
  const desligar = () =>
    rodar(async () => {
      setAtual(await api<IntegracaoOmie>('DELETE', '/api/integracoes/omie'));
      setMsg({ tipo: 'ok', texto: 'Integração desligada. As chaves foram apagadas.' });
    });
  const tentar = (id: string) =>
    rodar(async () => {
      const r = await api<{ envios: EnvioIntegracao[] }>('POST', `/api/integracoes/omie/envios/${id}/tentar`);
      setEnvios(r.envios);
    });

  return (
    <Cartao titulo="Omie" acao={<span className={`text-xs font-medium ${atual.ativo ? 'text-emerald-700' : 'text-neutral-400'}`}>{atual.ativo ? 'Ligado' : 'Desligado'}</span>}>
      <p className="text-xs text-neutral-500">
        Quando uma oportunidade é ganha (no funil ou pelo orçamento aceito), o Cellos cria ou atualiza o cliente, inclui a oportunidade e o pedido de venda com os itens do orçamento no Omie. Os produtos são achados pelo código: use no catálogo o mesmo código do Omie. As chaves ficam em Omie → Configurações → Aplicativos (o addon "APIs Omie" precisa estar ativo).
      </p>
      <div className="space-y-3 md:space-y-0 md:grid md:grid-cols-2 md:gap-3">
        <Campo rotulo="App Key" dica={atual.configurada ? `Atual: ${atual.chave}. Deixe em branco para manter.` : undefined}>
          <input className={inputClass} inputMode="numeric" autoComplete="off" value={form.appKey} onChange={(e) => setForm({ ...form, appKey: e.target.value })} />
        </Campo>
        <Campo rotulo="App Secret" dica={atual.configurada ? 'Guardado cifrado. Deixe em branco para manter.' : 'Fica guardado cifrado.'}>
          <input className={inputClass} type="password" autoComplete="off" value={form.appSecret} onChange={(e) => setForm({ ...form, appSecret: e.target.value })} placeholder={atual.configurada ? '••••••••' : ''} />
        </Campo>
        <Campo rotulo="Conta corrente do pedido" dica={contas.length ? undefined : 'Toque em Testar conexão para escolher da lista.'}>
          {contas.length ? (
            <select className={inputClass} value={form.contaCorrente} onChange={(e) => setForm({ ...form, contaCorrente: e.target.value })}>
              {contas.map((c) => (
                <option key={c.codigo} value={c.codigo}>
                  {c.descricao}
                </option>
              ))}
            </select>
          ) : (
            <input className={inputClass} inputMode="numeric" value={form.contaCorrente} onChange={(e) => setForm({ ...form, contaCorrente: e.target.value })} placeholder="código da conta" />
          )}
        </Campo>
        <Campo rotulo="Categoria da venda">
          {categorias.length ? (
            <select className={inputClass} value={form.categoria} onChange={(e) => setForm({ ...form, categoria: e.target.value })}>
              {categorias.map((c) => (
                <option key={c.codigo} value={c.codigo}>
                  {c.codigo} · {c.descricao}
                </option>
              ))}
            </select>
          ) : (
            <input className={inputClass} value={form.categoria} onChange={(e) => setForm({ ...form, categoria: e.target.value })} placeholder="1.01.01" />
          )}
        </Campo>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="accent-cellos-azul h-4 w-4" checked={form.enviarPedido} onChange={(e) => setForm({ ...form, enviarPedido: e.target.checked })} />
        Criar o pedido de venda ao ganhar (etapa
        <input className="w-12 h-8 px-2 border border-neutral-300 rounded-lg text-sm" value={form.etapaPedido} onChange={(e) => setForm({ ...form, etapaPedido: e.target.value })} aria-label="Etapa do pedido" />)
      </label>
      {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
      <div className="flex flex-wrap gap-2 items-center">
        <button type="button" className={botaoSecundarioClass} disabled={ocupado || (!atual.configurada && (!form.appKey || !form.appSecret))} onClick={testar}>
          Testar conexão
        </button>
        <button type="button" className={botaoSecundarioClass} disabled={ocupado || (!atual.configurada && (!form.appKey || !form.appSecret))} onClick={salvar}>
          {atual.configurada ? 'Salvar' : 'Ligar Omie'}
        </button>
        {atual.configurada && (
          <button type="button" className="text-xs text-neutral-500 underline" onClick={desligar}>
            Desligar e apagar chaves
          </button>
        )}
      </div>

      {envios.length > 0 && (
        <div className="pt-2 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-neutral-600">Últimos envios</h3>
            <button type="button" className="text-xs text-cellos-azul underline" onClick={() => void carregarEnvios()}>
              atualizar
            </button>
          </div>
          <ul className="divide-y divide-neutral-100 border border-neutral-200 rounded-xl">
            {envios.slice(0, 15).map((v) => (
              <li key={v.id} className="px-3 py-2 text-sm flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate">
                    <span className="text-neutral-500">{NOME_ENTIDADE_ENVIO[v.entidade]}:</span> {v.descricao}
                  </p>
                  {v.erro && v.status !== 'ok' && <p className="text-xs text-red-700">{v.erro}</p>}
                  <p className="text-[11px] text-neutral-400">
                    {quando(v.atualizadoEm)}
                    {v.codigoExterno && v.status === 'ok' && ` · nº ${v.codigoExterno} no Omie`}
                    {v.status !== 'ok' && v.tentativas > 0 && ` · ${v.tentativas} tentativa(s)`}
                  </p>
                </div>
                {v.status === 'ok' && <Selo cor="ok">enviado</Selo>}
                {v.status === 'pendente' && <Selo cor="alerta">na fila</Selo>}
                {v.status === 'erro' && (
                  <button type="button" className="text-xs text-cellos-azul underline shrink-0" disabled={ocupado} onClick={() => tentar(v.id)}>
                    tentar de novo
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Cartao>
  );
}
