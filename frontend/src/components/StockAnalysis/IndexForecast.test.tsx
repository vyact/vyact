import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import {forecastRows, type MsciOutlook} from '../../services/indexForecast';
import {StockDetailContext} from './StockDetailContext';
import {ForecastTable} from './IndexForecast';

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key, i18n: {resolvedLanguage: 'ko'}})}));
vi.mock('../../hooks/useVyvowTokenStatus', () => ({default: () => false}));

function render(room: number | null, lastHit: string, outlook?: MsciOutlook, cutoff = 100) {
    const item = {
        stocksId: '1', type: 'KOSPI' as const, stocksName: 'A', stocksNo: '000001', startCp: 1, endCp: 2,
        marketCap: 1, avgMarketCap: 1, minMarketCap: 1, maxMarketCap: 1,
        sumIndInvWon: 20, sumForInvWon: -10, sumInsInvWon: -11, sumItcInvWon: -2, sumPenInvWon: null,
        outlook,
        signal: {hits: 7, days: 10, lastHit, companyCap: 100, floatCap: 20, fraction: .2, atvr: .45, room, reasons: ['floatCap']},
    };
    const data = {mc: null, msci: {cutoff, referenceMonth: '2026-11', referenceUsd: 8687000000,
        msciOutItems: outlook ? [] : [item], msciInItems: [], watchItems: outlook ? [item] : []}};
    return renderToStaticMarkup(<StockDetailContext.Provider value={vi.fn()}>
        <ForecastTable result={{...data, rows: forecastRows(data), startDate: '2026-11-16', endDate: '2026-11-27', totalDays: 10}}
            watchlist={{contains: () => false, toggle: vi.fn()}} onStocks={vi.fn()}/>
    </StockDetailContext.Provider>);
}

it('distinguishes missing room and past signals from a current signal with no room left', () => {
    const past = render(null, '2026-11-25');
    expect(past).toContain('data-current="false">7 / 10');
    expect(past).toContain('20%<small>stockAnalysis.forecast.unknown');
    const current = render(0, '2026-11-27');
    expect(current).toContain('data-current="true">7 / 10');
    expect(current).toContain('20%<small>0%');
});

it('explains each MSCI screening column and formats annual turnover as a percentage', () => {
    const html = render(0, '2026-11-27');
    for (const key of ['hits', 'thresholdPrice', 'companyMargin', 'reason', 'companyCap', 'floatRatio', 'turnover']) {
        expect(html).toContain(`aria-description="stockAnalysis.forecast.${key}Help"`);
    }
    expect(html).toContain('ATVR · 12M');
    expect(html).toContain('45%');
});

it('shows the price threshold, signed margins and re-entry caution for a watch candidate', () => {
    const html = render(80.22, '2026-11-27', {
        grade: 'nearEntry', price: 209521, requiredChange: .2493798, companyMargin: -.1995995,
        floatMargin: .903991, recentMember: true, incomplete: false,
    });
    for (const text of ['209,521', '+24.94%', '-19.96%', '+90.4%', 'forecast.reentry', 'forecast.nearEntry']) {
        expect(html).toContain(text);
    }
});

it('orders investor net amounts and omits market cap statistics in the MSCI flow view', () => {
    const html = render(0, '2026-11-27', undefined, 0);
    expect([...html.matchAll(/stockAnalysis.history.groups.(\w+)/g)].map(match => match[1]))
        .toEqual(['for', 'ind', 'ins', 'itc', 'pen']);
    expect(html).toContain('data-direction="up">+20</strong>');
    expect(html).toContain('data-direction="down">-2</strong>');
    expect(html).not.toContain('stockAnalysis.forecast.avgMc');
    expect(html).not.toContain('stockAnalysis.forecast.max');
});
