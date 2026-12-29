import {expect, it} from 'vitest';
import {heldShares, isSellDateNear, chartBuyDay, chartSellDay, editSales, newQuarterlyStrategy, quarterlyConditions, quarterlyTotals, tradeCards, quarterlySummary, validSellRule, validStopLoss, sellPayload, priceChange, sellTarget, copyTradeDates, groupPositions, positionTotals, balance, recoveryRate, conditionsFor, valuation, defaultTransactionFilters, positionCounts, transactionQuery, type Brokerage, type Position} from './manualTrade';

const account = {feeRate: 0.015, ordAbleAmt: 5000, outAbleAmt: 4500, allowedAmt: 3000,
    balEvalAmt: 50000, fixedDepositAmt: 60000, fixedWithdrawalAmt: 15000} as Brokerage;

it('uses cash before reservations for total assets and subtracts reservations only for real orders', () => {
    expect(balance(account)).toEqual({available: 2000, total: 55000, deposit: 45000, profit: 10000});
    expect(balance({...account, isTest: 'Y'}).available).toBe(5000);
});

it('reports shares remaining after sales and zero for finished positions', () => {
    const row = {status: 'RUN', buyTtVol: 47, sellTtVol: 12};
    expect(heldShares(row)).toBe(35);
    expect(heldShares({...row, status: 'FINISH'})).toBe(0);
});

it('includes partial sales, remaining shares and separate rounded fees', () => {
    const row = {buyTtP: 900000, sellTtP: 500000, buyTtVol: 100, sellTtVol: 50, lastP: 10000} as Position;
    expect(valuation(row, account)).toEqual({fee: 2285, profit: 97715});
});

it('preserves the assigned budget when editing and rejects unknown rules', () => {
    const row = {assignedTtP: 997900, detailStrategy: JSON.stringify({buyConditions: [{type: 'BUY_OP'}],
        sellConditions: [{type: 'SELL_PRICE', subValue1: 20000}]})} as Position;
    expect(conditionsFor(row)?.budget).toBe(1000000);
    expect(conditionsFor(row)?.sellConditions[0].subValue1).toBe('20000');
    expect(conditionsFor({...row, detailStrategy: row.detailStrategy.replace('BUY_OP', 'UNKNOWN')})).toBeNull();
});

it('counts finished positions separately from holdings and unfilled orders', () => {
    const positions = [
        {status: 'RUNNING', buyTtVol: 2}, {status: 'REGISTER', buyTtVol: 0},
        {status: 'FINISH', buyTtVol: 4}, {status: 'RUNNING', buyTtVol: 3},
    ] as Position[];
    expect(positionCounts(positions)).toEqual({total: 4, holding: 2, sold: 1});
});

it('uses selected positions except for exact order lookup within the account', () => {
    const positions = [{id: 9}, {id: 11}] as Position[];
    const filters = {...defaultTransactionFilters, ids: ['11'], txStatus: 'DONE_SELL', txOrderBy: 'PRICE_ASC'};
    expect(transactionQuery(positions, filters)).toEqual({sbsIds: [11], txId: '', txStatus: 'DONE_SELL', txOrderBy: 'PRICE_ASC'});
    expect(transactionQuery(positions, {...filters, txId: ' 00123 '})).toEqual({
        sbsIds: [9, 11], txId: '00123', txStatus: 'ALL', txOrderBy: 'PRICE_ASC',
    });
});

