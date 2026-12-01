-- Fase A: fundação multiempresa.
-- Regra de ouro: toda tabela de dados de cliente tem empresa_id, e toda consulta da API filtra por ele.

CREATE TABLE empresas (
  id              TEXT PRIMARY KEY,
  nome            TEXT NOT NULL,
  slug            TEXT NOT NULL UNIQUE,
  plano           TEXT NOT NULL DEFAULT 'essencial' CHECK (plano IN ('essencial', 'profissional', 'integrado')),
  status          TEXT NOT NULL DEFAULT 'ativa' CHECK (status IN ('ativa', 'suspensa')),
  cor             TEXT NOT NULL DEFAULT '#111111',
  logo_url        TEXT,
  textos_proposta TEXT NOT NULL DEFAULT '{}',
  criado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Pessoa (uma por telefone). Pode participar de várias empresas.
CREATE TABLE usuarios (
  id        TEXT PRIMARY KEY,
  telefone  TEXT NOT NULL UNIQUE,
  nome      TEXT NOT NULL,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Vínculo pessoa x empresa, com o papel dela ali.
CREATE TABLE membros (
  empresa_id  TEXT NOT NULL REFERENCES empresas(id),
  usuario_id  TEXT NOT NULL REFERENCES usuarios(id),
  papel       TEXT NOT NULL CHECK (papel IN ('dono', 'gestor', 'vendedor')),
  ativo       INTEGER NOT NULL DEFAULT 1,
  codigo_omie INTEGER,
  criado_em   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (empresa_id, usuario_id)
);
CREATE INDEX membros_usuario ON membros (usuario_id);

-- Quem fez o quê. empresa_id nulo = ação no painel FloripaShort.
CREATE TABLE auditoria (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  empresa_id TEXT,
  usuario_id TEXT,
  acao       TEXT NOT NULL,
  detalhes   TEXT NOT NULL DEFAULT '{}',
  criado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX auditoria_empresa ON auditoria (empresa_id, id DESC);
