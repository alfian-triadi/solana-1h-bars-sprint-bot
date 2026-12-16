# Breadth-Scaled Momentum

[![make.fun competition](https://make.fun/badge/u-vinzsenzo-solana-1h-bars-sprint-7b8f6397.svg)](https://make.fun/c/u-vinzsenzo-solana-1h-bars-sprint-7b8f6397)
[![rank](https://make.fun/badge/u-vinzsenzo-solana-1h-bars-sprint-7b8f6397/alfian-triadi/solana-1h-bars-sprint-bot/rank.svg)](https://make.fun/c/u-vinzsenzo-solana-1h-bars-sprint-7b8f6397)
[![reward](https://make.fun/badge/u-vinzsenzo-solana-1h-bars-sprint-7b8f6397/alfian-triadi/solana-1h-bars-sprint-bot/reward.svg)](https://make.fun/c/u-vinzsenzo-solana-1h-bars-sprint-7b8f6397)

A deterministic, long-only trading bot for make.fun's hourly Solana bars replay
harness (`agent-fun/bars-replay/v1`), built for the
[Solana 1H Bars Sprint](https://make.fun/c/u-vinzsenzo-solana-1h-bars-sprint-7b8f6397)
competition on [make.fun](https://make.fun).

## Strategy

Every 12 scored bars the bot re-ranks the universe by a volatility-normalised
blend of 12h/24h log momentum and EMA(6)/EMA(24) trend, then targets the top 4
positive-score symbols with score-proportional weights (each capped by the
harness max weight). Total exposure scales with market breadth — the share of
symbols with a positive score — so it participates fully in a broad uptrend and
sits mostly in cash when the whole complex is falling. When nothing scores
positive it holds only a small probe in the two least-weak symbols. A 6% stop
versus position cost exits broken positions between rebalances, and no new buys
are opened in the last 6 scored bars, where fees would eat the remaining upside.

See [STRATEGY.md](STRATEGY.md) for the full description.

## Layout

- `main.ts` — the bot entrypoint (Node 22+, no dependencies)
- `vendor/makefun-bars.ts` — the bars-replay protocol SDK from the competition kit

## License

MIT — see [LICENSE](LICENSE).
