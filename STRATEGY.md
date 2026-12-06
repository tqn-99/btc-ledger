# STRATEGY.md — Patient Dip-Scalper + Fallback (dipS3-FB264)

## The idea in one paragraph

Over a single 72-hour window the outcome is decided by the market regime,
not by fine-tuning. An early-long bot wins only when the window rallies;
this bot is built for the other two regimes. It never chases price: it
waits for a real pullback — a close at least 3% below the highest close of
the last 18 bars — buys a fixed 33% of total holdings, and exits fast at
the first of three exits: +5% from the fill price, −8% from the peak
since entry, or 48 bars held. Every trade pays a 0.3% fee, so the bot
trades only a handful of times. If no dip ever comes, a one-time fallback
at step 264 buys the asset closest to its running high, so the entry
always has at least one filled trade (an entry with none ranks below
every entry that traded and takes no prize).

## What the bot does

Starting from 1.0 BTC of paper money, per asset, per 15-minute bar:

- **Not holding:** buy 33% of total holdings when
  `close ≤ 97% × max(close of the last 18 bars, current bar included)`.
  No re-entry timer: after a sell fills, the next dip may buy again.
- **Holding:** sell 100% at the first of:
  - 48 bars held since the buy filled, or
  - `close ≥ 105% × fill price`, or
  - `close ≤ 92% × highest close since entry` (peak starts at the fill
    price and only ever rises).
- **Fallback:** if zero trades have filled by the first line of step 264,
  buy 33% of the asset with the smallest drawdown from its running high
  — drawdown = (running max − latest close) / running max, compared
  exactly with integer cross-multiplication. The target is chosen once,
  on that first line; the buy is placed on the target's own line of
  step 264.
- **No equity guard, no momentum filter, no clock.** Everything else is
  a hold. All accounting is exact integer arithmetic (BigInt), mirroring
  the engine: total holdings = BTC balance + positions at latest close;
  fills at the next candle open with the 0.3% fee; orders decided on the
  last step never fill; decisions are deterministic, so two runs give
  identical answers.

## Why this, and what it gives up

Measured on the practice window and on 179 rolling 72-hour windows of
public Coinbase data (20 Oct–6 Dec 2026), this strategy is the strongest
candidate in flat and crash regimes — the two regimes where the paid
places are cheapest — and the most robust worst case of any strategy
tested (worst rolling window 0.9511 vs 0.8876 for the early-long entry
it replaces). Its practice score is **1.0083**, lower than the
early-long entry it replaces (1.0578): that is the price of the regime
bet, stated openly. If the final window rallies like the practice
window did, this bot will lose to the early-long bot — but even the
early-long bot's rally score would almost certainly not reach the top 3
in a rally final. This bot bets on the flat/crash regimes, where it is
genuinely strongest.

## Measured results (practice window, official kit grader)

- Practice score: **1.008276239953** (final BTC 1.0156, worst drawdown
  0.72%, 3 filled trades — all RAY).
- Rolling 179 windows: median 0.9902, mean 0.9871, min 0.9511,
  max 1.0180, ~3.3 trades per window.
- Per regime (median): rally 0.9897, flat 0.9911, crash 0.9764.
- Estimated chance of a top-3 finish: ~5–8% (rally ~0–1%, flat ~5–8%,
  crash ~10–20%) — against under 1% for the entry it replaces. No
  strategy tested had a better than ~10% chance; the final is one
  72-hour regime draw.

## Risks, honestly

- The final is one regime draw; the probability estimates use subjective
  regime weights (rally 40% / flat 40% / crash 20%).
- The crash sample is only 6 rolling windows, so the crash numbers are
  the least certain.
- Rolling windows overlap (effective n ≈ 16) and Coinbase data is a
  proxy for the house's DEX pool recordings, not the same data.
- If the final mirrors the practice window (a back-loaded rally), the
  fixed-schedule replay entries at the top of the practice leaderboard
  could sweep the paid places together — outside any strategy's control.
