import { BaseError } from "viem";

export function read(client, contract, functionName, ...args) {
  return client.readContract({ address: contract.address, abi: contract.abi, functionName, args });
}

export function sameAddress(a, b) {
  return a.toLowerCase() === b.toLowerCase();
}

export async function contractEvents(client, filter, fromBlock = 0n) {
  const latest = await client.getBlockNumber();
  const events = [];
  // shortcut: consulta eventos em lotes; usar um indexador quando o histórico crescer.
  for (let first = fromBlock; first <= latest; first += 2_000n) {
    const last = first + 1_999n;
    const chunk = await client.getContractEvents({
      ...filter, fromBlock: first, toBlock: last < latest ? last : latest,
    });
    events.push(...chunk);
  }
  return events;
}

export async function listInstitutions(client, factory, fromBlock = 0n) {
  const events = await contractEvents(client, {
    address: factory.address, abi: factory.abi, eventName: "InstitutionRegistered", strict: true,
  }, fromBlock);
  return Promise.all(events.map(async ({ args: { institution: address } }) => {
    const [cnpj, documentsCid, status] = await read(client, factory, "institutions", address);
    return { address, cnpj, documentsCid, status };
  }));
}

export async function listAdmins(client, factory, fromBlock = 0n) {
  const events = await contractEvents(client, {
    address: factory.address, abi: factory.abi, eventName: "AdminRegistered", strict: true,
  }, fromBlock);
  return events.map(({ args }) => args.admin);
}

export async function listCampaignDonors(client, campaign, fromBlock = 0n) {
  const events = await contractEvents(client, {
    ...campaign, eventName: "DonationReceived", strict: true,
  }, fromBlock);
  const totals = new Map();
  for (const { args: { donor, amount } } of events) {
    const key = donor.toLowerCase();
    const previous = totals.get(key);
    totals.set(key, { address: donor, total: (previous?.total ?? 0n) + amount });
  }
  return Array.from(totals.values());
}

export async function listProposals(client, factory, account, role) {
  const count = await read(client, factory, "getProposalsCount");
  const proposals = await Promise.all(Array.from({ length: Number(count) }, async (_, index) => {
    const id = BigInt(index);
    return { id, ...await read(client, factory, "getProposal", id) };
  }));
  return proposals.reverse().filter(({ admin, participants }) => role === "admin"
    ? sameAddress(admin, account)
    : participants.some((address) => sameAddress(address, account)));
}

export async function sendOperation(client, wallet, contract, functionName, args = [], onHash = () => {}) {
  const account = wallet.account?.address;
  if (!account) throw new Error("Conecte a carteira.");
  if (await wallet.getChainId() !== await client.getChainId()) {
    const network = client.chain?.name;
    throw new Error(network ? "Selecione a rede " + network + " na carteira." : "Selecione a rede da aplicação na carteira.");
  }
  const { request } = await client.simulateContract({
    address: contract.address, abi: contract.abi, functionName, args, account,
  });
  const hash = await wallet.writeContract(request);
  onHash(hash);
  return client.waitForTransactionReceipt({ hash, timeout: 60_000 });
}

export function transactionErrorMessage(error) {
  const hasCause = (matches) => error instanceof BaseError ? error.walk(matches) : matches(error);
  if (hasCause((cause) => cause?.name === "UserRejectedRequestError" || cause?.code === 4001)) {
    return "Você recusou a solicitação na carteira.";
  }
  if (hasCause((cause) => cause?.data?.errorName === "AdminAlreadyRegistered")) {
    return "Essa carteira já está cadastrada como admin nesta fábrica.";
  }
  if (hasCause((cause) => cause?.name === "NonceTooHighError" || cause?.name === "NonceTooLowError"
    || /\bnonce too (high|low)\b/i.test(cause?.details ?? cause?.message ?? ""))) {
    return "O nonce não bate com o esperado pela rede. Confira a atividade na carteira antes de tentar novamente.";
  }
  return error.shortMessage || error.message || "Não foi possível concluir a transação.";
}

export const roleNames = {
  doador: "Doador",
  instituicao: "Instituição",
  admin: "Admin de campanha",
  fabrica: "Dono da fábrica",
};

export const institutionStates = ["Sem cadastro", "Pendente", "Verificada", "Revogada"];

export async function getWalletProfile(client, factory, account) {
  const [owner, isAdmin, institution] = await Promise.all([
    read(client, factory, "owner"),
    read(client, factory, "isRegisteredAdmin", account),
    read(client, factory, "institutions", account),
  ]);
  const [cnpj, documentsCid, institutionStatus] = institution;
  if (sameAddress(owner, account)) return { role: "fabrica" };
  if (institutionStatus !== 0) return { role: "instituicao", cnpj, documentsCid, institutionStatus };
  return { role: isAdmin ? "admin" : "doador" };
}
