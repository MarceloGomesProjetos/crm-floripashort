-- Fase D: regras de medida e fixação por produto, integração Omie e fila de envios.
-- Toda tabela tem empresa_id e toda consulta da API filtra por ele.

-- Medidas da peça e fixação oculta (clipes e parafusos calculados pela área).
-- Venda por m²: unidade 'm²' e preço já por m². Largura e comprimento (mm) servem para contar peças e clipes.
ALTER TABLE produtos ADD COLUMN largura_mm INTEGER;
ALTER TABLE produtos ADD COLUMN comprimento_mm INTEGER;
-- Códigos (do próprio catálogo) do clipe e do parafuso usados com esta peça. Vazio = sem fixação automática.
ALTER TABLE produtos ADD COLUMN clipe_codigo TEXT NOT NULL DEFAULT '';
ALTER TABLE produtos ADD COLUMN parafuso_codigo TEXT NOT NULL DEFAULT '';
-- Junta entre peças e espaçamento entre os apoios da estrutura (mm): 1 clipe por cruzamento peça x apoio.
ALTER TABLE produtos ADD COLUMN junta_mm INTEGER NOT NULL DEFAULT 0;
ALTER TABLE produtos ADD COLUMN apoio_mm INTEGER NOT NULL DEFAULT 400;
-- Código do produto no Omie (descoberto pelo código na primeira vez que vai num pedido).
ALTER TABLE produtos ADD COLUMN codigo_omie INTEGER;

-- Itens calculados pelo Cellos (clipes e parafusos) e o detalhe de peças ("≈ 23 peças de 3,66 m").
ALTER TABLE itens_orcamento ADD COLUMN automatico INTEGER NOT NULL DEFAULT 0;
ALTER TABLE itens_orcamento ADD COLUMN detalhe TEXT NOT NULL DEFAULT '';

-- Integrações da empresa com sistemas de fora (por enquanto, Omie). Segredo guardado cifrado.
CREATE TABLE integracoes (
  empresa_id      TEXT NOT NULL REFERENCES empresas(id),
  tipo            TEXT NOT NULL CHECK (tipo IN ('omie')),
  ativo           INTEGER NOT NULL DEFAULT 1,
  chave           TEXT NOT NULL,
  segredo_cifrado TEXT NOT NULL,
  config          TEXT NOT NULL DEFAULT '{}',
  atualizado_em   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (empresa_id, tipo)
);

-- Fila de envios para a integração (com reenvio automático pelo Cron). Um registro por coisa enviada.
CREATE TABLE envios_integracao (
  id              TEXT PRIMARY KEY,
  empresa_id      TEXT NOT NULL REFERENCES empresas(id),
  tipo            TEXT NOT NULL DEFAULT 'omie',
  entidade        TEXT NOT NULL CHECK (entidade IN ('cliente', 'oportunidade', 'pedido')),
  entidade_id     TEXT NOT NULL,
  descricao       TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'ok', 'erro')),
  tentativas      INTEGER NOT NULL DEFAULT 0,
  proximo_em      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  codigo_externo  TEXT,
  erro            TEXT,
  criado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  atualizado_em   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE UNIQUE INDEX envios_entidade ON envios_integracao (empresa_id, tipo, entidade, entidade_id);
CREATE INDEX envios_fila ON envios_integracao (status, proximo_em);
CREATE INDEX envios_empresa ON envios_integracao (empresa_id, atualizado_em DESC);

-- Painel de vendas: consultas por data de criação e de fechamento.
CREATE INDEX oportunidades_criadas ON oportunidades (empresa_id, criado_em);
CREATE INDEX oportunidades_fechadas ON oportunidades (empresa_id, status, fechado_em);
