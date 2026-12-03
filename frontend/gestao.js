import { createWalletClient, custom, getAddress, isAddress, parseEther, parseEventLogs, zeroAddress } from "viem";
import { chain, factoryStartBlock } from "./ambiente.js";
import { contractEvents, institutionStates, listAdmins, listCampaignDonors, listInstitutions, listProposals, read, roleNames, sameAddress, sendOperation, transactionErrorMessage } from "./gestao-dados.js";
import { receiptUrl } from "./recibo.js";
import { buildRecord, isRecordReference, recordContext, recordDetails, recordFields, recordSummary, saveRecord } from "./registros.js";
import { campaignApiUrl, proposalApiUrl, imageSource, maxImageBytes, savePresentation } from "./apresentacao.js";
import { addressDetails, institutionInfo, shortAddress } from "./identidade.js";

const proposalStates = ["Pendente", "Recusada", "Campanha criada", "Expirada"];

function node(tag, text) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
}

function card(title, ...children) {
  const section = node("section");
  section.className = "operation-card";
  section.append(node("h3", title), ...children);
  return section;
}

function field(label, name, options = {}) {
  const { multiline, ...attributes } = options;
  const input = Object.assign(node(multiline ? "textarea" : "input"), { name, required: true }, attributes);
  const wrapper = node("label", label);
  wrapper.append(input);
  return wrapper;
}

function reference(value) {
  const url = receiptUrl(value);
  if (!url) return node("p", value);
  return Object.assign(node("a", value), { href: url, target: "_blank", rel: "noopener noreferrer" });
}

function amountInWei(value) {
  if (!/^\d+(?:[.,]\d{1,18})?$/.test(value)) throw new Error("Informe um valor válido em ETH.");
  const amount = parseEther(value.replace(",", "."));
  if (amount <= 0n) throw new Error("O valor em ETH deve ser maior que zero.");
  return amount;
}

const ethField = (label, name, required = true) =>
  field(label, name, { inputMode: "decimal", maxLength: 40, required });