it('keeps active returns first and orders closed rows by actual sale day or return', () => {
    const base = {assignedTtP: 2000, buyTtP: 1000, buyTtVol: 1, sellTtVol: 0, sellTtP: 0, status: 'RUNNING'};
    const rows = [
        {...base, id: 3, status: 'FINISH', sellTtP: 2000, endSellDate: '2026-01-01T14:00:00'},
        {...base, id: 2, lastP: 900},
        {...base, id: 4, status: 'FINISH', sellTtP: 1500, endSellDate: '2026-01-02T10:00:00'},
        {...base, id: 1, lastP: 1100},
        {...base, id: 5, status: 'FINISH', sellTtP: 1800},
    ] as Position[];
    rows[1].sellDate = '2026-01-03';
    rows[3].sellDate = '2026-01-01';
    const quarterly = groupPositions(rows, account, 'rate', 'quarterly');
    expect(quarterly.all.map(item => item.row.id)).toEqual([3, 5, 4, 1, 2]);
    expect(quarterly.active.map(item => item.row.id)).toEqual([1, 2]);
    expect(groupPositions(rows, account, 'sellDate', 'quarterly').all.map(item => item.row.id)).toEqual([2, 4, 3, 1, 5]);
    const sorted = groupPositions(rows, account, 'rate');
    expect(sorted.all.map(item => item.row.id)).toEqual([1, 2, 3, 5, 4]);
    expect(groupPositions(rows, account, 'sellDate').all.map(item => item.row.id)).toEqual([1, 2, 4, 3, 5]);
    expect(positionTotals(sorted.active)).toEqual({assigned: 4000, bought: 2000, fee: 3, profit: -3, up: 1, down: 1});
    expect(positionTotals(sorted.all)).toMatchObject({assigned: 10000, bought: 5000, up: 4, down: 1});
});

it('copies a strategy to the next weekday and moves weekend exits back to Friday', () => {
    expect(copyTradeDates(new Date(2026, 11, 19))).toEqual({buyDate: '2026-12-21', sellDate: '2027-01-20'});
    expect(copyTradeDates(new Date(2026, 11, 17))).toEqual({buyDate: '2026-12-18', sellDate: '2027-01-15'});
});

it('shows tick-adjusted targets and signed gaps from purchase and close', () => {
    const row = {buyTtVol: 2, buyTtP: 22600, lastP: 12150} as Position;
    const target = {type: 'UP_RATE_ON_BUY_PRICE', subValue1: '50'};
    const limit = {type: 'SELL_PRICE', subValue1: '15000'};
    expect(sellTarget(row, target)).toEqual({price: 16950, fromBuy: 50, fromClose: 39.51});
    expect(sellTarget(row, limit)).toEqual({price: 15000, fromBuy: 32.74, fromClose: 23.46});
    expect(sellTarget({...row, buyTtP: 67000, lastP: 51000}, target)).toEqual({price: 50200, fromBuy: 49.85, fromClose: -1.57});
    expect(sellTarget({...row, buyTtVol: 0}, target).price).toBeNull();
    expect(sellTarget({...row, buyTtVol: 0, lastP: 0}, limit)).toEqual({price: 15000, fromBuy: null, fromClose: null});
});

it('preserves numeric stop losses through editing and copying', () => {
    for (const [kind, value] of [['PRICE', 10500], ['RATE', 0.5]] as const) {
        const rule = {type: 'STOP_LOSS', subValue1: kind, subValue2: value};
        const detailStrategy = JSON.stringify({buyConditions: [], sellConditions: [rule]});
        const restored = conditionsFor({detailStrategy} as Position)!.sellConditions[0];
        expect(validStopLoss(restored)).toBe(true);
        expect(sellPayload(restored)).toEqual(rule);
        for (const invalid of ['', '0', '-10', kind === 'PRICE' ? '1.5' : '101']) {
            expect(validStopLoss({...restored, subValue2: invalid})).toBe(false);
        }
    }
});

it('keeps multiple quarterly strategies for one account and filters by account', () => {
    const accounts = [{...account, id: 1}, {...account, id: 2}];
    const strategies = [1, 1, 2].map((brokerageApiId, psId) => ({brokerageApiId, psId, status: 'RUNNING', positions: []}));
    const portfolio = {accounts, strategies};
    expect(tradeCards(portfolio, 'quarterly', '1').map(card => card.strategy?.psId)).toEqual([0, 1]);
    expect(tradeCards(portfolio, 'quarterly', '')).toHaveLength(3);
    expect(tradeCards(portfolio, 'manual', '')).toHaveLength(2);
    strategies[0].status = 'FINISH';
    expect(tradeCards(portfolio, 'quarterly', '').map(card => card.strategy?.psId)).toEqual([1, 2, 0]);
    expect(strategies[0].psId).toBe(0);
});

