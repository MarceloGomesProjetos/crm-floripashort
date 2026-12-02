<div align="center">
  <img src="apps/web/public/marca/cellos-logo.png" alt="Logo do Cellos" width="360">
</div>

# Cellos

CRM multiempresa da FloripaShort, vendido por mensalidade. Um app (PWA) e uma API atendem todas as empresas; cada registro tem `empresa_id` e a API só devolve dados da empresa de quem está logado.

```
apps/web       App PWA (React + Vite + Tailwind)  → Worker "crm-web"
apps/api       API (Hono + D1 + KV)               → Worker "crm-api"
packages/core  Tipos e regras usados pelos dois (papéis, planos, telefone, cálculo do orçamento)
```

## Fase A (fundação)

- Login por celular com código no WhatsApp (Meta Cloud API).
- Uma pessoa pode participar de várias empresas, com papel diferente em cada uma: **dono**, **gestor** ou **vendedor**.
- Equipe: dono cadastra qualquer perfil; gestor só cadastra vendedores; vendedor não vê a equipe. Limite de usuários por plano (Essencial 3, Profissional 8, Integrado 15). A empresa nunca fica sem[...]
- Empresa: nome, cor, logo e textos fixos da proposta; histórico de alterações (auditoria).
- Painel FloripaShort (telefones em `SUPERADMINS`): criar empresa com o dono, mudar plano, suspender e reativar.
- App responsivo: no celular, abas embaixo e uma coluna; no tablet (768px+), abas no topo e formulários em duas colunas; no PC (1024px+), cadastro ao lado da lista.
- Testes automáticos de isolamento entre empresas (`npm test`).

## Fase B (núcleo do CRM)

- **Agenda** (tela inicial): tarefas atrasadas, de hoje e dos próximos 7 dias, e oportunidades paradas. Dono e gestor escolhem ver a própria agenda, a de alguém ou a da equipe toda.
- **Funil** em colunas, com etapas configuráveis por empresa (botão **Etapas**: renomear, reordenar, criar e remover). Cada oportunidade tem valor, previsão de fechamento e responsável; é marcada[...]
- **Clientes e contatos**: busca por nome, telefone, CPF/CNPJ, e-mail, cidade ou nome de contato; aviso de duplicado por telefone (do cliente ou de um contato) ou CPF/CNPJ enquanto digita; **importaç[...]
- **Linha do tempo** por cliente: cadastro, contatos, oportunidades criadas, movidas, ganhas e perdidas, tarefas agendadas e concluídas, anotações e alertas, em ordem.
- **Lembretes e alertas (Cron do Worker)**:
  - a cada 15 minutos, quem tem tarefa com hora marcada recebe lembrete no WhatsApp;
  - todo dia às 8h (Brasília), oportunidade aberta sem atividade há X dias (padrão 7, configurável em **Etapas**) vira tarefa "Retomar contato" para o responsável e entra na linha do tempo, e ca[...]
- Quem vê o quê: dono e gestor veem tudo; vendedor vê todos os clientes (para não cadastrar repetido), mas só as próprias oportunidades e tarefas. Importar planilha, configurar etapas e excluir [...]

### Templates do WhatsApp para os lembretes

Os lembretes saem pelo mesmo número dos códigos de login. Crie na Meta (WhatsApp Manager → Modelos de mensagem) dois modelos de categoria **Utilidade**, idioma **Português (BR)**:

| Nome | Texto sugerido |
| --- | --- |
| `lembrete_tarefa` | `Lembrete do Cellos: {{1}} às {{2}}.` |
| `resumo_dia` | `Bom dia, {{1}}! Hoje você tem {{2}} tarefa(s) no Cellos, {{3}} atrasada(s) e {{4}} oportunidade(s) parada(s).` |

Enquanto os modelos não forem aprovados, o resto funciona normalmente: o envio falha em silêncio (aparece só no log do `crm-api`). Com `DEV=true` e sem WhatsApp, as mensagens aparecem no log em vez[...]

## Fase C (orçamentos e WhatsApp)

Disponível nos planos **Profissional** e **Integrado** (no Essencial a aba Orçamentos não aparece).

