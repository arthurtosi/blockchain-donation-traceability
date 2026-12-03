import { neon } from "@neondatabase/serverless";

export function openNeonStore(databaseUrl) {
  const sql = neon(databaseUrl);
  return {
    async readCampaign(rede, fabrica, campanha) {
      const [row] = await sql`SELECT nome, descricao, imagem FROM campanhas
        WHERE rede = ${rede} AND fabrica = ${fabrica} AND campanha = ${campanha}`;
      return row;
    },
    async saveCampaign(rede, fabrica, campanha, nome, descricao, imagem) {
      await sql`INSERT INTO campanhas (rede, fabrica, campanha, nome, descricao, imagem)
        VALUES (${rede}, ${fabrica}, ${campanha}, ${nome}, ${descricao}, ${imagem})
        ON CONFLICT (rede, fabrica, campanha) DO UPDATE SET
        nome = excluded.nome, descricao = excluded.descricao, imagem = excluded.imagem`;
    },
    async readRecord(hash) {
      const [row] = await sql`SELECT dados FROM registros WHERE hash = ${hash}`;
      return row?.dados;
    },
    async insertRecord(hash, text) {
      await sql`INSERT INTO registros (hash, dados) VALUES (${hash}, ${text}) ON CONFLICT (hash) DO NOTHING`;
    },
  };
}
