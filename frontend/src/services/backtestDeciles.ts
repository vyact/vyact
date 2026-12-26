import type {BacktestQuarter} from './backtest';
import {priceChange} from './manualTrade';

export type Decile = NonNullable<BacktestQuarter['decileRangeResults']>[number];
export function rankedDecile(group: Decile, useOpen: boolean, future: boolean) {
    const rows = (group.decileStocks ?? []).map(item => {
        const startPrice = useOpen ? item.startOp : item.startCp;
        const endPrice = useOpen && !future ? item.endOp : item.endCp;
        const startCap = ((useOpen ? item.startOriginOp : item.startOriginCp) ?? startPrice) * (item.startTotalShares ?? 0);
        const endCap = ((useOpen && !future ? item.endOriginOp : item.endOriginCp) ?? endPrice) * (item.endTotalShares ?? 0);
        return {item, startPrice, endPrice, startCap, endCap, change: priceChange(endPrice, startPrice), endRank: 0};
    });
    [...rows].sort((a,b) => b.endCap - a.endCap).forEach((r,i) => {r.endRank = i + 1;});
    return rows.sort((a,b) => b.startCap - a.startCap).map((r,i) => ({...r, startRank: i + 1}));
}

export function decileStats(rows: ReturnType<typeof rankedDecile>) {
    const valid = rows.filter(r => r.startPrice > 0 && r.startCap > 0);
    const total = valid.reduce((sum,r) => sum + r.startCap, 0);
    const principal = 10_000_000_000_000;
    const rate = (weighted: boolean) => valid.length ? priceChange(valid.reduce((sum,r) => {
        const budget = weighted ? principal * (r.startCap / total) : principal / valid.length;
        return sum + Math.floor(budget / r.startPrice) * r.endPrice;
    }, 0), principal) : null;
    const up = rows.filter(r => r.endPrice > r.startPrice).length;
    const down = rows.filter(r => r.endPrice < r.startPrice).length;
    return {weighted: rate(true), equal: rate(false), up, down, flat: rows.length - up - down};
}
