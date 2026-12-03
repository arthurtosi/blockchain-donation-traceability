import { isAddress, getAddress, verifyMessage } from "viem";
import { imageSource, maxImageBytes, presentationMessage } from "../frontend/apresentacao.js";
import { buildRecord, isRecordReference, recordHash } from "../frontend/registros.js";

const maxBodyBytes = Math.ceil(maxImageBytes * 4 / 3) + 8192;

export function createCampaignHandler({ client, abi, store, factoryAddress, factoryStartBlock = 0n }) {
  const configuredFactory = factoryAddress.toLowerCase();

  async function handleRecord(request, response, url, json) {
    if (request.method === "GET") {
      const hash = url.searchParams.get("hash");
      if (!isRecordReference(hash)) return json(400, { erro: "Referência inválida." });
      const text = await store.readRecord(hash);
      if (text === undefined) return json(404, { erro: "Registro não encontrado." });
      return response.writeHead(200).end(text);
    }
    if (request.method !== "POST") return json(405, { erro: "Método não permitido." });
    if (request.headers["content-type"] !== "application/json") return json(415, { erro: "Envie os dados em JSON." });

    const chunks = [];
    let length = 0;
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
      length += chunk.length;
      if (length > 8192) {
        response.setHeader("Connection", "close");
        return json(413, { erro: "Os dados do formulário são grandes demais." });
      }
      chunks.push(chunk);
    }
    const text = Buffer.concat(chunks).toString("utf8");
    try {
      const data = JSON.parse(text);
      if (buildRecord(data.tipo, data, data) !== text) throw new Error("Formato inválido.");
      if (data.rede !== client.chain.id || data.fabrica !== configuredFactory) {
        return json(400, { erro: "Selecione a rede e a fábrica desta aplicação." });
      }
    } catch {
      return json(400, { erro: "Confira os dados do formulário." });
    }
    const hash = await recordHash(text);
    await store.insertRecord(hash, text);
    if (await store.readRecord(hash) !== text) return json(409, { erro: "O conteúdo salvo está inconsistente." });
    return json(200, { hash });
  }

  return async (request, response) => {
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.setHeader("Cache-Control", "no-store");
    const json = (status, body) => response.writeHead(status).end(JSON.stringify(body));
    let url;
    const protocol = request.headers["x-forwarded-proto"] === "https" ? "https:" : "http:";
    try { url = new URL(request.url, protocol + "//" + request.headers.host); }
    catch { return json(400, { erro: "URL inválida." }); }
    if (url.pathname !== "/api/campanha" && url.pathname !== "/api/registro") {
      return json(404, { erro: "Rota não encontrada" });
    }
    if (url.pathname === "/api/registro") {
      try { return await handleRecord(request, response, url, json); }
      catch (error) {
        console.error(error);
        return json(503, { erro: "Não foi possível acessar o banco." });
      }
    }

    const rede = url.searchParams.get("rede");
    const fabrica = url.searchParams.get("fabrica");
    const campanha = url.searchParams.get("campanha");
    const proposta = url.searchParams.get("proposta");
    if (!rede || !/^\d+$/.test(rede) || !Number.isSafeInteger(Number(rede)) ||
      !fabrica || !isAddress(fabrica) || (campanha === null) === (proposta === null) ||
      (campanha !== null && !isAddress(campanha)) ||
      (proposta !== null && (!/^(0|[1-9]\d*)$/.test(proposta) || BigInt(proposta) >= 2n ** 256n))) {
      return json(400, { erro: "Rede ou endereço inválido." });
    }
    const key = [Number(rede), fabrica.toLowerCase(), campanha ? campanha.toLowerCase() : "proposta:" + proposta];
    if (key[0] !== client.chain.id || key[1] !== configuredFactory) {
      return json(400, { erro: "Selecione a rede e a fábrica desta aplicação." });
    }
    try {
      if (request.method === "GET") {
        let data = await store.readCampaign(...key);
        if (!data && campanha) {
          const head = await client.getBlockNumber();
          for (let first = factoryStartBlock; first <= head && !data; first += 2_000n) {
            const last = first + 1_999n;
            const events = await client.getContractEvents({
              address: getAddress(fabrica), abi, eventName: "CampaignCreated",
              args: { campaign: getAddress(campanha) }, fromBlock: first, toBlock: last < head ? last : head,
            });
            if (events.length) data = await store.readCampaign(key[0], key[1], "proposta:" + events[0].args.proposalId);
          }
        }
        return json(data ? 200 : 404, data ?? { erro: "Campanha sem apresentação." });
      }
      if (request.method !== "PUT") return json(405, { erro: "Método não permitido." });

      const chunks = [];
      let length = 0;
      for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        length += chunk.length;
        if (length > maxBodyBytes) {
          response.setHeader("Connection", "close");
          return json(413, { erro: "A foto deve ter no máximo 1 MB." });
        }
        chunks.push(chunk);
      }
      let data;
      try { data = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
      catch { return json(400, { erro: "Apresentação inválida." }); }
      const { nome, descricao, imagem, expires, signature } = data ?? {};
      if (typeof nome !== "string" || !nome.trim() || nome.length > 100 ||
          typeof descricao !== "string" || !descricao.trim() || descricao.length > 1500 ||
          typeof imagem !== "string" || (imagem && !imageSource(imagem)) ||
          (imagem.startsWith("data:") && Buffer.byteLength(imagem.split(",")[1], "base64") > maxImageBytes) ||
          !Number.isSafeInteger(expires) || expires < Date.now() || expires > Date.now() + 300_000 ||
          typeof signature !== "string" || !/^0x[0-9a-f]{130}$/i.test(signature)) {
        return json(400, { erro: "Confira os campos e assine a edição novamente." });
      }
      if (Number(rede) !== await client.getChainId()) return json(400, { erro: "Rede inválida." });
      const factory = { address: getAddress(fabrica), abi };
      let admin;
      if (campanha) {
        const args = [getAddress(campanha)];
        const known = await client.readContract({ ...factory, functionName: "isCampaign", args });
        if (!known) return json(404, { erro: "Campanha não encontrada nesta fábrica." });
        ({ admin } = await client.readContract({ ...factory, functionName: "getCampaignSummary", args }));
      } else {
        const count = await client.readContract({ ...factory, functionName: "getProposalsCount" });
        if (BigInt(proposta) >= count) return json(404, { erro: "Proposta não encontrada." });
        ({ admin } = await client.readContract({ ...factory, functionName: "getProposal", args: [BigInt(proposta)] }));
      }
      if (!await verifyMessage({ address: admin, message: presentationMessage(url.href, data, expires), signature })) {
        return json(403, { erro: "A assinatura deve vir da carteira de administração da campanha." });
      }
      await store.saveCampaign(...key, nome, descricao, imagem);
      return json(200, { nome, descricao, imagem });
    } catch (error) {
      console.error(error);
      return json(503, { erro: "Não foi possível acessar a rede ou o banco." });
    }
  };
}
