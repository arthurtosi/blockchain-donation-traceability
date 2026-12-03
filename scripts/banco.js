import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { createCampaignHandler } from "./api-campanhas.js";

export function openBanco(path = "local-data/campanhas.sqlite") {
  if (path === "local-data/campanhas.sqlite") mkdirSync("local-data", { recursive: true });
  const banco = new DatabaseSync(path);
  banco.exec(`
  PRAGMA busy_timeout = 5000;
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
  `);
  return banco;
}

export function createTestApi({ db, client, factory }) {
  const lookup = db.prepare("SELECT nome, descricao, imagem FROM campanhas WHERE rede = ? AND fabrica = ? AND campanha = ?");
  const save = db.prepare(`INSERT INTO campanhas (rede, fabrica, campanha, nome, descricao, imagem)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (rede, fabrica, campanha) DO UPDATE SET
    nome = excluded.nome, descricao = excluded.descricao, imagem = excluded.imagem`);
  const lookupRecord = db.prepare("SELECT dados FROM registros WHERE hash = ?");
  const insertRecord = db.prepare("INSERT OR IGNORE INTO registros (hash, dados) VALUES (?, ?)");
  return createServer(createCampaignHandler({
    client, abi: factory.abi, factoryAddress: factory.address,
    store: {
      readCampaign: (...key) => lookup.get(...key),
      saveCampaign: (...values) => save.run(...values),
      readRecord: (hash) => lookupRecord.get(hash)?.dados,
      insertRecord: (hash, text) => insertRecord.run(hash, text),
    },
  }));
}
