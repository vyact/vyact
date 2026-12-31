import type {SidebarQuote} from './StockSidebarQuote';
import {useEffect, useRef, useState} from 'react';
import {stockAnalysis, type IndexClose} from '../../services/stockAnalysis';
import {quoteClose} from './journalClose';

export default function JournalCloseCell({symbol, quote, through, money}: {
    symbol: string; quote?: SidebarQuote; through: string; money: Intl.NumberFormat;
}) {
    const cell = useRef<HTMLTableCellElement>(null);
    const [recent, setRecent] = useState<IndexClose>();
    const settled = quoteClose(quote, through);
    const needsHistory = !settled;
    const delay = quote ? 0 : 1200;
    useEffect(() => {
        if (!needsHistory || !cell.current) return;
        const controller = new AbortController();
        const load = () => {
            void stockAnalysis.priceUpdate(symbol, controller.signal).then(({items}) => {
                const latest = items.reduce<IndexClose | undefined>((best, row) =>
                    row.day <= through && row.close > 0 && (!best || row.day > best.day) ? row : best, undefined);
                if (!controller.signal.aborted) setRecent(latest);
            }).catch(() => { /* Leave the close blank when daily data is unavailable. */ });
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
    return <td ref={cell} className="journal-close">{price ? <>
        <b>{money.format(price.close)}</b><time dateTime={price.day}>{price.day}</time>
    </> : '–'}</td>;
}
