import type {Editor} from '@tiptap/core';

// Only the node view uses the decoded image. The document keeps the server URL.
const pending = new WeakMap<Editor, {src: string; image: HTMLImageElement}>();

export async function insertWithImagePreview(editor: Editor, src: string, file: File, insert: () => void) {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.src = url;
    try {
        await image.decode();
        if (editor.isDestroyed) return;
        pending.set(editor, {src, image});
        insert();
    } finally {
        if (pending.get(editor)?.image === image || !image.parentNode) URL.revokeObjectURL(url);
        pending.delete(editor);
    }
}

export function takeImagePreview(editor: Editor, src: string) {
    const preview = pending.get(editor);
    if (!preview || preview.src !== src) return;
    pending.delete(editor);
    return preview.image;
}
