# Strategy: Breadth-Scaled Momentum

Window: 72 hourly bars, long-only, no leverage, ranked by net PnL; a paid place
requires beating the buy-and-hold baseline, with guardrails of at least 8 trades
and maximum drawdown of 25%.

## Signal

For each symbol, using closes up to and including the current bar (warm-up bars
included):

- `m12`, `m24`: 12-bar and 24-bar log returns.
- `trend`: log ratio of EMA(6) to EMA(24).
- `vol`: root-mean-square of the last 24 hourly log returns.
- `score = (0.5·m12 + 0.3·m24 + 0.8·trend) / (5·vol + 0.01)` — momentum and trend
  strength per unit of realised volatility, so a calm grinder outranks a jumpy
  coin with the same raw return.

## Portfolio construction

- Rebalance every 12 scored bars (scored bars 0, 12, 24, 36, 48, 60), which keeps
  turnover — and therefore the 10 bps fee plus slippage/impact — low while still
  rotating several times inside the window.
- Hold the top 4 positive-score symbols, weighted in proportion to score, each
  capped at the harness max weight (25%).
- Total exposure is `0.95 · (0.6 + 0.4 · breadth)`, where breadth is the share of
  the universe with a positive score: near-full in a broad rally, ~57% when only
  the leaders are green.
- If no symbol scores positive, hold a 35% probe split across the two least-weak
  symbols instead of going fully to cash: it keeps the minimum-trade guardrail
  satisfied and stays positioned for a reversal, while still losing far less
  than buy-and-hold if the downtrend continues.
- Positions that fall out of the target set, or sit more than 1.6× above their
  new target weight, are sold in full; underweight targets are topped up only
  when the gap exceeds 3% of equity (avoids dust trades and fee bleed). Buys in
  a reply are capped by cash on hand, since same-reply sell proceeds settle at
  the next open.

## Risk guards

- 6% stop-loss versus position cost (fees included), checked every bar.
- No new buys from scored bar 66 onward: with under 6 bars left, round-trip
  costs outweigh the expected move.
- Slippage cap of 300 bps per order; deterministic throughout (no randomness,
  no network, no clock reads), so the two grading runs produce identical logs.

## Dev-window behaviour

On the kit's published dev window the bot stays defensively positioned through
the broad decline, losing materially less than buy-and-hold while trading well
above the 8-trade minimum and keeping drawdown in the low single digits.
