// BTC Ledger bot — Patient Dip-Scalper + Fallback (dipS3-FB264).
//
// Idea, in one paragraph: over a single 72-hour window the outcome is
// decided by the market regime, not by fine-tuning. An early-long bot
// wins only when the window rallies; a patient dip-scalper wins when it
// goes flat or crashes, because it buys only after a real pullback and
// exits fast on a small gain, a hard stop, or a time cap. This bot never
// chases: it waits for a 3% dip off the 18-bar high, takes 33% of total
// holdings, and sells everything at the first of +5%, -8% from peak, or
// 48 bars held. If nothing ever dips enough to trade, a one-time fallback
// at step 264 buys the asset closest to its running high, so the entry
// always has at least one filled trade. Every trade pays 0.3%, so the
// bot trades a handful of times at most.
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

// One fixed size for every buy: 33% of total holdings. (The engine only
// accepts whole percents from 20 to 100, so 33 is always legal.)
const BUY_PCT = 33;

// Dip trigger: buy when the close is at least 3% below the highest close
// of the last 18 bars, current bar included.
const LOOKBACK = 18;
const DIP_NUM = 97n;
const DIP_DEN = 100n;

// Exit, first of: 48 bars held, close 5% above the fill price, or close
// 8% below the highest close since entry.
const MAX_HOLD_BARS = 48;
const TAKE_NUM = 105n;
const TAKE_DEN = 100n;
const STOP_NUM = 92n;
const STOP_DEN = 100n;

// Fallback: if no trade has filled by the first line of step 264, buy
// 33% of the asset with the smallest drawdown from its running high.
// The target is chosen once, on that first line, and never re-chosen.
const FALLBACK_STEP = 264;

// Lines arrive step by step, one per asset, in the order ETH, SOL, RAY.
const ASSETS = ["ETH", "SOL", "RAY"];
const STEP_MS = 15 * 60 * 1000;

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
const pendingBuy = new Map<string, PendingBuy>();
const pendingSell = new Map<string, PendingSell>();
let pendingBuySpend = 0n; // BTC already promised to buys waiting to fill
let filledTrades = 0; // filled orders of our own (buys + sells)

// --- Strategy state ---------------------------------------------------------

const closes = new Map<string, bigint[]>(); // asset -> closes, oldest first
const runMax = new Map<string, bigint>(); // asset -> highest close ever seen
const holding = new Map<string, { entryStep: number; entryPrice: bigint; peak: bigint }>();
let firstT: number | null = null; // close time of the very first line
let fallbackChosen = false;
let fallbackTarget: string | null = null;
let fallbackDone = false;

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

// Window step of a line, from its close time: steps are 15 minutes apart
// and every line of one step shares the same close time.
function stepOf(t: number): number {
  if (firstT === null) firstT = t;
  return Math.floor((t - firstT) / STEP_MS);
}

// --- Fills -----------------------------------------------------------------
//
// An order decided on one step fills at its asset's next candle open.
// Fills are applied lazily, when that asset's next line arrives, which is
// exactly when the engine would have filled it.

function applyPendingFill(asset: string, open: bigint, step: number): void {
  const buy = pendingBuy.get(asset);
  if (buy !== undefined) {
    pendingBuy.delete(asset);
    pendingBuySpend -= buy.spend;
    const qty = ((buy.spend * FEE_NUM) / FEE_DEN) * SCALE / open;
    if (qty > 0n) {
      btc -= buy.spend;
      pos.set(asset, (pos.get(asset) ?? 0n) + qty);
      // The position starts here: entry price is what we paid, the peak
      // starts at that price, and the hold clock starts at this step.
      holding.set(asset, { entryStep: step, entryPrice: open, peak: open });
      filledTrades += 1;
    }
    // A buy whose quantity floors to 0 is rejected at the fill and takes
    // no BTC; the asset simply stays unheld and the dip rule may try
    // again on a later line.
  }
  const sell = pendingSell.get(asset);
  if (sell !== undefined) {
    pendingSell.delete(asset);
    const proceeds = (valueOf(sell.qty, open) * FEE_NUM) / FEE_DEN;
    btc += proceeds;
    pos.set(asset, (pos.get(asset) ?? 0n) - sell.qty);
    holding.delete(asset);
    filledTrades += 1;
  }
}

// --- Orders -----------------------------------------------------------------

