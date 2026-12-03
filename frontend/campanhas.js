import { createPublicClient, createWalletClient, custom, formatEther, getAddress, http, isAddress, parseEther } from "viem";
import { chain, factoryAddress, factoryStartBlock, rpcUrl, selectNetworkMessage } from "./ambiente.js";
import { receiptUrl } from "./recibo.js";
import { isRecordReference, recordContext, recordDetails } from "./registros.js";
import { donorEvents } from "./minhas-doacoes.js";
import { setupManagement } from "./gestao.js";
import { contractEvents, getWalletProfile, institutionStates, read, roleNames, transactionErrorMessage } from "./gestao-dados.js";
import { campaignApiUrl, imageSource } from "./apresentacao.js";
import { addressDetails, institutionInfo, shortAddress } from "./identidade.js";
import { abi } from "../artifacts/contracts/CampaignFactory.sol/CampaignFactory.json";
import campaignArtifact from "../artifacts/contracts/FundraisingCampaign.sol/FundraisingCampaign.json";

const status = document.getElementById("status");
const catalog = document.getElementById("campanhas");
const template = document.getElementById("cartao-campanha");
const params = new URLSearchParams(location.search);
const address = factoryAddress;
const selected = params.get("campanha");
const mine = params.has("minhas");
const profile = params.has("perfil");
const management = params.has("gestao");
const enrollment = params.get("cadastro") === "instituicao";
let walletAccount;
let walletChain;
let walletProfile;
let donationAvailable = false;
let walletRevision = 0;
const client = createPublicClient({
  chain,
  transport: http(rpcUrl, { retryCount: 0, timeout: 4_000 }),
});

function formatAmount(wei) {
  return formatEther(wei).replace(".", ",") + " ETH";
}

async function presentation(factory, campaign) {
  try {
    const response = await fetch(campaignApiUrl(chain.id, factory, campaign), { signal: AbortSignal.timeout(4000) });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("API indisponível");
    return await response.json();
  } catch {
    return null;
  }
}

function fillImage(image, data) {
  const source = imageSource(data?.imagem);
  if (!source) return;
  image.src = source;
  image.alt = "Imagem da campanha " + data.nome;
  image.hidden = false;
  image.addEventListener("error", () => { image.hidden = true; }, { once: true });
}

function campaignCard(summary, data) {
  const card = template.content.cloneNode(true);
  const address = summary.campaign;
  const fields = {
    title: data?.nome ?? "Campanha " + shortAddress(address),
    description: data?.descricao ?? "Informações de apresentação indisponíveis.",
    goal: formatAmount(summary.campaignGoal),
    covered: formatAmount(summary.campaignGoal - summary.remainingToFund),
    remaining: formatAmount(summary.remainingToFund),
    address,
  };
  for (const [name, value] of Object.entries(fields)) {
    card.querySelector('[data-field="' + name + '"]').textContent = value;
  }
  const query = new URLSearchParams({ campanha: address });
  card.querySelector("a").href = "/campanhas/?" + query;
  fillImage(card.querySelector('[data-field="image"]'), data);
  return card;
}

