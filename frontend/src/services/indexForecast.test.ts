import {expect, it} from 'vitest';
import {forecastRows, nextPeriod} from './indexForecast';

it('selects the current or upcoming review month, wrapping at year end', () => {
    expect(nextPeriod('MSCI', 5)).toBe('05');
    expect(nextPeriod('MARKET_CAP', 4)).toBe('09');
    expect(nextPeriod('MSCI', 12)).toBe('02');
    expect(nextPeriod('MARKET_CAP', 12)).toBe('03');
});

const item = {
    stocksId: '1', type: 'KOSPI' as const, stocksName: 'A', stocksNo: '000001', startCp: 1, endCp: 2,
    marketCap: 1, avgMarketCap: 1, minMarketCap: 1, maxMarketCap: 1,
    sumIndInvWon: null, sumForInvWon: null, sumInsInvWon: null, sumPenInvWon: null,
};

it('compares prior groups with the top 100 cutoff', () => {
    const totalItems = Array.from({length: 101}, (_, i) => ({...item, stocksId: String(i + 1)}));
    const rows = forecastRows({msci: null, mc: {totalItems, bigMcItems: [{stocksId: '101'}], middleMcItems: [{stocksId: '100'}]}});
    expect(rows[0].previous).toBe('newOrSmallStock');
    expect(rows[99]).toMatchObject({previous: 'middleStock', status: 'bigStock'});
    expect(rows[100]).toMatchObject({previous: 'bigStock', status: 'middleStock'});
});

it('lists MSCI removals before additions', () => {
    const rows = forecastRows({mc: null, msci: {msciOutItems: [item], msciInItems: [{...item, stocksId: '2'}]}});
    expect(rows.map(row => row.status)).toEqual(['exclusion', 'inclusion']);
});

it('keeps watch and historical signals separate from active additions and removals', () => {
    const rows = forecastRows({mc: null, msci: {
        msciInItems: [], msciOutItems: [], watchItems: [item], pastItems: [{...item, stocksId: '2'}],
    }});
    expect(rows.map(row => row.status)).toEqual(['buffer', 'past']);
});
