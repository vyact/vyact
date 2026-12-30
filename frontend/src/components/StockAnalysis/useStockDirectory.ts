import {sectorIndexSymbol} from '../../utils/stockSymbols';
import {useEffect, useState} from 'react';
import {stockAnalysis, type StockMarket, type StockSymbol} from '../../services/stockAnalysis';
import {stockSnapshotCache} from '../../services/stockSnapshotCache';

export default function useStockDirectory(market: StockMarket | 'sector', language: string, enabled: boolean, localMarket: StockMarket, localDirectory: StockSymbol[]) {
    const [remote, setRemote] = useState<{market: StockMarket | 'sector'; language: string; rows: StockSymbol[]}>();
    const [error, setError] = useState(false);
    const [retry, setRetry] = useState(0);
    const rows = market === localMarket ? localDirectory : remote?.market === market && remote.language === language ? remote.rows : market === 'sector' ? undefined : stockSnapshotCache.readSymbols(market, language);
    useEffect(() => {
        if (!enabled || market === localMarket) return;
        const controller = new AbortController();
        setError(false);
        const request = market === 'sector'
            ? stockAnalysis.sectorMap('KR', controller.signal, language).then(map => {
                const indices = map.sectorIndices?.length ? map.sectorIndices : map.sectors;
                return indices.flatMap(({sectorId, name}) => sectorId ? [{symbol: sectorIndexSymbol(sectorId), name}] : [])
                    .sort((a, b) => a.name.localeCompare(b.name, language));
            })
            : stockAnalysis.symbols(market, controller.signal, language);
        request.then(result => {
            if (controller.signal.aborted) return;
            setRemote({market, language, rows: result});
        }).catch(() => {if (!controller.signal.aborted) setError(true);});
        return () => controller.abort();
    }, [enabled, market, language, localMarket, retry]);
    return {rows, error, reload: () => setRetry(value => value + 1)};
}
