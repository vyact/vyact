import {expect, it} from 'vitest';
import {allocate, calculateBacktest, defaultBacktest, type BacktestQuarter, type Candidate} from './backtest';

const stock = {stocksId: 1, buyOp: 1000, sellOp: 1100, sellCp: 1050, maxHp: 1900, minLp: 800} as Candidate;
const row = {originBuyDate: '2020-01-01', originSellDate: '2020-04-01', closedQuarter: 'Y', finalItems: [stock]} as BacktestQuarter;
const query = {...defaultBacktest, investAmt: 10_000_000, slippage: 0};

it('redistributes capped budgets without overspending', () => {
    expect(allocate(101, [10, 25, 90, 90])).toEqual([10, 25, 33, 33]);
    expect(allocate(100, [])).toEqual([]);
});

it('keeps the exact threshold uncapped and floors fees separately', () => {
    const result = calculateBacktest([row, row], query);
    expect(result.quarters[0].positions[0]).toMatchObject({quantity: 10000, fee: 25150, gain: 974850, hit: false});
    expect(result.assets).toBe(11949700);
    const compound = calculateBacktest([row, row], {...query, sameInvestAmt: false});
    expect(compound.quarters[1].principal).toBe(10974850);
    expect(compound.assets).toBeGreaterThan(result.assets);
});

it('applies adjustment, tick rounding, target exit and open quarter mark', () => {
    const adjusted = {...row, adjusted: {1: {preAdjustmentDate: '2020-01-02', adjustmentRatio: 0.5}}};
    const {quarters} = calculateBacktest([adjusted, {...row, closedQuarter: 'N'}], defaultBacktest);
    expect(quarters[0].positions[0]).toMatchObject({buy: 503, sell: 950, hit: true});
    expect(quarters[1].positions[0]).toMatchObject({buy: 1005, sell: 1045});
});

it('keeps unallocated cash and skips invalid entry prices', () => {
    const bad = {...row, finalItems: [{...stock, buyOp: 0}]};
    expect(calculateBacktest([bad], query).assets).toBe(query.investAmt);
});