it('uses the previous year for Q4 and only program purchases for the quarterly return basis', () => {
    const row = {status: 'FINISH', buyTtP: 10000, sellTtP: 11000} as Position;
    const positions = [row, {...row, byProgram: 'Y'}];
    const strategy = {positions, brokerageApiId: 1, psId: 3, status: 'FINISH', quarter: 4, buyDate: '2026-03-31'};
    expect(quarterlySummary(strategy, account)).toEqual({label: '2025 Q4', cost: 10000, profit: 1952});
});

it('includes sold and running positions in quarterly comparisons and counts', () => {
    const base = {buyTtP: 10000, assignedTtP: 10100, op: 9500, buyTtVol: 1, lastP: 10100, endBuyDate: '2026-05-02'};
    const rows = [
        {...base, id: 1, status: 'RUNNING', sellTtVol: 0, sellTtP: 0},
        {...base, id: 2, status: 'FINISH', sellTtVol: 1, sellTtP: 12000},
    ] as Position[];
    const {all} = groupPositions(rows, account, 'rate', 'quarterly');
    expect(quarterlyTotals(all)).toEqual({
        assigned: 20200, bought: 20000, sold: 12000, openBuy: 19000, openSell: 10100,
        profit: 2052, fee: 48, boughtCount: 2, soldCount: 1, up: 2, down: 0,
    });
});

it('copies quarterly rules without reusing the original schedule, ID or holdings', () => {
    const source = {...newQuarterlyStrategy(7), psId: 41, status: 'FINISH', quarter: 3, buyDate: '2026-11-17',
        sellDate: '2027-03-30', positions: [{id: 4} as Position], maxBudget: 76130000, turnoverLimitRate: 20,
        detailStrategy: JSON.stringify({itemCnt: 15, quarter: 3, buyConditions: [{type: 'BUY_OP'}]})};
    const draft = newQuarterlyStrategy(1, source);
    expect(draft).toMatchObject({psId: 0, status: 'REGISTER', brokerageApiId: 7, positions: [], turnoverLimitRate: 20});
    expect(quarterlyConditions(draft)).toMatchObject({quarter: 0, buyDate: '', sellDate: '', itemCnt: 15,
        maxBudget: 76130000, buyConditions: [{type: 'BUY_OP'}]});
    expect(source.positions).toHaveLength(1);
    expect(quarterlyConditions(newQuarterlyStrategy(1))?.buyConditions).toEqual([]);
});

it('merges quarterly batch and per-stock edits, skipping closed and reverted rows', () => {
    const first = {id: 1, status: 'RUNNING', sellLevel: 'DEPEND_ON_DATE', sellDate: '2027-03-30'} as Position;
    const second = {...first, id: 2};
    const batch = editSales({}, [first, second, {...first, id: 3, status: 'FINISH'}], {sellDate: '2027-03-29'});
    const edited = editSales(batch, [first], {sellLevel: 'SAFE_SELL'});
    const reverted = editSales(edited, [second], {sellDate: second.sellDate});
    expect(Object.values(reverted)).toEqual([{id: 1, sellLevel: 'SAFE_SELL', sellDate: '2027-03-29'}]);
    expect(first.sellDate).toBe('2027-03-30');
});

it('uses the opening price for quarterly targets and compares each price against its own base', () => {
    const row = {op: 53300, lastP: 81200, buyTtP: 5477400, buyTtVol: 102} as Position;
    const rule = {type: 'UP_RATE_OP_ON_BUY_DATE', subValue1: '90'};
    expect(priceChange(row.op, 53700)).toBe(-0.74);
    expect(priceChange(row.lastP, row.op)).toBe(52.35);
    expect(sellTarget(row, rule)).toMatchObject({price: 101200, fromClose: 24.63});
    expect(sellTarget({...row, op: 0}, rule).price).toBeNull();
    expect(priceChange(1200, 0)).toBeNull();
});

