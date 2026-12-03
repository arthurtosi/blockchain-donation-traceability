import { keccak256, toHex } from "viem";

export const maxImageBytes = 1024 * 1024;
const imageData = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;

export function imageSource(value) {
  if (typeof value !== "string") return "";
  return imageData.test(value) || /^\/imagens\/[\w.-]+\.(webp|png|jpe?g|gif)$/i.test(value) ? value : "";
}

export function campaignApiUrl(rede, fabrica, campanha) {
  const query = new URLSearchParams({ rede: String(rede), fabrica, campanha });
  return new URL("/api/campanha?" + query, location.origin).href;
}

export function proposalApiUrl(rede, fabrica, proposta) {
  const query = new URLSearchParams({ rede: String(rede), fabrica, proposta: String(proposta) });
  return new URL("/api/campanha?" + query, location.origin).href;
}

export function presentationMessage(url, { nome, descricao, imagem }, expires) {
  return [
    "Doe Seguro · Atualizar apresentação da campanha",
    url,
    "Nome: " + nome,
    "Descrição: " + descricao,
    "Impressão digital dos dados: " + keccak256(toHex(JSON.stringify([nome, descricao, imagem]))),
    "Validade: " + expires,
  ].join("\n");
}

export async function savePresentation(url, wallet, data, onSign = () => {}) {
  const expires = Date.now() + 300_000;
  onSign();
  const signature = await wallet.signMessage({ message: presentationMessage(url, data, expires) });
  const response = await fetch(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...data, expires, signature }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error((await response.json()).erro ?? "Não foi possível salvar a apresentação.");
}
