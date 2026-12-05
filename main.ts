// BTC Ledger bot — Vol-Weighted Early Long + 5% Trailing Stop.
//
// Idea, in one paragraph: over a single 72-hour window the outcome is
// decided by the market regime, not by fine-tuning. The only robust edge
// is to be fully long the alt-vs-BTC factor from the first bar, sized
// inversely to each asset's noise, and to exit only on a large confirmed
// breakdown. Every extra trade pays 0.3% and every fast exit gets
// whipsawed by 15-minute noise, so this bot trades at most a handful of
// times: three buys on the first bar, then at most one sell per asset.
//
// Rules the bot mirrors exactly (all amounts are exact BigInt integers):
//   - paper money starts at 1 BTC = 1_000_000_000_000 pBTC
//   - total holdings E = BTC balance + every position at its latest close
//   - a buy of N% spends floor(E * N / 100) and fills at the asset's next
//     candle open, quantity = floor(floor(spend * 9970 / 10000) * 10^12 / open)
//   - a sell of N% sells floor(floor(E * N / 100) * 10^12 / latest close),
//     or the whole position when that is as much or more, and fills at the
//     next open with proceeds floor(value(qty, open) * 9970 / 10000)
//   - orders fill in the order they were decided, before the next step's
//     first line; an order on the last step never fills
//
// The bot keeps the same books the engine keeps, so its own view of E,
// its balance and its positions always matches the engine's. It is fully
// deterministic: no randomness, no clock, no network, no state carried
// between runs. It reads candle lines on stdin and answers one decision
// per line on stdout until stdin closes.

import { writeSync } from "node:fs";
import * as readline from "node:readline";

const START_PBTC = 1000000000000n;
const SCALE = 1000000000000n; // 10^12: pBTC per BTC, and 10^-12 units per asset
const FEE_NUM = 9970n; // 0.3% fee: the trader keeps 9970/10000 of the value
const FEE_DEN = 10000n;

// Share of total holdings bought on the first bar, per asset. The shares
// are sized inversely to 15-minute volatility (ETH 0.31%, SOL 0.37%,
// RAY 0.46% on the practice window), so the noisiest asset gets the
// smallest position. The three shares add to 100% of holdings.
const TARGET_PCT: Record<string, number> = { ETH: 40, SOL: 33, RAY: 27 };

// Trailing stop: sell the whole position when the close has fallen 5% or
// more below the highest close seen since that position was opened.
// A 5% band is wide enough that 15-minute noise never trips it on its
// own, but a real breakdown still gets cut.
const STOP_NUM = 95n;
const STOP_DEN = 100n;

// Equity guard: if total holdings have fallen 6% or more below their
// peak, close every position and stop trading for the rest of the run.
// Insurance only — it never fired on any window we tested.
const GUARD_NUM = 94n;
const GUARD_DEN = 100n;

type PendingBuy = { spend: bigint };
type PendingSell = { qty: bigint };

type Candle = {
  asset: string;
  t: number;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
};

type Decision = { action: "hold" } | { action: "buy"; pct: number } | { action: "sell"; pct: number };

const HOLD: Decision = { action: "hold" };

// --- Ledger state (mirrors the engine, exactly) --------------------------

let btc = START_PBTC; // BTC balance, pBTC
const pos = new Map<string, bigint>(); // asset -> quantity in 10^-12 units
const lastClose = new Map<string, bigint>(); // asset -> latest close, pBTC
const peak = new Map<string, bigint>(); // asset -> highest close since entry
const entered = new Set<string>(); // assets we have already bought once
const pendingBuy = new Map<string, PendingBuy>();
const pendingSell = new Map<string, PendingSell>();
let pendingBuySpend = 0n; // BTC already promised to buys waiting to fill
let equityPeak = START_PBTC; // highest total holdings seen so far
let guardTripped = false;

// value(q, p) = floor(q * p / 10^12): the BTC value of q units at price p.
function valueOf(qty: bigint, price: bigint): bigint {
  return (qty * price) / SCALE;
}

// Total holdings E: BTC balance plus every position at its latest close.
function totalHoldings(): bigint {
  let e = btc;
  for (const [asset, qty] of pos) {
    const close = lastClose.get(asset);
    if (close !== undefined && qty > 0n) e += valueOf(qty, close);
  }
  return e;
}

