import {stockRequest} from './vyvowStock';

export const periods = {MSCI: ['02', '05', '08', '11'], MARKET_CAP: ['03', '09']};
export type IndexType = keyof typeof periods;

export function nextPeriod(type: IndexType, month = new Date().getMonth() + 1) {
    return periods[type].find(value => Number(value) >= month) ?? periods[type][0];
}

export type MsciSignal = {
    priorityHits?: number; lastHitCutoff?: number; group?: 'inclusion' | 'exclusion' | 'buffer';
    hits: number; days: number; lastHit: string; companyCap: number; floatCap: number | null;
    fraction: number | null; room: number | null; atvr: number | null; reasons: string[];
};
export type MsciOutlook = {
    grade: 'strongEntry' | 'possibleEntry' | 'nearEntry' | 'exitRisk';
    price: number | null;
    requiredChange: number | null;
    companyMargin: number;
    floatMargin: number | null;
    recentMember: boolean;
    incomplete: boolean;
};

type Item = {
    outlook?: MsciOutlook;
    signal?: MsciSignal;
    stocksId: string; stocksNo: string; stocksName: string; stocksNameEn?: string; type: 'KOSPI' | 'KOSDAQ';
    startCp: number; endCp: number;
    marketCap: number; avgMarketCap: number; minMarketCap: number; maxMarketCap: number;
    sumIndInvWon: number | null; sumForInvWon: number | null; sumInsInvWon: number | null; sumItcInvWon?: number | null; sumPenInvWon: number | null;
};
type Forecast = {
    beforeStartDate?: string; startDate: string; endDate: string; totalDays: number;
    msci: {msciOutItems: Item[]; msciInItems: Item[]; watchItems?: Item[]; pastItems?: Item[];
        liquidityMonth?: string; cutoffRank?: number;
        cutoff?: number; referenceMonth?: string; referenceUsd?: number; fxMissing?: boolean; referenceFallback?: boolean;
        missingFloat?: number; missingRoom?: number; universe?: number} | null;
    mc: {totalItems: Item[]; bigMcItems: Pick<Item, 'stocksId'>[]; middleMcItems: Pick<Item, 'stocksId'>[]} | null;
};
export type ForecastQuery = {indexType: IndexType; rebalancingPeriod: string};

export function forecastRows({mc, msci}: Pick<Forecast, 'mc' | 'msci'>) {
    if (mc) {
        const large = new Set(mc.bigMcItems.map(item => item.stocksId));
        const middle = new Set(mc.middleMcItems.map(item => item.stocksId));
        return mc.totalItems.map((item, index) => ({
            item, status: index < 100 ? 'bigStock' : 'middleStock',
            previous: large.has(item.stocksId) ? 'bigStock' : middle.has(item.stocksId) ? 'middleStock' : 'newOrSmallStock',
        }));
    }
    return [
        ...(msci?.msciOutItems ?? []).map(item => ({item, status: 'exclusion', previous: ''})),
        ...(msci?.msciInItems ?? []).map(item => ({item, status: 'inclusion', previous: ''})),
        ...(msci?.watchItems ?? []).map(item => ({item, status: 'buffer', previous: ''})),
        ...(msci?.pastItems ?? []).map(item => ({item, status: 'past', previous: ''})),
    ];
}

export async function forecastIndex(query: ForecastQuery, signal: AbortSignal) {
    const data = await stockRequest<Forecast>('stock/index-forecast', 'POST', signal, query);
    return {...data, rows: forecastRows(data)};
}
