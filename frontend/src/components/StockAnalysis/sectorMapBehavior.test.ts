import {fitTickerSize} from './sectorTicker';
import {describe, expect, it} from 'vitest';
import {hierarchy, treemap} from 'd3-hierarchy';
import type {MarketSector, SectorStock} from '../../services/stockAnalysis';
import {buildGroupSectors} from './groupMapData';
import {mapSearchEntries, buildSectorMapTree, type MapNode, mapHeaderHeight, weightSectorMapTree} from './sectorMapLayout';
import {SECTOR_MAP_STOCK_LIMIT, previewSortModifier, sortPreviewStocks} from './sectorPreviewSort';
import {sectorPreviewLeft, sectorPreviewTop} from './useSectorPreviewPosition';

const sector: MarketSector = {name: 'Technology', weight: 100, change: 1, stocks: [
    {symbol: 'NVDA', name: 'NVIDIA', industry: 'Semiconductors', weight: 50, price: 100, change: 1},
    {symbol: 'AMD', name: 'AMD', industry: 'Semiconductors', weight: 20, price: 100, change: 1},
    {symbol: 'SNDK', name: 'Sandisk', industry: 'Storage', weight: 25, price: 100, change: 1},
    {symbol: 'UNKNOWN', name: 'Unknown', weight: 5, price: null, change: null},
]};

it('uses US map headers and keeps the parent and industry for zoom', () => {
    const tree = buildSectorMapTree([sector], undefined, true);
    const entries = mapSearchEntries(tree, name => name, name => name);
    expect(entries.map(entry => entry.name)).toEqual(['Semiconductors', 'Storage', 'Technology']);
    expect(entries.find(entry => entry.name.toLowerCase().includes('conduc')))
        .toMatchObject({sector, industryName: 'Semiconductors', count: 2});
    const split = buildSectorMapTree([{...sector, stocks: sector.stocks.slice(0, 3)}], undefined, true);
    expect(mapSearchEntries(split, name => name, name => name).map(entry => entry.name))
        .toEqual(['Semiconductors', 'Storage']);
});

it('blocks only child industries of the expanded sector in search', () => {
    const other = {...sector, name: 'Communication', stocks: [{...sector.stocks[0], industry: 'Interactive Media'}]};
    const tree = buildSectorMapTree([sector, other], undefined, true);
    const entries = mapSearchEntries(tree, name => name, name => name, sector.name);
    expect(entries.map(entry => entry.name)).toEqual(['Technology', 'Interactive Media']);
});

it.each(['반도체', '半導体', '半導體', '資訊科技', '半导体', 'AI·반도체'])('uses the displayed map name %s', label => {
    const tree = buildSectorMapTree([sector], undefined, false);
    const entries = mapSearchEntries(tree, () => label, name => name);
    expect(entries.map(entry => entry.name)).toEqual([label]);
});

it('lays out every saved group symbol in both overview and drill-down, including symbols without quotes', () => {
    const symbols = Array.from({length: 25}, (_, index) => `S${index}`);
    const quotes = symbols.slice(0, -1).map((symbol, index) => ({
        symbol, date: '2026-12-03', price: 100, change: 1, marketCap: index + 100,
    }));
    const groups = buildGroupSectors([{id: 'group', name: 'My group', market: 'KR', symbols}], quotes, []);
    expect(groups[0].stocks[24]).toMatchObject({symbol: 'S24', weight: 100, price: null, change: null});

    for (const selected of [undefined, groups[0]]) {
        const tree = buildSectorMapTree(groups, selected, false, undefined, false, Infinity);
        const layout = treemap<MapNode>().size([800, 400]).round(true).paddingInner(2)
            .paddingTop(mapHeaderHeight)(weightSectorMapTree(tree, !!selected));
        const visibleSymbols = layout.leaves().filter(node => node.x1 > node.x0 && node.y1 > node.y0)
            .map(node => node.data.stock?.symbol);
        expect(visibleSymbols).toHaveLength(symbols.length);
        expect(visibleSymbols).toEqual(expect.arrayContaining(symbols));
    }
});

