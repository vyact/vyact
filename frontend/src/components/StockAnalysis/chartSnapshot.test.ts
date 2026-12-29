import {expect, it} from 'vitest';
import {layoutSnapshotQuote} from './chartSnapshot';

it('keeps quote values and colored changes together on narrow snapshots', () => {
    const part = (text: string, color = 'white') => ({text, font: '12px sans-serif', color, size: 12, width: 50});
    const fields = [[part('날짜'), part('2026-12-29')], [part('종가'), part('1,157,000'), part('(+2.03%)', 'red')],
        [part('MA30', 'pink'), part('1,185,467')]];
    const narrow = layoutSnapshotQuote(fields, 200);
    expect(narrow.labels.map(label => label.y)).toEqual([11, 11, 33, 33, 33, 55, 55]);
    expect(narrow.labels[4].color).toBe('red');
    expect(narrow.height).toBe(66);
    expect(layoutSnapshotQuote(fields, 800).height).toBe(22);
    expect(layoutSnapshotQuote([], 800).height).toBe(0);
});
