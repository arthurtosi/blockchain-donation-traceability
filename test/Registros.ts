import assert from "node:assert/strict";
import { once } from "node:events";
import { it } from "node:test";
import { network } from "hardhat";
import { parseEther, getAddress } from "viem";
import { createTestApi, openBanco } from "../scripts/banco.js";
import { buildRecord, getRecord, recordContext, recordHash, saveRecord } from "../frontend/registros.js";
import { sendOperation } from "../frontend/gestao-dados.js";
import { institutionInfo } from "../frontend/identidade.js";

it("registra cadastro e comprovante e detecta se o conteúdo foi alterado no banco", async () => {
  const connection = await network.create();
  const db = openBanco(":memory:");
  const { viem } = connection;
  const [owner, admin, institution, donor] = await viem.getWalletClients();
  const client = await viem.getPublicClient();
  const factory = await viem.deployContract("CampaignFactory");
  const chainId = await client.getChainId();
  const server = createTestApi({ db, client, factory });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const endpoint = "http://127.0.0.1:" + (server.address() as { port: number }).port + "/api/registro";
    const institutionContext = recordContext(chainId, factory.address, institution.account.address);
    const cadastro = buildRecord("instituicao", institutionContext, { nome: "Banco de Alimentos", cnpj: "CNPJ-DEMO", cidade: "Vitória" });
    const cadastroRef = await saveRecord(cadastro, endpoint);
    assert.equal(cadastroRef, await recordHash(cadastro));
    await sendOperation(client, institution, factory, "registerInstitution", ["CNPJ-DEMO", cadastroRef]);
    const [, onChainCadastro, status] = await factory.read.institutions([institution.account.address]);
    assert.equal(status, 1);
    assert.equal((await getRecord(onChainCadastro, "instituicao", institutionContext, endpoint)).nome, "Banco de Alimentos");
    assert.equal((await institutionInfo(client, factory, institution.account.address, endpoint)).name, "Banco de Alimentos");

    await sendOperation(client, owner, factory, "verifyInstitution", [institution.account.address]);
    await sendOperation(client, owner, factory, "registerAdmin", [admin.account.address]);
    await sendOperation(client, admin, factory, "proposeCampaign", [[institution.account.address], [parseEther("5")]]);
    await sendOperation(client, institution, factory, "approveProposal", [0n]);
    const campaign = await viem.getContractAt("FundraisingCampaign", (await factory.read.getProposal([0n])).campaign);
    await campaign.write.donateToCampaign({ account: donor.account, value: parseEther("2") });
    await sendOperation(client, admin, campaign, "allocateDonations", [institution.account.address, parseEther("2")]);
    await sendOperation(client, institution, campaign, "withdraw", [parseEther("1"), "Compra de cestas"]);
    const receiptContext = recordContext(chainId, factory.address, institution.account.address, campaign.address, 0n);
    const comprovante = buildRecord("comprovante", receiptContext, {
      compra: "20 cestas", data: "2026-12-02", local: "Vitória", comunidade: "Comunidade X",
    });
    const receiptRef = await saveRecord(comprovante, endpoint);
    assert.equal(await saveRecord(comprovante, endpoint), receiptRef);
    assert.equal((await campaign.read.getWithdrawal([0n])).receiptCid, "");
    await sendOperation(client, institution, campaign, "registerReceipt", [0n, receiptRef]);
    const withdrawal = await campaign.read.getWithdrawal([0n]);
    assert.equal(getAddress(withdrawal.participant), getAddress(institution.account.address));
    assert.equal((await getRecord(withdrawal.receiptCid, "comprovante", receiptContext, endpoint)).compra, "20 cestas");
    await assert.rejects(getRecord(receiptRef, "comprovante", { ...receiptContext, saque: "1" }, endpoint), /saque ou carteira/);
    db.prepare("UPDATE registros SET dados = ? WHERE hash = ?").run(comprovante.replace("20 cestas", "30 cestas"), receiptRef);
    await assert.rejects(getRecord(withdrawal.receiptCid, "comprovante", receiptContext, endpoint), /não corresponde/);
    assert.equal(await (await fetch(endpoint + "?hash=" + receiptRef)).text(), comprovante.replace("20 cestas", "30 cestas"));
    db.prepare("UPDATE registros SET dados = ? WHERE hash = ?").run(cadastro.replace("Banco de Alimentos", "Nome adulterado"), cadastroRef);
    const fallback = await institutionInfo(client, factory, institution.account.address, endpoint);
    assert.equal(fallback.name, "CNPJ-DEMO");
    assert.equal(fallback.verified, false);
  } finally {
    server.close();
    db.close();
    await connection.close();
  }
});
