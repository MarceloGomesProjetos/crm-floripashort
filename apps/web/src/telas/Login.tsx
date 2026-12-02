import { useState } from 'react';
import { api } from '../api';
import { Aviso, inputClass } from '../ui';

const botao = 'w-full h-12 bg-cellos-botao hover:bg-cellos-botao-escuro active:bg-cellos-botao-escuro disabled:opacity-40 text-white font-semibold rounded-xl text-base transition';

/** Login: celular → código de 6 dígitos pelo WhatsApp. */
export function Login({ onEntrar }: { onEntrar: (token: string) => void }) {
  const [telefone, setTelefone] = useState('');
  const [codigo, setCodigo] = useState('');
  const [etapa, setEtapa] = useState<'telefone' | 'codigo'>('telefone');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');

  async function enviar() {
    setErro('');
    setCarregando(true);
    try {
      if (etapa === 'telefone') {
        await api('POST', '/api/auth/codigo', { telefone });
        setEtapa('codigo');
      } else {
        const r = await api<{ token: string }>('POST', '/api/auth/verificar', { telefone, codigo });
        onEntrar(r.token);
      }
    } catch (e) {
      const msg = (e as Error).message;
      if (etapa === 'codigo' && /expirado|muitas tentativas|peça um novo/i.test(msg)) {
        setEtapa('telefone');
        setCodigo('');
      }
      setErro(msg);
    } finally {
      setCarregando(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <form
        className="w-full max-w-sm md:max-w-md bg-white p-5 md:p-8 rounded-2xl md:shadow-sm border border-neutral-200/80 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void enviar();
        }}
      >
        <div className="text-center space-y-1 pb-1">
          <h1>
            <img src="/marca/cellos-logo.png" alt="Cellos por FloripaShort" className="mx-auto w-64 md:w-80 h-auto mb-3" />
          </h1>
          <p className="text-sm text-neutral-500">Entre com seu celular</p>
        </div>

        {etapa === 'telefone' ? (
          <>
            <label className="block text-xs font-medium text-neutral-500">
              Seu celular (WhatsApp)
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={telefone}
                onChange={(e) => setTelefone(e.target.value)}
                placeholder="(48) 99999-0000"
                className={`${inputClass} h-12 mt-1`}
              />
            </label>
            <button type="submit" disabled={carregando || telefone.replace(/\D/g, '').length < 10} className={botao}>
              {carregando ? 'Enviando...' : 'Receber código no WhatsApp'}
            </button>
          </>
        ) : (
          <>
            <p className="text-sm text-neutral-600">
              Enviamos um código de 6 dígitos para o WhatsApp de <strong>{telefone}</strong>.
            </p>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={codigo}
              onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))}
              placeholder="000000"
              className={`${inputClass} h-12 text-center tracking-[0.5em] text-lg`}
              autoFocus
            />
            <button type="submit" disabled={carregando || codigo.length !== 6} className={botao}>
              {carregando ? 'Conferindo...' : 'Entrar'}
            </button>
            <button
              type="button"
              onClick={() => {
                setEtapa('telefone');
                setCodigo('');
                setErro('');
              }}
              className="w-full text-xs text-neutral-500 hover:text-neutral-800 py-1"
            >
              Trocar número ou pedir novo código
            </button>
          </>
        )}
        {erro && <Aviso>{erro}</Aviso>}
      </form>
    </div>
  );
}