describe('market-cap and screen-area grouping', () => {
    it('balances a dominant sector with smaller groups in the overview', () => {
        const sectors = [58, 8, 6, 5, 5, 4, 4, 3, 3, 2, 1, 0.8, 0.2].map((weight, index) => ({
            ...sector, name: String(index), stocks: [{...sector.stocks[0], weight}],
        }));
        const root = weightSectorMapTree(buildSectorMapTree(sectors, undefined, false), false);
        const shares = root.children!.map(group => group.value! / root.value!);
        expect(root.value).toBeCloseTo(100);
        expect(shares[0]).toBeGreaterThan(0.30);
        expect(shares[0]).toBeLessThan(0.35);
        expect(shares[1]).toBeGreaterThan(shares[2]);
        expect(shares[12]).toBeGreaterThan(0.02);
    });

    it('balances stocks within each sector while preserving source weights', () => {
        const tiny = {...sector, name: 'Tiny', stocks: [{...sector.stocks[0], weight: 0.01}]};
        const tree = buildSectorMapTree([tiny, sector], undefined, false);
        const root = weightSectorMapTree(tree, false);
        const [large, small] = root.children!;
        expect(small.value! / root.value!).toBeGreaterThanOrEqual(0.15);
        expect(large.children![0].value! / large.value!).toBeCloseTo(0.4625);
        expect(large.children![3].value! / large.value!).toBeCloseTo(0.08);
        expect(large.children![3].data.weight).toBe(5);
        expect(small.children![0].data.weight).toBe(0.01);
        const layout = treemap<MapNode>().size([800, 400]).paddingTop(mapHeaderHeight)(root);
        expect(mapHeaderHeight(layout.children![1])).toBeGreaterThan(0);
    });

    it('gives a tiny stock room for its label in the zoomed treemap', () => {
        const smallStock = sector.stocks[3];
        const group = {...sector, stocks: [...sector.stocks.slice(0, 3), {...smallStock, weight: 0.01}]};
        const tree = buildSectorMapTree([group], group, false);
        const overall = weightSectorMapTree(tree, false);
        expect(overall.leaves().find(node => node.data.stock?.symbol === smallStock.symbol)?.value).toBe(0.01);

        const zoomed = treemap<MapNode>().size([800, 400]).round(true).paddingInner(2)(weightSectorMapTree(tree, true));
        const tile = zoomed.leaves().find(node => node.data.stock?.symbol === smallStock.symbol)!;
        expect(tile.x1 - tile.x0).toBeGreaterThan(46);
        expect(tile.y1 - tile.y0).toBeGreaterThan(33);
        expect(zoomed.leaves()[0].data.stock?.symbol).toBe('NVDA');
    });

    it('keeps large industries separate and retains every stock in a sector remainder', () => {
        const root = hierarchy(buildSectorMapTree([sector], undefined, true)).sum(node => node.weight ?? 0);
        expect(root.value).toBe(100);
        expect(root.children!.filter(node => node.data.industry).map(node => node.data.industry!.name)).toEqual(['Semiconductors', 'Storage']);
        const rest = root.children!.find(node => node.data.remainder)!;
        expect(rest.data.sector!.stocks.map(stock => stock.symbol)).toEqual(['UNKNOWN']);
        expect(rest.value).toBe(5);
        expect(rest.data.sector!.change).toBeNull();
        expect(root.leaves().map(node => node.data.stock?.symbol)).toEqual(['NVDA', 'AMD', 'SNDK', 'UNKNOWN']);
    });
    it('merges many tiny industries within their original sector, without dropping stocks', () => {
        const tiny = Array.from({length: 10}, (_, index) => ({...sector.stocks[0], symbol: `T${index}`, industry: `Small${index}`, weight: 5}));
        const large = {...sector, stocks: [{...sector.stocks[0], weight: 700}, {...sector.stocks[2], weight: 250}, ...tiny]};
        const root = hierarchy(buildSectorMapTree([large], undefined, true)).sum(node => node.weight ?? 0);
        expect(root.children).toHaveLength(3);
        expect(root.children!.find(node => node.data.remainder)!.data.sector!.stocks).toHaveLength(10);
        expect(root.value).toBe(1000);
        expect(root.leaves()).toHaveLength(12);
    });
    it('uses fewer industry groups on smaller screens', () => {
        const classified = {...sector, stocks: sector.stocks.map(stock => stock.symbol === 'UNKNOWN' ? {...stock, industry: 'Small industry'} : stock)};
        const wide = buildSectorMapTree([classified], undefined, true, {width: 1600, height: 900});
        const narrow = buildSectorMapTree([classified], undefined, true, {width: 400, height: 200});
        expect(wide.children!.filter(node => node.industry)).toHaveLength(3);
        expect(narrow.children!.filter(node => node.industry)).toHaveLength(2);
        expect(narrow.children!.find(node => node.remainder)!.sector!.stocks[0].symbol).toBe('UNKNOWN');
    });
    it('keeps small sectors together, then exposes more industries when zoomed', () => {
        const small = {...sector, name: 'Small sector', stocks: sector.stocks.map(stock => ({...stock, weight: stock.weight / 100}))};
        const full = buildSectorMapTree([sector, small], undefined, true);
        expect(full.children!.find(node => node.sector?.name === 'Small sector')!.children).toHaveLength(4);
        const zoomed = buildSectorMapTree([sector, small], small, true);
        expect(zoomed.children!.filter(node => node.industry)).toHaveLength(2);
        const fixed = buildSectorMapTree([sector, small], small, true, undefined, true);
        expect(fixed.children!.filter(node => node.industry)).toHaveLength(0);
    });
    it('does not use the previous stock-count threshold', () => {
        const groups = (stockCount: number) => buildSectorMapTree([{...sector, stockCount}], undefined, true).children!
            .map(node => ({industry: node.industry?.name, remainder: node.remainder, symbols: node.children!.map(child => child.stock!.symbol)}));
        expect(groups(1)).toEqual(groups(1000));
    });
    it('keeps user groups and maps without industry data flat', () => {
        expect(buildSectorMapTree([sector], undefined, false).children![0].children![0].stock?.symbol).toBe('NVDA');
        const unknown = {...sector, stocks: sector.stocks.map(stock => ({...stock, industry: undefined}))};
        expect(buildSectorMapTree([unknown], undefined, true).children![0].children![0].stock?.symbol).toBe('NVDA');
    });
    it('keeps each stock inside its group and below the visible group header', () => {
        const root = hierarchy<MapNode>(buildSectorMapTree([sector], undefined, true)).sum(node => node.weight ?? 0);
        const layout = treemap<MapNode>().size([1000, 600]).paddingInner(2).paddingTop(mapHeaderHeight)(root);
        for (const leaf of layout.leaves()) {
            expect(leaf.y0).toBeGreaterThanOrEqual(leaf.parent!.y0 + mapHeaderHeight(leaf.parent!));
            expect(leaf.x0).toBeGreaterThanOrEqual(leaf.parent!.x0);
            expect(leaf.x1).toBeLessThanOrEqual(leaf.parent!.x1);
        }
    });
});