async function renderMyDonations(factory, account) {
  const revision = ++walletRevision;
  const status = document.getElementById("mine-status");
  const list = document.getElementById("mine-list");
  list.replaceChildren();
  if (!account) { status.textContent = "Conecte sua carteira para consultar suas doações."; return; }
  if (walletChain !== chain.id) { status.textContent = selectNetworkMessage; return; }
  if (!walletProfile) { status.textContent = "Consultando o perfil da carteira…"; return; }
  if (walletProfile.role !== "doador") {
    status.textContent = "Esta área é destinada a carteiras com perfil de doador.";
    return;
  }
  status.textContent = "Consultando suas doações…";
  try {
    const events = await donorEvents(client, factory, abi, campaignArtifact.abi, account, factoryStartBlock);
    const names = new Map(await Promise.all([...new Set(events.map((event) => event.address))].map(async (campaign) =>
      [campaign, (await presentation(factory, campaign))?.nome ?? "Campanha " + shortAddress(campaign)])));
    if (revision !== walletRevision) return;
    const total = events.reduce((sum, event) => sum + event.args.amount, 0n);
    status.textContent = events.length ? "Total doado: " + formatAmount(total) + " · " + events.length + (events.length === 1 ? " doação" : " doações") : "Esta carteira ainda não fez doações nesta fábrica.";
    list.replaceChildren(...events.map((event) => {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = "/campanhas/?" + new URLSearchParams({ campanha: event.address });
      link.textContent = names.get(event.address);
      const value = document.createElement("strong");
      value.textContent = formatAmount(event.args.amount);
      const hash = document.createElement("span");
      hash.textContent = "Transação: " + event.transactionHash;
      item.append(link, value, hash);
      return item;
    }));
  } catch (error) {
    if (revision !== walletRevision) return;
    status.textContent = "Não foi possível consultar seu histórico. Recarregue a página.";
    console.error(error);
  }
}

async function renderProfile(factory, account) {
  const revision = ++walletRevision;
  const status = document.getElementById("profile-status");
  const content = document.getElementById("profile-content");
  content.hidden = true;
  if (!walletProfile) {
    status.textContent = !account ? "Conecte sua carteira no topo."
      : walletChain !== chain.id ? selectNetworkMessage
      : "Consultando o perfil da carteira…";
    return;
  }
  status.textContent = "Consultando sua carteira…";
  const { role, cnpj, institutionStatus } = walletProfile;
  try {
    const contract = { address: factory, abi };
    const [balance, activeCount] = await Promise.all([
      client.getBalance({ address: account }),
      role === "admin" ? read(client, contract, "activeCampaignsOfAdmin", account)
        : role === "instituicao" ? read(client, contract, "activeCampaignsOfParticipant", account) : null,
    ]);
    if (revision !== walletRevision) return;
    document.getElementById("profile-address").textContent = account;
    document.getElementById("profile-balance").textContent = formatAmount(balance);
    document.getElementById("profile-role").textContent = roleNames[role];
    const detail = document.getElementById("profile-role-detail");
    const active = activeCount === null ? "" : activeCount + (activeCount === 1n ? " campanha ativa" : " campanhas ativas");
    detail.textContent = role === "instituicao" ? institutionStates[institutionStatus] + " · " + cnpj + " · " + active : active;
    const area = document.getElementById("profile-area");
    area.href = "/campanhas/?" + new URLSearchParams({ [role === "doador" ? "minhas" : "gestao"]: "1" });
    area.textContent = role === "doador" ? "Minhas doações" : "Abrir minha área";
    const enroll = document.getElementById("profile-enroll");
    enroll.hidden = role !== "doador";
    enroll.href = "/campanhas/?" + new URLSearchParams({ cadastro: "instituicao" });
    content.hidden = false;
    status.textContent = "";
  } catch (error) {
    if (revision !== walletRevision) return;
    status.textContent = "Não foi possível consultar sua carteira.";
    console.error(error);
  }
}

function renderDonationAccess() {
  if (!donationAvailable) return;
  const donor = walletProfile?.role === "doador";
  document.getElementById("donation").hidden = !donor;
  document.getElementById("donation-unavailable").textContent = donor ? ""
    : walletProfile ? "As doações são feitas pelo perfil de doador."
    : "Conecte uma carteira de doador para doar.";
}

