import {useEffect, useState, type ReactNode} from 'react';
import {stockAnalysis} from '../../services/stockAnalysis';
import {stockWatchlistKey} from '../../utils/stockSymbols';
import StockMemoDialog from './StockMemoDialog';
import {MemoContext, type Instrument, type Memos} from './InstrumentMemo';

export function InstrumentMemoProvider({children}: {children: ReactNode}) {
    const [memos, setMemos] = useState<Memos>();
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [stock, setStock] = useState<Instrument>();
    const [editing, setEditing] = useState(false);

    useEffect(() => {
        const controller = new AbortController();
        stockAnalysis.instrumentMemos(controller.signal).then(data => {
            if (!controller.signal.aborted) setMemos(data);
        }).catch(() => {
            if (!controller.signal.aborted) setFailed(true);
        });
        return () => controller.abort();
    }, [attempt]);

    const key = stock && stockWatchlistKey(stock.market, stock.symbol);
    const memo = key ? memos?.[key] : undefined;
    const close = () => {
        setStock(undefined);
        setEditing(false);
    };
    return <MemoContext.Provider value={{memos, failed, open: setStock, retry: () => {
        setFailed(false);
        setAttempt(value => value + 1);
    }}}>
        {children}
        {stock && key && memos && <StockMemoDialog instrument={stock} name={stock.name} memo={memo} editing={editing || !memo}
            onClose={close} onEdit={() => setEditing(true)}
            onSave={async draft => {
                const saved = await stockAnalysis.saveInstrumentMemo(stock.market, stock.symbol, draft);
                setMemos({...memos, [key]: saved});
                close();
            }}
            onDelete={async () => {
                await stockAnalysis.deleteInstrumentMemo(stock.market, stock.symbol);
                const next = {...memos};
                delete next[key];
                setMemos(next);
                close();
            }}/>}
    </MemoContext.Provider>;
}
