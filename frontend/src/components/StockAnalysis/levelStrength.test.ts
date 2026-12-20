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
        expect(original.reactions).toBe(1);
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
        expect(rateLevel({...level, index: 20}, history, 21).visits.support.ratio).toBe(2);
        history[20].volume = null;
        expect(rateLevel({...level, index: 20}, history, 21).visits.support.ratio).toBeNull();
    });
    it('keeps signed changes separate after a break and ignores unfinished windows', () => {
        const history = rows([100, 112, 92, 100, 92, 94, 96, 95, 94]);
        expect(rateLevel(level, history, 1).visits.support.change).toBeNull();
        const {visits} = rateLevel(level, history, 8);
        expect(visits.support.change).toBe(-0.08);
        expect(visits.resistance.change).toBe(-0.06);
        expect(visits.inside.change).toBeCloseTo(-0.07);
    });
    it('counts consecutive touches once and includes a failed support test at the break close', () => {
        const history = rows([210000, 215500, 218000, 211500, 223500, 214500, 215500, 213000,
            222000, 242000, 232000, 225000, 229000, 219500, 218000, 201500, 188700]);
        [204500, 210500, 206500, 208000, 217000, 212000, 203500, 211500, 220000,
            228000, 226000, 216500, 217000, 217000, 208000, 199800, 179200].forEach((low, i) => {
            history[i].low = low;
        });
        const result = rateLevel({...level, price: 204000, width: 6835, end: 16}, history, 16);
        expect(result.visits.support.change).toBeCloseTo((4500 / 210000 + 9500 / 215500 - 29300 / 218000) / 3, 9);
        expect(result.reactions).toBe(1);
    });
    it('filters both historical and current zones', () => {
        const history = rows([15,17,18,20,18,15,12,10,12,15,18,20,18,15,12,10,12,15,18]);
        const all = analyzePatterns(history, ['zones', 'currentZones']).zones;
        expect(all.some(z => z.historical)).toBe(true);
        expect(all.some(z => !z.historical)).toBe(true);
        expect(all.every(z => z.score >= 45)).toBe(true);
        const stale = [...history, ...rows(Array(300).fill(15))];
        expect(analyzePatterns(stale, ['currentZones']).zones).toHaveLength(0);
    });
});
