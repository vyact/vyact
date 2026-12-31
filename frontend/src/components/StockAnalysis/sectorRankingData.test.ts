import {expect, it} from 'vitest';
import {rankedSectorGroups, sectorMemberStocks, sectorSearchStocks, sectorMemberPeriod, sectorMemberQuery, rankedSectors} from './sectorRankingData';

const base = {name: 'A', day: '2026-12-29', cp: 1000, rate1: 0, rate5: 0, rate20: 0, rate60: 0,
    tradingValue: 0, rs200: null, upCnt: 0, downCnt: 0, flatCnt: 0};

it('keeps missing history last, preserves zero and leaves input untouched', () => {
    const rows = [null, -1, 0, 3].map((rs200, sectorId) => ({...base, rs200, sectorId}));
    const sorted = (descending: boolean) => rankedSectors(rows, {key: 'rs200', descending}).map(row => row.rs200);
    expect(sorted(true)).toEqual([3, 0, -1, null]);
    expect(sorted(false)).toEqual([-1, 0, 3, null]);
    expect(rows[0].rs200).toBeNull();
});

it('ranks only selected sectors and restores the full list when cleared', () => {
    const rows = [1, 2, 3].map(sectorId => ({...base, sectorId, rate1: sectorId}));
    const sort = {key: 'rate1', descending: true} as const;
    expect(rankedSectors(rows, sort, ['1', '3']).map(row => row.sectorId)).toEqual([3, 1]);
    expect(rankedSectors(rows, sort, []).map(row => row.sectorId)).toEqual([3, 2, 1]);
});

it.each([1, 5, 20, 60] as const)('requests market-cap rankings over %i trading days', days => {
    const groupDay = sectorMemberPeriod(`rate${days}`);
    expect(sectorMemberQuery(7, groupDay)).toEqual({market: 'ALL', marketCap: 'ALL', groupDay: days, rank: 'MCAP', sectors: [7]});
});

it('uses daily totals for non-return metrics', () => {
    expect(sectorMemberPeriod('rs200')).toBe(1);
    expect(sectorMemberPeriod('tradingValue')).toBe(1);
});

it('finds stocks without directory sector metadata through the map and keeps localized names', () => {
    const stock = {symbol: '005930', name: 'Samsung', weight: 1, price: null, change: null};
    const sector = {name: 'A', weight: 1, change: null, stocks: [stock]};
    const rows = [{...base, sectorId: 7}];
    expect(sectorSearchStocks([], rows, [sector])).toEqual([{...stock, sectorId: 7}]);
    const localized = {symbol: stock.symbol, name: '삼성전자'};
    expect(sectorSearchStocks([localized], rows, [sector])).toEqual([{...localized, sectorId: 7}]);
    expect(sectorSearchStocks([], rows, [{...sector, sectorId: 9}])).toEqual([]);
});

it('shows ranked software stocks even without a directory or sector map', () => {
    const rows = [{stocksNo: '053800', name: '안랩', nameEn: 'AhnLab', type: 'KOSDAQ'},
        {stocksNo: '263860', name: '지니언스', type: 'KOSDAQ'}];
    const stocks = sectorMemberStocks(rows, [], 7, '소프트웨어', 'ko');
    expect(stocks.map(stock => stock.name)).toEqual(['안랩', '지니언스']);
    expect(stocks[0]).toMatchObject({symbol: '053800', sectorId: 7, exchange: 'KOSDAQ'});
    expect(sectorMemberStocks(rows, stocks.slice(0, 1), 7, 'Software', 'en').map(stock => stock.name))
        .toEqual(['AhnLab', '지니언스']);
    expect(sectorMemberStocks([], stocks, 7, '소프트웨어', 'ko')).toEqual(stocks);
});

it('keeps all 79 ranking sectors in table order and applies the table filter to analysis', () => {
    const rows = Array.from({length: 79}, (_, i) => ({...base, sectorId: i + 1, name: String(i + 1), rate1: i}));
    const stocks = [{symbol: 'A', name: 'Stock', sectorId: 79}, {symbol: 'B', name: 'Other', sectorId: 1}];
    const sort = {key: 'rate1' as const, descending: true};
    const groups = rankedSectorGroups(rankedSectors(rows, sort), stocks, 'ko');
    expect(groups).toHaveLength(79);
    expect(groups[0]).toMatchObject({id: '79', name: '79', symbols: ['A']});
    expect(rankedSectorGroups(rankedSectors(rows, sort, ['1']), stocks, 'ko')).toEqual([groups[78]]);
});
