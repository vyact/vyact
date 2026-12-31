import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import type {StockSymbol} from '../../services/stockAnalysis';
import {StockDirectoryContext} from './StockDetailContext';
import {MemoContext, type Memos} from './InstrumentMemo';
import TrendInstrument from './TrendInstrument';

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}));
vi.mock('../../hooks/useVyvowTokenStatus', () => ({default: () => false}));

function renderRow(stock?: StockSymbol) {
    const directory = new Map<string, StockSymbol>();
    if (stock) directory.set('KR:' + stock.symbol, stock);
    return renderToStaticMarkup(<StockDirectoryContext.Provider value={directory}>
        <TrendInstrument rank={1} symbol="005930" name="삼성전자" type="KOSPI"
            watchlist={{contains: () => false, toggle: vi.fn()}}/>
    </StockDirectoryContext.Provider>);
}

it('shows memberships from the directory alongside the exchange', () => {
    const row = renderRow({symbol: '005930', name: '삼성전자', indices: ['KOSPI200', 'MSCI']});
    expect(row).toMatch(/data-exchange="kospi".*data-index="KOSPI200".*data-index="MSCI"/);
    expect(row).toContain('data-instant-tooltip="MSCI"');
});

it('keeps the exchange while the directory is loading', () => {
    expect(renderRow()).toContain('data-exchange="kospi"');
    expect(renderRow()).not.toContain('data-index=');
});

it.each([false, true])('shows the memo and star together on the first line (saved: %s)', saved => {
    const memos: Memos = saved ? {'KR:005930': {content: '<p>memo</p>'}} : {};
    const row = renderToStaticMarkup(<MemoContext.Provider value={{memos, failed: false, retry: vi.fn(), open: vi.fn()}}>
        <TrendInstrument rank={1} symbol="005930" name="삼성전자" watchlist={{contains: () => false, toggle: vi.fn()}}/>
    </MemoContext.Provider>);
    expect(row).toMatch(/trend-name.*stock-actions.*data-has-memo=.*aria-pressed=.*trend-code.*trend-copy-code/);
    expect(row).toContain(saved ? 'stockAnalysis.viewMemo' : 'stockAnalysis.writeMemo');
});

it('does not repeat the stock name in a hover tooltip', () => {
    expect(renderRow()).toContain('class="trend-stock">삼성전자</button>');
});
