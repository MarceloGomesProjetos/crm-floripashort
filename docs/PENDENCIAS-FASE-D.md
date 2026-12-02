# Pendências de configuração: Fase D

O que falta configurar, confirmar ou decidir para a Fase D funcionar de ponta a ponta no piloto da YARDCOM. Formato pensado para juntar depois na revisão geral (Meta, WhatsApp, gateway de pagamento etc.).

Legenda: **Quem** = quem resolve. **Bloqueia** = sem isso o piloto não roda (sim) ou roda com menos coisa (não).

## 1. Omie (plano Integrado)

| # | Pendência | Quem | Bloqueia | Onde |
| --- | --- | --- | --- | --- |
| O1 | Ativar o aplicativo **"APIs Omie"** na conta Omie da YARDCOM (se o plano deles cobrar à parte, confirmar o custo). | YARDCOM | sim, para o Omie | Omie → Configurações → Aplicativos |
| O2 | Gerar **App Key** e **App Secret** e colar no Cellos. | YARDCOM (dono) | sim, para o Omie | Omie → Desenvolvedor; Cellos → Empresa → Omie |
| O3 | Escolher a **conta corrente** e a **categoria** do pedido (o Cellos lista as do Omie depois de "Testar conexão"). | YARDCOM (dono) | sim, para o pedido | Cellos → Empresa → Omie |
| O4 | Confirmar a **etapa** em que o pedido entra (padrão "10", primeira etapa de faturamento) ou desligar o envio do pedido e mandar só cliente e oportunidade. | YARDCOM | não | Cellos → Empresa → Omie |
| O5 | Cadastrar o **código Omie de cada vendedor** (o app antigo já tinha, a importação da equipe traz). | FloripaShort na implantação | não (sem ele o pedido vai sem vendedor) | Cellos → Equipe |
| O6 | Conferir que os **produtos existem no Omie com o mesmo código** do catálogo (código antes do "#"). Produto que não existir faz o pedido dar erro com o código na mensagem. | YARDCOM | sim, para o pedido | Omie → Produtos |
| O7 | **Validar as chamadas com a conta real**: cadastro do cliente (UpsertCliente), oportunidade (IncluirOportunidade) e pedido (IncluirPedido, campos de vendedor, etapa, conta corrente e categoria). O conector foi escrito pela documentação pública e testado contra um simulador; ajustes de nome de campo podem ser necessários no primeiro envio real. | FloripaShort (desenvolvimento) com a chave da YARDCOM | sim, para o Omie | Cellos → Empresa → Omie → Últimos envios |
| O8 | Decidir se o CRM do Omie é usado. Se a YARDCOM não usa o módulo CRM do Omie, a oportunidade pode dar erro "sem permissão"; aí só o pedido interessa. | YARDCOM | não | — |

## 2. Catálogo e regras da YARDCOM

Planilha pronta: `docs/yardcom/catalogo-yardcom.csv` (268 produtos, 11 por m², 7 com fixação calculada). Importar em Orçamentos → Catálogo → Importar planilha.

| # | Pendência | Quem | Bloqueia |
| --- | --- | --- | --- |
| C1 | Confirmar o **espaçamento entre apoios** da estrutura: usei **400 mm** (muda o número de clipes e parafusos). Dá para trocar por produto. | YARDCOM | não |
| C2 | **HLYC-025F**: a planilha traz dois preços (R$ 96,12 e R$ 94,77). Ficou fora até confirmar. | YARDCOM | não |
| C3 | **HLLS-N-008-001-001**: código original com travessão, normalizado para hífen. Ficou fora até confirmar. | YARDCOM | não |
| C4 | **HLPM-037-3(B)**: item listado antes do cabeçalho "Metal fittings". Ficou fora até confirmar. | YARDCOM | não |
| C5 | **Divisórias HLLS-M-010 e HLLS-M-011**: unidade de venda a confirmar. Fora. | YARDCOM | não |
| C6 | **HLLS-P-001 e HLLS-P-002**: preço por faixa. Fora (podem entrar como item avulso no orçamento). | YARDCOM | não |
| C7 | **HLPK-0622, HLPK-0427, HLPK-0770, HLUZ-10**: sem preço na planilha. Fora. | YARDCOM | não |
| C8 | **Pergolados** "Element series" (R$ 34–39 mil, muito acima dos outros) e "Ultra series louvered" (medida em mm que parece metro). Fora. | YARDCOM | não |
| C9 | **Dawn White Lamp (YDL-JB01)**: não está na tabela; entrou com R$ 4.200 herdado do app antigo. Confirmar. | YARDCOM | não |
| C10 | **Textos da proposta** (validade, prazo, pagamento, garantia) e logo da YARDCOM. | YARDCOM | sim (checklist de implantação) |

## 3. Migração de dados

| # | Pendência / decisão | Quem |
| --- | --- | --- |
| M1 | **Orçamentos antigos não são migrados**: no app antigo eles ficam só no celular de cada vendedor (IndexedDB), sem servidor central. Continuam no app antigo e os que viraram pedido estão no Omie. Se a YARDCOM quiser algum no Cellos, recadastrar à mão. | Decisão (confirmar com a YARDCOM) |
| M2 | **Equipe**: colar a variável `VENDEDORES` do app antigo no Painel FloripaShort → YARDCOM → Implantação. Respeita o limite de usuários do plano. | FloripaShort |
| M3 | **Clientes**: exportar do Omie (ou da planilha deles) e importar na aba Clientes. | YARDCOM manda a planilha |
| M4 | **Cores dos produtos** do app antigo entram no campo Detalhes do produto. | — (feito) |

## 4. Herdadas das fases anteriores (ainda abertas)

| # | Pendência | Onde |
| --- | --- | --- |
| H1 | Modelos da Meta `lembrete_tarefa` e `resumo_dia` (Fase B). | README → Fase B |
| H2 | Modelos da Meta `aprovacao_desconto` e `resultado_desconto` (Fase C). | README → Fase C |
| H3 | Variáveis `WHATSAPP_APP_SECRET` e `WHATSAPP_VERIFY_TOKEN` e cadastro do **webhook** na Meta (Fase C). | README → Fase C |
| H4 | Modelo `proposta_cellos` no número da YARDCOM, se for usar o WhatsApp da empresa. | README → Fase C |
| H5 | **Tirar `DEV=true`** antes do piloto. | crm-api → Settings → Variables |

O Painel FloripaShort agora mostra tudo isso num cartão **Configuração do servidor** (o que existe, sem mostrar os valores) e o checklist **Implantação** de cada empresa.

## 5. Gateway de pagamento

| # | Pendência | Quem |
| --- | --- | --- |
| P1 | A cobrança das mensalidades continua **manual** (fora do MVP, como no plano). Escolher o gateway (Asaas, Mercado Pago, Pagar.me, Stripe...) fica para a revisão geral. | Marcelo |
