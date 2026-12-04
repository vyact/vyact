// US premarket begins at 04:00 ET, 5.5 hours before the regular opening.
// The regular opening comes from the exchange calendar, including holidays and DST.
export const US_PREMARKET_LEAD_SECONDS = (5 * 60 + 30) * 60;

const US_OVERNIGHT_DURATION_SECONDS = 7 * 60 * 60;
const US_OVERNIGHT_LAUNCH = Date.parse('2026-12-06T21:00:00-05:00') / 1000;

export function marketOpeningCountdown(opening: number, now: number, includePremarket: boolean) {
    const premarketOpening = opening - US_PREMARKET_LEAD_SECONDS;
    if (includePremarket && now < premarketOpening * 1000) {
        const overnightOpening = premarketOpening - US_OVERNIGHT_DURATION_SECONDS;
        if (overnightOpening >= US_OVERNIGHT_LAUNCH) {
            return now < overnightOpening * 1000
                ? {stage: 'overnightUpcoming' as const, target: overnightOpening, premarketOpening}
                : {stage: 'overnightActive' as const, target: premarketOpening, premarketOpening};
        }
        return {stage: 'premarketUpcoming' as const, target: premarketOpening, premarketOpening};
    }
    return {stage: includePremarket ? 'premarketActive' as const : 'regularUpcoming' as const, target: opening, premarketOpening};
}