function setupWallet(factory, updateManagement) {
  const button = document.getElementById("wallet-button");
  const status = document.getElementById("wallet-status");
  const mineLink = document.getElementById("my-link");
  const managementLink = document.getElementById("management-link");
  const provider = window.ethereum;
  let connectionRevision = 0;
  const url = (options) => "/campanhas/?" + new URLSearchParams(options);
  mineLink.href = url({ minhas: "1" });
  managementLink.href = url({ gestao: "1" });

  function renderWallet() {
    mineLink.hidden = walletProfile?.role !== "doador";
    managementLink.hidden = !walletProfile || walletProfile.role === "doador";
    if (!managementLink.hidden) managementLink.textContent = roleNames[walletProfile.role];
    renderDonationAccess();
    if (updateManagement) return updateManagement(walletAccount, walletProfile);
    if (mine) return renderMyDonations(factory, walletAccount);
    if (profile) return renderProfile(factory, walletAccount);
  }

  async function refresh() {
    const revision = ++connectionRevision;
    walletProfile = undefined;
    void renderWallet();
    try {
      const [accounts, chainId] = await Promise.all([
        provider.request({ method: "eth_accounts" }),
        provider.request({ method: "eth_chainId" }),
      ]);
      if (revision !== connectionRevision) return;
      walletAccount = accounts[0];
      walletChain = Number(chainId);
      button.textContent = walletAccount ? shortAddress(walletAccount) : "Conectar carteira";
      button.title = walletAccount ? "Meu perfil · " + walletAccount : "Conectar MetaMask";
      button.setAttribute("aria-label", walletAccount ? "Meu perfil " + shortAddress(walletAccount) : "Conectar carteira");
      status.textContent = walletAccount && walletChain !== chain.id ? selectNetworkMessage : "";
      if (walletAccount && walletChain === chain.id) {
        const nextProfile = await getWalletProfile(client, { address: factory, abi }, walletAccount);
        if (revision !== connectionRevision) return;
        walletProfile = nextProfile;
      }
      await renderWallet();
    } catch {
      if (revision === connectionRevision) status.textContent = "Não foi possível consultar o perfil da carteira.";
    }
  }

  button.addEventListener("click", async () => {
    if (walletAccount) {
      if (profile) await refresh();
      else location.assign(url({ perfil: "1" }));
      return;
    }
    if (!provider) { status.textContent = "Instale ou abra a MetaMask para conectar sua carteira."; return; }
    try {
      await provider.request({ method: "eth_requestAccounts" });
      await refresh();
    } catch (error) {
      status.textContent = error.code === 4001 ? "Conexão recusada na carteira." : "Não foi possível conectar a carteira.";
    }
  });
  if (provider) {
    provider.on("accountsChanged", refresh);
    provider.on("chainChanged", refresh);
    void refresh();
  }
}