it('shows the highest-weight stocks in the remainder after industries are split under the original sector name', () => {
    const smallStocks = Array.from({length: 25}, (_, index) => ({...sector.stocks[0], symbol: `T${index}`, industry: `Small${index}`, weight: index + 1}));
    const mixed = {...sector, stocks: [{...sector.stocks[0], weight: 10000}, ...smallStocks]};
    const tree = buildSectorMapTree([mixed], undefined, true);
    const grouped = tree.children!.find(node => node.remainder)!;
    expect(grouped.sector!.name).toBe('Technology');
    expect(grouped.sector!.stocks.map(stock => stock.symbol)).toEqual(Array.from({length: SECTOR_MAP_STOCK_LIMIT}, (_, index) => `T${24 - index}`));
});

it('applies the stock limit independently to each visible industry', () => {
    const industries = ['Semiconductors', 'Storage'];
    const stocks = industries.flatMap(industry => Array.from({length: 20}, (_, index) => ({
        ...sector.stocks[0], symbol: `${industry}-${index}`, industry, weight: index + 1,
    })));
    const tree = buildSectorMapTree([{...sector, stocks}], undefined, true);
    expect(tree.children?.map(node => node.industry?.name)).toEqual(industries);
    for (const node of tree.children!) {
        const expected = sortPreviewStocks(node.industry!.stocks, false, SECTOR_MAP_STOCK_LIMIT);
        expect(node.children?.map(child => child.stock)).toEqual(expected);
        expect(expected).toHaveLength(SECTOR_MAP_STOCK_LIMIT);
        expect(expected[0].weight).toBe(20);
        expect(expected[expected.length - 1].weight).toBe(21 - SECTOR_MAP_STOCK_LIMIT);
    }
});

it.each([true, false])('limits each unsplit sector to the shared stock limit (industry mode %s)', withIndustries => {
    const small = {...sector, name: 'Small', stocks: Array.from({length: 25}, (_, index) => ({...sector.stocks[0], symbol: `S${index}`, industry: `Industry${index}`, weight: index + 1}))};
    const large = {...sector, stocks: [{...sector.stocks[0], weight: 1000000}]};
    const tree = buildSectorMapTree([large, small], undefined, withIndustries);
    const group = tree.children!.find(node => node.sector?.name === 'Small')!;
    expect(group.children).toHaveLength(SECTOR_MAP_STOCK_LIMIT);
    expect(group.children![0].stock!.symbol).toBe('S24');
});

