import {describe, expect, it} from 'vitest';
import {findBottoms} from './bottomPatterns';
import {detectPatterns} from './chartPatterns';

const double = [130, 120, 110, 100, 103, 105, 108, 110, 115, 110, 108, 106, 104, 102];
const shoulders = [130, 120, 110, 100, 105, 110, 115, 105, 95, 85, 95, 105, 116, 110, 105, 101];

function scan(values: number[]) {
    const bars = values.map(close => ({close, high: close + 1, low: close - 1}));
    return findBottoms(bars, detectPatterns(bars).lows, ['inverseHeadShoulders', 'doubleBottom', 'continuationW']);
}

describe('bottom patterns', () => {
    it('requires a confirmed low and a recovery, then a close above the middle high', () => {
        expect(scan([...double, 110, 118])).toEqual([]);
        expect(scan([...double, 104, 106, 109])).toEqual([]);
        expect(scan([...double, 107, 112, 116])).toMatchObject([{kind: 'doubleBottom', breakout: false}]);
        const {path} = scan([...double, 107, 112, 117, 120])[0];
        expect(path[path.length - 1]).toEqual({index: 16, price: 117});
    });
    it('allows a slightly lower second low but rejects a breakdown or missing decline', () => {
        expect(scan([...double.slice(0, -1), 98, 105, 110, 120])).toHaveLength(1);
        expect(scan([...double, 105, 110, 115, 90, 120])).toEqual([]);
        expect(scan([110, ...double.slice(1), 105, 110, 120])).toEqual([]);
    });
    it('rejects short, shallow or weak reversals', () => {
        expect(scan([130, 120, 110, 100, 105, 110, 115, 110, 106, 102, 107, 112, 117])).toEqual([]);
        expect(scan([115, 112, 108, ...double.slice(3), 107, 112, 117])).toEqual([]);
        expect(scan([130, 120, 110, 100, 102, 103, 104, 105, 105, 105, 104, 103, 102, 100, 103, 106, 110])).toEqual([]);
    });
    it('shows a short W only as an independently selected continuation after a rise', () => {
        const values = [85, 90, 95, 100, 105, 110, 113, 109, 105, 100, 103, 106, 109, 106, 104, 101, 104, 107, 112];
        expect(scan(values)).toMatchObject([{kind: 'continuationW', breakout: true}]);
        expect(scan(values.map((v, i) => i < 6 ? 107 : v))).toEqual([]);
        const bars = values.map(close => ({close, high: close + 1, low: close - 1}));
        expect(findBottoms(bars, detectPatterns(bars).lows, ['doubleBottom'])).toEqual([]);
    });
    it('projects both highs through the right shoulder and requires a deeper head', () => {
        expect(scan([...shoulders, 105, 112, 118])).toMatchObject([{kind: 'inverseHeadShoulders', breakout: false}]);
        expect(scan([...shoulders, 105, 112, 119])).toMatchObject([{breakout: true,
            neckline: [{index: 6, price: 116}, {index: 18, price: 118}]}]);
        expect(scan([...shoulders.map(v => Math.max(v, 100)), 105, 112, 119])
            .some(p => p.kind === 'inverseHeadShoulders')).toBe(false);
    });
});