function setupDonation(factory, campaign, institutions) {
  const form = document.getElementById("donation");
  const amount = document.getElementById("amount");
  const consent = document.getElementById("consent");
  const button = document.getElementById("donate");
  const message = document.getElementById("donation-status");
  const campaignContract = { address: campaign, abi: campaignArtifact.abi };
  let pending = false;
  const pendingKey = "doacao:" + chain.id + ":" + factory.toLowerCase() + ":" + campaign.toLowerCase();

  donationAvailable = true;
  renderDonationAccess();
  const previousHash = sessionStorage.getItem(pendingKey);
  if (previousHash) {
    pending = true;
    button.disabled = true;
    message.textContent = "Transação enviada: " + previousHash + ". Consultando confirmação…";
    client.getTransactionReceipt({ hash: previousHash }).then((receipt) => {
      sessionStorage.removeItem(pendingKey);
      pending = false;
      button.disabled = false;
      message.textContent = receipt.status === "success"
        ? "Doação confirmada: " + previousHash
        : "A transação foi revertida. Confira o saldo antes de tentar novamente.";
    }).catch(() => {
      message.textContent = "Transação enviada: " + previousHash + ". A confirmação ainda não foi verificada. Consulte a carteira antes de tentar novamente.";
    });
  }
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (pending) return;
    const input = amount.value.trim().replace(",", ".");
    if (!/^(?:\d+(?:\.\d{1,18})?|\.\d{1,18})$/.test(input) || parseEther(input) <= 0n) {
      message.textContent = "Informe um valor em ETH maior que zero, com até 18 casas decimais.";
      amount.focus();
      return;
    }
    if (!consent.checked) {
      message.textContent = "Confirme que está ciente da redistribuição.";
      consent.focus();
      return;
    }
    if (!window.ethereum) {
      message.textContent = "Instale ou abra uma carteira compatível para conectar.";
      return;
    }

    pending = true;
    button.disabled = true;
    let hash;
    try {
      const wallet = createWalletClient({ chain, transport: custom(window.ethereum) });
      const [account] = await wallet.requestAddresses();
      if (!account) throw new Error("Nenhuma conta foi conectada.");
      if (await wallet.getChainId() !== chain.id) throw new Error(selectNetworkMessage);
      const { role } = await getWalletProfile(client, { address: factory, abi }, account);
      if (role !== "doador") throw new Error("Selecione a carteira de doador para continuar.");
      const value = parseEther(input);
      const summary = await client.readContract({ address: factory, abi, functionName: "getCampaignSummary", args: [campaign] });
      if (!summary.isActive) throw new Error("Esta campanha foi encerrada e não recebe mais doações.");
      if (summary.remainingToFund < value) {
        throw new Error("O valor ultrapassa o que falta para a meta. Disponível: " + formatAmount(summary.remainingToFund) + ".");
      }
      const { request } = await client.simulateContract({ ...campaignContract, functionName: "donateToCampaign", account, value });
      message.textContent = "Confirme a doação na sua carteira.";
      hash = await wallet.writeContract(request);
      sessionStorage.setItem(pendingKey, hash);
      message.textContent = "Transação enviada. Aguardando confirmação: " + hash;
      const receipt = await client.waitForTransactionReceipt({ hash, timeout: 60_000 });
      sessionStorage.removeItem(pendingKey);
      if (receipt.status !== "success") throw new Error("A transação foi revertida. Atualize a página e confira o saldo.");
      message.textContent = "Doação confirmada: " + hash;
      try {
        const updated = await client.readContract({ address: factory, abi, functionName: "getCampaignSummary", args: [campaign] });
        document.getElementById("detail-covered").textContent = formatAmount(updated.campaignGoal - updated.remainingToFund);
        document.getElementById("detail-remaining").textContent = formatAmount(updated.remainingToFund);
        amount.value = "";
        consent.checked = false;
        await loadHistory(campaign, institutions);
        if (!updated.isActive || updated.remainingToFund === 0n) {
          button.textContent = "Campanha sem doações disponíveis";
        } else {
          pending = false;
          button.disabled = false;
        }
      } catch {
        message.textContent += ". Não foi possível atualizar os valores. Recarregue a página.";
      }
    } catch (error) {
      if (hash && !error.message?.includes("transação foi revertida")) {
        message.textContent = "Transação enviada: " + hash + ". A confirmação ainda não foi verificada. Consulte a carteira antes de tentar novamente.";
      } else {
        message.textContent = transactionErrorMessage(error);
      }
      console.error(error);
    } finally {
      if (!hash || message.textContent.startsWith("A transação foi revertida")) {
        pending = false;
        button.disabled = false;
      }
    }
  });
}

