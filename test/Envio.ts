import assert from "node:assert/strict";
import { it } from "node:test";
import { network } from "hardhat";
import { createWalletClient, custom } from "viem";
import { sendOperation, transactionErrorMessage } from "../frontend/gestao-dados.js";

it("deixa a carteira definir o nonce da transação", async () => {
  const connection = await network.create();
  try {
    const { viem, provider } = connection;
    const client = await viem.getPublicClient();
    const [owner, institution] = await viem.getWalletClients();
    const factory = await viem.deployContract("CampaignFactory");
    await factory.write.registerInstitution(["CNPJ", "referencia"], { account: institution.account });
    const expected = await client.getTransactionCount({ address: owner.account.address, blockTag: "pending" });
    const wallet = createWalletClient({
      account: owner.account.address,
      chain: client.chain,
      transport: custom({
        request({ method, params }) {
          if (method === "eth_sendTransaction") {
            const [transaction] = params;
            assert.equal(transaction.nonce, undefined);
          }
          return provider.request({ method, params });
        },
      }),
    });
    const receipt = await sendOperation(client, wallet, factory, "verifyInstitution", [institution.account.address]);
    assert.equal(receipt.status, "success");
    const transaction = await client.getTransaction({ hash: receipt.transactionHash });
    assert.equal(transaction.nonce, expected);
    assert.equal((await factory.read.institutions([institution.account.address]))[2], 2);
  } finally {
    await connection.close();
  }
});

it("distingue erro de nonce de um cadastro de admin repetido", async () => {
  const connection = await network.create();
  try {
    const { viem } = connection;
    const client = await viem.getPublicClient();
    const [owner, admin] = await viem.getWalletClients();
    const factory = await viem.deployContract("CampaignFactory");
    const address = admin.account.address;
    const nonce = await client.getTransactionCount({ address: owner.account.address, blockTag: "pending" });

    await assert.rejects(factory.write.registerAdmin([address], { nonce: nonce + 1 }), (error) => {
      assert.match(transactionErrorMessage(error), /nonce.*rede/i);
      return true;
    });
    assert.equal(await factory.read.isRegisteredAdmin([address]), false);

    const receipt = await sendOperation(client, owner, factory, "registerAdmin", [address]);
    assert.equal(receipt.status, "success");
    await assert.rejects(sendOperation(client, owner, factory, "registerAdmin", [address]), (error) => {
      assert.equal(transactionErrorMessage(error), "Essa carteira já está cadastrada como admin nesta fábrica.");
      return true;
    });
    assert.equal(await client.getTransactionCount({ address: owner.account.address, blockTag: "pending" }), nonce + 1);
  } finally {
    await connection.close();
  }
});
