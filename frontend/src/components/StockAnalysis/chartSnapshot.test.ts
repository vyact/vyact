import {expect, it} from 'vitest';
import {layoutSnapshotQuote} from './chartSnapshot';

const part = (text: string, color = 'white') => ({text, font: '12px sans-serif', color, size: 12, width: 50});

it('fits quotes through trading value on one line even on narrow snapshots', () => {
    const fields = [
        {average: false, parts: [part('날짜'), part('2026-12-29')]},
        {average: false, parts: [part('종가'), part('181,100'), part('(+2.03%)', 'red')]},
        {average: false, parts: [part('거래대금'), part('2.51조')]},
    ];
    const narrow = layoutSnapshotQuote(fields, 200);
    expect(narrow.height).toBe(22);
    expect(narrow.labels[4].color).toBe('red');
    expect((narrow.labels[6].x + 50) * narrow.scale).toBeCloseTo(200);
    expect(layoutSnapshotQuote(fields, 800).scale).toBe(1);
    expect(layoutSnapshotQuote([], 800).height).toBe(0);
});

it('pairs each moving average swatch with its label and price', () => {
    const {labels} = layoutSnapshotQuote([
        {average: true, parts: [part('MA30', 'pink'), part('183,600')]},
        {average: true, parts: [part('MA150', 'green'), part('250,192')]},
    ], 800);
    expect(labels.filter(label => label.swatch).map(label => label.text)).toEqual(['MA30', 'MA150']);
    expect(labels.map(label => label.text)).toEqual(['MA30', '183,600', 'MA150', '250,192']);
});
