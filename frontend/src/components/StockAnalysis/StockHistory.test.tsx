import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';
import type {DailyPrice} from '../../services/stockAnalysis';
import StockHistory from './StockHistory';

vi.mock('react-i18next', () => ({useTranslation: () => ({
    t: (key: string) => key, i18n: {resolvedLanguage: 'en'},
})}));

const row: DailyPrice = {day: '2026-11-13', open: 100, high: 110, low: 90, close: 105, volume: 1000};
const render = (fields: Partial<DailyPrice>) => renderToStaticMarkup(<StockHistory market="KR" rows={[{...row, ...fields}]}/>);

describe('optional history columns', () => {
    it('shows sector volume and trading value in separate columns even on zero-volume days', () => {
        const html = renderToStaticMarkup(<StockHistory market="KR" separateTradingValue
            rows={[{...row, volume: 0, tradingValue: 456}]}/>);
        expect(html).toContain('stockAnalysis.volume</th><th scope="col">stockAnalysis.history.tradingValue</th>');
        expect(html).toContain('<td>0</td><td>456</td>');
        expect(render({tradingValue: 456})).not.toContain('stockAnalysis.history.tradingValue');
    });

    it('places loan balances after all investor columns', () => {
        const html = render({loanBalanceVolume: 568, loanBalanceAmount: 656000000, investors: {ind: {netVolume: 13}, eor: {netVolume: 17}}});
        const header = html.slice(html.lastIndexOf('<thead>'), html.lastIndexOf('</thead>'));
        expect(header.indexOf('stockAnalysis.history.loanBalanceVolume')).toBeGreaterThan(header.lastIndexOf('stockAnalysis.history.investorNetVolume'));
        const dailyRows = html.slice(html.lastIndexOf('<tbody>'));
        expect(dailyRows.indexOf('>568<')).toBeGreaterThan(dailyRows.indexOf('>17<'));
    });
    it('hides absent or null market cap and loan balances', () => {
        for (const fields of [{}, {marketCap: null, loanBalanceVolume: null, loanBalanceAmount: null}]) {
            const html = render(fields);
            expect(html).not.toContain('stockAnalysis.history.marketCap');
            expect(html).not.toContain('stockAnalysis.history.loanBalanceVolume');
        }
    });

    it('shows zero balances and calculates ratios using that day’s shares', () => {
        const html = render({marketCap: 1000000, sharesOutstanding: 10000, loanBalanceVolume: 0, loanBalanceAmount: 0});
        expect(html).toContain('stockAnalysis.history.marketCap');
        expect(html).toContain('stockAnalysis.history.loanBalanceVolume');
        expect(html).toContain('(0%)');
        expect(render({sharesOutstanding: 10000, loanBalanceVolume: 568})).toContain('(5.68%)');
        expect(render({sharesOutstanding: null, loanBalanceVolume: 568})).not.toContain('(5.68%)');
    });
});

it('includes the localized weekday for the trading date', () => {
    expect(render({day: '2026-12-29'})).toContain('Tue, 12/29/2026');
});
