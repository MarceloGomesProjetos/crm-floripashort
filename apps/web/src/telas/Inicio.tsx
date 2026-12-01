import { NOME_PAPEL, type Empresa, type Eu, type Papel } from '@crm/core';
import { Cartao } from '../ui';

const PROXIMOS = [
  ['Funil de vendas', 'Oportunidades em colunas, do primeiro contato ao fechamento.'],
  ['Clientes e contatos', 'Cadastro, busca e importação de planilha.'],
  ['Tarefas e follow-up', 'Agenda do dia e lembrete no WhatsApp.'],
];

export function Inicio({ eu, empresa, papel }: { eu: Eu; empresa: Empresa; papel: Papel }) {
  return (
    <div className="space-y-4 md:space-y-0 md:grid md:grid-cols-2 md:gap-4 md:items-start">
      <Cartao>
        <p className="text-sm">
          Olá, <strong>{eu.nome.split(' ')[0]}</strong>. Você está em <strong>{empresa.nome}</strong> como {NOME_PAPEL[papel].toLowerCase()}.
        </p>
        {papel === 'dono' && <p className="text-xs text-neutral-500">Cadastre sua equipe em Equipe e ajuste logo, cor e textos da proposta em Empresa.</p>}
      </Cartao>
      <Cartao titulo="Chegando nas próximas semanas">
        <ul className="space-y-2.5">
          {PROXIMOS.map(([t, d]) => (
            <li key={t} className="flex gap-3">
              <span className="mt-1.5 w-2 h-2 rounded-full shrink-0" style={{ background: empresa.cor }} />
              <span>
                <span className="block text-sm font-medium">{t}</span>
                <span className="block text-xs text-neutral-500">{d}</span>
              </span>
            </li>
          ))}
        </ul>
      </Cartao>
    </div>
  );
}
