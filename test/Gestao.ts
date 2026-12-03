import assert from "node:assert/strict";
import { it } from "node:test";
import { network } from "hardhat";
import { getAddress, parseEther } from "viem";
import { getWalletProfile, listAdmins, listCampaignDonors, listInstitutions, listProposals, sendOperation } from "../frontend/gestao-dados.js";
import { donorEvents } from "../frontend/minhas-doacoes.js";

it("completa a gestão da fábrica, administração e prestação de contas", async () => {
  const connection = await network.create();
  try {
    const { viem } = connection;
    const client = await viem.getPublicClient();
    const [owner, admin, first, second, donor] = await viem.getWalletClients();
    const factory = await viem.deployContract("CampaignFactory");
    const eth = parseEther;
    const link = "https://example.org/comprovante.pdf";

    for (const institution of [first, second]) {
      assert.equal((await getWalletProfile(client, factory, institution.account.address)).role, "doador");
      await sendOperation(client, institution, factory, "registerInstitution", ["CNPJ", "cid-documentos"]);
      assert.deepEqual(await getWalletProfile(client, factory, institution.account.address), {
        role: "instituicao", cnpj: "CNPJ", documentsCid: "cid-documentos", institutionStatus: 1,
      });
    }
    const institutions = () => listInstitutions(client, factory);
    assert.deepEqual((await institutions()).map(({ status }) => status), [1, 1]);
    await assert.rejects(sendOperation(client, admin, factory, "verifyInstitution", [first.account.address]));
    await sendOperation(client, owner, factory, "setLimits", [2n, 2n, 3n]);
    assert.equal(await factory.read.maxActiveCampaigns(), 3n);

    for (const institution of [first, second]) {
      await sendOperation(client, owner, factory, "verifyInstitution", [institution.account.address]);
    }
    await sendOperation(client, owner, factory, "revokeInstitution", [second.account.address, "Atualizar documentos"]);
    assert.deepEqual((await institutions()).map(({ status }) => status), [2, 3]);
    await sendOperation(client, owner, factory, "verifyInstitution", [second.account.address]);

    await sendOperation(client, owner, factory, "registerAdmin", [admin.account.address]);
    for (const [wallet, role] of [[owner, "fabrica"], [admin, "admin"], [first, "instituicao"], [donor, "doador"]] as const) {
      assert.equal((await getWalletProfile(client, factory, wallet.account.address)).role, role);
    }
    await sendOperation(client, owner, factory, "registerAdmin", [second.account.address]);
    assert.deepEqual(await listAdmins(client, factory), [getAddress(admin.account.address), getAddress(second.account.address)]);
    assert.equal((await getWalletProfile(client, factory, second.account.address)).role, "instituicao");
    const participants = [first.account.address, second.account.address];
    await sendOperation(client, admin, factory, "proposeCampaign", [participants, [eth("5"), eth("5")]]);
    await sendOperation(client, first, factory, "approveProposal", [0n]);
    const invited = await listProposals(client, factory, first.account.address, "instituicao");
    assert.equal(invited[0].approvals, 1n);
    assert.equal((await factory.read.getAllCampaigns()).length, 0);
    assert.equal((await listProposals(client, factory, donor.account.address, "instituicao")).length, 0);
    await sendOperation(client, second, factory, "approveProposal", [0n]);
    const [proposal] = await listProposals(client, factory, admin.account.address, "admin");
    assert.equal(proposal.status, 2);
    const campaign = await viem.getContractAt("FundraisingCampaign", proposal.campaign);
    assert.deepEqual(await listCampaignDonors(client, campaign), []);

    await sendOperation(client, admin, factory, "proposeCampaign", [[first.account.address], [eth("2")]]);
    await sendOperation(client, first, factory, "approveProposal", [1n]);
    const olderRecipient = (await factory.read.getProposal([1n])).campaign;
    await sendOperation(client, admin, factory, "proposeCampaign", [[second.account.address], [eth("2")]]);
    await sendOperation(client, second, factory, "rejectProposal", [2n]);
    assert.equal((await factory.read.getProposal([2n])).status, 1);

    await campaign.write.donateToCampaign({ account: donor.account, value: eth("3") });
    await campaign.write.donateToCampaign({ account: donor.account, value: eth("5") });
    assert.deepEqual(await listCampaignDonors(client, campaign), [{ address: getAddress(donor.account.address), total: eth("8") }]);
    await sendOperation(client, admin, campaign, "allocateDonations", [first.account.address, eth("3")]);
    await sendOperation(client, admin, campaign, "allocateDonations", [second.account.address, eth("2")]);
    await sendOperation(client, first, campaign, "withdraw", [eth("1"), "Compra de alimentos"]);
    assert.equal((await campaign.read.getWithdrawal([0n])).receiptCid, "");
    await sendOperation(client, first, campaign, "registerReceipt", [0n, link]);
    assert.equal((await campaign.read.getWithdrawal([0n])).receiptCid, link);

    await sendOperation(client, admin, factory, "closeCampaign", [campaign.address]);
    assert.equal(await campaign.read.isActive(), false);
    assert.equal(await campaign.read.participantBalance([second.account.address]), eth("2"));
    assert.equal((await factory.read.getCampaignSummary([olderRecipient])).campaignBalance, eth("2"));
    assert.equal(await factory.read.reserve(), eth("1"));
    await sendOperation(client, donor, factory, "distributeReserve");
    assert.equal(await factory.read.reserve(), eth("1"));
    await sendOperation(client, second, campaign, "withdraw", [eth("2"), "Compra de livros"]);
    await sendOperation(client, second, campaign, "registerReceipt", [1n, link]);
    assert.equal(await campaign.read.participantBalance([second.account.address]), 0n);
    assert.equal((await campaign.read.getWithdrawal([1n])).participant, getAddress(second.account.address));
    const donations = await donorEvents(client, factory.address, factory.abi, campaign.abi, donor.account.address);
    assert.deepEqual(donations.map(({ args }) => args.amount), [eth("5"), eth("3")]);
  } finally {
    await connection.close();
  }
});
