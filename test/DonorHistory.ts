import assert from "node:assert/strict";
import { it } from "node:test";
import { network } from "hardhat";
import { parseEther } from "viem";
import { donorEvents } from "../frontend/minhas-doacoes.js";

it("lista apenas doações da carteira, inclusive em campanha encerrada", async () => {
  const { viem } = await network.create();
  const [owner, admin, institution, donor, other] = await viem.getWalletClients();
  const factory = await viem.deployContract("CampaignFactory");
  await factory.write.registerInstitution(["cnpj", "cid"], { account: institution.account });
  await factory.write.verifyInstitution([institution.account.address], { account: owner.account });
  await factory.write.registerAdmin([admin.account.address], { account: owner.account });
  await factory.write.proposeCampaign([[institution.account.address], [parseEther("5")]], { account: admin.account });
  await factory.write.approveProposal([0n], { account: institution.account });
  const campaign = await viem.getContractAt("FundraisingCampaign", (await factory.read.getProposal([0n])).campaign);
  await campaign.write.donateToCampaign({ account: donor.account, value: parseEther("1") });
  await campaign.write.donateToCampaign({ account: other.account, value: parseEther("2") });
  await factory.write.closeCampaign([campaign.address], { account: admin.account });
  const client = await viem.getPublicClient();
  const events = await donorEvents(client, factory.address, factory.abi, campaign.abi, donor.account.address);
  assert.equal(events.length, 1);
  assert.equal(events[0].args.amount, parseEther("1"));
  assert.equal(events[0].address.toLowerCase(), campaign.address.toLowerCase());
  assert.deepEqual(await donorEvents(client, factory.address, factory.abi, campaign.abi, owner.account.address), []);
});
