import { copyFile, cp, mkdir } from "node:fs/promises";
import { build } from "esbuild";
import { isAddress, zeroAddress } from "viem";

const { CAIXA_FACTORY_ADDRESS = "", CAIXA_FACTORY_BLOCK = "" } = process.env;
if (!isAddress(CAIXA_FACTORY_ADDRESS) || CAIXA_FACTORY_ADDRESS.toLowerCase() === zeroAddress ||
    !/^[1-9]\d*$/.test(CAIXA_FACTORY_BLOCK)) {
  throw new Error("Informe CAIXA_FACTORY_ADDRESS e CAIXA_FACTORY_BLOCK da implantação na Sepolia.");
}

await mkdir("dist/campanhas", { recursive: true });
await Promise.all([
  build({
    entryPoints: ["frontend/campanhas.js"],
    bundle: true,
    format: "esm",
    outfile: "dist/dist/campanhas.js",
    define: {
      CAIXA_FACTORY_ADDRESS: JSON.stringify(CAIXA_FACTORY_ADDRESS),
      CAIXA_FACTORY_BLOCK: JSON.stringify(CAIXA_FACTORY_BLOCK),
    },
  }),
  copyFile("frontend/campanhas/index.html", "dist/campanhas/index.html"),
  copyFile("frontend/favicon.svg", "dist/favicon.svg"),
  cp("frontend/imagens", "dist/imagens", { recursive: true }),
]);
