import type {DailyPrice} from '../../services/stockAnalysis';
import {currentLevels, detectPatterns, type Level, type Pattern} from './chartPatterns';

export const STRENGTHS = ['weak', 'medium', 'strong'] as const;
export type Strength = typeof STRENGTHS[number];
export const LEVEL_STYLE = {
    weak: {min: 0, width: 1, alpha: 0.05, dash: [2, 4]},
    medium: {min: 45, width: 1.5, alpha: 0.11, dash: [6, 4]},
    strong: {min: 75, width: 2, alpha: 0.18, dash: []},
};
export const VOLUME_PERIOD = 20;
export const REACTION_WINDOW = 5;
const HALF_LIFE = 90;

function visitStats() {
    return {volume: 0, volumes: 0, change: 0, changes: 0};
}

function summarize(stats: ReturnType<typeof visitStats>) {
    return {
        ratio: stats.volumes ? stats.volume / stats.volumes : null,
        change: stats.changes ? stats.change / stats.changes : null,
    };
}

function relativeVolume(bars: DailyPrice[], index: number) {
    const volume = bars[index].volume;
    if (volume == null || index < VOLUME_PERIOD) return null;
    let total = 0;
    for (let i = index - VOLUME_PERIOD; i < index; i++) {
        const prior = bars[i].volume;
        if (prior == null) return null;
        total += prior;
    }
    return total > 0 ? volume * VOLUME_PERIOD / total : null;
}

export function rateLevel(level: Level, bars: DailyPrice[], end: number) {
    const {price, width} = level;
    const side = (value: number) => value > price + width ? 1 : value < price - width ? -1 : 0;
    let approach = level.high ? -1 : 1;
    let reactions = 0, crossings = 0, movement = 0;
    let last = level.index, flipped = false, previousTouch = false, measuredThrough = -1;
    const support = visitStats(), resistance = visitStats(), inside = visitStats();
    for (let i = level.index; i <= end; i++) {
        const bar = bars[i];
        const exit = side(bar.close);
        const touches = bar.low <= price + width && bar.high >= price - width;
        const firstTouch = touches && !previousTouch && i > measuredThrough;
        previousTouch = touches;
        if (exit && exit !== approach) {
            crossings++;
            approach = exit;
            continue;
        }
        if (!firstTouch) continue;

        // One observation per visit. Stop at a break, never reuse the same closing bar.
        const stats = approach > 0 ? support : resistance;
        const volume = relativeVolume(bars, i);
        let bounce = 0;
        measuredThrough = Math.min(end, i + REACTION_WINDOW);
        for (let j = i + 1; j <= measuredThrough; j++) {
            const distance = (bars[j].close - price) * approach;
            if (distance < -width) {
                measuredThrough = j;
                break;
            }
            bounce = Math.max(bounce, (bars[j].close - bar.close) * approach);
        }
        const close = bars[measuredThrough].close;
        const complete = measuredThrough === i + REACTION_WINDOW || side(close) === -approach;
        for (const sample of [stats, inside]) {
            if (volume !== null) {
                sample.volume += volume;
                sample.volumes++;
            }
            if (complete && bar.close !== 0) {
                sample.change += (close - bar.close) / Math.abs(bar.close);
                sample.changes++;
            }
        }
        if (bounce >= 2 * width) {
            reactions++;
            last = i;
            movement += bounce;
            if (approach !== (level.high ? -1 : 1)) flipped = true;
        }
    }
    const visits = {support: summarize(support), resistance: summarize(resistance), inside: summarize(inside)};
    const ratio = visits.inside.ratio;
    const average = reactions ? movement / reactions : 0;
    const freshness = reactions ? 2 ** (-(end - last) / HALF_LIFE) : 0;
    const points = Math.min(30, reactions * 7.5) + 20 * Math.min(1, average / (6 * width)) +
        (ratio === null ? 0 : 25 * Math.min(1, ratio / 2)) + 15 * freshness + (flipped ? 10 : 0);
    // Normalize unavailable volume and discount stale or repeatedly crossed levels.
    const score = Math.max(0, Math.round(points * (ratio === null ? 100 / 75 : 1) *
        (0.5 + 0.5 * freshness) - Math.min(25, Math.max(0, crossings - 1) * 5)));
    const strength: Strength = score >= LEVEL_STYLE.strong.min ? 'strong' : score >= LEVEL_STYLE.medium.min ? 'medium' : 'weak';
    return {...level, strength, score, reactions, visits, last, flipped, crossings};
}

export function analyzePatterns(bars: DailyPrice[], selected: Pattern[], minimum: Strength = 'weak') {
    const {levels, ...patterns} = detectPatterns(bars);
    const latest = bars.length - 1;
    const qualifies = (level: ReturnType<typeof rateLevel>) => level.score >= LEVEL_STYLE[minimum].min;
    const historical = selected.includes('zones') ? levels.map(level => rateLevel(level, bars, level.end)).filter(qualifies) : [];
    const current = selected.includes('currentZones') && latest >= 0 ? currentLevels(
        levels.map(level => rateLevel(level, bars, latest)).filter(qualifies), bars[latest].close,
    ) : [];
    const zones = historical.map(level => ({...level, role: level.high ? 'resistance' as const : 'support' as const,
        start: level.index, historical: true}));
    const active = current.map(level => ({...level, historical: false, end: latest,
        start: historical.some(old => old.touches === level.touches) ? level.touches[level.touches.length - 1] : level.index}));
    return {...patterns, zones: [...zones, ...active]};
}

export type RatedZone = ReturnType<typeof analyzePatterns>['zones'][number];
