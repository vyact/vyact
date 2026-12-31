import {ChartQuoteChange} from './ChartQuoteDetails';
import type {SidebarQuote} from './StockSidebarQuote';
import {type ReactNode, useEffect, useRef, useState} from 'react';
import {stockAnalysis} from '../../services/stockAnalysis';
import {historyClose, quoteClose, type JournalClose} from './journalClose';

export default function JournalCloseRow({closes, symbol, quote, through, number, children}: {
    closes: Map<string, JournalClose>;
    children: (cell: ReactNode, price: JournalClose | null | undefined) => ReactNode;
    symbol: string; quote?: SidebarQuote; through: string; number: Intl.NumberFormat;
}) {
    const cell = useRef<HTMLTableCellElement>(null);
    const [recent, setRecent] = useState<JournalClose | null>();
    const settled = quoteClose(quote, through);
    const needsHistory = !settled;
    const delay = quote ? 0 : 1200;
    useEffect(() => {
        if (!needsHistory || !cell.current) return;
        const controller = new AbortController();
        const load = () => {
            void stockAnalysis.priceUpdate(symbol, controller.signal).then(({items}) => {
                if (!controller.signal.aborted) setRecent(historyClose(items, through) ?? null);
            }).catch(() => { if (!controller.signal.aborted) setRecent(null); });
        };
        // Give the batch quote request a chance to resolve before requesting daily history.
        let timer: number | undefined;
        const observer = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return;
            observer.disconnect();
            timer = window.setTimeout(load, delay);
        });
        observer.observe(cell.current);
        return () => {window.clearTimeout(timer); observer.disconnect(); controller.abort();};
    }, [needsHistory, symbol, through, delay]);
    const price = settled ?? recent;
    useEffect(() => {
        if (!price) return;
        closes.set(symbol, price);
        return () => {closes.delete(symbol);};
    }, [closes, symbol, price]);
    const closeCell = <td ref={cell} className="journal-close">{price ? <>
        {number.format(price.close)}<ChartQuoteChange rate={price.change ?? null}/>
        <time dateTime={price.day}>{price.day}</time>
    </> : '–'}</td>;
    return children(closeCell, price);
}
