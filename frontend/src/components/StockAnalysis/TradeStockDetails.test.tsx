import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import type {Position} from '../../services/manualTrade';
import type {StockSymbol} from '../../services/stockAnalysis';
import {StockDirectoryContext} from './StockDetailContext';
import {StockDetails} from './TradeStockDetails';

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}));

it.each([undefined, 12642])('shows the same membership badges for positions and orders (%s)', transactionId => {
    const stock: StockSymbol = {symbol: '005930', name: '삼성전자', exchange: 'KOSPI', indices: ['KOSPI200', 'MSCI']};
    const row = {stocksNo: stock.symbol, status: 'RUNNING', id: 1, stocksId: 2} as Position;
    const html = renderToStaticMarkup(<StockDirectoryContext.Provider value={new Map([['KR:005930', stock]])}>
        <StockDetails row={row} transactionId={transactionId}/>
    </StockDirectoryContext.Provider>);
    expect(html).toMatch(/data-exchange="kospi".*data-index="KOSPI200".*data-index="MSCI".*005930/);
    if (transactionId) expect(html).toContain(String(transactionId));
});
