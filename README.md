[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/tqn-99/btc-ledger/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/tqn-99/btc-ledger/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

# BTC Ledger bot — Vol-Weighted Early Long + 5% Trailing Stop

Entry for [BTC Ledger: Trade 3 Assets, Keep the Most BTC](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
($50, 3 paid). A trading bot for the make.fun BTC Ledger competition:
it starts with 1 BTC of paper money and trades ETH, SOL and RAY against
BTC on 15-minute candles, scored on final BTC × (1 − worst drawdown).

## How it works

- **First bar:** buy ETH 40%, SOL 33%, RAY 27% of total holdings
  (volatility-weighted: noisiest asset gets the smallest share).
- **After that:** per asset, sell 100% if the close falls 5% or more below
  the highest close since entry. No re-entry.
- **Equity guard:** if total holdings fall 6% or more below their peak,
  close everything and stop trading.
- Everything else is a hold. At most a handful of trades per run, so the
  0.3% fee per trade stays negligible.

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

Practice score: **1.0578 BTC** (3 trades, ~2.45% worst drawdown).

## License

MIT — see `LICENSE`.
