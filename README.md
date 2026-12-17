# Genesis402 Counterparty Demo

Run a real **Genesis402 Counterparty Report** call against the live rail at `https://twin.unykorn.org`, paid per call in USDC over [x402](https://www.x402.org/).

The Counterparty Report resolves one company in the GLEIF registry (by name or 20-character LEI), follows its registered direct and ultimate parent, and screens every name in that group against the UN, US OFAC SDN, EU and UK sanctions lists. It returns one verdict: `clear`, `review` or `stop`, with a signed receipt, a branded PDF and a public verify page.

> Screening and registry signals from public sources only. Not KYC, not a compliance determination, not legal advice.

## Live endpoint

| Item | Value |
|---|---|
| Endpoint | `POST https://twin.unykorn.org/report/counterparty` |
| SKU | `counterparty-report` |
| MCP tool | `genesis402_counterparty_report` (hosted MCP: `https://twin.unykorn.org/mcp`) |
| Input | `{ "params": { "query": "<company name or LEI>", "type": "entity" } }` (`query` required, 3-200 chars) |
| Price | **$0.25 USDC** per call (`250000` atomic units, 6 decimals) |
| Chain (demo lane) | Base mainnet, `eip155:8453`, native USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` |
| payTo (Base) | `0x7d9a65d06dcc435a52D5880C6310Bd6E96c156DB` |
| Seller | Genesis402 Geo and Records, ERC-8004 agent #1208853 (collector #95721) |
| Other lanes in the 402 | Polygon, Solana (USDC), Incentiv; Stellar pay-first |

An unpaid request returns **HTTP 402 Payment Required** with the x402 v2 challenge (base64 JSON in the `payment-required` header). Prices and payTo come from that live challenge; the script re-reads them on every run.

## Quickstart

Requires Node 20 or newer.

```bash
git clone https://github.com/FTHTrading/genesis402-counterparty-demo.git
cd genesis402-counterparty-demo
npm install

# Free dry run: checks the live 402 challenge. Signs nothing, pays nothing.
node demo.mjs --dry-run "Coinbase Global, Inc."
```

### Live paid call (spends $0.25 USDC)

```bash
BUYER_PRIVATE_KEY=0x... node demo.mjs --live "<company name or LEI>"
```

On Windows PowerShell:

```powershell
$env:BUYER_PRIVATE_KEY="0x..."; node demo.mjs --live "<company name or LEI>"
```

The buyer wallet needs at least $0.25 USDC on Base. x402 on Base uses an EIP-3009 authorization, so the buyer needs no ETH for gas. The script refuses any quote above `MAX_USD` (default `$0.25`), both before signing and again at signing time through the x402 client's spend controls. The result and settlement are saved under `results/` (git-ignored), and the receipt id can be looked up at `https://twin.unykorn.org/receipts/<receipt_id>`.

Use a dedicated demo wallet. Do not use a treasury wallet.

## No keys in this repo

This repository contains **no private keys, API keys or secrets**. The buyer key is only ever read from the `BUYER_PRIVATE_KEY` environment variable at run time for `--live`. `.env` is git-ignored; `.env.example` lists the variable names with empty values.

## Modes

| Command | What it does | Pays? |
|---|---|---|
| `node demo.mjs --dry-run "<company>"` | Reads `/status`, sends the unpaid request, decodes the 402 challenge and checks status 402, x402 v2, Base lane, USDC asset, price within cap, and payTo format | No |
| `node demo.mjs "<company>"` | Same as `--dry-run` (no flag never pays) | No |
| `BUYER_PRIVATE_KEY=... node demo.mjs --live "<company>"` | Runs the checks, then pays and prints the report and receipt | Yes, $0.25 USDC |

## Related

- Agent kit and MCP server: https://github.com/FTHTrading/genesis402-agent-kit
- Rail status: https://twin.unykorn.org/status
- Catalog: https://twin.unykorn.org/catalog

Operated by UnyKorn LLC.
