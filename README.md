# Doe Seguro

A Doe Seguro é uma aplicação para campanhas de arrecadação de organizações sociais na rede de testes Sepolia. Doações, alocações, saques e as referências dos comprovantes ficam registrados na blockchain. Os dados de apresentação das campanhas e o conteúdo dos comprovantes ficam em um banco de dados.

O projeto foi idealizado e desenvolvido por [Arthur Coelho Tosi](https://github.com/arthurtosi) e [João Loss](https://github.com/joaoloss).

O frontend publicado está em [doe-seguro-ufes.vercel.app](https://doe-seguro-ufes.vercel.app/). Como o projeto foi feito para aprendizado, esse endereço pode não estar mais no ar. A execução local está explicada abaixo.

O contrato da fábrica, que implanta um contrato para cada campanha, está no endereço [`0x0b37A6e16008826A274d318a75a4A54993656b4D`](https://sepolia.etherscan.io/address/0x0b37A6e16008826A274d318a75a4A54993656b4D), na Sepolia, no bloco `12262957`.

## Sumário

- [Arquitetura](#arquitetura)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Configuração](#configuração)
- [Execução local](#execução-local)
- [Implantação](#implantação)
- [Uso de Inteligência Artificial (IA)](#uso-de-inteligência-artificial-ia)

## Arquitetura

Dois contratos Solidity (`^0.8.34`):

| Contrato | Papel |
|---|---|
| `CampaignFactory` | Contrato principal. Cadastro e verificação de instituições, propostas de campanha, limites de participação, deploy das campanhas, encerramento e redistribuição do caixa geral. |
| `FundraisingCampaign` | Um contrato por campanha. Caixa geral, caixas das instituições, doações, alocações, saques e referências dos comprovantes. |

Fluxo resumido:

1. Instituições se cadastram e são verificadas pelo dono da fábrica.
2. O dono cadastra a carteira do administrador, que propõe uma campanha com instituições e metas. Nome, descrição e foto são salvos no banco. Cada instituição aprova ou recusa a proposta (prazo de 30 dias).
3. Com todas as aprovações e dentro dos limites, a fábrica faz o deploy da campanha.
4. Doadores depositam no caixa geral até o valor restante da meta; o admin aloca para as instituições; cada instituição saca e registra comprovantes.
5. No encerramento, o saldo restante do caixa geral vai para a fábrica e é redistribuído às campanhas ativas mais antigas (ou fica em reserva).

A interface lê a Sepolia direto da carteira e do RPC público definido em `frontend/ambiente.js`. A API guarda o que o contrato não armazena: nome, descrição e foto da campanha, além do conteúdo de cadastros e comprovantes. As referências desses registros ficam na blockchain; ao abri-los, o aplicativo recalcula o hash para verificar a integridade.

| Rota | Uso |
|---|---|
| `GET /api/campanha` | Consulta nome, descrição e foto de uma campanha ou proposta. |
| `PUT /api/campanha` | Salva a apresentação com assinatura da carteira do administrador. |
| `POST /api/registro` | Salva os dados de cadastro ou comprovante e retorna seu hash. |
| `GET /api/registro?hash=...` | Consulta os dados associados ao hash. |

As consultas de apresentação recebem `rede`, `fabrica` e `campanha` ou `proposta` como parâmetros.

## Estrutura do repositório

```text
contracts/          Contratos Solidity
frontend/           Interface e lógica do navegador
api/                Rotas publicadas na Vercel
scripts/            API, acesso ao banco, build do frontend e servidor local
test/               Testes de integração TypeScript (node:test + viem)
ignition/modules/   Módulo Hardhat Ignition (deploy da fábrica)
```

Stack: [Hardhat 3](https://hardhat.org/), [`@nomicfoundation/hardhat-toolbox-viem`](https://hardhat.org/docs) e [viem](https://viem.sh/). A interface está em `frontend/campanhas/` e `frontend/campanhas.js`; as telas de gestão estão em `frontend/gestao.js`.

Os testes (`npm test`) sobem uma rede Hardhat isolada, implantam os contratos nela e não usam a Sepolia nem o site local. A execução descrita abaixo continua apontando o frontend e a API para a Sepolia.

## Configuração

O frontend e a API usam a mesma fábrica na Sepolia. Para a fábrica publicada, use o endereço e o bloco da introdução. Se ela não estiver mais funcional, implante outra e use o endereço e o bloco dessa implantação.

```shell
export CAIXA_FACTORY_ADDRESS=0x0b37A6e16008826A274d318a75a4A54993656b4D
export CAIXA_FACTORY_BLOCK=12262957
export DATABASE_URL=postgresql://...
```

| Variável | Uso |
|---|---|
| `CAIXA_FACTORY_ADDRESS` | Endereço da fábrica. Entra no build do frontend e na API. |
| `CAIXA_FACTORY_BLOCK` | Bloco de implantação da fábrica. Limita a busca de eventos. |
| `DATABASE_URL` | String de conexão do Postgres Neon, usada pela API. |
| `SEPOLIA_RPC_URL` | RPC usado pelo Hardhat no deploy e, opcionalmente, pela API. Se omitido na API, ela usa um RPC público. |
| `SEPOLIA_PRIVATE_KEY` | Chave da carteira usada somente para implantar uma fábrica. Fica no keystore do Hardhat, não no repositório. |

Não envie chaves privadas ou credenciais do banco para o repositório. A configuração de `SEPOLIA_RPC_URL` na API não muda o RPC público usado pelo frontend.

Para preparar um banco Neon novo, execute [scripts/schema-neon.sql](scripts/schema-neon.sql) no editor SQL do banco antes de subir a API.

## Execução local

Pré-requisito: Node.js 22.

```shell
npm install
npm run build
npm start
```

O build exige `CAIXA_FACTORY_ADDRESS` e `CAIXA_FACTORY_BLOCK`. O `npm start` sobe a interface e a API no mesmo endereço, `http://127.0.0.1:4174`, que abre o catálogo em `/campanhas/`. `PORT` altera a porta. A API também precisa de `DATABASE_URL`; sem ela, as rotas `/api/...` respondem que a fábrica e o banco ainda não foram configurados.

O catálogo é lido da Sepolia. Para doar, cadastrar uma instituição ou administrar campanhas, conecte uma carteira nessa rede. Transações exigem ETH de teste para o valor e para as taxas.

## Implantação

Para criar uma fábrica na Sepolia, use uma carteira de teste com saldo e guarde a chave no keystore:

```shell
npx hardhat keystore set SEPOLIA_PRIVATE_KEY
```

Informe a senha do keystore e, quando solicitado, a chave privada da carteira. Depois execute:

```shell
SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com \
  npx hardhat ignition deploy --network sepolia ignition/modules/CampaignFactory.ts
```

A carteira que implanta a fábrica torna-se seu dono. Guarde o endereço e o bloco da implantação e use-os em `CAIXA_FACTORY_ADDRESS` e `CAIXA_FACTORY_BLOCK`. As campanhas são criadas depois, pela própria fábrica.

Para publicar o site, configure no projeto Vercel as variáveis `CAIXA_FACTORY_ADDRESS`, `CAIXA_FACTORY_BLOCK` e `DATABASE_URL` e, se necessário, `SEPOLIA_RPC_URL`. O banco precisa do schema descrito na configuração. Depois de vincular o diretório ao projeto, publique com:

```shell
vercel --prod
```

O `vercel.json` configura o build, os arquivos estáticos de `dist/` e as rotas da API.

## Uso de Inteligência Artificial (IA)

O desenvolvimento deste projeto foi assistido por ferramentas de IA durante todo o fluxo. O objetivo principal é entender a tecnologia blockchain e usá-la na criação de DApps. Exercitar o frontend não faz parte desse objetivo, e por isso a codificação da interface também foi auxiliada por IA.

1. **Ideação e geração da especificação**: inicialmente definiu-se manualmente as principais regras de negócio do DApp; em seguida, ferramentas de IA refinaram o texto e sugeriram outras funcionalidades.
2. **Codificação dos contratos**: a partir da especificação foi feita, manualmente, uma versão inicial e enxuta dos contratos, depois aprimorada com ferramentas de IA, inclusive na organização dos erros e dos eventos.
3. **Codificação dos testes**: a geração dos testes é mecânica quando o código e a documentação estão estruturados. A IA gerou os testes, que foram verificados e revisados depois.
4. **Codificação do frontend**: a interface e a lógica do navegador foram codificadas com auxílio de IA, a partir da especificação e dos contratos, para que o esforço do projeto permanecesse no funcionamento da blockchain e do DApp.
