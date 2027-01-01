import {describe, expect, it} from 'vitest';
import {pastedTextFile} from './pastedTextFile';

describe('pastedTextFile', () => {
    it.each([
        ['## 수익률\n- 수익률: -90%', 'md'],
        ['\n## 여행 기간\n- 여행 일수: 3', 'md'],
        ['## 가계부\n\n{}', 'md'],
        ['def calculate():\n    return 1', 'python'],
        ['const value = 1', 'tsx'],
        ['일반 텍스트', 'text'],
    ])('keeps the original content and detects %s', (content, lang) => {
        expect(pastedTextFile({label: '첨부', content})).toEqual({name: '첨부', code: content, lang});
    });
});
