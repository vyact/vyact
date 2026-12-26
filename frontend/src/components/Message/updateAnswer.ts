// Keep the browser's live selection attached to the original Markdown nodes.
function syncChildren(parent: Element, next: Element) {
    let current = parent.firstChild;
    for (const incoming of Array.from(next.childNodes)) {
        if (!current) {
            parent.appendChild(incoming);
            continue;
        }
        const sibling = current.nextSibling;
        if (!current.isEqualNode(incoming)) {
            if (current instanceof Text && incoming instanceof Text && incoming.data.startsWith(current.data)) {
                current.appendData(incoming.data.slice(current.length));
            } else if (current instanceof Element && incoming instanceof Element &&
                current.cloneNode(false).isEqualNode(incoming.cloneNode(false))) {
                syncChildren(current, incoming);
            } else {
                current.replaceWith(incoming);
            }
        }
        current = sibling;
    }
    while (current) {
        const sibling = current.nextSibling;
        current.remove();
        current = sibling;
    }
}

export function updateAnswer(root: HTMLElement, html: string) {
    const selection = root.ownerDocument.getSelection();
    if (!selection?.rangeCount || !selection.getRangeAt(0).intersectsNode(root)) {
        root.innerHTML = html;
        return;
    }
    const next = document.createElement('div');
    next.innerHTML = html;
    syncChildren(root, next);
}
