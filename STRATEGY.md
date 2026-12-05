# STRATEGY.md — Vol-Weighted Early Long + 5% Trailing Stop

## The idea in one paragraph

Over a single 72-hour window the outcome is decided by the market regime,
not by fine-tuning. The only robust edge is to be fully long the alt-vs-BTC
factor from the first bar, sized inversely to each asset's noise, and to exit
only on a large confirmed breakdown. Every extra trade pays a 0.3% fee and
every fast exit gets whipsawed by 15-minute noise, so this bot trades at
most a handful of times: three buys on the first bar, then at most one sell
per asset.

## What the bot does

Starting from 1.0 BTC of paper money, on the first bar of the window it buys:

- **ETH — 40%** of total holdings
- **SOL — 33%** of total holdings
- **RAY — 27%** of total holdings

The shares add to 100% and are sized inversely to 15-minute volatility
(ETH 0.31%, SOL 0.37%, RAY 0.46% on the practice window), so the noisiest
asset gets the smallest position. Buys are limited to BTC not already
promised to another buy still waiting to fill, so no order is ever rejected
for insufficient balance.

After that, per asset, the bot tracks the highest close seen since entry.
If the close falls **5% or more** below that peak, it sells 100% of the
position. There is **no re-entry**.

An equity guard runs on top: if total holdings fall **6% or more** below
their peak, the bot closes every position and stops trading for the rest of
the run. It is insurance only — it never fired on any window tested.

Everything else is a hold. There are no other indicators, no randomness,
no clock, no network. All accounting is exact integer arithmetic (BigInt),
mirroring the engine: total holdings = BTC balance + positions at latest
close; fills at the next candle open with the 0.3% fee; decisions are
deterministic, so two runs give identical answers.

## Why this shape

- **Fee is the dominant cost.** The house momentum baseline makes 440
  trades and loses ~0.23 BTC to fees alone (practice score 0.62). Any
  strategy trading more than ~20 times scores under 0.99. This bot trades
  3 times when the stop never fires.
- **Fast exits lose to noise.** Trailing stops of 1.5–2%, EMA exits and
  re-entries all scored 0.93–0.97 on the practice window: 15-minute noise
  triggers the exit, fees pile up, and the re-entry misses the move. A 5%
  band is wide enough that noise alone never trips it (practice max
  drawdown was 2.45%), while a real breakdown still gets cut.
- **The rally is back-loaded.** On the practice window the alt-vs-BTC move
  came almost entirely in the last ~48 bars. Anyone who exited mid-chop
  missed the whole rally. Buying on bar one and refusing to exit on
  anything but a large breakdown is what captures it.
- **Volatility weighting helps a little, everywhere.** The 40/33/27 split
  beat equal 33/33/33 on the practice window and on both out-of-sample
  windows tested — a small, consistent improvement, not a one-window fit.
- **Only two effective parameters** (position size, 5% stop), and both are
  stable: stop 5% vs 6% gives identical practice results, and 33/33/33 vs
  40/33/27 differs by less than 0.004.

## Measured results (official kit grader, practice window 1–4 Dec 2026)

| Bot | Score | Final BTC | Worst drawdown | Trades |
|---|---|---|---|---|
| This bot | **1.0578** | ~1.058 | ~2.45% | 3 |
| Buy-and-hold 33/33/33, never sell | 1.0544 | ~1.054 | ~2.45% | 3 |
| Hold (never trades, not prize-eligible) | 1.0000 | 1.0000 | 0.00% | 0 |
| House momentum baseline | 0.6209 | 0.7880 | 21.20% | 440 |

On two flat out-of-sample windows (24–30 Nov, Coinbase data) the bot
scores 0.967 / 0.954 — it loses in flat markets, like every aggressive
design. That is the honest trade-off: this bot wins big if the final window
trends up for alts, and loses if it goes flat or crashes. The final window
is one 72-hour regime draw; no amount of tuning changes that.

## Risks

- If the final window is flat or alts fall vs BTC, this bot most likely
  does not place.
- A house bot finishing in a paid place holds that place; its prize
  refunds to the sponsor and nobody moves up.
- If more than 5 of 288 candles are missing for any asset in the final
  window, the window is not graded and the prize returns to the sponsor.
