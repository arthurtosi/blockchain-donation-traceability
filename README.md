# Doe Seguro

Aplicação para campanhas de arrecadação de organizações sociais na rede de testes Sepolia. Doações, alocações, saques e referências de comprovantes ficam registrados na blockchain. Dados de apresentação e o conteúdo dos comprovantes ficam em um banco de dados.

Site: [doe-seguro-ufes.vercel.app](https://doe-seguro-ufes.vercel.app/). O catálogo é público; para realizar operações, conecte uma carteira à Sepolia. Doações e outras transações exigem ETH de teste para o valor e as taxas de rede.

As regras de negócio estão detalhadas em [`ESPECIFICACAO.md`](./ESPECIFICACAO.md).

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

## Estrutura do repositório

```text
contracts/          Contratos Solidity
frontend/           Interface e lógica do navegador
api/                Rotas publicadas na Vercel
scripts/            API, acesso ao banco e build do frontend
test/               Testes de integração TypeScript (node:test + viem)
ignition/modules/   Módulo Hardhat Ignition (deploy da fábrica)
ESPECIFICACAO.md    Regras de negócio
```

Stack: [Hardhat 3](https://hardhat.org/), [`@nomicfoundation/hardhat-toolbox-viem`](https://hardhat.org/docs) e [viem](https://viem.sh/).

## Pré-requisitos

- Node.js 22
- Dependências: `npm install`

## Testes

```shell
npm test
```

Os testes usam uma rede Hardhat isolada e não alteram a aplicação publicada.

Para executar um arquivo específico:

```shell
npx hardhat test nodejs test/Gestao.ts
npx hardhat test nodejs test/Registros.ts
```

## Aplicação publicada

O [Doe Seguro](https://doe-seguro-ufes.vercel.app/) usa a fábrica [`0x0b37A6e16008826A274d318a75a4A54993656b4D`](https://sepolia.etherscan.io/address/0x0b37A6e16008826A274d318a75a4A54993656b4D) na Sepolia. O frontend e a API estão na Vercel, e os dados fora da blockchain ficam no Neon.

O catálogo e as movimentações são públicos. Com uma carteira conectada, o doador pode doar e consultar suas doações; a instituição pode se cadastrar, responder propostas, sacar e publicar comprovantes; o administrador pode propor e gerenciar campanhas; e o dono da fábrica pode verificar instituições e cadastrar administradores.

Nome, descrição e foto das campanhas ficam no banco e podem ser editados pelo administrador. Cadastros e comprovantes também ficam no banco, mas suas referências são registradas na blockchain: ao abri-los, o aplicativo recalcula o hash para verificar a integridade. O histórico mostra as movimentações da campanha, sem rastrear o destino individual de cada doação.

## Configuração

O frontend e a API usam a mesma fábrica na Sepolia. A fábrica já publicada está no bloco `12262957`. Para usá-la no build local:

```shell
export CAIXA_FACTORY_ADDRESS=0x0b37A6e16008826A274d318a75a4A54993656b4D
export CAIXA_FACTORY_BLOCK=12262957
```

| Variável | Uso |
|---|---|
| `CAIXA_FACTORY_ADDRESS` | Endereço da fábrica; usado pelo frontend e pela API. |
| `CAIXA_FACTORY_BLOCK` | Bloco de implantação da fábrica; limita a busca de eventos. |
| `DATABASE_URL` | String de conexão do Postgres Neon, usada pela API. |
| `SEPOLIA_RPC_URL` | RPC usado pelo Hardhat no deploy e, opcionalmente, pela API. Se omitido na API, ela usa um RPC público. |
| `SEPOLIA_PRIVATE_KEY` | Chave da carteira usada somente para implantar uma fábrica; deve ficar no keystore do Hardhat. |

Não envie chaves privadas ou credenciais do banco para o repositório. A configuração de `SEPOLIA_RPC_URL` na API não muda o RPC público usado pelo frontend, definido em `frontend/ambiente.js`.

## Frontend

Compile os contratos e gere os arquivos do site em `dist/`:

```shell
npm run build
```

O comando exige `CAIXA_FACTORY_ADDRESS` e `CAIXA_FACTORY_BLOCK`. A interface está em `frontend/campanhas/` e `frontend/campanhas.js`; as telas de gestão estão em `frontend/gestao.js`.

## API e banco

As rotas são publicadas no mesmo domínio do frontend:

| Rota | Uso |
|---|---|
| `GET /api/campanha` | Consulta nome, descrição e foto de uma campanha ou proposta. |
| `PUT /api/campanha` | Salva a apresentação com assinatura da carteira do administrador. |
| `POST /api/registro` | Salva os dados de cadastro ou comprovante e retorna seu hash. |
| `GET /api/registro?hash=...` | Consulta os dados associados ao hash. |

As consultas de apresentação recebem `rede`, `fabrica` e `campanha` ou `proposta` como parâmetros. A API verifica a assinatura do administrador antes de salvar a apresentação. O contrato não guarda nome, descrição ou foto.

Para preparar um banco Neon novo, execute [scripts/schema-neon.sql](scripts/schema-neon.sql) no editor SQL do banco e configure sua `DATABASE_URL`. Para iniciar somente a API local, com as variáveis da fábrica e do banco já definidas:

```shell
npm run build:contracts
node scripts/api-local.js
```

A API local escuta em `http://127.0.0.1:4174`; `PORT` altera a porta. O frontend usa caminhos `/api/...` no mesmo domínio: abrir os arquivos de `dist/` diretamente não conecta automaticamente à API local. Os testes usam SQLite isolado, sem depender do Neon.

## Implantação

Para usar o site publicado, não é necessário implantar contratos. Para criar uma fábrica independente na Sepolia, use uma carteira de teste com saldo e guarde sua chave no keystore:

```shell
npx hardhat keystore set SEPOLIA_PRIVATE_KEY
```

Informe a senha do keystore e, quando solicitado, a chave privada da carteira. Depois execute:

```shell
SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com \
  npx hardhat ignition deploy --network sepolia ignition/modules/CampaignFactory.ts
```

A carteira que implanta a fábrica torna-se seu dono. Guarde o endereço e o bloco da implantação e configure-os no site; as campanhas são criadas depois pela própria fábrica.

Para publicar uma cópia do site, configure no projeto Vercel as variáveis `CAIXA_FACTORY_ADDRESS`, `CAIXA_FACTORY_BLOCK` e `DATABASE_URL` e, se necessário, `SEPOLIA_RPC_URL`. Após vincular o diretório ao projeto Vercel, publique com:

```shell
vercel --prod
```

O `vercel.json` configura o build, os arquivos estáticos e as rotas da API.

## Uso de Inteligência Artificial (IA)

O desenvolvimento desse projeto foi assistido por ferramentas de IA durante todo o fluxo, podendo ser detalhado da seguinte forma:

1. **Ideação e geração da especificação**: inicialmente definiu-se manualmente as principais regras de negócio do dApp, em seguida utilizou-se ferramentas de IA para o refino e sugestões de outras funcionalidades.
2. **Codificação dos contratos**: a partir da especificação dos requisitos foi feita, manualmente, uma versão inicial e enxuta dos contratos, que foi posteriormente aprimorada utilizando ferramentas de IA, visando, por exemplo, à melhoria e organização dos erros e eventos emitidos pelos contratos.
3. **Codificação dos testes unitários**: dado que a geração de testes unitários é algo bastante mecânico uma vez que se tem um código e uma documentação bem estruturados, solicitou-se à IA para gerar os testes, que foram todos, posteriormente, devidamente verificados e revisados.
