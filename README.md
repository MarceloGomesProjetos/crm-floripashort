# Cellos

CRM multiempresa da FloripaShort, vendido por mensalidade. Um app (PWA) e uma API atendem todas as empresas; cada registro tem `empresa_id` e a API só devolve dados da empresa de quem está logado.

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
- App responsivo: no celular, abas embaixo e uma coluna; no tablet (768px+), abas no topo e formulários em duas colunas; no PC (1024px+), cadastro ao lado da lista.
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

Tudo pelo painel da Cloudflare, sem instalar nada no computador. São dois Workers ligados a este repositório: a cada push na `main` eles publicam sozinhos.

1. **API (`crm-api`):** Workers & Pages → Create → Import a repository → este repositório.
   - Project name: `crm-api`
   - Build command: `npm ci`
   - Deploy command: `npx wrangler deploy && npx wrangler d1 migrations apply crm --remote`
   - Advanced settings → Root directory: `apps/api`

   No primeiro deploy o wrangler cria sozinho o banco D1 `crm` e o KV dos códigos de login, e em seguida aplica as migrações (a cada deploy só roda o que for novo). O endereço fica `https://crm-api.<sua-conta>.workers.dev`; abrir esse endereço deve mostrar `CRM API ok`.
2. **Variáveis do `crm-api`** (Settings → Variables and Secrets → Add):
   - `AUTH_SECRET` (tipo Secret): um texto longo e aleatório, por exemplo 40 letras e números.
   - `SUPERADMINS` (tipo Text): seu celular com 55 e DDD, só números, por exemplo `5548999990000`. Mais de um: separe por vírgula.
   - WhatsApp: `WHATSAPP_TOKEN` (Secret) e `WHATSAPP_PHONE_NUMBER_ID` (Text), da WhatsApp Cloud API na Meta, com um template de categoria **Autenticação** chamado `codigo_acesso`, idioma `pt_BR`, com botão de copiar código, já aprovado.
   - **Para testar antes de ter o WhatsApp:** em vez das duas acima, crie `DEV` (Text) = `true`. O código de login aparece em `crm-api` → Observability → Logs (só quem acessa a sua conta Cloudflare vê). Apague `DEV` quando o WhatsApp estiver pronto.

   As variáveis criadas no painel não somem nos próximos deploys (`keep_vars` no `wrangler.jsonc`).
3. **App (`crm-web`):** de novo Import a repository → este repositório.
   - Project name: `crm-web`
   - Build command: `npm ci`
   - Deploy command: `npx wrangler deploy` (o build do app roda pelo `apps/web/wrangler.jsonc`)
   - Advanced settings → Root directory: `apps/web`
4. **Testar:** no celular, abra `https://crm-web.<sua-conta>.workers.dev`, entre com o celular que está em `SUPERADMINS`, crie a primeira empresa no Painel FloripaShort e depois entre com o celular do dono. No menu do navegador, "Adicionar à tela inicial" instala o app.

O app descobre sozinho o endereço da API (`crm-web.<conta>.workers.dev` → `crm-api.<conta>.workers.dev`). Se um dia usar domínio próprio, defina a variável de build `VITE_API_URL` no `crm-web` e inclua o novo endereço em `CORS_ORIGINS` no `apps/api/wrangler.jsonc`.

Backup: o D1 guarda 30 dias de histórico (Time Travel); `npx wrangler d1 time-travel restore crm --timestamp=...` volta o banco a um ponto.

## Regras para quem mexe no código

- Toda tabela de dados de cliente tem `empresa_id`.
- Rota de dados de empresa sempre usa `exigeEmpresa(...)` e pega o id de `c.get('ctx').empresaId`, nunca do corpo ou da URL.
- Toda função de leitura em `apps/api/src/dados.ts` recebe o `empresaId`.
- Cada rota nova ganha um teste de "empresa A não acessa B" em `apps/api/test/api.test.ts`.
- Telas novas funcionam nos três tamanhos: celular primeiro, depois `md:` (tablet) e `lg:` (PC) do Tailwind. A largura do conteúdo fica em `LARGURA`, em `apps/web/src/Raiz.tsx`.
- O nome do produto é **Cellos**. Os Workers continuam `crm-api` e `crm-web` (mudar o nome quebraria os endereços publicados).
