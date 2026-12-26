import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import {defaultBacktest, type BacktestQuarter} from '../../services/backtest';
import {StockDetailContext} from './StockDetailContext';
import Backtest from './Backtest';
import BacktestResults from './BacktestResults';

vi.mock('react-i18next', () => ({useTranslation: () => ({
    t: (key: string) => key, i18n: {resolvedLanguage: 'ko', language: 'ko'},
})}));

it('renders the two execution modes and a quarter with computed financial growth', () => {
    const form = renderToStaticMarkup(<Backtest/>);
    expect(form).toContain('stockAnalysis.backtest.run');
    expect(form).toContain('stockAnalysis.backtest.execCondition');
    const rows = [{year: 2020, quarter: 3, finalItems: [{stocksId: 1, stocksName: 'Test stock', stocksNo: '123456',
        buyOp: 1200, sellOp: 1500, salesP: 125000000, qoqSalesP: 100000000}]}] as BacktestQuarter[];
    const html = renderToStaticMarkup(<StockDetailContext.Provider value={() => {}}>
        <BacktestResults rows={rows} query={defaultBacktest} defaults={false}/>
    </StockDetailContext.Provider>);
    expect(html).toContain('Test stock');
    expect(html).toContain('25%');
    expect(html).toContain('2020 · 3Q');
});
