import {expect, it} from 'vitest';
import {marketOpeningCountdown} from './marketOpeningCountdown';

it('counts down to premarket before 04:00 ET and regular open afterward', () => {
    const opening = Date.parse('2026-11-12T14:30:00Z') / 1000;
    const before = marketOpeningCountdown(opening, Date.parse('2026-11-12T08:40:00Z'), true);
    expect(before.stage).toBe('premarketUpcoming');
    expect(before.target).toBe(Date.parse('2026-11-12T09:00:00Z') / 1000);
    const active = marketOpeningCountdown(opening, Date.parse('2026-11-12T09:00:00Z'), true);
    expect(active.stage).toBe('premarketActive');
    expect(active.target).toBe(opening);
});
it('uses the supplied trading-day opening during DST and across weekends', () => {
    const opening = Date.parse('2026-07-06T13:30:00Z') / 1000;
    const countdown = marketOpeningCountdown(opening, Date.parse('2026-07-04T12:00:00Z'), true);
    expect(countdown.target).toBe(Date.parse('2026-07-06T08:00:00Z') / 1000);
    expect(countdown.stage).toBe('premarketUpcoming');
});
it('retains the regular opening for other markets', () => {
    const opening = Date.parse('2026-11-13T00:00:00Z') / 1000;
    expect(marketOpeningCountdown(opening, Date.parse('2026-11-12T10:00:00Z'), false))
        .toMatchObject({stage: 'regularUpcoming', target: opening});
});

it('switches from the overnight countdown to overnight trading at the launch', () => {
    const opening = Date.parse('2026-12-07T14:30:00Z') / 1000;
    const overnight = Date.parse('2026-12-07T02:00:00Z');
    const premarket = Date.parse('2026-12-07T09:00:00Z');
    expect(marketOpeningCountdown(opening, overnight - 1000, true))
        .toMatchObject({stage: 'overnightUpcoming', target: overnight / 1000});
    expect(marketOpeningCountdown(opening, overnight, true))
        .toMatchObject({stage: 'overnightActive', target: premarket / 1000});
    expect(marketOpeningCountdown(opening, premarket, true))
        .toMatchObject({stage: 'premarketActive', target: opening});
});

it('uses the previous evening of the supplied trading date after a holiday in daylight time', () => {
    const opening = Date.parse('2027-07-06T13:30:00Z') / 1000;
    expect(marketOpeningCountdown(opening, Date.parse('2027-07-05T02:00:00Z'), true))
        .toMatchObject({stage: 'overnightUpcoming', target: Date.parse('2027-07-06T01:00:00Z') / 1000});
});
