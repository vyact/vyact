import {createContext, useContext, useEffect, useMemo, useState, type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import {investorTrends, type SectorOption} from '../../services/investorTrends';
import {sectorIndexSymbol, stockWatchlistKey} from '../../utils/stockSymbols';
import {StockDetailContext, StockDirectoryContext} from './StockDetailContext';

const SectorIds = createContext<ReadonlyMap<string, number>>(new Map());

export function SectorLinks({sectors, children}: {sectors: SectorOption[]; children: ReactNode}) {
    const ids = useMemo(() => {
        const map = new Map<string, number>();
        for (const {id, name, nameEn} of sectors) {
            map.set(name.trim(), id);
            if (nameEn) map.set(nameEn.trim(), id);
        }
        return map;
    }, [sectors]);
    const open = useContext(StockDetailContext);
    return <SectorIds.Provider value={ids}>
        <StockDetailContext.Provider value={open && ((stock, tab) => {
            const id = stock.sectorId ?? ids.get(stock.sectorName?.trim() ?? '') ?? ids.get(stock.sectorNameEn?.trim() ?? '');
            open(id ? {...stock, sectorId: id} : stock, tab);
        })}>
            {children}
        </StockDetailContext.Provider>
    </SectorIds.Provider>;
}

export function TradeSectorLinks({children}: {children: ReactNode}) {
    const [sectors, setSectors] = useState<SectorOption[]>([]);
    useEffect(() => {
        const controller = new AbortController();
        void investorTrends.sectorRanks('MARKET_CAP', controller.signal).then(rows => {
            if (!controller.signal.aborted) setSectors(rows.map(({sectorId, name, nameEn}) => ({id: sectorId, name, nameEn})));
        }).catch(() => { /* Directory mappings remain available offline. */ });
        return () => controller.abort();
    }, []);
    return <SectorLinks sectors={sectors}>{children}</SectorLinks>;
}

export default function SectorChartLink({symbol, name, className, sectorId}: {sectorId?: number | null; symbol: string; name: string; className: string}) {
    const {t} = useTranslation('main');
    const open = useContext(StockDetailContext);
    const listing = useContext(StockDirectoryContext).get(stockWatchlistKey('KR', symbol));
    const ids = useContext(SectorIds);
    const id = sectorId ?? ids.get(name.trim()) ?? listing?.sectorId;
    if (!id || !open) return <span className={className}>{name}</span>;
    return <button type="button" className={className} aria-label={t('stockAnalysis.openIndexChart', {name})}
        onClick={event => {
            event.stopPropagation();
            open({symbol: sectorIndexSymbol(id), name}, 'chart');
        }}>{name}</button>;
}
