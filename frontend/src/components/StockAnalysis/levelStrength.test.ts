import {describe, expect, it} from 'vitest';
import {analyzePatterns, rateLevel} from './levelStrength';

const level = {index: 0, price: 100, width: 2, end: 5, high: false, touches: [0, 4]};
const rows = (values: number[], volume: number | null = null) => values.map((close, index) => ({
    day: String(index), high: close + 1, low: close - 1, open: close, close, volume,
}));

describe('level strength', () => {
    it('decays a stale level and rewards a fresh rejection without changing historical results', () => {
        const history = rows([100, 100, 100, 112, 100, 112, ...Array(180).fill(112), 100, 112]);
        const original = rateLevel(level, history, 5);
        expect(original.reactions).toBe(2);
        expect(original).toEqual(rateLevel(level, history.slice(0, 6), 5));
        const stale = rateLevel(level, history, 185);
        expect(stale.score).toBeLessThan(original.score);
        expect(rateLevel(level, history, 187).score).toBeGreaterThan(stale.score);
    });
    it('requires a rejection after a crossing and penalizes repeated crossings', () => {
        const history = rows([100, 112, 88, 100, 88, 112, 88, 112]);
        expect(rateLevel(level, history, 2).flipped).toBe(false);
        const retest = rateLevel(level, history, 4);
        expect(retest.flipped).toBe(true);
        expect(rateLevel(level, history, 7).score).toBeLessThan(retest.score);
    });
    it('uses only prior volume for the baseline and handles absent volume', () => {
        const history = rows([...Array(20).fill(110), 100, 112], 100);
        history[20].volume = 200;
        expect(rateLevel({...level, index: 20}, history, 21).ratio).toBe(2);
        history[20].volume = null;
        expect(rateLevel({...level, index: 20}, history, 21).ratio).toBeNull();
    });
    it('filters both historical and current zones', () => {
        const history = rows([15,17,18,20,18,15,12,10,12,15,18,20,18,15,12,10,12,15,18]);
        const all = analyzePatterns(history, ['zones', 'currentZones']).zones;
        expect(all.some(z => z.historical)).toBe(true);
        expect(all.some(z => !z.historical)).toBe(true);
        expect(analyzePatterns(history, ['zones', 'currentZones'], 'strong').zones.every(z => z.score >= 75)).toBe(true);
    });
});
