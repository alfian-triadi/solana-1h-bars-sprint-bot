// Breadth-Scaled Momentum — deterministic long-only bot for the agent-fun/bars-replay/v1
// hourly Solana bars harness (72-hour forward window, ranked by net PnL).
//
// Idea: in a 72-bar window the biggest edge over buy-and-hold is (a) concentrating in the
// symbols already trending up and (b) holding cash when the whole complex is falling.
// Every 12 scored bars it re-ranks the universe by a volatility-normalised blend of
// 12h/24h log momentum and EMA(6)/EMA(24) trend, then targets the top 4 positive-score
// symbols with score-proportional weights (each capped by the harness max weight).
// Total exposure scales with market breadth (share of symbols with a positive score):
// full participation in a broad uptrend, mostly cash in a broad downtrend, and a small
// 35% probe in the two least-weak symbols when nothing scores positive (keeps the
// minimum-trade guardrail satisfied without forcing full exposure into a falling tape).
// A 6% stop versus position cost exits a broken position between rebalances.
// No new buys in the last 6 scored bars: fees would eat whatever a late entry could make.
// All decisions use only bars already seen (warm-up bars included); no randomness, no I/O.

import { BPS, runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const REBALANCE_EVERY = 12;
const TOP_N = 4;
const STOP_LOSS = 0.06;
const LATE_CUT_SCORED = 66; // of the 72 scored bars
const MAX_SLIPPAGE_BPS = 300;

/** Close history per symbol as floats, normalised by the first close seen (scale-free). */
const closes = new Map<string, number[]>();
const firstClose = new Map<string, bigint>();

function recordCloses(state: BarsState): void {
  for (const { symbol } of state.hello.symbols) {
    const c = state.close(symbol);
    const arr = closes.get(symbol) ?? [];
    if (c === null) {
      arr.push(arr.length > 0 ? arr[arr.length - 1] : 1);
    } else {
      if (!firstClose.has(symbol)) firstClose.set(symbol, c);
      arr.push(Number(c) / Number(firstClose.get(symbol)!));
    }
    closes.set(symbol, arr);
  }
}

function ema(values: number[], span: number): number {
  const k = 2 / (span + 1);
  let e = values[0];
  for (let i = 1; i < values.length; i++) e = values[i] * k + e * (1 - k);
  return e;
}

/** Volatility-normalised momentum/trend score; higher is stronger. Null without history. */
function score(symbol: string): number | null {
  const c = closes.get(symbol);
  if (!c || c.length < 25) return null;
  const n = c.length;
  const m12 = Math.log(c[n - 1] / c[n - 13]);
  const m24 = Math.log(c[n - 1] / c[n - 25]);
  const trend = Math.log(ema(c, 6) / ema(c, 24));
  let sq = 0;
  for (let i = n - 24; i < n; i++) {
    const r = Math.log(c[i] / c[i - 1]);
    sq += r * r;
  }
  const vol = Math.sqrt(sq / 24) || 1e-9;
  return (0.5 * m12 + 0.3 * m24 + 0.8 * trend) / (vol * 5 + 0.01);
}

await runBars({
  onBatch(state, batch) {
    recordCloses(state);
    if (state.warmingUp) return [];
    const scoredSeq = batch.seq - state.warmupBars;

    // Stop-loss first: exit any position marked 6% below its cost (fees included).
    const stops: OrderInput[] = [];
    for (const [symbol, p] of state.positions) {
      const value = state.value(symbol, p.qty);
      if (p.cost > 0n && value * 100n < p.cost * BigInt(Math.round((1 - STOP_LOSS) * 100))) {
        stops.push({ side: 'sell', symbol, qty: p.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
      }
    }
    if (stops.length > 0) return stops;

    if (scoredSeq % REBALANCE_EVERY !== 0 || scoredSeq >= LATE_CUT_SCORED) return [];

    const scores = new Map<string, number>();
    for (const { symbol } of state.hello.symbols) {
      const s = score(symbol);
      if (s !== null && state.close(symbol) !== null) scores.set(symbol, s);
    }
    if (scores.size === 0) return [];
    const ranked = [...scores.keys()].sort((a, b) => scores.get(b)! - scores.get(a)! || (a < b ? -1 : 1));
    const positive = ranked.filter((s) => scores.get(s)! > 0);
    const want = positive.length > 0 ? positive.slice(0, TOP_N) : ranked.slice(0, 2);
    const breadth = positive.length / state.hello.symbols.length;
    const exposure = positive.length > 0 ? 0.95 * (0.6 + 0.4 * breadth) : 0.35;

    const maxWeight = state.hello.caps.max_weight_bps / Number(BPS);
    const raw = want.map((s) => Math.max(scores.get(s)!, 0.05));
    const rawSum = raw.reduce((a, b) => a + b, 0);
    const targetWeight = new Map<string, number>();
    want.forEach((s, i) => targetWeight.set(s, Math.min(maxWeight, (exposure * raw[i]) / rawSum)));

    const equity = Number(state.equity);
    const orders: OrderInput[] = [];
    // Sell anything no longer wanted, or grossly overweight versus its new target.
    for (const [symbol, p] of state.positions) {
      const value = Number(state.value(symbol, p.qty));
      const target = (targetWeight.get(symbol) ?? 0) * equity;
      if (!targetWeight.has(symbol) || value > target * 1.6) {
        orders.push({ side: 'sell', symbol, qty: p.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
      }
    }
    // Buy up to target. A same-reply sell's proceeds are not in cash yet, so cap total
    // buys by current cash; any shortfall is topped up at the next rebalance.
    let cashLeft = Number(state.cash);
    const minNotional = Number(state.hello.fees.min_notional_quote_units);
    for (const symbol of want) {
      const held = state.positions.get(symbol);
      const heldValue = held ? Number(state.value(symbol, held.qty)) : 0;
      const need = targetWeight.get(symbol)! * equity - heldValue;
      const spend = Math.min(need, cashLeft);
      if (need > equity * 0.03 && spend >= minNotional) {
        orders.push({
          side: 'buy',
          symbol,
          notional_quote_units: BigInt(Math.floor(spend)),
          max_slippage_bps: MAX_SLIPPAGE_BPS,
        });
        cashLeft -= spend;
      }
    }
    return orders.slice(0, state.hello.caps.max_orders_per_bar);
  },
});
