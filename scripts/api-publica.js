import { createPublicClient, http, isAddress } from "viem";
import { sepolia } from "viem/chains";
import artifact from "../artifacts/contracts/CampaignFactory.sol/CampaignFactory.json" with { type: "json" };
import { createCampaignHandler } from "./api-campanhas.js";
import { openNeonStore } from "./banco-neon.js";

const { DATABASE_URL, CAIXA_FACTORY_ADDRESS, SEPOLIA_RPC_URL } = process.env;
const client = createPublicClient({
  chain: sepolia,
  transport: http(SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com", { retryCount: 0, timeout: 5_000 }),
});

const handler = DATABASE_URL && isAddress(CAIXA_FACTORY_ADDRESS ?? "") && createCampaignHandler({
  client,
  abi: artifact.abi,
  store: openNeonStore(DATABASE_URL),
  factoryAddress: CAIXA_FACTORY_ADDRESS,
  factoryStartBlock: BigInt(process.env.CAIXA_FACTORY_BLOCK || "0"),
});

export default async function api(request, response) {
  if (handler) return handler(request, response);
  response.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify({ erro: "A API ainda precisa da configuração de fábrica e banco." }));
}
