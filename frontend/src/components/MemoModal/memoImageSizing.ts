export function applyImageSizing(style: CSSStyleDeclaration, height: string | number | null) {
    style.width = height ? 'auto' : '100%';
    style.height = 'auto';
    style.maxWidth = '100%';
    style.maxHeight = height ? `${height}px` : 'none';
}

export function resizedImageWidth(initialWidth: number, aspectRatio: number, dx: number, dy: number) {
    const verticalWidthChange = dy * aspectRatio;
    const delta = Math.abs(dx) >= Math.abs(verticalWidthChange) ? dx : verticalWidthChange;
    return Math.max(80, Math.round(initialWidth + delta));
}

type Dimension = string | number | null;
type ImageSize = {width?: Dimension; height?: Dimension};

// Older memos can contain both a dragged width and the original height limit.
export function imageSize({width, height}: ImageSize) {
    return {width: width || null, height: width ? null : height || null};
}

export function toggleImageSize(
    attrs: ImageSize & {initialWidth?: Dimension; initialHeight?: Dimension; isExpanded?: boolean},
    expandedWidth: number,
) {
    if (attrs.isExpanded) {
        return {...imageSize({width: attrs.initialWidth, height: attrs.initialHeight}), isExpanded: false};
    }
    const {width, height} = imageSize(attrs);
    return {width: expandedWidth, height: null, initialWidth: width, initialHeight: height, isExpanded: true};
}
