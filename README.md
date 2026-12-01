# CRM FloripaShort

CRM multiempresa vendido por mensalidade. Um app (PWA) e uma API atendem todas as empresas; cada registro tem `empresa_id` e a API só devolve dados da empresa de quem está logado.

```
apps/web       App PWA (React + Vite + Tailwind)  → Worker "crm-web"
apps/api       API (Hono + D1 + KV)               → Worker "crm-api"
packages/core  Tipos e regras usados pelos dois (papéis, planos, telefone)
```

## Fase A (esta entrega)

- Login por celular com código no WhatsApp (Meta Cloud API).
- Uma pessoa pode participar de várias empresas, com papel diferente em cada uma: **dono**, **gestor** ou **vendedor**.
- Equipe: dono cadastra qualquer perfil; gestor só cadastra vendedores; vendedor não vê a equipe. Limite de usuários por plano (Essencial 3, Profissional 8, Integrado 15). A empresa nunca fica sem dono.
- Empresa: nome, cor, logo e textos fixos da proposta; histórico de alterações (auditoria).
- Painel FloripaShort (telefones em `SUPERADMINS`): criar empresa com o dono, mudar plano, suspender e reativar.
- Testes automáticos de isolamento entre empresas (`npm test`).

## Rodar no seu computador

```bash
npm install
cp apps/api/.dev.vars.example apps/api/.dev.vars   # coloque seu celular em SUPERADMINS
npm run db:migrar:local
npm run dev:api        # terminal 1, porta 8787 (com DEV=true o código aparece aqui)
npm run dev:web        # terminal 2, abra http://localhost:5173
```

Entre com o celular que está em `SUPERADMINS`, crie a primeira empresa no Painel FloripaShort e depois entre com o celular do dono.

## Publicar na Cloudflare (uma vez)

1. **Banco:** `cd apps/api && npx wrangler d1 create crm` e cole o `database_id` em `apps/api/wrangler.jsonc`. Depois `npm run db:migrar` (na raiz).
2. **API:** em Workers & Pages → Create → Import a repository → este repositório. Nome `crm-api`, Root directory `apps/api`, Build command `npm ci`, Deploy command `npx wrangler deploy`.
   Em Settings → Variables and Secrets do `crm-api`: Secret `AUTH_SECRET` (um texto longo qualquer), Secret `WHATSAPP_TOKEN`, Text `WHATSAPP_PHONE_NUMBER_ID`, Text `SUPERADMINS` (seu celular, ex. `5548999990000`).
3. **App:** de novo Import a repository. Nome `crm-web`, Root directory `apps/web`, Deploy command `npx wrangler deploy` (o build roda sozinho pelo `wrangler.jsonc`). Para branches que não são a main: `npx wrangler versions upload`.
4. Se os endereços `*.workers.dev` forem diferentes de `crm-api.marcelo-gomes.workers.dev` e `crm-web.marcelo-gomes.workers.dev`, ajuste `CORS_ORIGINS` em `apps/api/wrangler.jsonc` e `PADRAO` em `apps/web/src/api.ts`.

Backup: o D1 guarda 30 dias de histórico (Time Travel); `npx wrangler d1 time-travel restore crm --timestamp=...` volta o banco a um ponto.

## Regras para quem mexe no código

- Toda tabela de dados de cliente tem `empresa_id`.
- Rota de dados de empresa sempre usa `exigeEmpresa(...)` e pega o id de `c.get('ctx').empresaId`, nunca do corpo ou da URL.
- Toda função de leitura em `apps/api/src/dados.ts` recebe o `empresaId`.
- Cada rota nova ganha um teste de "empresa A não acessa B" em `apps/api/test/api.test.ts`.
