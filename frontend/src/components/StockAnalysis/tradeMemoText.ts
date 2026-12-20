// Vyvow stores rich text, while Vyact also accepts plain-text memos.
const richMemo = /<(?:p|div|br|[ou]l|li|h[1-6]|span|strong|em|b|i|a|blockquote|pre|table)\b[^>]*>/i;

export function tradeMemoHtml(memo = '') {
    if (richMemo.test(memo)) return memo;
    const paragraph = document.createElement('p');
    paragraph.textContent = memo;
    return paragraph.outerHTML.replace(/\r?\n/g, '<br>');
}

export function hasTradeMemo(memo?: string) {
    if (!memo) return false;
    if (!richMemo.test(memo)) return !!memo.trim();

    const template = document.createElement('template');
    template.innerHTML = memo;
    const content = template.content;
    content.querySelectorAll('script, style, iframe, noscript').forEach(node => node.remove());
    return !!content.textContent?.trim();
}