async function loadHistory(campaign, institutions) {
  const list = document.getElementById("history-list");
  const status = document.getElementById("history-status");
  try {
    const events = await contractEvents(client, { address: campaign, abi: campaignArtifact.abi }, factoryStartBlock);
    const entries = events.filter((event) =>
      ["DonationReceived", "DonationsAllocated", "Withdrawn", "ReceiptRegistered", "RedistributionReceived", "CampaignClosed"].includes(event.eventName),
    ).reverse();
    const withdrawals = await Promise.all(entries.map(async (event) => {
      if (event.eventName !== "Withdrawn") return null;
      try {
        return await client.readContract({ address: campaign, abi: campaignArtifact.abi, functionName: "getWithdrawal", args: [event.args.withdrawalId] });
      } catch {
        return null;
      }
    }));
    list.replaceChildren(...entries.map((event, index) => {
      const item = document.createElement("li");
      const title = document.createElement("strong");
      const detail = document.createElement("span");
      const args = event.args;
      let wallet;
      if (event.eventName === "DonationReceived") {
        title.textContent = "Doação recebida · " + formatAmount(args.amount);
        detail.textContent = "Doador: " + shortAddress(args.donor);
        wallet = args.donor;
      } else if (event.eventName === "DonationsAllocated") {
        title.textContent = "Alocação para instituição · " + formatAmount(args.amount);
        detail.textContent = "Instituição: " + (institutions.get(args.participant.toLowerCase())?.name ?? shortAddress(args.participant));
        wallet = args.participant;
      } else if (event.eventName === "Withdrawn") {
        title.textContent = "Saque · " + formatAmount(args.amount);
        detail.textContent = args.description + " · Instituição: " + (institutions.get(args.participant.toLowerCase())?.name ?? shortAddress(args.participant));
        wallet = args.participant;
      } else if (event.eventName === "ReceiptRegistered") {
        title.textContent = "Comprovante registrado · saque " + args.withdrawalId;
        detail.textContent = isRecordReference(args.receiptCid) ? "Disponível no saque correspondente." : "Referência: " + args.receiptCid;
      } else if (event.eventName === "RedistributionReceived") {
        title.textContent = "Redistribuição recebida · " + formatAmount(args.amount);
      } else {
        title.textContent = "Campanha encerrada";
        detail.textContent = "Caixa geral enviado à fábrica: " + formatAmount(args.generalBalanceSentToFactory);
      }
      item.append(title, detail);
      if (wallet) item.append(addressDetails(wallet));
      if (event.eventName === "Withdrawn") {
        const receipt = document.createElement("span");
        const reference = withdrawals[index]?.receiptCid;
        const internal = isRecordReference(reference);
        if (!withdrawals[index]) receipt.textContent = "Não foi possível consultar o comprovante.";
        else if (!reference) receipt.textContent = "Comprovante pendente";
        else receipt.textContent = internal ? "Comprovante publicado" : "Comprovante: " + reference;
        item.append(receipt);
        if (internal) {
          const context = recordContext(chain.id, address, args.participant, campaign, args.withdrawalId);
          item.append(recordDetails(reference, "comprovante", context));
        }
        const url = reference && receiptUrl(reference);
        if (url) {
          const link = document.createElement("a");
          link.href = url;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = "Abrir comprovante";
          item.append(link);
        }
      }
      return item;
    }));
    status.textContent = entries.length ? "" : "Nenhuma movimentação registrada.";
  } catch (error) {
    status.textContent = "Não foi possível carregar as movimentações. Recarregue a página.";
    console.error(error);
  }
}

