import {describe, expect, it} from 'vitest';
import {advanceDeclineLine, mansfieldRs, marketBreadthIndex, rsBenchmark} from './relativeStrength';
import {DEFAULT_INDICATOR_SETTINGS} from './indicatorSettings';

it('requires a saved token and a known Korean market for ADL', () => {
    const kosdaq = rsBenchmark('KR', '247540', 'KOSDAQ');
    expect(marketBreadthIndex('KR', '247540', true, kosdaq)?.symbol).toBe('KQ11');
    expect(marketBreadthIndex('KR', '247540', false, kosdaq)).toBeUndefined();
    expect(marketBreadthIndex('KR', '247540', true, undefined)).toBeUndefined();
    expect(marketBreadthIndex('KR', '^KS11', true, undefined)?.symbol).toBe('KS11');
    expect(marketBreadthIndex('US', 'AAPL', true, rsBenchmark('US', 'AAPL'))).toBeUndefined();
});

it('accumulates market advances minus declines before selecting period closes', () => {
    const rows = [
        {day: '2026-05-21', close: 1, upCnt: 692, downCnt: 912, flatCnt: 400},
        {day: '2026-05-22', close: 1, upCnt: 0, downCnt: 10},
        {day: '2026-05-25', close: 1},
        {day: '2026-05-26', close: 1, upCnt: 300, downCnt: 0},
    ];
    expect([...advanceDeclineLine(rows, 'day').values()].map(row => row.adl)).toEqual([-220, -230, 70]);
    expect([...advanceDeclineLine(rows, 'week').values()].map(row => row.adl)).toEqual([-230, 70]);
});

it('skips null counts, preserves zero and compares only complete trading windows', () => {
    const rows = Array.from({length: 21}, (_, i) => ({
        day: `2026-05-${String(i + 1).padStart(2, '0')}`, close: 100 + i, upCnt: 0, downCnt: 2,
    }));
    const last = [...advanceDeclineLine(rows, 'day').values()].at(-1)!;
    expect(last.adl).toBe(-42);
    expect(last.breadth.trend?.advances).toBe(-40);
    expect(last.breadth.trend?.indexPercent).toBeCloseTo(20);
    const missing = advanceDeclineLine(rows.map((row, i) => i === 3 ? {...row, upCnt: null} : row), 'day');
    expect(missing.has(rows[3].day)).toBe(false);
    expect([...missing.values()].at(-1)?.adl).toBe(-40);
    expect([...missing.values()].at(-1)?.breadth.trend).toBeUndefined();
});

describe('Mansfield relative strength', () => {
    it('selects cash indices by exchange and skips unknown exchanges and indices', () => {
        expect(rsBenchmark('KR', '005930', 'KOSPI')?.symbol).toBe('KS11');
        expect(rsBenchmark('KR', '247540', 'KOSDAQ')?.symbol).toBe('KQ11');
        expect(rsBenchmark('KR', '005930')).toBeUndefined();
        expect(rsBenchmark('US', 'AAPL')?.symbol).toBe('GSPC');
        expect(rsBenchmark('US', 'GSPC')).toBeUndefined();
        expect(rsBenchmark('CN', '600000.SS')?.symbol).toBe('000001.SS');
        expect(rsBenchmark('CN', '000001.SZ')?.symbol).toBe('399001.SZ');
        expect(rsBenchmark('JP', '7203.T')?.symbol).toBe('N225');
        expect(rsBenchmark('TW', '2330.TW')?.symbol).toBe('TWII');
        expect(rsBenchmark('HK', '0700.HK')?.symbol).toBe('HSI');
    });

    it('aligns the book example by day without borrowing missing prices', () => {
        const stock = [{day: '2026-12-17', close: 50}, {day: '2026-12-18', close: 55}];
        const values = mansfieldRs(stock, [{day: '2026-12-17', close: 310}], 200, 'day');
        expect(values.get(stock[0].day)).toEqual({ratio: 50 / 310, rs: null});
        expect(values.get(stock[1].day)).toEqual({rs: null});
    });

    it('uses 200 daily ratios including today and rolls off the oldest', () => {
        const days = Array.from({length: 201}, (_, i) => new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10));
        const stock = days.map((day, i) => ({day, close: i + 1}));
        const index = days.map(day => ({day, close: 100}));
        const values = mansfieldRs(stock, index, DEFAULT_INDICATOR_SETTINGS.rs.days, 'day');
        expect(values.get(days[198])?.rs).toBeNull();
        expect(values.get(days[199])?.rs).toBeCloseTo((200 / 100.5 - 1) * 100);
        expect(values.get(days[200])?.rs).toBeCloseTo((201 / 101.5 - 1) * 100);
    });

    it('counts only the last common close of each week and does not leak into prior months', () => {
        const days = ['2026-04-23', '2026-04-24', '2026-04-30', '2026-05-01'];
        const stock = days.map((day, i) => ({day, close: [500, 100, 120, 90][i]}));
        const index = days.map(day => ({day, close: 100}));
        expect(mansfieldRs(stock, index, 2, 'week').get('2026-04-27')?.rs).toBeCloseTo((90 / 95 - 1) * 100);
        expect(mansfieldRs(stock, index, 2, 'month').get('2026-04')?.rs).toBeCloseTo((120 / 110 - 1) * 100);
    });
});

describe('suspended trading', () => {
    it('skips index-only days and weeks and resumes on the exact matching date', () => {
        const stock = [{day: '2026-12-01', close: 50}, {day: '2026-12-15', close: 60}];
        const index = [
            {day: '2026-12-01', close: 100}, {day: '2026-12-02', close: 500},
            {day: '2026-12-08', close: 900}, {day: '2026-12-14', close: 800},
            {day: '2026-12-15', close: 120},
        ];
        const daily = mansfieldRs(stock, index, 2, 'day');
        expect([...daily.keys()]).toEqual(['2026-12-01', '2026-12-15']);
        expect(daily.get('2026-12-15')).toEqual({ratio: .5, rs: 0});
        const weekly = mansfieldRs(stock, index, 2, 'week');
        expect([...weekly.keys()]).toEqual(['2026-11-30', '2026-12-14']);
        expect(weekly.get('2026-12-14')).toEqual({ratio: .5, rs: 0});
    });

    it('uses exactly 52 traded weeks with no forward filling', () => {
        const stock = Array.from({length: 52}, (_, i) => ({
            day: new Date(Date.UTC(2025, 0, 6 + 7 * (i + (i >= 30 ? 3 : 0)))).toISOString().slice(0, 10),
            close: i === 51 ? 120 : 100,
        }));
        const index = stock.map(({day}) => ({day, close: 100}));
        const weekly = mansfieldRs(stock, index, DEFAULT_INDICATOR_SETTINGS.rs.weeks, 'week');
        expect(weekly.get(stock[50].day)?.rs).toBeNull();
        expect(weekly.get(stock[51].day)?.rs).toBeCloseTo((120 / ((5100 + 120) / 52) - 1) * 100);
    });
});
