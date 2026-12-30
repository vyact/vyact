import type {StockMarket} from '../../services/stockAnalysis';

export const MARKET_TIME_ZONES: Record<StockMarket, string> = {KR: 'Asia/Seoul', US: 'America/New_York', JP: 'Asia/Tokyo', TW: 'Asia/Taipei', HK: 'Asia/Hong_Kong', CN: 'Asia/Shanghai'};

export function isMarketWeekend(market: StockMarket, now = new Date()): boolean {
    const weekday = new Intl.DateTimeFormat('en-US', {
        timeZone: MARKET_TIME_ZONES[market], weekday: 'short',
    }).format(now);
    return weekday === 'Sat' || weekday === 'Sun';
}

/** Skip background ticks and catch up once when a hidden tab becomes visible. */
export function scheduleMarketRefresh(refresh: () => Promise<void> | void, seconds: number) {
    let missed = false;
    const tick = () => {
        missed = document.visibilityState === 'hidden';
        if (!missed) void refresh();
    };
    const resume = () => {if (missed) tick();};
    document.addEventListener('visibilitychange', resume);
    const timer = window.setInterval(tick, seconds * 1000);
    return () => {
        document.removeEventListener('visibilitychange', resume);
        window.clearInterval(timer);
    };
}