async function main() {
  if (!address || !isAddress(address)) throw new Error("O endereço da fábrica precisa ser configurado.");
  if (selected && !isAddress(selected)) throw new Error("Endereço de campanha inválido.");
  const factory = getAddress(address);
  document.getElementById("inicio").href = "/campanhas/";
  if (await client.getChainId() !== chain.id) throw new Error("O RPC não está conectado à Sepolia.");

  // Lista e resumos usam o mesmo bloco para evitar estados misturados.
  const blockNumber = await client.getBlockNumber();
  if (!await client.getCode({ address: factory, blockNumber })) throw new Error("A fábrica não está implantada nesse endereço na Sepolia.");
  const contract = { address: factory, abi, blockNumber };
  if (management || enrollment) {
    document.getElementById("lista").hidden = true;
    const updateManagement = setupManagement({
      enrollment, client, factory: { address: factory, abi }, campaignAbi: campaignArtifact.abi, formatAmount, presentation,
    });
    setupWallet(factory, updateManagement);
    return;
  }
  setupWallet(factory);

  if (profile) {
    document.getElementById("lista").hidden = true;
    document.getElementById("perfil").hidden = false;
    return;
  }

  if (mine) {
    document.getElementById("lista").hidden = true;
    document.getElementById("minhas").hidden = false;
    return;
  }

  if (selected) {
    const campaign = getAddress(selected);
    document.getElementById("lista").hidden = true;
    document.getElementById("detalhe").hidden = false;
    document.getElementById("voltar").href = "/campanhas/";
    const summary = await client.readContract({ ...contract, functionName: "getCampaignSummary", args: [campaign] });
    const data = await presentation(factory, campaign);
    document.getElementById("detail-title").textContent = data?.nome ?? "Campanha " + shortAddress(campaign);
    document.getElementById("detail-description").textContent = data?.descricao ?? "";
    document.getElementById("detail-goal").textContent = formatAmount(summary.campaignGoal);
    document.getElementById("detail-covered").textContent = formatAmount(summary.campaignGoal - summary.remainingToFund);
    document.getElementById("detail-remaining").textContent = formatAmount(summary.remainingToFund);
    if (!summary.isActive) {
      document.getElementById("detail-covered-label").textContent = "Total alocado";
      document.getElementById("detail-covered").textContent = formatAmount(summary.totalAllocated);
      document.getElementById("detail-remaining-label").textContent = "Caixa geral";
      document.getElementById("detail-remaining").textContent = formatAmount(summary.campaignBalance);
    }
    document.getElementById("detail-active").textContent = summary.isActive ? "Campanha ativa" : "Campanha encerrada";
    document.getElementById("detail-address").textContent = "Contrato: " + campaign;
    document.getElementById("detail-presentation").textContent = data ? "" : "Informações de apresentação indisponíveis.";
    const participants = await Promise.all(summary.participants.map((participant) =>
      institutionInfo(client, { address: factory, abi }, participant)));
    const institutions = new Map(participants.map((item) => [item.address.toLowerCase(), item]));
    document.getElementById("detail-participants").replaceChildren(...participants.map(({ address, name, cnpj, verified }) => {
      const item = document.createElement("li");
      item.textContent = name;
      if (verified && cnpj) {
        const identification = document.createElement("span");
        identification.textContent = " · CNPJ: " + cnpj;
        item.append(identification);
      }
      if (!verified) {
        const unavailable = document.createElement("span");
        unavailable.textContent = " · Nome indisponível ou não verificado";
        item.append(unavailable);
      }
      item.append(addressDetails(address));
      return item;
    }));
    fillImage(document.getElementById("detail-image"), data);
    document.getElementById("detail-status").hidden = true;
    document.getElementById("detail-content").hidden = false;
    await loadHistory(campaign, institutions);
    if (summary.isActive && summary.remainingToFund > 0n) {
      setupDonation(factory, campaign, institutions);
    } else {
      document.getElementById("donation-unavailable").textContent = summary.isActive
        ? "A meta foi coberta e esta campanha não recebe mais doações."
        : "Esta campanha foi encerrada e não recebe mais doações.";
    }
    return;
  }

  const active = await client.readContract({ ...contract, functionName: "getActiveCampaigns" });
  const summaries = await Promise.all(active.map((campaign) =>
    client.readContract({ ...contract, functionName: "getCampaignSummary", args: [campaign] }),
  ));
  const presentations = await Promise.all(summaries.map((summary) => presentation(factory, summary.campaign)));
  catalog.replaceChildren(...summaries.map((summary, index) => campaignCard(summary, presentations[index])));
  status.hidden = summaries.length > 0;
  status.textContent = "Ainda não há campanhas ativas nesta fábrica.";
}

main().catch((error) => {
  const target = selected ? document.getElementById("detail-status") : status;
  if (selected) {
    document.getElementById("lista").hidden = true;
    document.getElementById("detalhe").hidden = false;
    document.getElementById("voltar").href = "/campanhas/";
  }
  target.dataset.error = "";
  target.textContent = error.shortMessage
    ? "Não foi possível consultar a fábrica ou a campanha na Sepolia."
    : error.message;
  console.error(error);
});
