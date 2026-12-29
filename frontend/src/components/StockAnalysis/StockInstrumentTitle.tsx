import './StockSymbolLabel.css';

export default function StockInstrumentTitle({symbol, name, id}: {symbol: string; name: string; id?: string}) {
    return <span className="stock-instrument-title" id={id}>
        <span className="stock-symbol-label">{symbol}</span>
        <span>{name}</span>
    </span>;
}
