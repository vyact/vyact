import {describe, expect, it} from 'vitest';
import {intervalPeriod} from './useChartPeriod';

describe('intervalPeriod', () => {
    it.each([12, 24, 36, 60, 0] as const)('restores the saved %i months only on daily charts', saved => {
        expect(intervalPeriod('week', saved)).toBe(60);
        expect(intervalPeriod('month', saved)).toBe(0);
        expect(intervalPeriod('year', saved)).toBe(0);
        expect(intervalPeriod('day', saved)).toBe(saved);
    });
});