it('shows stop thresholds and the signed distance from the last price', () => {
    const row = {buyTtVol: 3, buyTtP: 100500, lastP: 35850} as Position;
    const rate = {type: 'STOP_LOSS', subValue1: 'RATE', subValue2: '10'};
    const price = {...rate, subValue1: 'PRICE', subValue2: '30150'};
    expect(sellTarget(row, rate)).toEqual({price: 30150, fromBuy: -10, fromClose: -15.9});
    expect(sellTarget(row, price)).toEqual(sellTarget(row, rate));
    expect(sellTarget({...row, buyTtP: 100505}, {...rate, subValue2: '7.5'}).price).toBe(30988);
    expect(sellTarget({...row, lastP: 30000}, rate).fromClose).toBe(0.5);
    expect(sellTarget({...row, lastP: 0}, rate).fromClose).toBeNull();
    expect(sellTarget({...row, buyTtVol: 0}, rate).price).toBeNull();
    expect(sellTarget({...row, buyTtVol: 0}, price).price).toBe(30150);
});

it('preserves moving average periods without interpreting them as profit percentages', () => {
    const rule = {type: 'BELOW_MA', subValue1: '20'};
    const row = {detailStrategy: JSON.stringify({buyConditions: [], sellConditions: [rule]})} as Position;
    expect(conditionsFor(row)?.sellConditions).toEqual([rule]);
    expect(validSellRule(rule)).toBe(true);
    expect(validSellRule({...rule, subValue1: '15'})).toBe(false);
    expect(sellTarget(row, rule).price).toBeNull();
});

it('compares the selected moving average with the closing price', () => {
    const row = {lastP: 10000, avg20P: 10300, avg30P: 9276} as Position;
    const rule = {type: 'BELOW_MA', subValue1: '30'};
    expect(sellTarget(row, rule)).toMatchObject({price: 9276, fromClose: -7.24});
    expect(sellTarget(row, {...rule, subValue1: '20'}).fromClose).toBe(3);
    expect(sellTarget({...row, lastP: 0}, rule).fromClose).toBeNull();
});

it('marks the purchase start even when the strategy is scheduled for tomorrow', () => {
    const row = {buyDate: '2026-12-29', startBuyDate: '2026-12-28T10:47:37', endBuyDate: '2026-12-28T12:34:11'};
    expect(chartBuyDay(row, row.buyDate)).toBe('2026-12-28');
    expect(chartBuyDay({...row, endBuyDate: '2026-12-29T09:10:00'})).toBe('2026-12-28');
    expect(chartBuyDay({...row, startBuyDate: undefined})).toBe('2026-12-28');
    expect(chartBuyDay({buyDate: row.buyDate}, '2026-12-30')).toBe('2026-12-30');
    expect(chartBuyDay({buyDate: row.buyDate})).toBe(row.buyDate);
});

it('marks the actual sale before scheduled dates and omits missing sales', () => {
    expect(chartSellDay({endSellDate: '2026-12-21T14:05:00', sellDate: '2027-03-30'})).toBe('2026-12-21');
    expect(chartSellDay({sellDate: '2026-12-22'}, '2026-12-23')).toBe('2026-12-22');
    expect(chartSellDay({}, '2026-12-23')).toBe('2026-12-23');
    expect(chartSellDay({}, '')).toBeUndefined();
});

it('calculates the gain needed from remaining assets only for recoverable losses', () => {
    expect(recoveryRate({total: 80, profit: -20})).toBe(25);
    expect(recoveryRate({total: 92678909, profit: -10146136})).toBeCloseTo(10.95);
    expect(recoveryRate({total: 0, profit: -9927})).toBeNull();
    expect(recoveryRate(balance(account))).toBeNull();
    expect(recoveryRate({total: 100, profit: 0})).toBeNull();
});

it('includes the sell day and the preceding weekday across weekends', () => {
    const friday = new Date(2026, 11, 18);
    const monday = new Date(2026, 11, 21);
    expect(isSellDateNear('2026-12-21', friday)).toBe(true);
    expect(isSellDateNear('2026-12-22', friday)).toBe(false);
    expect(isSellDateNear('2026-12-22', monday)).toBe(true);
    expect(isSellDateNear('2026-12-21', monday)).toBe(true);
    expect(isSellDateNear('2026-12-18', monday)).toBe(false);
});
