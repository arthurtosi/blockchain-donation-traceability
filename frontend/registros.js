import { isAddress } from "viem";

const endpoint = "/api/registro";
export const recordFields = {
  instituicao: [
    { key: "nome", label: "Nome da instituição", maxLength: 100, required: true },
    { key: "cnpj", label: "CNPJ", maxLength: 32, required: true },
    { key: "cidade", label: "Cidade", maxLength: 100, required: true },
    { key: "descricao", label: "Sobre a instituição", maxLength: 500, multiline: true },
  ],
  comprovante: [
    { key: "compra", label: "O que foi comprado", maxLength: 600, required: true, multiline: true },
    { key: "data", label: "Data do gasto", type: "date", maxLength: 10, required: true },
    { key: "local", label: "Local da compra", maxLength: 120 },
    { key: "comunidade", label: "Comunidade atendida", maxLength: 120 },
    { key: "fornecedor", label: "Fornecedor", maxLength: 120 },
    { key: "valor", label: "Valor da compra (ex.: R$ 350,00)", maxLength: 60 },
    { key: "observacoes", label: "Observações", maxLength: 600, multiline: true },
  ],
};

export function isRecordReference(value) {
  return /^sha256:[0-9a-f]{64}$/.test(value);
}

export function recordContext(rede, fabrica, carteira, campanha, saque) {
  const context = { rede, fabrica: fabrica.toLowerCase(), carteira: carteira.toLowerCase() };
  if (campanha) return { ...context, campanha: campanha.toLowerCase(), saque: String(saque) };
  return context;
}

// A ordem dos campos e os bytes deste JSON são a versão que será verificada.
export function buildRecord(tipo, context, values) {
  const { rede, fabrica, carteira, campanha, saque } = context;
  if (!Object.hasOwn(recordFields, tipo) || !Number.isSafeInteger(rede) || rede < 1 ||
      typeof fabrica !== "string" || !isAddress(fabrica) ||
      typeof carteira !== "string" || !isAddress(carteira) ||
      (tipo === "comprovante" && (typeof campanha !== "string" || !isAddress(campanha) ||
        typeof saque !== "string" || !/^\d+$/.test(saque)))) {
    throw new Error("Contexto do registro inválido.");
  }
  const scope = recordContext(rede, fabrica, carteira, campanha, saque);
  const fields = Object.fromEntries(recordFields[tipo].map(({ key, label, maxLength, required, type }) => {
    const value = typeof values[key] === "string" ? values[key].trim() : "";
    if ((required && !value) || value.length > maxLength || (type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value))) {
      throw new Error("Confira o campo " + label + ".");
    }
    return [key, value];
  }));
  return JSON.stringify({ tipo, ...scope, ...fields });
}

export async function recordHash(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return "sha256:" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function saveRecord(text, url = endpoint) {
  const expected = await recordHash(text);
  const response = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: text, signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error((await response.json()).erro ?? "Não foi possível salvar os dados.");
  const { hash } = await response.json();
  if (hash !== expected) throw new Error("O hash recebido não corresponde aos dados enviados.");
  return hash;
}

export async function getRecord(reference, tipo, context, url = endpoint) {
  const response = await fetch(url + "?" + new URLSearchParams({ hash: reference }), { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error("Os dados deste registro estão indisponíveis.");
  const text = await response.text();
  if (await recordHash(text) !== reference) throw new Error("O conteúdo salvo não corresponde ao registro da blockchain.");
  const data = JSON.parse(text);
  if (data.tipo !== tipo || Object.entries(context).some(([key, value]) => data[key] !== value)) {
    throw new Error("Este registro pertence a outro saque ou carteira.");
  }
  return data;
}

export function recordSummary(tipo, values) {
  const list = document.createElement("dl");
  list.className = "record-fields";
  for (const { key, label } of recordFields[tipo]) {
    if (!values[key]) continue;
    const term = document.createElement("dt");
    const value = document.createElement("dd");
    term.textContent = label;
    value.textContent = values[key];
    list.append(term, value);
  }
  return list;
}

export function recordDetails(reference, tipo, context) {
  const details = document.createElement("div");
  details.className = "record-details";
  const label = document.createElement("button");
  label.type = "button";
  label.textContent = tipo === "comprovante" ? "Ver comprovante" : "Ver dados da instituição";
  const content = document.createElement("div");
  content.hidden = true;
  details.append(label, content);
  let loaded = false;
  label.addEventListener("click", async () => {
    content.hidden = !content.hidden;
    if (content.hidden || loaded) return;
    loaded = true;
    content.textContent = "Conferindo os dados com a blockchain…";
    try {
      const data = await getRecord(reference, tipo, context);
      const status = document.createElement("p");
      status.textContent = "Integridade verificada na blockchain.";
      const proof = document.createElement("p");
      const title = document.createElement("span");
      title.textContent = "Hash: ";
      const hash = document.createElement("code");
      hash.textContent = reference;
      proof.append(title, hash);
      content.replaceChildren(status, recordSummary(tipo, data), proof);
    } catch (error) {
      content.textContent = error.message;
      loaded = false;
    }
  });
  return details;
}
