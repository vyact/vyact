import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import {defaultBacktest, type BacktestQuarter} from '../../services/backtest';
import {StockDetailContext} from './StockDetailContext';
import Backtest from './Backtest';
import BacktestResults from './BacktestResults';

vi.mock('../../hooks/useVyvowTokenStatus', () => ({default: () => true}));
vi.mock('react-i18next', () => ({useTranslation: () => ({
    t: (key: string) => key, i18n: {resolvedLanguage: 'ko', language: 'ko'},
})}));

it('renders the two execution modes and a quarter with computed financial growth', () => {
    const form = renderToStaticMarkup(<Backtest/>);
    expect(form.match(/aria-description="stockAnalysis.backtest.help\./g)).toHaveLength(14);
    expect(form.match(/value="100,000,000"/g)).toHaveLength(2);
    expect(form).toContain('value="30,000,000"');
    for (const key of ['step100000000', 'step10000000', 'budgetReset']) {
        expect(form.split('stockAnalysis.trade.' + key + '<')).toHaveLength(4);
    }
    expect(form).toContain('common:save');
    expect(form).not.toContain('stockAnalysis.backtest.edit');
    expect(form).toContain('stockAnalysis.backtest.loadCondition');
    expect(form).toContain('stockAnalysis.backtest.run');
    expect(form).toContain('stockAnalysis.backtest.execCondition');
    const rows: BacktestQuarter[] = [{year: 2020, quarter: 3, originBuyDate: '2020-11-17',
        originSellDate: '2021-03-31', closedQuarter: 'Y', reportDeadline: '2020-11-16', step1ItemCnt: 166,
        decileRangeResults: [{decileRank: 9, riseCount: 3, flatCount: 0, fallCount: 1,
            changeRate: 8, equalWeightRate: 6, decileStocks: [{stocksId: 1, stocksNo: '123456', stocksName: 'Test stock',
                type: 'KOSPI', startCp: 1200, endCp: 1500, startOp: 1200, endOp: 1500}]}],
        passedFilterMap: {MIN_PRICE_FILTER: 138}, finalItems: [{stocksId: 1, stocksName: 'Test stock', stocksNo: '123456',
        type: 'KOSPI', buyOp: 1200, sellOp: 1500, buyCp: 1200, buyHp: 1250, buyLp: 1180,
        sellCp: 1510, sellHp: 1550, sellLp: 1480, maxHp: 1600, minLp: 1100, lowLiquidityValue: 300000000,
        marketCap: 35000000000, ranking: 1, salesP: 125000000, qoqSalesP: 100000000, opProfit: 20000000,
        qoqOpProfit: 18000000, netIncome: 14000000, qoqNetIncome: 13000000}]}];
    const html = renderToStaticMarkup(<StockDetailContext.Provider value={() => {}}>
        <BacktestResults rows={rows} query={defaultBacktest} defaults={false}/>
    </StockDetailContext.Provider>);
    expect(html).not.toContain('MIN_PRICE_FILTER');
    expect(html).toContain('stockAnalysis.backtest.phase');
    expect(html).toContain('bt-finance');
    expect(html).toContain('Test stock');
    expect(html).toContain('stockAnalysis.backtest.upQuarter');
    expect(html).toContain('stockAnalysis.backtest.downQuarter');
    expect(html).toContain('75%');
    expect(html).toContain('bt-distribution');
    expect(html).toContain('finance.naver.com');
    expect(html).toContain('25%');
    expect(html).toContain('2020 · 3Q');
});
