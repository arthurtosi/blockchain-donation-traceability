import { contractEvents } from "./gestao-dados.js";

export async function donorEvents(client, factory, factoryAbi, campaignAbi, donor, fromBlock = 0n) {
  const campaigns = await client.readContract({ address: factory, abi: factoryAbi, functionName: "getAllCampaigns" });
  // shortcut: consulta todos os contratos desde o bloco inicial; usar indexador se o volume crescer.
  const results = await Promise.all(campaigns.map((address) => contractEvents(client, {
    address, abi: campaignAbi, eventName: "DonationReceived", args: { donor },
  }, fromBlock)));
  return results.flat().sort((a, b) => a.blockNumber === b.blockNumber
    ? b.logIndex - a.logIndex
    : a.blockNumber > b.blockNumber ? -1 : 1);
}