export function setupManagement({ enrollment, client, factory, campaignAbi, formatAmount, presentation }) {
  const panel = document.getElementById("gestao");
  const content = document.getElementById("gestao-content");
  const status = document.getElementById("gestao-status");
  const transaction = document.getElementById("gestao-transaction");
  const baseUrl = "/campanhas/";
  const factoryRead = (name, ...args) => read(client, factory, name, ...args);
  const draftKey = (id) => "proposta:" + factory.address.toLowerCase() + ":" + id;
  const campaignLink = (address, text = address) => Object.assign(node("a", text), {
    href: baseUrl + "?" + new URLSearchParams({ campanha: address }),
  });
  let revision = 0;
  let currentAccount;
  let currentProfile;
  let busy = false;

  panel.hidden = false;

  function action(account, label, contract, functionName, fields = [], args = () => [], feedback = transaction, onSuccess = async () => {}) {
    const form = node("form");
    const button = Object.assign(node("button", label), { type: "submit" });
    form.append(...fields, button);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (busy || !currentAccount || !sameAddress(currentAccount, account) || !currentProfile) return;
      busy = true;
      const buttons = Array.from(content.querySelectorAll("button"));
      buttons.forEach((button) => { button.disabled = true; });
      let hash;
      try {
        const values = Object.fromEntries(new FormData(form));
        const wallet = createWalletClient({ account, chain, transport: custom(window.ethereum) });
        const [selected] = await wallet.getAddresses();
        if (!selected || !sameAddress(selected, account)) throw new Error("A carteira mudou. Confira a conta no topo.");
        const parameters = await args(values);
        feedback.textContent = "Confira a solicitação na carteira.";
        const receipt = await sendOperation(client, wallet, contract, functionName, parameters, (sentHash) => {
          hash = sentHash;
          feedback.textContent = "Aguardando confirmação · " + hash;
        });
        hash = undefined;
        if (receipt.status === "success") {
          const successMessage = await onSuccess(receipt, wallet);
          if (functionName === "registerReceipt") {
            transaction.textContent = "Comprovante publicado no histórico da campanha.";
          } else if (functionName === "registerAdmin") {
            transaction.textContent = "Admin cadastrado · " + parameters[0];
          } else if (successMessage) {
            transaction.textContent = successMessage;
          } else {
            transaction.textContent = "Transação confirmada · " + receipt.transactionHash;
          }
          if (functionName === "registerInstitution") {
            location.replace(baseUrl + "?gestao=1");
            return;
          }
        } else {
          transaction.textContent = "A transação foi revertida · " + receipt.transactionHash;
        }
        await refresh(currentAccount, currentProfile);
      } catch (error) {
        feedback.textContent = hash
          ? "Confirmação pendente. Consulte a carteira antes de tentar novamente · " + hash
          : transactionErrorMessage(error);
      } finally {
        if (!hash) {
          busy = false;
          buttons.forEach((button) => { button.disabled = false; });
        }
      }
    });
    return form;
  }

  function requiredText(value) {
    const cleaned = value.trim();
    if (!cleaned) throw new Error("Preencha os campos obrigatórios.");
    return cleaned;
  }

  function recordAction(account, tipo, context, contract, functionName, args) {
    const section = node("div");
    const editor = node("form");
    const review = node("div");
    const summary = node("div");
    const error = node("p");
    error.setAttribute("role", "status");
    const feedback = node("p");
    feedback.setAttribute("role", "status");
    let snapshot;
    editor.className = "record-editor";
    review.className = "record-review";
    review.hidden = true;
    const edit = Object.assign(node("button", "Editar dados"), { type: "button" });
    edit.addEventListener("click", () => {
      review.hidden = true;
      editor.hidden = false;
      editor.querySelector("input, textarea").focus();
      feedback.textContent = "";
    });
    const publish = action(account, "Publicar na blockchain", contract, functionName, [], async () => {
      feedback.textContent = "Salvando os dados no banco local…";
      const reference = await saveRecord(snapshot);
      return args(reference, JSON.parse(snapshot));
    }, feedback);
    review.append(node("h4", "Revise antes de publicar"), summary,
      node("p", "Depois de confirmar na carteira, os dados ficam públicos e esta versão do registro não pode ser editada."),
      edit, publish, feedback);
    editor.append(...recordFields[tipo].map(({ key, label, ...options }) => field(label, key, {
      ...options, required: Boolean(options.required),
    })), Object.assign(node("button", "Revisar dados"), { type: "submit" }), error);
    editor.addEventListener("submit", (event) => {
      event.preventDefault();
      try {
        snapshot = buildRecord(tipo, context, Object.fromEntries(new FormData(editor)));
        summary.replaceChildren(recordSummary(tipo, JSON.parse(snapshot)));
        editor.hidden = true;
        review.hidden = false;
        publish.querySelector("button").focus();
      } catch (issue) {
        error.textContent = issue.message;
      }
    });
    section.append(editor, review);
    return section;
  }

  function institutionRecord(ref, account) {
    return isRecordReference(ref) ? recordDetails(ref, "instituicao", recordContext(chain.id, factory.address, account))
      : reference(ref);
  }

  async function proposalCards(account, role, institutionStatus) {
    const proposals = await listProposals(client, factory, account, role);
    if (!proposals.length) return [node("p", "Nenhuma proposta nesta carteira.")];
    return Promise.all(proposals.map(async (proposal) => {
      const { id, status, participants, admin, goals, approvals, deadline, campaign } = proposal;
      const proposalUrl = proposalApiUrl(chain.id, factory.address, id);
      const [votes, institutions, info] = await Promise.all([
        Promise.all(participants.map((address) => factoryRead("hasApproved", id, address))),
        Promise.all(participants.map((address) => institutionInfo(client, factory, address))),
        fetch(proposalUrl).then((response) => response.ok ? response.json() : null).catch(() => null),
      ]);
      const list = node("ul");
      list.append(...institutions.map(({ address, name, verified }, index) => {
        const availability = verified ? "" : " · Nome indisponível ou não verificado";
        const item = node("li", name + availability + " · Meta: " + formatAmount(goals[index]) + (votes[index] ? " · Aprovada" : " · Sem aprovação"));
        item.append(addressDetails(address));
        return item;
      }));
      const section = card(info?.nome ?? "Proposta #" + id,
        node("p", proposalStates[status] + " · " + approvals + "/" + participants.length + " aprovações"),
        node("p", "Prazo: " + new Date(Number(deadline) * 1000).toLocaleString("pt-BR")),
        addressDetails(admin, "Carteira do admin"));
      if (info?.descricao) section.append(node("p", info.descricao));
      if (imageSource(info?.imagem)) {
        section.append(Object.assign(node("img"), { src: info.imagem, alt: "Imagem da campanha " + info.nome, className: "editor-image" }));
      }
      if (!info) section.append(node("p", "Apresentação da proposta indisponível. Confira os dados antes de aprovar."));
      section.append(node("h4", "Metas por instituição"), list);
      if (role === "admin" && !info) {
        let draft;
        try { draft = JSON.parse(sessionStorage.getItem(draftKey(id))); } catch { draft = null; }
        section.append(presentationEditor(account, null, draft, id));
      }
      if (status === 2) section.append(campaignLink(campaign, "Ver campanha criada"));
      if (role === "instituicao" && status === 0) {
        const voted = votes[participants.findIndex((address) => sameAddress(address, account))];
        if (institutionStatus === 2 && !voted) {
          section.append(action(account, "Aprovar proposta", factory, "approveProposal", [], () => [id]));
        }
        section.append(action(account, "Recusar proposta", factory, "rejectProposal", [], () => [id]));
      }
      return section;
    }));
  }

  async function campaignCards(account, role) {
    const addresses = await factoryRead("getAllCampaigns");
    const summaries = await Promise.all(addresses.map((address) => factoryRead("getCampaignSummary", address)));
    const campaigns = summaries.reverse().filter(({ admin, participants }) => role === "admin"
      ? sameAddress(admin, account)
      : participants.some((address) => sameAddress(address, account)));
    if (!campaigns.length) return [node("p", "Nenhuma campanha nesta carteira.")];
    return Promise.all(campaigns.map(async (summary) => {
      const contract = { address: summary.campaign, abi: campaignAbi };
      const info = await presentation(factory.address, summary.campaign);
      const section = card(info?.nome ?? "Campanha",
        node("p", summary.isActive ? "Ativa" : "Encerrada"), campaignLink(summary.campaign, "Ver página da campanha"));
      if (role === "admin") {
        section.append(presentationEditor(account, summary.campaign, info));
        await adminCampaign(section, contract, summary, account);
      } else {
        await institutionCampaign(section, contract, account);
      }
      return section;
    }));
  }

  function presentationEditor(account, campaign, info, proposalId) {
    const editor = node("div");
    const toggle = Object.assign(node("button", proposalId === undefined ? "Editar nome, descrição e foto" : "Adicionar apresentação"), { type: "button" });
    const form = node("form");
    form.hidden = true;
    toggle.addEventListener("click", () => { form.hidden = !form.hidden; });
    form.className = "editor-form";
    const description = node("label", "Descrição");
    description.append(Object.assign(node("textarea"), {
      name: "descricao", rows: 4, required: true, maxLength: 1500, value: info?.descricao ?? "",
    }));
    const upload = field("Foto da campanha (até 1 MB)", "foto", {
      type: "file", accept: "image/jpeg,image/png,image/webp,image/gif", required: false,
    });
    const input = upload.querySelector("input");
    const preview = Object.assign(node("img"), { className: "editor-image", alt: "Prévia da foto da campanha", hidden: true });
    const remove = node("label", "Remover foto atual");
    const removePhoto = Object.assign(node("input"), { type: "checkbox", name: "remover" });
    remove.className = "remove-photo";
    remove.append(removePhoto);
    const feedback = node("p");
    feedback.setAttribute("role", "status");
    const button = Object.assign(node("button", "Salvar apresentação"), { type: "submit" });
    let photo = imageSource(info?.imagem);
    let readingPhoto = false;

    function showPhoto() {
      const source = removePhoto.checked ? "" : photo;
      preview.hidden = !source;
      if (source) preview.src = source;
      else preview.removeAttribute("src");
    }
    showPhoto();
    remove.hidden = !photo;
    input.addEventListener("change", () => {
      const file = input.files[0];
      if (!file) return;
      if (file.size > maxImageBytes || !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) {
        feedback.textContent = "Escolha uma foto JPG, PNG, WEBP ou GIF com até 1 MB.";
        input.value = "";
        return;
      }
      readingPhoto = true;
      const reader = new FileReader();
      reader.onload = () => {
        photo = imageSource(reader.result);
        removePhoto.checked = false;
        remove.hidden = !photo;
        showPhoto();
        feedback.textContent = "";
      };
      reader.onerror = () => { feedback.textContent = "Não foi possível ler a foto."; };
      reader.onloadend = () => { readingPhoto = false; };
      reader.readAsDataURL(file);
    });
    removePhoto.addEventListener("change", showPhoto);
    form.append(field("Nome da campanha", "nome", { value: info?.nome ?? "", maxLength: 100 }),
      description, upload, remove, preview, button, feedback);
    editor.append(toggle, form);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (readingPhoto || button.disabled || !currentAccount || !sameAddress(currentAccount, account) || !currentProfile) return;
      button.disabled = true;
      try {
        const { nome, descricao } = Object.fromEntries(new FormData(form));
        const data = { nome: requiredText(nome), descricao: requiredText(descricao), imagem: removePhoto.checked ? "" : photo };
        const wallet = createWalletClient({ account, chain, transport: custom(window.ethereum) });
        const url = proposalId === undefined
          ? campaignApiUrl(chain.id, factory.address, campaign)
          : proposalApiUrl(chain.id, factory.address, proposalId);
        await savePresentation(url, wallet, data, () => {
          feedback.textContent = "Confira a assinatura na carteira.";
        });
        editor.closest(".operation-card").querySelector("h3").textContent = data.nome;
        photo = data.imagem;
        removePhoto.checked = false;
        remove.hidden = !photo;
        showPhoto();
        feedback.textContent = "Apresentação salva.";
        if (proposalId !== undefined) {
          try { sessionStorage.removeItem(draftKey(proposalId)); } catch {}
          await refresh(currentAccount, currentProfile);
        }
      } catch (error) {
        feedback.textContent = error.shortMessage || error.message;
      } finally {
        button.disabled = false;
      }
    });
    return editor;
  }

  async function institutionCampaign(section, contract, account) {
    const [goal, allocated, balance, events] = await Promise.all([
      read(client, contract, "goals", account),
      read(client, contract, "allocatedDonations", account),
      read(client, contract, "participantBalance", account),
      contractEvents(client, { ...contract, eventName: "Withdrawn", args: { participant: account }, strict: true }, factoryStartBlock),
    ]);
    section.append(node("p", "Meta: " + formatAmount(goal) + " · Total alocado: " + formatAmount(allocated) + " · Disponível para saque: " + formatAmount(balance)));
    if (balance > 0n) {
      section.append(action(account, "Sacar para minha carteira", contract, "withdraw",
        [ethField("Valor do saque em ETH", "amount"), field("Descrição pública do gasto", "description")],
        ({ amount, description }) => [amountInWei(amount), requiredText(description)]));
    }
    const withdrawals = await Promise.all(events.reverse().map(async ({ args: { withdrawalId } }) => {
      const { amount, description, receiptCid, timestamp } = await read(client, contract, "getWithdrawal", withdrawalId);
      const heading = "Saque #" + withdrawalId + " · " + formatAmount(amount);
      const item = card(heading, node("p", description),
        node("p", new Date(Number(timestamp) * 1000).toLocaleString("pt-BR")));
      const context = recordContext(chain.id, factory.address, account, contract.address, withdrawalId);
      if (receiptCid) {
        item.append(node("p", "Comprovante publicado"), isRecordReference(receiptCid)
          ? recordDetails(receiptCid, "comprovante", context) : reference(receiptCid));
      } else {
        const editor = node("div");
        const button = Object.assign(node("button", "Preencher comprovante"), { type: "button" });
        const form = recordAction(account, "comprovante", context, contract, "registerReceipt", (ref) => [withdrawalId, ref]);
        form.hidden = true;
        button.addEventListener("click", () => { form.hidden = !form.hidden; });
        editor.append(button, form);
        item.append(node("p", "Comprovante pendente"), editor);
      }
      return item;
    }));
    section.append(...withdrawals);
  }

  async function adminCampaign(section, contract, summary, account) {
    section.append(node("p", "Caixa geral: " + formatAmount(summary.campaignBalance)));
    const participants = await Promise.all(summary.participants.map(async (address) => {
      const [goal, allocated, institution] = await Promise.all([
        read(client, contract, "goals", address),
        read(client, contract, "allocatedDonations", address),
        institutionInfo(client, factory, address),
      ]);
      const { cnpj, reference, name, verified } = institution;
      const participant = card(name, node("p", "CNPJ: " + cnpj), addressDetails(address),
        node("p", "Meta: " + formatAmount(goal) + " · Total alocado: " + formatAmount(allocated)),
        institutionRecord(reference, address));
      if (!verified) participant.append(node("p", "Nome da instituição indisponível ou não verificado."));
      if (summary.isActive && summary.campaignBalance > 0n && goal > allocated) {
        const remaining = goal - allocated;
        const limit = remaining < summary.campaignBalance ? remaining : summary.campaignBalance;
        participant.append(action(account, "Alocar para esta instituição", contract, "allocateDonations",
          [ethField("Valor em ETH (até " + formatAmount(limit) + ")", "amount")],
          ({ amount }) => [address, amountInWei(amount)]));
      }
      return participant;
    }));
    section.append(node("h3", "Instituições participantes"), ...participants);
    const donors = card("Doadores da campanha");
    try {
      const entries = await listCampaignDonors(client, contract, factoryStartBlock);
      if (entries.length) {
        const list = node("ul");
        list.append(...entries.map(({ address, total }) => {
          const item = node("li", shortAddress(address) + " · Total doado: " + formatAmount(total));
          item.append(addressDetails(address));
          return item;
        }));
        donors.append(list);
      } else {
        donors.append(node("p", "Nenhuma doação registrada."));
      }
    } catch {
      donors.append(node("p", "Não foi possível carregar as doações. Atualize a página."));
    }
    section.append(donors);
    if (summary.isActive) {
      section.append(node("p", "Encerrar bloqueia novas doações e alocações. A fábrica redistribui o saldo do caixa geral."),
        action(account, "Encerrar campanha", factory, "closeCampaign", [], () => [contract.address]));
    }
  }

  async function institutionView(account, { cnpj, documentsCid, institutionStatus }) {
    const profile = card("Cadastro da instituição", node("p", institutionStates[institutionStatus]),
      node("p", cnpj), institutionRecord(documentsCid, account));
    const [proposals, campaigns] = await Promise.all([
      proposalCards(account, "instituicao", institutionStatus), campaignCards(account, "instituicao"),
    ]);
    return [profile, node("h2", "Propostas para sua instituição"), ...proposals,
      node("h2", "Campanhas em que participa"), ...campaigns];
  }

  async function adminView(account) {
    const [institutions, proposals, campaigns] = await Promise.all([
      listInstitutions(client, factory, factoryStartBlock), proposalCards(account, "admin"), campaignCards(account, "admin"),
    ]);
    const verified = institutions.filter(({ status }) => status === 2);
    const identities = await Promise.all(verified.map(({ address }) => institutionInfo(client, factory, address)));
    const proposal = card("Propor campanha");
    let proposalData;
    if (verified.length) {
      proposal.append(node("p", "Preencha a meta em ETH de cada instituição que deseja convidar."),
        action(account, "Enviar proposta", factory, "proposeCampaign",
          [field("Nome da campanha", "nome", { maxLength: 100 }),
          field("Descrição da campanha", "descricao", { multiline: true, maxLength: 1500 }),
          field("Foto da campanha (até 1 MB)", "foto", { type: "file", accept: "image/jpeg,image/png,image/webp,image/gif", required: false }),
          ...identities.map(({ address, cnpj, name, verified: nameVerified }) => {
            const wrapper = node("div");
            wrapper.append(ethField("Meta de " + name + " (ETH)", address, false));
            if (nameVerified) wrapper.append(node("span", "CNPJ: " + cnpj));
            else wrapper.append(node("span", "Nome indisponível ou não verificado."));
            wrapper.append(addressDetails(address));
            return wrapper;
          })],
          async (values) => {
            const participants = verified.map(({ address }) => address).filter((address) => values[address].trim());
            if (!participants.length) throw new Error("Informe a meta de pelo menos uma instituição.");
            const file = values.foto;
            let imagem = "";
            if (file?.size) {
              if (file.size > maxImageBytes || !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) {
                throw new Error("Escolha uma foto JPG, PNG, WEBP ou GIF com até 1 MB.");
              }
              imagem = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => reject(new Error("Não foi possível ler a foto."));
                reader.readAsDataURL(file);
              });
            }
            proposalData = { nome: requiredText(values.nome), descricao: requiredText(values.descricao), imagem };
            return [participants, participants.map((address) => amountInWei(values[address]))];
          }, transaction, async (receipt, wallet) => {
            const events = parseEventLogs({ abi: factory.abi, eventName: "CampaignProposed", logs: receipt.logs, strict: true });
            const event = events.find((entry) => sameAddress(entry.address, factory.address));
            if (!event) {
              return "Proposta criada. Adicione a apresentação no cartão da proposta.";
            }
            try { sessionStorage.setItem(draftKey(event.args.proposalId), JSON.stringify(proposalData)); } catch {}
            try {
              transaction.textContent = "Confirme a assinatura para salvar a apresentação da proposta.";
              await savePresentation(proposalApiUrl(chain.id, factory.address, event.args.proposalId), wallet, proposalData);
              try { sessionStorage.removeItem(draftKey(event.args.proposalId)); } catch {}
              return "Proposta criada e apresentação salva.";
            } catch {
              return "Proposta criada. Use Adicionar apresentação para enviar nome, descrição e foto.";
            }
          }));
    } else {
      proposal.append(node("p", "A fábrica ainda não tem instituições verificadas."));
    }
    return [proposal, node("h2", "Suas propostas"), ...proposals, node("h2", "Campanhas que você administra"), ...campaigns];
  }

  async function factoryView(account) {
    const [owner, reserve, perAdmin, perInstitution, activeLimit, active] = await Promise.all([
      factoryRead("owner"), factoryRead("reserve"), factoryRead("maxCampaignsPerAdmin"),
      factoryRead("maxCampaignsPerParticipant"), factoryRead("maxActiveCampaigns"), factoryRead("getActiveCampaigns"),
    ]);
    const overview = card("Situação da fábrica",
      addressDetails(owner, "Carteira do dono"),
      node("p", "Campanhas ativas: " + active.length + "/" + activeLimit),
      node("p", "Reserva: " + formatAmount(reserve)),
      node("p", "Limites por admin e por instituição: " + perAdmin + " e " + perInstitution));
    if (reserve > 0n) overview.append(action(account, "Distribuir reserva", factory, "distributeReserve"));
    const adminRegistration = card("Cadastrar admin",
      action(account, "Cadastrar admin", factory, "registerAdmin",
        [field("Endereço da carteira do admin", "admin", { placeholder: "0x…", spellcheck: false, autocomplete: "off" })],
        ({ admin }) => {
          const address = admin.trim();
          if (!isAddress(address) || address === zeroAddress) {
            throw new Error("Informe um endereço Ethereum válido para o admin.");
          }
          return [getAddress(address)];
        }));
    const positiveInteger = { type: "number", min: "1", step: "1" };
    const limits = card("Alterar limites",
      action(account, "Salvar limites", factory, "setLimits", [
        field("Campanhas por admin", "admin", { ...positiveInteger, value: String(perAdmin) }),
        field("Campanhas por instituição", "institution", { ...positiveInteger, value: String(perInstitution) }),
        field("Campanhas ativas na fábrica", "total", { ...positiveInteger, value: String(activeLimit) }),
      ], ({ admin, institution, total }) => [BigInt(admin), BigInt(institution), BigInt(total)]));
    const institutions = await listInstitutions(client, factory, factoryStartBlock);
    const profiles = await Promise.all(institutions.map(async ({ address, cnpj, documentsCid, status }) => {
      const { name, verified } = await institutionInfo(client, factory, address);
      const profile = card(name, node("p", "CNPJ: " + cnpj), node("p", institutionStates[status]),
        addressDetails(address), institutionRecord(documentsCid, address));
      if (!verified) profile.append(node("p", "Nome da instituição indisponível ou não verificado."));
      if (status === 2) {
        profile.append(action(account, "Revogar verificação", factory, "revokeInstitution",
          [field("Motivo público da revogação", "reason")], ({ reason }) => [address, requiredText(reason)]));
      } else {
        profile.append(action(account, status === 3 ? "Verificar novamente" : "Verificar instituição",
          factory, "verifyInstitution", [], () => [address]));
      }
      return profile;
    }));
    const adminsList = card("Admins cadastrados");
    try {
      const admins = await listAdmins(client, factory, factoryStartBlock);
      if (admins.length) {
        const list = node("ul");
        list.append(...admins.map((address) => {
          const item = node("li");
          item.append(addressDetails(address));
          return item;
        }));
        adminsList.append(list);
      } else {
        adminsList.append(node("p", "Nenhum admin cadastrado."));
      }
    } catch {
      adminsList.append(node("p", "Não foi possível carregar os admins. Atualize a página."));
    }
    return [overview, adminRegistration, adminsList, limits, node("h2", "Instituições cadastradas"),
      ...(profiles.length ? profiles : [node("p", "Nenhuma instituição cadastrada.")])];
  }

  async function refresh(account, profile) {
    const query = ++revision;
    if (!currentAccount || !account || !sameAddress(currentAccount, account)) transaction.textContent = "";
    currentAccount = account;
    currentProfile = profile;
    content.replaceChildren();
    const title = document.getElementById("gestao-title");
    title.textContent = enrollment ? "Cadastro de instituição" : "Gestão";
    if (!profile) {
      status.textContent = account ? "Consultando o perfil da carteira…" : "Conecte a carteira no topo para continuar.";
      return;
    }
    if (enrollment) {
      status.textContent = "";
      if (profile.role !== "doador") {
        status.textContent = "Selecione uma carteira sem cadastro para representar a nova instituição.";
        return;
      }
      content.append(card("Identificação da instituição",
        node("p", "Use a carteira da instituição. O cadastro fica pendente até o dono da fábrica verificar."),
        recordAction(account, "instituicao", recordContext(chain.id, factory.address, account),
          factory, "registerInstitution", (ref, { cnpj }) => [cnpj, ref])));
      return;
    }
    if (profile.role === "doador") {
      status.textContent = "Esta carteira é de doador. Acesse suas doações pelo perfil no topo.";
      return;
    }
    title.textContent = roleNames[profile.role];
    status.textContent = "Consultando a blockchain…";
    try {
      const views = { instituicao: institutionView, admin: adminView, fabrica: factoryView };
      const sections = await views[profile.role](account, profile);
      if (query !== revision) return;
      content.replaceChildren(...sections);
      status.textContent = "";
    } catch (error) {
      if (query !== revision) return;
      status.textContent = "Não foi possível consultar os dados da fábrica.";
      console.error(error);
    }
  }
  return refresh;
}
