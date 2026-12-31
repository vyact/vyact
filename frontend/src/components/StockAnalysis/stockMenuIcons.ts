import {createLucideIcon} from 'lucide-react';

export {
    ArrowRightLeft as IndexForecastIcon,
    Store as MarketOverviewIcon,
    ChartPie as InvestorTrendsIcon,
    FlaskConical as BacktestIcon,
    ChartColumn as SectorRankingIcon,
    ListOrdered as StockRankingIcon,
    CalendarClock as QuarterlyTradeIcon,
    MousePointerClick as ManualTradeIcon,
    Landmark as StockAccountsIcon,
} from 'lucide-react';

export const TradeJournalIcon = createLucideIcon('TradeJournal', [
    ['path', {d: 'M2 9l5 5 10-5 5 5', key: 'price'}],
    ['path', {d: 'M3 22l4-5 4 5Z', fill: 'currentColor', stroke: 'none', key: 'buy'}],
    ['path', {d: 'M13 1l4 5 4-5Z', fill: 'currentColor', stroke: 'none', key: 'sell'}],
]);
