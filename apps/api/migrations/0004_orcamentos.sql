-- Fase C: catálogo, orçamentos, aprovação de desconto e WhatsApp da empresa.
-- Toda tabela tem empresa_id e toda consulta da API filtra por ele.

-- Desconto máximo sem aprovação, em centésimos de ponto (500 = 5%). Dono não tem limite.
ALTER TABLE empresas ADD COLUMN desconto_max_vendedor INTEGER NOT NULL DEFAULT 500;
ALTER TABLE empresas ADD COLUMN desconto_max_gestor INTEGER NOT NULL DEFAULT 1000;
-- WhatsApp próprio da empresa (Meta Cloud API) para falar com os clientes dela. Token guardado cifrado.
ALTER TABLE empresas ADD COLUMN whatsapp_phone_number_id TEXT;
ALTER TABLE empresas ADD COLUMN whatsapp_token_cifrado TEXT;
ALTER TABLE empresas ADD COLUMN whatsapp_template_proposta TEXT NOT NULL DEFAULT 'proposta_cellos';
CREATE UNIQUE INDEX empresas_whatsapp ON empresas (whatsapp_phone_number_id) WHERE whatsapp_phone_number_id IS NOT NULL;

CREATE TABLE produtos (
  id             TEXT PRIMARY KEY,
  empresa_id     TEXT NOT NULL REFERENCES empresas(id),
  codigo         TEXT NOT NULL DEFAULT '',
  nome           TEXT NOT NULL,
  unidade        TEXT NOT NULL DEFAULT 'un',
  preco_centavos INTEGER NOT NULL DEFAULT 0,
  categoria      TEXT NOT NULL DEFAULT '',
  descricao      TEXT NOT NULL DEFAULT '',
  ativo          INTEGER NOT NULL DEFAULT 1,
  busca          TEXT NOT NULL DEFAULT '',
  criado_em      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  atualizado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX produtos_empresa ON produtos (empresa_id, ativo, nome);
CREATE UNIQUE INDEX produtos_empresa_codigo ON produtos (empresa_id, codigo) WHERE codigo <> '';

CREATE TABLE orcamentos (
  id                 TEXT PRIMARY KEY,
  empresa_id         TEXT NOT NULL REFERENCES empresas(id),
  numero             INTEGER NOT NULL,
  cliente_id         TEXT NOT NULL REFERENCES clientes(id),
  oportunidade_id    TEXT REFERENCES oportunidades(id) ON DELETE SET NULL,
  responsavel_id     TEXT NOT NULL REFERENCES usuarios(id),
  status             TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'aguardando', 'enviado', 'aceito', 'recusado')),
  desconto_bp        INTEGER NOT NULL DEFAULT 0,
  subtotal_centavos  INTEGER NOT NULL DEFAULT 0,
  desconto_centavos  INTEGER NOT NULL DEFAULT 0,
  total_centavos     INTEGER NOT NULL DEFAULT 0,
  tabela_centavos    INTEGER NOT NULL DEFAULT 0,
  desconto_efetivo_bp INTEGER NOT NULL DEFAULT 0,
  desconto_aprovado_bp INTEGER NOT NULL DEFAULT 0,
  observacoes        TEXT NOT NULL DEFAULT '',
  validade           TEXT NOT NULL,           -- AAAA-MM-DD
  token_publico      TEXT NOT NULL UNIQUE,    -- link do PDF para o cliente
  enviado_em         TEXT,
  criado_em          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  atualizado_em      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE UNIQUE INDEX orcamentos_empresa_numero ON orcamentos (empresa_id, numero);
CREATE INDEX orcamentos_empresa ON orcamentos (empresa_id, status, atualizado_em);
CREATE INDEX orcamentos_cliente ON orcamentos (empresa_id, cliente_id);
CREATE INDEX orcamentos_oportunidade ON orcamentos (empresa_id, oportunidade_id);

CREATE TABLE itens_orcamento (
  id                     TEXT PRIMARY KEY,
  empresa_id             TEXT NOT NULL REFERENCES empresas(id),
  orcamento_id           TEXT NOT NULL REFERENCES orcamentos(id) ON DELETE CASCADE,
  produto_id             TEXT REFERENCES produtos(id) ON DELETE SET NULL,
  ordem                  INTEGER NOT NULL,
  codigo                 TEXT NOT NULL DEFAULT '',
  descricao              TEXT NOT NULL,
  unidade                TEXT NOT NULL DEFAULT 'un',
  quantidade             REAL NOT NULL,
  preco_unitario_centavos INTEGER NOT NULL,
  preco_tabela_centavos  INTEGER NOT NULL,
  total_centavos         INTEGER NOT NULL
);
CREATE INDEX itens_orcamento_ordem ON itens_orcamento (empresa_id, orcamento_id, ordem);

CREATE TABLE aprovacoes_desconto (
  id             TEXT PRIMARY KEY,
  empresa_id     TEXT NOT NULL REFERENCES empresas(id),
  orcamento_id   TEXT NOT NULL REFERENCES orcamentos(id) ON DELETE CASCADE,
  solicitante_id TEXT NOT NULL REFERENCES usuarios(id),
  desconto_bp    INTEGER NOT NULL,
  total_centavos INTEGER NOT NULL,
  status         TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'aprovada', 'recusada', 'cancelada')),
  decidido_por   TEXT REFERENCES usuarios(id),
  decidido_em    TEXT,
  criado_em      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX aprovacoes_empresa ON aprovacoes_desconto (empresa_id, status, criado_em);
CREATE INDEX aprovacoes_orcamento ON aprovacoes_desconto (empresa_id, orcamento_id);

-- Mensagens de WhatsApp trocadas com clientes (enviadas pelo Cellos ou recebidas pelo número da empresa).
CREATE TABLE mensagens (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  empresa_id TEXT NOT NULL REFERENCES empresas(id),
  cliente_id TEXT REFERENCES clientes(id) ON DELETE SET NULL,
  direcao    TEXT NOT NULL CHECK (direcao IN ('entrada', 'saida')),
  telefone   TEXT NOT NULL,
  tipo       TEXT NOT NULL DEFAULT 'texto',
  texto      TEXT NOT NULL DEFAULT '',
  wa_id      TEXT,                            -- id da mensagem na Meta (evita gravar repetido)
  criado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE UNIQUE INDEX mensagens_wa ON mensagens (wa_id) WHERE wa_id IS NOT NULL;
CREATE INDEX mensagens_cliente ON mensagens (empresa_id, cliente_id, id DESC);
