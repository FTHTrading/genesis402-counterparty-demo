#!/usr/bin/env node
// Genesis402 Counterparty Report demo.
//
//   node demo.mjs --dry-run "Coinbase Global, Inc."
//       Free. Asks the live endpoint without payment, checks the HTTP 402 challenge
//       (price, chain, payTo, seller), and stops. Nothing is signed or paid.
//   BUYER_PRIVATE_KEY=0x... node demo.mjs --live "Coinbase Global, Inc."
//       Pays the quoted price in USDC on Base from BUYER_PRIVATE_KEY over x402 and
//       prints the report plus its signed receipt. Refuses quotes above MAX_USD.
//
// No default mode pays: with no flag the script behaves as --dry-run.
// Screening and registry signals only: not KYC, not a compliance determination, not legal advice.
import { writeFileSync, mkdirSync } from "node:fs";

const ORIGIN = process.env.ORIGIN || "https://twin.unykorn.org";
const ENDPOINT = `${ORIGIN}/report/counterparty`;
const SKU = "counterparty-report";
const BASE = "eip155:8453";
const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const MAX_USD = Number(process.env.MAX_USD ?? "0.25");

const args = process.argv.slice(2);
const live = args.includes("--live");
const positional = args.filter((a) => !a.startsWith("--"));
const query = positional[0] || "Coinbase Global, Inc.";

function usageExit(msg) {
  if (msg) console.error(msg);
  console.error('usage: node demo.mjs [--dry-run | --live] "<company name or 20-char LEI>"');
  process.exit(2);
}
if (args.includes("--live") && args.includes("--dry-run")) usageExit("choose --dry-run or --live, not both");
if (query.length < 3 || query.length > 200) usageExit("query must be 3-200 characters");

const init = {
  method: "POST",
  headers: { "content-type": "application/json", accept: "application/json" },
  body: JSON.stringify({ params: { query } }),
};

function decodeChallenge(res, bodyText) {
  const h = res.headers.get("payment-required");
  if (h) return JSON.parse(Buffer.from(h, "base64").toString("utf8"));
  try { return JSON.parse(bodyText); } catch { return null; }
}

console.log(`Genesis402 counterparty demo  (${live ? "LIVE: will pay" : "DRY RUN: no payment"})`);
console.log(`endpoint : POST ${ENDPOINT}`);
console.log(`target   : ${query}`);

// 1. Rail health (free).
try {
  const st = await (await fetch(`${ORIGIN}/status`)).json();
  console.log(`rail     : healthy=${st.healthy} origin=${st.origin} payable=${st.endpoints?.payable}/${st.endpoints?.advertised} checked_at=${st.checked_at}`);
} catch (e) {
  console.log(`rail     : status check failed (${e.message})`);
}

// 2. Unpaid request -> expect HTTP 402 with the x402 v2 challenge.
const probe = await fetch(ENDPOINT, init);
const probeText = await probe.text();
console.log(`\nHTTP ${probe.status} ${probe.statusText || ""}`.trim());
if (probe.status === 503 || /upstream_unavailable/.test(probeText)) {
  console.error("FAIL: endpoint returned 503 / upstream_unavailable. Not proceeding.");
  console.error(probeText.slice(0, 500));
  process.exit(1);
}
if (probe.status !== 402) {
  console.error(`FAIL: expected 402 Payment Required, got ${probe.status}`);
  console.error(probeText.slice(0, 500));
  process.exit(1);
}
const ch = decodeChallenge(probe, probeText);
if (!ch || !Array.isArray(ch.accepts)) {
  console.error("FAIL: 402 response has no decodable payment challenge");
  process.exit(1);
}
const base = ch.accepts.find((a) => a.network === BASE && a.scheme === "exact");
console.log(`x402     : version ${ch.x402Version}, ${ch.accepts.length} payment lanes`);
for (const a of ch.accepts) {
  const amt = Number(a.amount ?? a.maxAmountRequired) / 1e6;
  console.log(`  - ${a.scheme} ${a.network}: ${amt} -> ${a.payTo}`);
}
if (!base) { console.error("FAIL: no Base USDC lane in the challenge"); process.exit(1); }
const usd = Number(base.amount ?? base.maxAmountRequired) / 1e6;
const assetOk = String(base.asset).toLowerCase() === BASE_USDC.toLowerCase();
const seller = ch.seller || {};
console.log(`\nquote    : $${usd} USDC on Base (eip155:8453), asset ${base.asset}${assetOk ? " (native USDC)" : " (UNEXPECTED ASSET)"}`);
console.log(`payTo    : ${base.payTo}`);
if (seller.name) console.log(`seller   : ${seller.name} (ERC-8004 agent #${seller.agent_id}, specialist ${seller.specialist ?? "-"}, collector #${seller.collector ?? "-"})`);

