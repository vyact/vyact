export const IMAGE_ACCEPT = 'image/*,.heic,.heif';

export function clipboardImages(data: DataTransfer): File[] {
    return Array.from(data.items, item => item.getAsFile())
        .filter((file): file is File => file !== null && isAttachmentImage(file));
}

export function isHeifImage(file: File): boolean {
    return /^image\/hei[cf](-sequence)?$/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
}

export function isAttachmentImage(file: File): boolean {
    return file.type.startsWith('image/') || isHeifImage(file);
}

export async function prepareImage(file: File): Promise<File> {
    if (!isHeifImage(file)) return file;
    const {heicTo} = await import('heic-to/csp');
    const jpeg = await heicTo({blob: file, type: 'image/jpeg', quality: 0.92});
    return new File([jpeg], file.name.replace(/\.[^.]+$/, '') + '.jpg', {
        type: jpeg.type, lastModified: file.lastModified,
    });
}

export async function prepareEditorImage(file: File): Promise<File> {
    // Let the editor paint its progress indicator before HEIF decoding starts.
    if (isHeifImage(file)) await new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
    return prepareImage(file);
}
