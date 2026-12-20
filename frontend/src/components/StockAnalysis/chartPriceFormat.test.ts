import {expect, it} from 'vitest';
import {crosshairPriceFormatter} from './chartPriceFormat';

it('compares the displayed price with the latest close', () => {
    const format = crosshairPriceFormatter('ko-KR', 0);
    expect(format(798.2, 747)).toEqual({price: '798', change: '+6.83%'});
    expect(format(747.1, 747)).toEqual({price: '747', change: '0.00%'});
    expect(format(1000, 1250)).toEqual({price: '1,000', change: '-20.00%'});
    expect(format(798, 0)).toEqual({price: '798'});
    expect(crosshairPriceFormatter('en-US', 2)(99.75, 100)).toEqual({price: '99.75', change: '-0.25%'});
});
