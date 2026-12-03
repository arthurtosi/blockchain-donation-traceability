import assert from "node:assert/strict";
import { once } from "node:events";
import { it } from "node:test";
import { network } from "hardhat";
import { parseEther } from "viem";
import { createTestApi, openBanco } from "../scripts/banco.js";
import { savePresentation } from "../frontend/apresentacao.js";

it("o admin salva a apresentação que o doador consulta pela API", async () => {
  const connection = await network.create();
  const db = openBanco(":memory:");
  const { viem } = connection;
  const [owner, admin, institution, donor] = await viem.getWalletClients();
  const client = await viem.getPublicClient();
  const factory = await viem.deployContract("CampaignFactory");
  await factory.write.registerInstitution(["CNPJ", "documentos"], { account: institution.account });
  await factory.write.verifyInstitution([institution.account.address], { account: owner.account });
  await factory.write.registerAdmin([admin.account.address], { account: owner.account });
  await factory.write.proposeCampaign([[institution.account.address], [parseEther("1")]], { account: admin.account });
  const server = createTestApi({ db, client, factory });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const endpoint = "http://127.0.0.1:" + (server.address() as { port: number }).port;
    const proposalUrl = endpoint + "/api/campanha?" + new URLSearchParams({
      rede: String(await client.getChainId()), fabrica: factory.address, proposta: "0",
    });
    const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==";
    const data = { nome: "Cestas", descricao: "Alimentos para a comunidade", imagem: image };
    assert.equal((await fetch(proposalUrl)).status, 404);
    await assert.rejects(savePresentation(proposalUrl, donor, data), /administração/);
    await savePresentation(proposalUrl, admin, data);
    assert.deepEqual(await (await fetch(proposalUrl)).json(), data);
    await factory.write.approveProposal([0n], { account: institution.account });
    const { campaign } = await factory.read.getProposal([0n]);
    const url = endpoint + "/api/campanha?" + new URLSearchParams({
      rede: String(await client.getChainId()), fabrica: factory.address, campanha: campaign,
    });
    assert.deepEqual(await (await fetch(url)).json(), data);
    await assert.rejects(savePresentation(url, donor, data), /administração/);
    await savePresentation(url, admin, data);
    assert.deepEqual(await (await fetch(url)).json(), data);
    await savePresentation(url, admin, { ...data, nome: "Cestas para a Vila", imagem: "" });
    assert.deepEqual(await (await fetch(url)).json(), { ...data, nome: "Cestas para a Vila", imagem: "" });
  } finally {
    server.close();
    db.close();
    await connection.close();
  }
});
