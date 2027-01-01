import type {Editor} from '@tiptap/core';
import {afterEach, expect, it, vi} from 'vitest';
import {insertWithImagePreview, takeImagePreview} from './memoImagePreview';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

it('hands the decoded photo only to the matching editor and attachment', async () => {
    const editor = {} as Editor;
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const decode = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('Image', class {decode = decode; parentNode = {};});
    await insertWithImagePreview(editor, '/photo', new File([], 'photo.jpg'), () => {
        expect(decode).toHaveBeenCalledOnce();
        expect(takeImagePreview({} as Editor, '/photo')).toBeUndefined();
        expect(takeImagePreview(editor, '/other')).toBeUndefined();
        const image = takeImagePreview(editor, '/photo');
        expect(image?.src).toMatch(/^blob:/);
        expect(takeImagePreview(editor, '/photo')).toBeUndefined();
        URL.revokeObjectURL(image!.src);
    });
    expect(revoke).toHaveBeenCalledOnce();
});

it('releases the preview when the editor closes during decode', async () => {
    const editor = {isDestroyed: false};
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    vi.stubGlobal('Image', class {async decode() {editor.isDestroyed = true;}});
    const insert = vi.fn();
    await insertWithImagePreview(editor as Editor, '/photo', new File([], 'photo.jpg'), insert);
    expect(insert).not.toHaveBeenCalled();
    expect(revoke).toHaveBeenCalledOnce();
});
