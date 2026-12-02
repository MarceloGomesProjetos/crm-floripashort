# Piloto YARDCOM: roteiro

Objetivo: a equipe da YARDCOM usar o Cellos no dia a dia por 2 a 4 semanas no lugar do app antigo de orçamentos, com os pedidos ganhos indo para o Omie.

## Antes (FloripaShort, ~1 dia)

1. Publicar a versão da Fase D (README → Publicar) e conferir no **Painel FloripaShort → Configuração do servidor** que tudo está verde, principalmente `DEV` desligado.
2. Criar a empresa **YARDCOM** no plano **Integrado**, com o celular do dono.
3. **Implantação** (botão na linha da empresa): colar a variável `VENDEDORES` do app antigo para criar a equipe.
4. Entrar como dono da YARDCOM (ou pedir ao dono) e:
   - Empresa: logo, cor, textos da proposta.
   - Orçamentos → Catálogo → Importar planilha: `docs/yardcom/catalogo-yardcom.csv`.
   - Equipe: conferir o código Omie de cada vendedor.
   - Empresa → Omie: colar App Key e App Secret, **Testar conexão**, escolher conta corrente e categoria.
5. Importar os clientes (aba Clientes), se a YARDCOM mandar a planilha.
6. Conferir o checklist de **Implantação**: os itens obrigatórios precisam estar verdes.

## Primeiro envio ao Omie (com alguém da YARDCOM do lado)

1. Fazer um orçamento real pequeno com um produto por m² (confira os clipes e parafusos calculados).
2. Marcar "Cliente aceitou". A oportunidade vira ganha e o Cellos manda cliente, oportunidade e pedido.
3. Em Empresa → Omie → **Últimos envios**: os três devem ficar "ok". Se algum der erro, a mensagem do Omie aparece ali; corrigir (produto sem código, conta corrente etc.) e tocar **tentar de novo**. Erros que dependem do formato da chamada precisam de ajuste no código (pendência O7).
4. Conferir o pedido no Omie e **excluir se era só teste**.

## Treinamento (1 hora com a equipe)

- Login pelo código no WhatsApp; instalar na tela inicial.
- Agenda e tarefas; funil (mudar etapa, ganhar e perder com motivo).
- Orçamento: buscar no catálogo, quantidade em m², fixação automática ("ajustar" para mudar à mão), desconto e aprovação, PDF e envio pelo WhatsApp.
- Funciona sem internet: monta o orçamento e salva quando a conexão volta.
- Gestor e dono: aba **Painel** (vendido no mês, ticket, taxa de fechamento, previsão, ranking).

## Durante (2 a 4 semanas)

- Semana 1: acompanhar diariamente os envios ao Omie e o checklist; responder dúvidas no WhatsApp.
- Toda semana: 15 minutos com o dono olhando o Painel e anotando o que falta.
- Anotar: tempo para montar um orçamento (antes x depois), erros de preço e clipe, pedidos que precisaram de ajuste no Omie.

## Critérios para encerrar o piloto

- Todos os vendedores fazendo orçamentos só no Cellos.
- Pedidos ganhos chegando ao Omie sem retrabalho em pelo menos 90% dos casos.
- Dono usando o Painel na reunião de vendas.
- Lista de ajustes priorizada para a próxima versão.

Pendências que dependem da YARDCOM: ver `docs/PENDENCIAS-FASE-D.md`.
