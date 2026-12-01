-- Identidade visual do Cellos: a cor padrão das empresas passa de preto (#111111) para o Azul Oceano.
-- Só muda quem nunca escolheu outra cor; quem personalizou continua igual.
UPDATE empresas SET cor = '#14324E' WHERE lower(cor) = '#111111';
