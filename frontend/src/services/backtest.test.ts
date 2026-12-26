import {rankedDecile, decileStats} from './backtestDeciles';
import {expect, it} from 'vitest';
import {backtestPrices, fetchBacktestReturns, backtestDays, conditionLabel, openingChange, allocate, loadCondition, calculateBacktest, defaultBacktest, type BacktestQuarter, type Candidate} from './backtest';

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

it('keeps both cap rankings and recalculates weighted and equal returns for the selected range', () => {
    const base = {stocksNo: '000001', stocksName: 'one', type: 'KOSPI', startCp: 100, startOp: 100,
        startOriginCp: 200, endOriginCp: 50, startTotalShares: 1, endTotalShares: 1};
    const group = {decileRank: 1, riseCount: 1, fallCount: 1, flatCount: 0, changeRate: 0, equalWeightRate: 0,
        decileStocks: [{...base, stocksId: 1, endCp: 110, endOp: 111},
            {...base, stocksId: 2, startOriginCp: 100, endOriginCp: 150, endCp: 90, endOp: 89}]};
    const ranked = rankedDecile(group, false, false);
    expect(ranked.map(r => [r.startRank, r.endRank])).toEqual([[1,2],[2,1]]);
    expect(decileStats(ranked)).toEqual({up: 1, down: 1, flat: 0, weighted: 3.33, equal: 0});
    expect(decileStats(ranked.slice(1)).weighted).toBe(-10);
    expect(rankedDecile(group, true, true)[0].endPrice).toBe(110);
});

it('locks a daily adjusted high at the actual exit even when quarter maxHp did not trigger', () => {
    const [quarter] = calculateBacktest([{...row, finalItems: [{...stock, sellOp: 640}]}], defaultBacktest).quarters;
    const days = backtestDays(quarter, defaultBacktest, {
        [row.originBuyDate]: [{stocksId: 1, adjHp: 3000, adjCp: 2900}],
        '2020-01-02': [],
        [row.originSellDate]: [{stocksId: 1, adjHp: 650, adjCp: 610}],
    });
    expect(quarter.positions[0].hit).toBe(false);
    for (const day of days) {
        expect(day.stocks[0]).toMatchObject({locked: true, price: 635});
        expect(day.rate).toBe(Number((quarter.gain / quarter.cost * 100).toFixed(2)));
    }
});

it('uses the executed buy price for the daily threshold and sell slippage', () => {
    const [quarter] = calculateBacktest([row], defaultBacktest).quarters;
    const days = backtestDays(quarter, defaultBacktest, {
        [row.originBuyDate]: [{stocksId: 1, adjHp: 1909, adjCp: 1100}],
        [row.originSellDate]: [{stocksId: 1, adjHp: 1200, adjCp: 1050}],
    });
    expect(days[0].stocks[0]).toMatchObject({locked: false, price: 1094});
    expect(days[1].stocks[0]).toMatchObject({locked: false, price: 1095});
});

it('uses the quarter snapshot without requesting newer adjusted prices', async () => {
    const timeseriesMap = {
        [row.originBuyDate]: [{stocksId: 1, adjHp: 1050, adjCp: 1020}],
        [row.originSellDate]: [{stocksId: 1, adjHp: 1200, adjCp: 1050}],
    };
    const [quarter] = calculateBacktest([{...row, timeseriesMap}], query).quarters;
    const days = await fetchBacktestReturns(quarter, query, new AbortController().signal);
    expect(days[0].stocks[0]).toMatchObject({price: 1020, locked: false});
    expect(days[1].stocks[0]).toMatchObject({price: 1100, locked: false});
});

it('uses archived OHLC in chronological order without extending portfolio dates', () => {
    const quote = {stocksId: 1, adjOp: 1000, adjHp: 1100, adjLp: 950, adjCp: 1050, ttVol: 20};
    const saved = {...row, timeseriesMap: {'2020-01-01': [quote]}, chartPadding: {
        '2020-09-02': [quote], '2019-07-31': [quote], '2019-12-30': [{...quote, stocksId: 2}],
    }};
    const prices = backtestPrices(saved, 1);
    expect(prices?.map(p => p.day)).toEqual(['2019-07-31', '2020-01-01', '2020-09-02']);
    expect(prices?.[1]).toMatchObject({open: 1000, high: 1100, low: 950, close: 1050, volume: 20});
    expect(Object.keys(saved.timeseriesMap)).toEqual(['2020-01-01']);
});
