import {expect, it} from 'vitest';
import {applyImageSizing, imageSize, resizedImageWidth, toggleImageSize} from './memoImageSizing';

it('releases the initial height limit on the first drag, including for saved images', () => {
    const style = {height: '235px', maxHeight: '520px'} as CSSStyleDeclaration;
    applyImageSizing(style, '235');
    expect(style).toMatchObject({width: 'auto', height: 'auto', maxHeight: '235px'});
    applyImageSizing(style, null);
    expect(style).toMatchObject({width: '100%', height: 'auto', maxHeight: 'none'});
});

it('uses either axis without counting diagonal movement twice', () => {
    expect(resizedImageWidth(300, 0.75, 0, 400)).toBe(600);
    expect(resizedImageWidth(300, 0.75, 300, 400)).toBe(600);
    expect(resizedImageWidth(600, 2, -200, 0)).toBe(400);
    expect(resizedImageWidth(600, 2, 0, -100)).toBe(400);
    expect(resizedImageWidth(200, 2, -300, 0)).toBe(80);
});

it('restores the size immediately before each double click, even after a drag', () => {
    const original = {height: 235, initialHeight: 235};
    const expanded = toggleImageSize(original, 720);
    expect(toggleImageSize(expanded, 720)).toEqual({width: null, height: 235, isExpanded: false});
    const dragged = {...original, width: 600, height: null, initialWidth: 338};
    expect(toggleImageSize(toggleImageSize(dragged, 720), 720))
        .toEqual({width: 600, height: null, isExpanded: false});
});

it('fills the frame when an older memo saved both dimensions', () => {
    expect(imageSize({width: '600', height: '235'})).toEqual({width: '600', height: null});
    expect(toggleImageSize({isExpanded: true, initialWidth: '600', initialHeight: '235'}, 720))
        .toEqual({width: '600', height: null, isExpanded: false});
});
