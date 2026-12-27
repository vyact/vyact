import BacktestConditionDialog from './BacktestConditionDialog';
import {BacktestTipText} from './BacktestHelp';
import ko from '../../i18n/locales/ko/main.json';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import {defaultBacktest, type BacktestQuarter} from '../../services/backtest';
import {StockDetailContext} from './StockDetailContext';
import BacktestDecileChart from './BacktestDecileChart';
import BacktestDecileTable from './BacktestDecileTable';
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
    expect(form.match(/class="bt-grid /g)).toHaveLength(3);
    expect(form).toContain('stockAnalysis.backtest.txTax');
    expect(form).toContain('stockAnalysis.backtest.execute');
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
        passedFilterMap: {MIN_PRICE_FILTER: 138, SHORT_TERM_MOMENTUM: 133, UNDERVALUED_POSITION: 86, MIN_TURNOVER_THRESHOLD: 85}, finalItems: [{stocksId: 1, stocksName: 'Test stock', stocksNo: '123456',
        type: 'KOSPI', buyOp: 1200, sellOp: 1500, buyCp: 1200, buyHp: 1250, buyLp: 1180,
        sellCp: 1510, sellHp: 1550, sellLp: 1480, maxHp: 1600, minLp: 1100, lowLiquidityValue: 300000000,
        marketCap: 35000000000, ranking: 1, salesP: 125000000, qoqSalesP: 100000000, opProfit: 20000000,
        qoqOpProfit: 18000000, netIncome: 14000000, qoqNetIncome: 13000000}]}];
    const html = renderToStaticMarkup(<StockDetailContext.Provider value={() => {}}>
        <BacktestResults rows={rows} query={defaultBacktest} defaults={false} pending={false} refresh={vi.fn()}/>
    </StockDetailContext.Provider>);
    expect(html).toContain('2020Q3 stockAnalysis.backtest.clearCache');
    expect(html).toContain('stockAnalysis.backtest.clearAllCache');
    expect(html).not.toContain('MIN_PRICE_FILTER');
    for (const field of ['cap', 'price', 'momentum', 'position', 'turnover']) {
        expect(html).toContain('aria-description="stockAnalysis.backtest.screenHelp.' + field + '"');
    }
    expect(html).toContain('stockAnalysis.backtest.phase');
    expect(html).toContain('bt-finance');
    expect(html).toContain('Test stock');
    expect(html).not.toContain('title="123456"');
    expect(html).toContain('aria-description="stockAnalysis.backtest.orderDesc"');
    expect(html).toContain('aria-description="stockAnalysis.backtest.lowLiquidityValueDesc"');

    // Three capped exits modeled on 2Q19, in reverse order in the API response.
    const finalItems = [2235, 4074, 1800].map((buyOp, i) => ({
        ...rows[0].finalItems[0], stocksId: i + 1, stocksName: ['JMT', 'Shinra', 'MegaMD'][i],
        buyOp, maxHp: 10000,
    }));
    const sorted = renderToStaticMarkup(<StockDetailContext.Provider value={() => {}}>
        <BacktestResults rows={[{...rows[0], finalItems}]} query={defaultBacktest} defaults={false} pending={false} refresh={vi.fn()}/>
    </StockDetailContext.Provider>);
    expect(sorted).toMatch(/MegaMD.*Shinra.*JMT/s);
    expect(finalItems.map(item => item.stocksId)).toEqual([1, 2, 3]);
    expect(html).toContain('stockAnalysis.backtest.upQuarter');
    expect(html).toContain('stockAnalysis.backtest.downQuarter');
    expect(html).toContain('75%');
    expect(html).toContain('bt-distribution');
    expect(html).toContain('aria-description="stockAnalysis.backtest.decileHelp');
    expect(html).toMatch(/<button type="button" aria-label="D9 [^"]+" aria-haspopup="dialog">/);
    expect(html).toContain('finance.naver.com');
    expect(html).toContain('25%');
    expect(html).toContain('2020 · 3Q');
    expect(html).toContain('3Q20');
    const group = rows[0].decileRangeResults![0];
    const chart = renderToStaticMarkup(<BacktestDecileChart row={{...rows[0], decileRangeResults: [group,
        {...group, decileRank: 10, changeRate: -12, equalWeightRate: -10}]}} timing="OP" select={() => {}}/>);
    expect(chart).toContain('-12.00%');
    expect(chart).not.toContain('NaN');
    const table = renderToStaticMarkup(<StockDetailContext.Provider value={() => {}}>
        <BacktestDecileTable group={group} row={rows[0]} useOpen close={() => {}}/>
    </StockDetailContext.Provider>);
    expect(table).toContain('aria-description="stockAnalysis.backtest.weightHelp"');
    expect(table).not.toContain('title="stockAnalysis.backtest.weights"');
    expect(table).toContain('stockAnalysis.backtest.startCap');
    expect(table).toContain('stockAnalysis.backtest.endCap');
    expect(table).toContain('Test stock');
    expect(table).toContain('stockAnalysis.financials.revenue');
    const daily = renderToStaticMarkup(<StockDetailContext.Provider value={() => {}}>
        <BacktestDecileTable daily group={{...group, decileStocks: group.decileStocks?.map(item => ({...item, sectorName: 'IT서비스'}))}}
            row={{originSellDate: '2026-12-24'}} useOpen={false} close={() => {}}/>
    </StockDetailContext.Provider>);
    expect(daily).toContain('IT서비스');
    expect(daily).not.toContain('stockAnalysis.financials.revenue');
    expect(daily).not.toContain('stockAnalysis.financials.operatingIncome');
});

it('preserves the Vyvow liquidity title, five bullets and nested help without exposing tags', () => {
    const bt = ko.stockAnalysis.backtest;
    const tip = renderToStaticMarkup(<BacktestTipText help={bt.lowLiquidityValueDesc}/>);
    expect(tip).toContain('bt-tip-title">저유동성 평균 거래대금');
    expect(tip.match(/◦/g)).toHaveLength(5);
    expect(tip).toContain('5~10%');
    expect(tip).not.toMatch(/\{(title|content|br)\}/);
    expect(renderToStaticMarkup(<BacktestTipText help={bt.help.adjustedBuyDays}/>)).toContain('bt-tip-sub');
});

it('shows the active conditions before the name in both save and edit dialogs', () => {
    const query = {...defaultBacktest, pickQuarter: 3, adjustedSellDays: 89};
    const row = {id: 1, name: 'Q3 test', quarter: 3, useStrategy: 'N', conditions: '{}'};
    for (const current of [undefined, row]) {
        const html = renderToStaticMarkup(<BacktestConditionDialog query={query} rows={[row]} current={current}
            close={vi.fn()} saved={vi.fn()}/>);
        expect(html).toContain('pickQuarter</dt><dd>3</dd>');
        expect(html).toContain('sellDays</dt><dd>89</dd>');
        expect(html).toContain('<span>ROE</span>');
        expect(html).toContain('>1억</dd>');
        expect(html.indexOf('useStrategy')).toBeLessThan(html.indexOf('conditionName'));
        expect(html.includes('Q3 test')).toBe(Boolean(current));
    }
});