const stocks: SectorStock[] = [
    {symbol: 'LARGE', name: 'Large', weight: 100, price: 100, change: -2},
    {symbol: 'GAIN', name: 'Gain', weight: 80, price: 100, change: 3},
    {symbol: 'ZERO', name: 'Zero', weight: 60, price: 100, change: 0},
    {symbol: 'MISSING', name: 'Missing', weight: 40, price: null, change: null},
    {symbol: 'SMALL', name: 'Small', weight: 1, price: 100, change: 20},
];

describe('modifier-held preview sorting', () => {
    it('uses Command on Mac and Ctrl on Windows/Linux', () => {
        expect(previewSortModifier({metaKey: true, ctrlKey: false}, 'MacIntel')).toBe(true);
        expect(previewSortModifier({metaKey: false, ctrlKey: true}, 'MacIntel')).toBe(false);
        for (const platform of ['Win32', 'Linux x86_64']) {
            expect(previewSortModifier({metaKey: false, ctrlKey: true}, platform)).toBe(true);
            expect(previewSortModifier({metaKey: true, ctrlKey: false}, platform)).toBe(false);
        }
    });
    it('sorts the displayed stocks by descending signed change and puts missing quotes last', () => {
        expect(sortPreviewStocks(stocks, true, 4).map(stock => stock.symbol)).toEqual(['GAIN', 'ZERO', 'LARGE', 'MISSING']);
        expect(stocks[0].symbol).toBe('LARGE');
    });
    it('returns to market-cap order when the modifier is released', () => {
        expect(sortPreviewStocks(stocks, false, 4).map(stock => stock.symbol)).toEqual(['LARGE', 'GAIN', 'ZERO', 'MISSING']);
    });
    it('keeps equal changes in market-cap order', () => {
        expect(sortPreviewStocks(stocks.map(stock => ({...stock, change: 1})), true, 4).map(stock => stock.symbol))
            .toEqual(['LARGE', 'GAIN', 'ZERO', 'MISSING']);
    });
});

describe('sector preview horizontal tracking', () => {
    it('appears to the right of the pointer when there is room and follows its movement', () => {
        expect(sectorPreviewLeft(400, 1200, 440)).toBe(480);
        expect(sectorPreviewLeft(500, 1200, 440)).toBe(580);
        expect(sectorPreviewLeft(600, 1200, 440)).toBe(680);
    });
    it('switches to the left when the right side has insufficient room', () => {
        expect(sectorPreviewLeft(900, 1200, 440)).toBe(380);
        expect(sectorPreviewLeft(1000, 1200, 440)).toBe(480);
        expect(sectorPreviewLeft(672, 1200, 440)).toBe(752);
        expect(sectorPreviewLeft(673, 1200, 440)).toBe(153);
    });
    it('leaves a gap instead of covering the pointer whenever either side fits', () => {
        for (let x = 0; x <= 1200; x += 10) {
            const left = sectorPreviewLeft(x, 1200, 440);
            expect(left >= x + 80 || left + 440 <= x - 80).toBe(true);
        }
    });
    it('keeps the panel inside the map, including narrow maps', () => {
        expect(sectorPreviewLeft(0, 1200, 440)).toBe(80);
        expect(sectorPreviewLeft(1200, 1200, 440)).toBe(680);
        expect(sectorPreviewLeft(150, 300, 284)).toBe(8);
    });
});

describe('sector preview vertical tracking', () => {
    it('aligns its top edge to the pointer while there is room below', () => {
        expect(sectorPreviewTop(200, 1000, 400)).toBe(200);
        expect(sectorPreviewTop(400, 1000, 400)).toBe(400);
    });
    it('moves upward to stay inside the map when the pointer is near the bottom', () => {
        expect(sectorPreviewTop(900, 1000, 400)).toBe(592);
        expect(sectorPreviewTop(900, 1000, 600)).toBe(392);
    });
    it('keeps the top margin for a pointer at the top and a full-height preview', () => {
        expect(sectorPreviewTop(0, 1000, 400)).toBe(8);
        expect(sectorPreviewTop(700, 1000, 984)).toBe(8);
    });
});

it('shrinks US tickers only as needed and hides them below 8px', () => {
    expect(fitTickerSize(80, 12, 3)).toBe(12);
    expect(fitTickerSize(28, 10, 3)).toBe(8);
    expect(fitTickerSize(27, 10, 3)).toBe(0);
});
