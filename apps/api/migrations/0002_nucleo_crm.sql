-- Fase B: núcleo do CRM. Toda tabela tem empresa_id e toda consulta da API filtra por ele.

-- Dias sem atividade para uma oportunidade aberta virar alerta (configurável por empresa).
ALTER TABLE empresas ADD COLUMN dias_alerta INTEGER NOT NULL DEFAULT 7;

CREATE TABLE clientes (
  id             TEXT PRIMARY KEY,
  empresa_id     TEXT NOT NULL REFERENCES empresas(id),
  tipo           TEXT NOT NULL DEFAULT 'pj' CHECK (tipo IN ('pj', 'pf')),
  nome           TEXT NOT NULL,
  documento      TEXT NOT NULL DEFAULT '',   -- só dígitos (CPF ou CNPJ)
  telefone       TEXT NOT NULL DEFAULT '',   -- só dígitos, com 55
  email          TEXT NOT NULL DEFAULT '',
  cidade         TEXT NOT NULL DEFAULT '',
  uf             TEXT NOT NULL DEFAULT '',
  observacoes    TEXT NOT NULL DEFAULT '',
  responsavel_id TEXT REFERENCES usuarios(id),
  busca          TEXT NOT NULL DEFAULT '',   -- nome/contatos sem acento, minúsculo, para a busca
  criado_em      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX clientes_empresa_nome ON clientes (empresa_id, nome);
CREATE INDEX clientes_empresa_telefone ON clientes (empresa_id, telefone) WHERE telefone <> '';
CREATE INDEX clientes_empresa_documento ON clientes (empresa_id, documento) WHERE documento <> '';

CREATE TABLE contatos (
  id         TEXT PRIMARY KEY,
  empresa_id TEXT NOT NULL REFERENCES empresas(id),
  cliente_id TEXT NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  nome       TEXT NOT NULL,
  cargo      TEXT NOT NULL DEFAULT '',
  telefone   TEXT NOT NULL DEFAULT '',
  email      TEXT NOT NULL DEFAULT '',
  criado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX contatos_cliente ON contatos (empresa_id, cliente_id);
CREATE INDEX contatos_empresa_telefone ON contatos (empresa_id, telefone) WHERE telefone <> '';

-- Etapas abertas do funil, na ordem das colunas. Ganha e perdida são situações, não etapas.
CREATE TABLE etapas_funil (
  id         TEXT PRIMARY KEY,
  empresa_id TEXT NOT NULL REFERENCES empresas(id),
  nome       TEXT NOT NULL,
  ordem      INTEGER NOT NULL,
  ativa      INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX etapas_empresa ON etapas_funil (empresa_id, ativa, ordem);

CREATE TABLE oportunidades (
  id                  TEXT PRIMARY KEY,
  empresa_id          TEXT NOT NULL REFERENCES empresas(id),
  cliente_id          TEXT NOT NULL REFERENCES clientes(id),
  titulo              TEXT NOT NULL,
  valor_centavos      INTEGER NOT NULL DEFAULT 0,
  etapa_id            TEXT NOT NULL REFERENCES etapas_funil(id),
  status              TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'ganha', 'perdida')),
  previsao_fechamento TEXT,
  motivo_perda        TEXT,
  responsavel_id      TEXT NOT NULL REFERENCES usuarios(id),
  ultima_atividade_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  alerta_em           TEXT,                   -- quando virou alerta de parada (limpa a cada atividade)
  fechado_em          TEXT,
  criado_em           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX oportunidades_empresa ON oportunidades (empresa_id, status, etapa_id);
CREATE INDEX oportunidades_cliente ON oportunidades (empresa_id, cliente_id);
CREATE INDEX oportunidades_paradas ON oportunidades (status, ultima_atividade_em);

CREATE TABLE tarefas (
  id                  TEXT PRIMARY KEY,
  empresa_id          TEXT NOT NULL REFERENCES empresas(id),
  titulo              TEXT NOT NULL,
  descricao           TEXT NOT NULL DEFAULT '',
  data                TEXT NOT NULL,          -- AAAA-MM-DD, horário de Brasília
  hora                TEXT,                   -- HH:MM ou nulo (dia todo)
  responsavel_id      TEXT NOT NULL REFERENCES usuarios(id),
  cliente_id          TEXT REFERENCES clientes(id) ON DELETE CASCADE,
  oportunidade_id     TEXT REFERENCES oportunidades(id) ON DELETE CASCADE,
  criado_por          TEXT REFERENCES usuarios(id),
  concluida_em        TEXT,
  lembrete_enviado_em TEXT,
  criado_em           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX tarefas_empresa_resp ON tarefas (empresa_id, responsavel_id, concluida_em, data);
CREATE INDEX tarefas_cliente ON tarefas (empresa_id, cliente_id);
CREATE INDEX tarefas_lembrete ON tarefas (data, concluida_em, lembrete_enviado_em);

-- Linha do tempo do cliente: tudo o que aconteceu, em ordem.
CREATE TABLE eventos (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  empresa_id      TEXT NOT NULL REFERENCES empresas(id),
  cliente_id      TEXT NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  oportunidade_id TEXT REFERENCES oportunidades(id) ON DELETE SET NULL,
  usuario_id      TEXT REFERENCES usuarios(id),
  tipo            TEXT NOT NULL,
  texto           TEXT NOT NULL,
  criado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX eventos_cliente ON eventos (empresa_id, cliente_id, id DESC);