- **Catálogo** por empresa (aba Orçamentos → Catálogo): busca por nome, código ou categoria; dono e gestor cadastram, editam, desativam e **importam a planilha de preços** (CSV ou colado do Excel, colunas Código, Produto, Unidade, Preço, Categoria). Produto com código que já existe tem preço e nome atualizados.
- **Orçamentos**: cliente, oportunidade (opcional), itens do catálogo ou avulsos, quantidade com casas decimais (m², metros), desconto geral e validade. Número sequencial por empresa. Também dá para começar um orçamento pela ficha do cliente ou pela oportunidade no funil (**Fazer orçamento**).
- **Sem internet**: o catálogo fica guardado no aparelho e o orçamento em montagem também (rascunho salvo a cada alteração); é só salvar quando a conexão voltar.
- **PDF da proposta** gerado na hora pelo `crm-api`, com logo, cor e textos fixos da empresa (validade, prazo, pagamento, garantia), cliente, itens, desconto e responsável. O cliente recebe um link público e impossível de adivinhar (`/p/<código>`).
- **Envio pelo WhatsApp**: escolhe o telefone do cliente ou de um contato. Sem WhatsApp próprio da empresa, abre o WhatsApp do vendedor com a mensagem e o link prontos. Com o WhatsApp da empresa ligado (aba Empresa), sai direto pelo número dela. Nos dois casos fica na linha do tempo, o valor vai para a oportunidade e, se o orçamento não tinha oportunidade, uma é criada na etapa "Proposta enviada". **Cliente aceitou** marca a oportunidade como ganha.
- **Aprovação de desconto**: conta o desconto real sobre a tabela (preço baixado no item + desconto geral). Limites sem aprovação configuráveis pelo dono (padrão: vendedor 5%, gestor 10%; dono sem limite). Acima do limite, o orçamento fica "Aguardando aprovação" e não pode ser enviado; os donos recebem no WhatsApp uma mensagem com botões **Aprovar** e **Recusar**, e também podem decidir pelo app (aba Aprovações). O gestor aprova pelo app até o limite dele. Quem pediu é avisado no WhatsApp.
- **Mensagens dos clientes**: com o WhatsApp da empresa ligado, o que o cliente escreve para o número da empresa entra na linha do tempo dele (pelo telefone do cliente ou de um contato).
- **Logo por arquivo** (aba Empresa): PNG ou JPG, reduzido no próprio aparelho e guardado no KV.

### WhatsApp na Fase C: o que criar na Meta

No número da FloripaShort (o mesmo dos códigos de login), dois modelos de categoria **Utilidade**, idioma **Português (BR)**:

| Nome | Texto sugerido | Botões |
| --- | --- | --- |
| `aprovacao_desconto` | `Cellos: {{1}} pediu {{2}} de desconto no orçamento nº {{3}} para {{4}}, total {{5}}.` | Resposta rápida: `Aprovar` e `Recusar` (nessa ordem) |
| `resultado_desconto` | `Cellos: o desconto do orçamento nº {{1}} ({{2}}) foi {{3}}.` | nenhum |

No número de **cada empresa cliente** que quiser enviar pelo próprio número, um modelo de **Utilidade** chamado `proposta_cellos` (o nome pode mudar na aba Empresa): `Olá, {{1}}! Segue a proposta nº {{2}}, no valor de {{3}}: {{4}}`. O dono cola na aba Empresa a identificação do número (Phone number ID) e o token permanente; o token fica guardado cifrado.

**Webhook** (para os botões Aprovar/Recusar e as mensagens dos clientes): no app da Meta → WhatsApp → Configuração, URL de retorno `https://crm-api.<sua-conta>.workers.dev/api/whatsapp/webhook`, token de verificação igual à variável `WHATSAPP_VERIFY_TOKEN`, e assine o campo **messages**. As empresas clientes que ligarem o próprio número precisam estar no mesmo app da Meta (ou apontar o webhook do app delas para o mesmo endereço).

Enquanto os modelos e o webhook não estiverem prontos, o resto funciona: o pedido de desconto aparece na aba Aprovações e a proposta sai pelo WhatsApp do vendedor.

## Fase D (painel, Omie e piloto)

