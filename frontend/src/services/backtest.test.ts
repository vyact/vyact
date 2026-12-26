import {expect, it} from 'vitest';
import {conditionLabel, openingChange, allocate, loadCondition, calculateBacktest, defaultBacktest, type BacktestQuarter, type Candidate} from './backtest';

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

it('uses saved filter overrides and preserves slippage for older conditions', () => {
    const saved = {id: 7, name: '3Q', quarter: 3, useStrategy: 'Y', filters: ['PER'],
        conditions: JSON.stringify({filter1: ['ROE'], adjustedSellDays: 80, sameInvestAmt: false, bcId: 7})};
    expect(loadCondition(saved, 0.7)).toEqual({...defaultBacktest, pickQuarter: 3, adjustedSellDays: 80,
        filter1: ['PER'], slippage: 0.7, sameInvestAmt: false});
    expect(loadCondition({...saved, conditions: '{"slippage":0}'}, 0.7).slippage).toBe(0);
    expect(() => loadCondition({...saved, conditions: '[]'}, 0.7)).toThrow();
});

it('matches Vyvow condition labels and the opening gap statistics', () => {
    const saved = {id: 7, name: '3분기', quarter: 3, useStrategy: 'Y', conditions: '{}'};
    expect(conditionLabel(saved, '기본 전략')).toBe('[3Q 기본 전략] - 3분기');
    expect(conditionLabel({...saved, useStrategy: 'N'}, '기본 전략')).toBe('3분기');
    expect(openingChange([{...stock, dayBeforeBuyCp: 1000, buyOp: 1100},
        {...stock, dayBeforeBuyCp: 1000, buyOp: 900}])).toEqual({rate: 0, deviation: 10});
});

it('matches the Vyvow missing opening quote fallback for both legs', () => {
    const missing = {...row, finalItems: [{...stock, buyOp: null, maxHp: 0}]};
    const result = calculateBacktest([missing], defaultBacktest);
    expect(result.quarters[0].positions[0]).toMatchObject({buy: 2, sell: 0, cost: 30000000});
});
