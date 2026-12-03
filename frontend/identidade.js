import { getRecord, isRecordReference, recordContext } from "./registros.js";

export function shortAddress(address) {
  return address.slice(0, 8) + "…" + address.slice(-4);
}

export function addressDetails(address, label = "Ver carteira") {
  const text = document.createElement("span");
  text.className = "wallet-address";
  text.textContent = (label === "Ver carteira" ? "Carteira" : label) + ": " + address;
  return text;
}

export async function institutionInfo(client, factory, address, url) {
  let cnpj = "";
  let reference = "";
  try {
    [cnpj, reference] = await client.readContract({
      ...factory, functionName: "institutions", args: [address],
    });
    if (isRecordReference(reference)) {
      const context = recordContext(client.chain.id, factory.address, address);
      const data = await getRecord(reference, "instituicao", context, url);
      return { address, cnpj, reference, name: data.nome, verified: true };
    }
  } catch {
    // A instituição continua identificável se o cadastro estiver indisponível.
  }
  return { address, cnpj, reference, name: cnpj || shortAddress(address), verified: false };
}