- **Painel de vendas** (aba Painel, todos os planos): vendido no mês, ticket médio, taxa de fechamento, previsão do mês (ganho + abertas com previsão no mês), funil aberto por etapa, conversão por etapa das oportunidades criadas no mês, ranking de vendedores, vendido nos últimos 6 meses, motivos de perda e propostas enviadas. Dono e gestor veem a empresa toda ou filtram por pessoa; vendedor vê só os próprios números. No celular, a barra de baixo mostra 4 abas e o resto fica em **Mais**.
- **Venda por m² e fixação calculada**: no produto (Catálogo → editar → Medidas e fixação) entram largura e comprimento da peça, junta, espaçamento dos apoios e os códigos do clipe e do parafuso. No orçamento o Cellos mostra "≈ N peças de X m" e soma sozinho os clipes e parafusos pela área (um clipe por cruzamento peça × apoio, um parafuso por clipe); **ajustar** transforma em item manual. A planilha de importação aceita as colunas Largura (mm), Comprimento (mm), Clipe, Parafuso, Junta (mm) e Apoio (mm); reimportar só preços não apaga as medidas.
- **Omie** (plano Integrado, aba Empresa → Omie): o dono cola App Key e App Secret (o segredo fica cifrado), testa a conexão e escolhe conta corrente e categoria. Quando uma oportunidade é ganha (no funil ou pelo "Cliente aceitou"), o Cellos manda o **cliente** e o **pedido de venda** com os itens do último orçamento aceito. O CRM fica no Cellos: nada vai para o módulo CRM do Omie. Os envios ficam numa fila: o que falha é tentado de novo sozinho (em intervalos crescentes, até 5 vezes) e aparece em "Últimos envios" com a mensagem do Omie e um botão **tentar de novo**. O produto é procurado no Omie pelo mesmo código do catálogo; o vendedor, pelo código Omie da aba Equipe.
- **Implantação** (Painel FloripaShort): botão **Implantação** em cada empresa com um checklist do que falta (equipe, catálogo, textos, Omie...) e um campo para colar a equipe no formato `celular|nome|código Omie` (a variável `VENDEDORES` do app antigo). O cartão **Configuração do servidor** mostra quais variáveis existem, sem mostrar os valores.
- **Migração YARDCOM**: `docs/yardcom/catalogo-yardcom.csv` é o catálogo do app antigo pronto para importar (gerado por `scripts/yardcom-catalogo.mjs`). Roteiro do piloto em `docs/PILOTO-YARDCOM.md`; o que falta configurar ou confirmar em `docs/PENDENCIAS-FASE-D.md`.

Publicar: nada novo no painel da Cloudflare. A migração `0005` (tabelas do Omie e medidas dos produtos) roda sozinha no deploy do `crm-api`. Opcional: a variável `OMIE_BASE_URL` só serve para testes com um simulador.

## Rodar no seu computador

```bash
npm install
cp apps/api/.dev.vars.example apps/api/.dev.vars   # coloque seu celular em SUPERADMINS
npm run db:migrar:local
npm run dev:api        # terminal 1, porta 8787 (com DEV=true o código aparece aqui)
npm run dev:web        # terminal 2, abra http://localhost:5173
```

Entre com o celular que está em `SUPERADMINS`, crie a primeira empresa no Painel FloripaShort e depois entre com o celular do dono.