// --- Fills -----------------------------------------------------------------
//
// An order decided on one step fills at its asset's next candle open.
// Fills are applied lazily, when that asset's next line arrives, which is
// exactly when the engine would have filled it.

function applyPendingFill(asset: string, open: bigint): void {
  const buy = pendingBuy.get(asset);
  if (buy !== undefined) {
    pendingBuy.delete(asset);
    pendingBuySpend -= buy.spend;
    const qty = ((((buy.spend * FEE_NUM) / FEE_DEN) * SCALE) / open);
    if (qty > 0n) {
      btc -= buy.spend;
      pos.set(asset, (pos.get(asset) ?? 0n) + qty);
    } else {
      // A buy whose quantity floors to 0 is rejected at the fill and
      // takes no BTC. The entry attempt did not happen, so allow a fresh
      // buy attempt on the asset's next line instead of giving up on it.
      entered.delete(asset);
      peak.delete(asset);
    }
  }
  const sell = pendingSell.get(asset);
  if (sell !== undefined) {
    pendingSell.delete(asset);
    const proceeds = (valueOf(sell.qty, open) * FEE_NUM) / FEE_DEN;
    btc += proceeds;
    pos.set(asset, (pos.get(asset) ?? 0n) - sell.qty);
  }
}

// --- Decisions ---------------------------------------------------------------

function decide(candle: Candle): Decision {
  const asset = candle.asset;
  const open = BigInt(candle.open);
  const close = BigInt(candle.close);

  // 1. Settle anything this asset had waiting to fill at this open.
  applyPendingFill(asset, open);

  // 2. Mark the latest close, then refresh total holdings and its peak.
  lastClose.set(asset, close);
  const e = totalHoldings();
  if (e > equityPeak) equityPeak = e;

  // 3. Equity guard: a 6% drawdown on total holdings closes everything.
  if (!guardTripped && (e * GUARD_DEN <= equityPeak * GUARD_NUM)) {
    guardTripped = true;
  }

  const target = TARGET_PCT[asset];
  const qty = pos.get(asset) ?? 0n;

  // 4. First sight of an asset: buy the target share of total holdings.
  //    Never spend BTC already promised to another buy still waiting to
  //    fill; if the affordable share drops under the 20% minimum, hold
  //    and try again on the asset's next line.
  if (target !== undefined && !entered.has(asset) && !guardTripped) {
    let pct = target;
    let spend = (e * BigInt(pct)) / 100n;
    const available = btc - pendingBuySpend;
    if (spend > available) {
      spend = available;
      pct = Number((spend * 100n) / e);
      if (pct < 20) return HOLD;
      spend = (e * BigInt(pct)) / 100n;
    }
    if (spend <= 0n) return HOLD;
    pendingBuy.set(asset, { spend });
    pendingBuySpend += spend;
    entered.add(asset);
    peak.set(asset, close);
    return { action: "buy", pct };
  }

  // 5. Holding a position: sell it all on a 5% trailing-stop break, or
  //    when the equity guard has tripped. Otherwise hold — never re-enter.
  if (qty > 0n && !pendingSell.has(asset)) {
    const prevPeak = peak.get(asset) ?? close;
    const newPeak = close > prevPeak ? close : prevPeak;
    peak.set(asset, newPeak);
    const stopHit = close * STOP_DEN <= newPeak * STOP_NUM;
    if (guardTripped || stopHit) {
      pendingSell.set(asset, { qty });
      return { action: "sell", pct: 100 };
    }
  }

  return HOLD;
}

// --- Main loop ---------------------------------------------------------------

// One line in, exactly one line out, before the next line is sent.
// Answers are written synchronously so nothing is ever reordered or lost.
const input = readline.createInterface({ input: process.stdin, terminal: false });

input.on("line", (text: string) => {
  let decision: Decision = HOLD;
  try {
    const candle = JSON.parse(text) as Candle;
    if (
      typeof candle.asset === "string" &&
      typeof candle.open === "string" &&
      typeof candle.close === "string"
    ) {
      decision = decide(candle);
    }
  } catch {
    decision = HOLD;
  }
  writeSync(1, JSON.stringify(decision) + "\n");
});

input.on("close", () => {
  process.exit(0);
});
