import StockExchangeBadge from './StockExchangeBadge';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import StockSidebarQuote, {StockSidebarIdentity} from './StockSidebarQuote';

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key, i18n: {resolvedLanguage: 'ko'}})}));

it.each(['KOSPI', 'KOSDAQ'] as const)('shows the %s badge, price and signed percentage in both lists', exchange => {
    const stock = {symbol: '123456', name: '테스트', exchange};
    const identity = renderToStaticMarkup(<StockSidebarIdentity market="KR" stock={stock}/>);
    const html = renderToStaticMarkup(<StockSidebarQuote market="KR" stock={stock} quote={{price: 15000, change: -2.5}}/>);
    for (const row of [identity, html]) {
        expect(row).toMatch(/123456.*data-exchange=.*테스트/);
        expect(row).toContain(`data-exchange="${exchange.toLowerCase()}"`);
    }
    expect(html).toContain('15,000');
    expect(html).toContain('data-direction="down">-2.50%');
});

it('keeps the regular close and its change together during premarket', () => {
    const html = renderToStaticMarkup(<StockSidebarQuote market="US" stock={{symbol: 'ABC', name: 'ABC'}}
        quote={{price: 85, change: -15, regularPrice: 100, regularChange: 1.2}}/>);
    expect(html).toContain('100.00');
    expect(html).toContain('data-direction="up">+1.20%');
});

it.each(['KOSPI200', 'KOSDAQ150'] as const)('shows %s and MSCI together in the directory and watchlist', index => {
    const stock = {symbol: '123456', name: '테스트', indices: [index, 'MSCI' as const]};
    for (const row of [<StockSidebarIdentity market="KR" stock={stock}/>, <StockSidebarQuote market="KR" stock={stock}/>]) {
        const html = renderToStaticMarkup(row);
        expect(html).toContain('data-index="' + index + '"');
        expect(html).toContain('data-index="MSCI"');
        expect(html).toContain('>' + (index === 'KOSPI200' ? '2' : '1') + '</small>');
        expect(html).toContain('>M</small>');
        expect(html).toContain('data-instant-tooltip="MSCI"');
        expect(html).toContain(index.slice(-3) + '"');
    }
    expect(renderToStaticMarkup(<StockSidebarIdentity market="US" stock={stock}/>)).not.toContain('data-index=');
});

it.each(['KOSPI', 'KOSDAQ'] as const)('shows full %s in the detail header without a tooltip', exchange => {
    const html = renderToStaticMarkup(<StockExchangeBadge exchange={exchange} full/>);
    expect(html).toContain(exchange === 'KOSPI' ? '>stockAnalysis.indexKospi<' : '>stockAnalysis.indexKosdaq<');
    expect(html).not.toContain('data-instant-tooltip');
});