Para testar o Cron no computador: `npx wrangler dev --test-scheduled` (na pasta `apps/api`) e abra `http://localhost:8787/__scheduled?cron=0+11+*+*+*` (alertas e resumo) ou `?cron=*/15+*+*+*+*` (lembr[...]

## Publicar na Cloudflare (uma vez)

Tudo pelo painel da Cloudflare, sem instalar nada no computador. São dois Workers ligados a este repositório: a cada push na `main` eles publicam sozinhos.

1. **API (`crm-api`):** Workers & Pages → Create → Import a repository → este repositório.
   - Project name: `crm-api`
   - Build command: `npm ci`
   - Deploy command: `npx wrangler deploy && npx wrangler d1 migrations apply crm --remote`
   - Advanced settings → Root directory: `apps/api`

   No primeiro deploy o wrangler cria sozinho o banco D1 `crm` e o KV dos códigos de login, e em seguida aplica as migrações (a cada deploy só roda o que for novo). O endereço fica `https://crm-a[...]
2. **Variáveis do `crm-api`** (Settings → Variables and Secrets → Add):
   - `AUTH_SECRET` (tipo Secret): um texto longo e aleatório, por exemplo 40 letras e números.
   - `SUPERADMINS` (tipo Text): seu celular com 55 e DDD, só números, por exemplo `5548999990000`. Mais de um: separe por vírgula.
   - WhatsApp: `WHATSAPP_TOKEN` (Secret) e `WHATSAPP_PHONE_NUMBER_ID` (Text), da WhatsApp Cloud API na Meta, com um template de categoria **Autenticação** chamado `codigo_acesso`, idioma `pt_BR`, co[...]
   - Fase C (webhook da Meta): `WHATSAPP_APP_SECRET` (Secret, a "Chave secreta do app" em Configurações do app → Básico) e `WHATSAPP_VERIFY_TOKEN` (Secret, um texto qualquer que você também cola na Meta ao cadastrar o webhook).
   - **Para testar antes de ter o WhatsApp:** em vez das duas acima, crie `DEV` (Text) = `true`. O código de login aparece em `crm-api` → Observability → Logs (só quem acessa a sua conta Cloudfl[...]

   As variáveis criadas no painel não somem nos próximos deploys (`keep_vars` no `wrangler.jsonc`).
3. **App (`crm-web`):** de novo Import a repository → este repositório.
   - Project name: `crm-web`
   - Build command: `npm ci`
   - Deploy command: `npx wrangler deploy` (o build do app roda pelo `apps/web/wrangler.jsonc`)
   - Advanced settings → Root directory: `apps/web`
4. **Testar:** no celular, abra `https://crm-web.<sua-conta>.workers.dev`, entre com o celular que está em `SUPERADMINS`, crie a primeira empresa no Painel FloripaShort e depois entre com o celular d[...]

O app descobre sozinho o endereço da API: `crm-web.<conta>.workers.dev` → `crm-api.<conta>.workers.dev`, e num domínio próprio `<nome>.<domínio>` → `<nome>-api.<domínio>`.

**Domínio próprio (cellos.floripashort.com.br).** O domínio `floripashort.com.br` precisa estar na mesma conta da Cloudflare (DNS na Cloudflare).
- `crm-web` → Settings → Domains & Routes → Add → Custom domain: `cellos.floripashort.com.br`.
- `crm-api` → Settings → Domains & Routes → Add → Custom domain: `cellos-api.floripashort.com.br`.
- A Cloudflare cria o DNS e o certificado sozinha (alguns minutos). `cellos.floripashort.com.br` já está em `CORS_ORIGINS` no `apps/api/wrangler.jsonc`; outro domínio precisa entrar ali. O link da proposta enviado ao cliente passa a usar `cellos-api.floripashort.com.br/p/...`.

Os horários do Cron já vêm no `apps/api/wrangler.jsonc` e são ativados sozinhos no deploy (aparecem em `crm-api` → Settings → Trigger Events). Novas tabelas entram pelas migrações, que rodam[...]

Backup: o D1 guarda 30 dias de histórico (Time Travel); `npx wrangler d1 time-travel restore crm --timestamp=...` volta o banco a um ponto.

## Regras para quem mexe no código

- Toda tabela de dados de cliente tem `empresa_id`.
- Rota de dados de empresa sempre usa `exigeEmpresa(...)` e pega o id de `c.get('ctx').empresaId`, nunca do corpo ou da URL.
- Toda função de leitura em `apps/api/src/dados.ts` e `apps/api/src/crm.ts` recebe o `empresaId`. Ao receber o id de outro registro (cliente, etapa, responsável, oportunidade), confira que ele é d[...]
- Cada rota nova ganha um teste de "empresa A não acessa B" em `apps/api/test/` (`api.test.ts` para a Fase A, `crm.test.ts` para a Fase B, `orcamentos.test.ts` para a Fase C).
- Telas novas funcionam nos três tamanhos: celular primeiro, depois `md:` (tablet) e `lg:` (PC) do Tailwind. A largura do conteúdo fica em `LARGURA`, em `apps/web/src/Raiz.tsx`.
- O nome do produto é **Cellos**. Os Workers continuam `crm-api` e `crm-web` (mudar o nome quebraria os endereços publicados).
