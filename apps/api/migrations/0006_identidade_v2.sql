-- Identidade visual v2 do Cellos: a cor padrão das empresas passa do Azul Oceano (#14324E) para o azul-marinho da logo nova.
-- Só muda quem nunca escolheu outra cor; quem personalizou continua igual.
UPDATE empresas SET cor = '#0A2A5C' WHERE upper(cor) = '#14324E';