// Decide a buy of BUY_PCT percent of total holdings, reduced only when
// BTC already promised to other buys still waiting to fill leaves less.
// Returns null when even the reduced size would fall under the engine's
// 20% minimum, in which case the caller holds and tries again next line.
function planBuy(e: bigint): { pct: number; spend: bigint } | null {
  let pct = BUY_PCT;
  let spend = (e * BigInt(pct)) / 100n;
  const available = btc - pendingBuySpend;
  if (spend > available) {
    spend = available;
    pct = Number((spend * 100n) / e);
    if (pct < 20) return null;
    spend = (e * BigInt(pct)) / 100n;
  }
  if (spend <= 0n) return null;
  return { pct, spend };
}

function placeBuy(asset: string, e: bigint): Decision {
  const plan = planBuy(e);
  if (plan === null) return HOLD;
  pendingBuy.set(asset, { spend: plan.spend });
  pendingBuySpend += plan.spend;
  return { action: "buy", pct: plan.pct };
}

// --- Decisions ---------------------------------------------------------------

function decide(candle: Candle): Decision {
  const asset = candle.asset;
  const open = BigInt(candle.open);
  const close = BigInt(candle.close);
  const step = stepOf(candle.t);

  // 1. Settle anything this asset had waiting to fill at this open.
  applyPendingFill(asset, open, step);

  // 2. Record the close: history for the dip trigger, latest close for
  // total holdings, and the running high for the fallback choice.
  const hist = closes.get(asset) ?? [];
  hist.push(close);
  closes.set(asset, hist);
  lastClose.set(asset, close);
  const prevMax = runMax.get(asset);
  if (prevMax === undefined || close > prevMax) runMax.set(asset, close);

  const e = totalHoldings();
  const qty = pos.get(asset) ?? 0n;

  // 3. Fallback, once: on the first line of step 264, if nothing has
  // filled yet, pick the asset closest to its running high. The pick
  // happens here, a single time; the buy itself is placed below, on the
  // picked asset's own line of this step.
  if (step === FALLBACK_STEP && !fallbackChosen && filledTrades === 0) {
    fallbackChosen = true;
    let best: string | null = null;
    for (const name of ASSETS) {
      const mx = runMax.get(name);
      const lc = lastClose.get(name);
      if (mx === undefined || lc === undefined || mx === 0n) continue;
      if (best === null) {
        best = name;
        continue;
      }
      // Smallest drawdown (mx - lc) / mx wins; compare by cross
      // multiplication so no rounding ever enters the choice.
      const mxB = runMax.get(best) as bigint;
      const lcB = lastClose.get(best) as bigint;
      if ((mx - lc) * mxB < (mxB - lcB) * mx) best = name;
    }
    fallbackTarget = best;
  }

  // 4. The fallback buy: on the picked asset's line of step 264.
  if (
    step === FALLBACK_STEP &&
    !fallbackDone &&
    fallbackTarget !== null &&
    asset === fallbackTarget &&
    qty === 0n &&
    !pendingBuy.has(asset)
  ) {
    fallbackDone = true;
    return placeBuy(asset, e);
  }

  // 5. Holding a position: sell it all at the first of the three exits.
  //    The peak tracks closes since entry, starting at the fill price.
  const held = holding.get(asset);
  if (qty > 0n && held !== undefined && !pendingSell.has(asset)) {
    if (close > held.peak) held.peak = close;
    const barsHeld = step - held.entryStep;
    const takeHit = close * TAKE_DEN >= held.entryPrice * TAKE_NUM;
    const stopHit = close * STOP_DEN <= held.peak * STOP_NUM;
    if (barsHeld >= MAX_HOLD_BARS || takeHit || stopHit) {
      pendingSell.set(asset, { qty });
      return { action: "sell", pct: 100 };
    }
    return HOLD;
  }

  // 6. Not holding: buy when the close sits at least 3% below the
  //    highest close of the last 18 bars, current bar included. No
  //    re-entry timer: after a sell fills, the next dip may buy again.
  if (qty === 0n && !pendingBuy.has(asset) && hist.length >= LOOKBACK) {
    let mx = 0n;
    for (let i = hist.length - LOOKBACK; i < hist.length; i += 1) {
      if (hist[i] > mx) mx = hist[i];
    }
    if (close * DIP_DEN <= mx * DIP_NUM) {
      return placeBuy(asset, e);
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
      typeof candle.close === "string" &&
      typeof candle.t === "number"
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
