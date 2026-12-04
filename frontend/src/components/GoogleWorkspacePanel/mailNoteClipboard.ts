const BLOCK_TAGS = new Set(['ADDRESS', 'ARTICLE', 'BLOCKQUOTE', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'P', 'SECTION', 'TR']);
const IGNORED_TAGS = new Set(['SCRIPT', 'STYLE', 'TEMPLATE']);

export function readMailNoteClipboardList(html: string): string {
    if (!/<li[\s>]/i.test(html)) return '';
    const template = document.createElement('template');
    template.innerHTML = html;
    if (!template.content.querySelector('li')) return '';

    function readChildren(node: Node, depth: number): string {
        return Array.from(node.childNodes, child => readNode(child, depth)).join('');
    }

    function readNode(node: Node, depth: number): string {
        if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(/[\t\r\n \u00a0]+/g, ' ');
        if (!(node instanceof Element) || IGNORED_TAGS.has(node.tagName) || node.hasAttribute('hidden')) return '';
        if (node.tagName === 'BR') return '\n';
        if (node.tagName === 'UL' || node.tagName === 'OL') {
            const ordered = node instanceof HTMLOListElement;
            const items = Array.from(node.children).filter((child): child is HTMLLIElement => child instanceof HTMLLIElement);
            const step = ordered && node.reversed ? -1 : 1;
            let number = ordered && node.hasAttribute('start') ? node.start : step === -1 ? items.length : 1;
            return '\n' + items.map(item => {
                if (item.hasAttribute('value')) number = item.value;
                const marker = ordered ? `${number}. ` : '• ';
                number += step;
                return `${'  '.repeat(depth)}${marker}${readChildren(item, depth + 1).trim()}`;
            }).join('\n') + '\n';
        }
        const content = readChildren(node, depth);
        return BLOCK_TAGS.has(node.tagName) ? `\n${content}\n` : content;
    }

    return readChildren(template.content, 0).split('\n')
        .map(line => line.trimEnd())
        .filter(line => line.trim())
        .map(line => /^\s+(?:•|\d+\.) /.test(line) ? line : line.trimStart())
        .join('\n');
}
