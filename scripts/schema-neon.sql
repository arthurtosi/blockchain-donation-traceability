CREATE TABLE IF NOT EXISTS campanhas (
  rede INTEGER NOT NULL,
  fabrica TEXT NOT NULL,
  campanha TEXT NOT NULL,
  nome TEXT NOT NULL,
  descricao TEXT NOT NULL,
  imagem TEXT NOT NULL,
  PRIMARY KEY (rede, fabrica, campanha)
);

CREATE TABLE IF NOT EXISTS registros (
  hash TEXT PRIMARY KEY,
  dados TEXT NOT NULL
);
