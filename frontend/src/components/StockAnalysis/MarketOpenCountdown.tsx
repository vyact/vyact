import {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {marketOpeningCountdown} from './marketOpeningCountdown';
import {CircleHelp, Clock3, Moon} from 'lucide-react';
import {Tooltip} from '../common/Tooltip/Tooltip';

const US_SESSION_HOURS = [
    ['overnight', '21:00–04:00'],
    ['premarket', '04:00–09:30'],
    ['regular', '09:30–16:00'],
    ['afterHours', '16:00–20:00'],
    ['pause', '20:00–21:00'],
] as const;

const COUNTDOWN_LABELS = {
    overnightUpcoming: 'overnightOpensIn',
    overnightActive: 'overnightPremarketOpensIn',
    premarketUpcoming: 'premarketOpensIn',
    premarketActive: 'premarketRegularOpensIn',
    regularUpcoming: 'regularMarketOpensIn',
} as const;

export function UsMarketHoursHelp() {
    const {t} = useTranslation('main');
    const heading = t('stockAnalysis.usMarketHours.title');
    return <Tooltip multiline size="medium" placement="below" interactive={false} content={<div className="stock-market-hours-card">
        <strong className="stock-market-hours-title"><Clock3 size={14} aria-hidden="true"/>{heading}</strong>
        <dl className="stock-market-hours-list">
            {US_SESSION_HOURS.map(([session, hours]) => <div key={session} data-session={session}>
                <dt>{session === 'overnight' && <Moon size={12} aria-hidden="true"/>}{t(`stockAnalysis.usMarketHours.${session}`)}</dt>
                <dd>{hours}</dd>
            </div>)}
        </dl>
    </div>}>
        <button type="button" className="stock-market-hours-help" aria-label={heading}>
            <CircleHelp size={14} aria-hidden="true"/>
        </button>
    </Tooltip>;
}

const MILLISECONDS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;

export function formatTimeUntilOpen(opening: number, now: number, language: string): string | null {
    const remaining = opening * 1000 - now;
    if (!Number.isFinite(remaining) || remaining <= 0) return null;
    const totalMinutes = Math.ceil(remaining / MILLISECONDS_PER_MINUTE);
    const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
    const minutes = totalMinutes % MINUTES_PER_HOUR;
    const format = (value: number, unit: 'hour' | 'minute') => new Intl.NumberFormat(language, {
        style: 'unit', unit, unitDisplay: 'short',
    }).format(value);
    return [hours ? format(hours, 'hour') : '', minutes ? format(minutes, 'minute') : ''].filter(Boolean).join(' ');
}

export default function MarketOpenCountdown({opening, includePremarket = false}: {opening?: number; includePremarket?: boolean}) {
    const {t, i18n} = useTranslation('main');
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        if (!opening) return;
        setNow(Date.now());
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [opening]);
    const language = i18n.resolvedLanguage ?? 'en';
    const countdown = opening ? marketOpeningCountdown(opening, now, includePremarket) : null;
    const time = countdown ? formatTimeUntilOpen(countdown.target, now, language) : null;
    if (!time || !countdown || !opening) return null;
    const label = COUNTDOWN_LABELS[countdown.stage];
    return <div className="stock-market-open-countdown" role="timer">
        <Clock3 size={12} aria-hidden="true"/>
        {t(`stockAnalysis.${label}`, {time})}
    </div>;
}