const checks = [
  ["HTTP 402 Payment Required", probe.status === 402],
  ["x402 version 2", ch.x402Version === 2],
  ["Base exact lane present", Boolean(base)],
  ["asset is Base USDC", assetOk],
  [`price $${usd} within MAX_USD $${MAX_USD}`, usd > 0 && usd <= MAX_USD],
  ["payTo is an EVM address", /^0x[0-9a-fA-F]{40}$/.test(base.payTo || "")],
];
let ok = true;
console.log("\nchallenge checks:");
for (const [name, pass] of checks) { console.log(`  [${pass ? "PASS" : "FAIL"}] ${name}`); if (!pass) ok = false; }
if (!ok) { console.error("\nDRY RUN FAILED"); process.exit(1); }

if (!live) {
  console.log("\nDRY RUN PASSED: live 402 challenge verified. Nothing was signed or paid.");
  console.log('To run the paid call: BUYER_PRIVATE_KEY=0x... node demo.mjs --live "<company>"');
  process.exit(0);
}

// 3. LIVE: pay from BUYER_PRIVATE_KEY. Only reached with --live.
const key = process.env.BUYER_PRIVATE_KEY;
if (!/^0x[0-9a-fA-F]{64}$/.test(key || "")) {
  console.error("\n--live needs BUYER_PRIVATE_KEY (0x + 64 hex) in the environment. Nothing paid.");
  process.exit(2);
}
const { wrapFetchWithPaymentFromConfig, decodePaymentResponseHeader } = await import("@x402/fetch");
const { ExactEvmScheme } = await import("@x402/evm");
const { privateKeyToAccount } = await import("viem/accounts");
const account = privateKeyToAccount(key);
console.log(`\nbuyer    : ${account.address} (paying up to $${MAX_USD} USDC on Base)`);

const paidFetch = wrapFetchWithPaymentFromConfig(fetch, {
  schemes: [{ network: BASE, client: new ExactEvmScheme(account) }],
  spendControls: { maxAmountPerPayment: `$${MAX_USD}` },
});
const res = await paidFetch(ENDPOINT, init);
const pr = res.headers.get("payment-response");
let settlement = null;
if (pr) { settlement = decodePaymentResponseHeader(pr); console.log("settlement:", JSON.stringify(settlement)); }
const text = await res.text();
let result; try { result = JSON.parse(text); } catch { result = { raw: text }; }
console.log(`HTTP ${res.status}`);
console.log(JSON.stringify(result, null, 2));

mkdirSync("results", { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const out = `results/counterparty-${stamp}.json`;
writeFileSync(out, JSON.stringify({ sku: SKU, endpoint: ENDPOINT, query, buyer: account.address, status: res.status, settlement, result }, null, 2));
console.log(`saved    : ${out}`);
const rid = result?.receipt?.receipt_id;
if (rid) console.log(`receipt  : ${ORIGIN}/receipts/${rid}`);
process.exit(res.ok ? 0 : 1);
