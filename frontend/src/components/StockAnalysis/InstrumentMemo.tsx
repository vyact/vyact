import {createContext, useContext} from 'react';
import {NotebookText, Pencil, RefreshCw} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import type {StockMarket, InstrumentMemoDraft} from '../../services/stockAnalysis';
import {stockWatchlistKey} from '../../utils/stockSymbols';

export type Instrument = {market: StockMarket; symbol: string; name: string};
export type Memos = Record<string, InstrumentMemoDraft>;
export const MemoContext = createContext<{
    memos?: Memos;
    failed: boolean;
    retry: () => void;
    open: (stock: Instrument) => void;
} | null>(null);

function loadFirstMemoImage(memo: InstrumentMemoDraft) {
    if (!memo.content.includes('data-memo-image')) return;
    const template = document.createElement('template');
    template.innerHTML = memo.content;
    const src = template.content.querySelector('[data-memo-image] img, img[data-memo-image]')?.getAttribute('src');
    if (!src?.startsWith('/api/memo/')) return;
    const image = new Image();
    image.src = src;
    void image.decode().catch(() => {});
}

export function InstrumentMemoButton(stock: Instrument) {
    const context = useContext(MemoContext);
    const {t} = useTranslation('main');
    if (!context) return null;
    const {memos, failed, retry, open} = context;
    const memo = memos?.[stockWatchlistKey(stock.market, stock.symbol)];
    const Icon = failed ? RefreshCw : memo ? NotebookText : Pencil;
    const label = t(failed ? 'stockAnalysis.memoLoadError' : memo ? 'stockAnalysis.viewMemo' : 'stockAnalysis.writeMemo');
    return <button type="button" className="stock-watchlist-star" data-has-memo={!!memo}
        disabled={!memos && !failed} title={failed ? label : undefined} aria-label={`${stock.name} ${label}`}
        onClick={event => {
            event.stopPropagation();
            if (failed) retry();
            else {
                if (memo) loadFirstMemoImage(memo);
                open(stock);
            }
        }}>
        <Icon size={15} strokeWidth={1.6} aria-hidden="true"/>
    </button>;
}
