import {expect, it} from 'vitest';
import {validStopLoss, sellPayload, sellTarget, copyTradeDates, groupPositions, positionTotals, balance, conditionsFor, valuation, defaultTransactionFilters, positionCounts, transactionQuery, type Brokerage, type Position} from './manualTrade';

const account = {feeRate: 0.015, ordAbleAmt: 5000, outAbleAmt: 4500, allowedAmt: 3000,
    balEvalAmt: 50000, fixedDepositAmt: 60000, fixedWithdrawalAmt: 15000} as Brokerage;

it('uses cash before reservations for total assets and subtracts reservations only for real orders', () => {
    expect(balance(account)).toEqual({available: 2000, total: 55000, deposit: 45000, profit: 10000});
    expect(balance({...account, isTest: 'Y'}).available).toBe(5000);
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
