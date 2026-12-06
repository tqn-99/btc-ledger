[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/tqn-99/btc-ledger/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/tqn-99/btc-ledger/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

# BTC Ledger bot — Patient Dip-Scalper + Fallback

Entry for [BTC Ledger: Trade 3 Assets, Keep the Most BTC](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
($50, 3 paid). A trading bot for the make.fun BTC Ledger competition:
it starts with 1 BTC of paper money and trades ETH, SOL and RAY against
BTC on 15-minute candles, scored on final BTC × (1 − worst drawdown).

## How it works

- **Dip entry:** per asset, buy 33% of total holdings when the close is
  at least 3% below the highest close of the last 18 bars.
- **Fast exits:** sell 100% at the first of 48 bars held, +5% from the
  fill price, or −8% from the peak since entry.
- **Fallback:** if no trade has filled by step 264, buy 33% of the asset
  closest to its running high, so the entry always trades.
- No equity guard, no re-entry timer. A handful of trades per run, so
  the 0.3% fee per trade stays negligible.

See `STRATEGY.md` for the full reasoning, measured results and risks.

## Files

- `main.ts` — the bot (Node 22, stdlib only, no network, deterministic)
- `STRATEGY.md` — how the bot decides (required by the competition)
- `LICENSE` — MIT

## Run it

```sh
node main.ts < candles.ndjson
```

It reads one candle JSON object per line on stdin and writes exactly one
decision (`{"action":"hold"}` / `{"action":"buy","pct":N}` /
`{"action":"sell","pct":N}`) per line on stdout.

## Grade locally (practice window, official kit grader)

```sh
node <kit>/cli/makefun.mjs grade-local --kit <kit> --bot . --driver process
```

Practice score: **1.0083 BTC** (final 1.0156, worst drawdown 0.72%,
3 filled trades, all RAY). This is lower than the early-long entry it
replaces (1.0578) — a deliberate regime bet on flat/crash finals, where
this strategy is strongest and the paid places are cheapest.

## License

MIT — see `LICENSE`.
