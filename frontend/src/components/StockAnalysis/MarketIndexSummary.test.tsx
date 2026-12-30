import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {MarketIndex} from '../../services/stockAnalysis';
import MarketIndexSummary from './MarketIndexSummary';

const state = vi.hoisted(() => ({indices: [] as MarketIndex[]}));
vi.mock('../../i18n', () => ({default: {language: 'en'}}));
vi.mock('react-i18next', () => ({useTranslation: () => ({
    t: (key: string) => key,
    i18n: {resolvedLanguage: 'en'},
})}));

beforeEach(() => {state.indices = [];});

describe('market summary instrument labels', () => {
    it('places futures in the corresponding cash-index slots with distinct names', () => {
        state.indices = [
            {symbol: 'ES=F', indexSymbol: 'GSPC', indexChangePercent: -0.42, price: 7400, change: 20, changePercent: 0.27, date: '2026-11-09', closes: [7380, 7400]},
            {symbol: 'NQ=F', indexSymbol: 'IXIC', indexChangePercent: 0, price: 27000, change: 50, changePercent: 0.19, date: '2026-11-09', closes: [26950, 27000]},
            {symbol: 'RTY=F', stale: true, indexSymbol: 'RUT', price: 2700, change: 10, changePercent: 0.37, date: '2026-11-09', closes: [2690, 2700]},
        ];
        const html = renderToStaticMarkup(<MarketIndexSummary market="US" indices={state.indices} onOpen={vi.fn()}/>);
        expect(html).toContain('stockAnalysis.indexSp500Futures');
        expect(html).toContain('stockAnalysis.indexNasdaq100Futures');
        expect(html).toContain('stockAnalysis.indexRussell2000Futures');
        expect(html).toContain('27,000.00');
        expect(html).not.toContain('stockAnalysis.globalIndicators.error');
        expect(html).toContain('2,700.00');
        expect(html).toContain('<strong data-direction="down">-0.42%</strong>');
        expect(html).toContain('<strong data-direction="flat">0.00%</strong>');
        expect(html.match(/<strong data-direction=/g)).toHaveLength(2);
        expect(html.match(/class="stock-market-index"/g)).toHaveLength(3);
    });

    it('keeps Korean cash-index labels and ignores cached US futures', () => {
        state.indices = [{symbol: 'ES=F', indexSymbol: 'GSPC', price: 7400, change: 20, changePercent: 0.27, date: '2026-11-09', closes: []}];
        const html = renderToStaticMarkup(<MarketIndexSummary market="KR" indices={state.indices} onOpen={vi.fn()}/>);
        expect(html).toContain('stockAnalysis.indexKospi');
        expect(html).not.toContain('indexSp500Futures');
        expect(html.match(/class="stock-market-index"/g)).toHaveLength(2);
    });
    it('shows the Nikkei 225 in a Japanese market card', () => {
        state.indices = [{symbol: 'N225', price: 58775.5, change: 1340.73, changePercent: 2.33, date: '2026-11-09', closes: [58000, 58775.5]}];
        const html = renderToStaticMarkup(<MarketIndexSummary market="JP" indices={state.indices} onOpen={vi.fn()}/>);
        expect(html).toContain('stockAnalysis.indexNikkei225');
        expect(html).toContain('58,775.50');
        expect(html.match(/class="stock-market-index"/g)).toHaveLength(1);
        expect(html).not.toContain('stock-market-index-cash');
    });

    it('labels the CME yen Nikkei futures and keeps the cash-index chart accessible', () => {
        state.indices = [{symbol: 'NIY=F', indexSymbol: 'N225', indexChangePercent: 0.81, price: 59025, change: 790, changePercent: 1.36,
            date: '2026-11-09', closes: [58235, 59025]}];
        const html = renderToStaticMarkup(<MarketIndexSummary market="JP" indices={state.indices} onOpen={vi.fn()}/>);
        expect(html).toContain('stockAnalysis.indexNikkei225Futures');
        expect(html).toContain('stock-market-index-cash');
        expect(html).toContain('stockAnalysis.indexNikkei225');
        expect(html).toContain('59,025.00');
        expect(html).toContain('<strong data-direction="up">+0.81%</strong>');
    });

});
