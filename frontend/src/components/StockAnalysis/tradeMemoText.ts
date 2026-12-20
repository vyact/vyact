// Vyvow stores rich text, while Vyact also accepts plain-text memos.
const richMemo = /<(?:p|div|br|[ou]l|li|h[1-6]|span|strong|em|b|i|a|blockquote|pre|table)\b[^>]*>/i;

export function tradeMemoHtml(memo = '') {
    if (richMemo.test(memo)) return memo;
    const paragraph = document.createElement('p');
    paragraph.textContent = memo;
    return paragraph.outerHTML.replace(/\r?\n/g, '<br>');
}

export function tradeMemoText(memo = '') {
    if (!richMemo.test(memo)) return memo;

    const template = document.createElement('template');
    template.innerHTML = memo;
    const content = template.content;
    content.querySelectorAll('script, style, iframe, noscript').forEach(node => node.remove());
    content.querySelectorAll('br').forEach(node => node.replaceWith('\n'));
    content.querySelectorAll('li').forEach(item => {
        const list = item.parentElement;
        const marker = list?.tagName === 'OL' ? (Array.from(list.children).indexOf(item) + 1) + '. ' : '• ';
        item.prepend(marker);
    });
    content.querySelectorAll('p, div, li, h1, h2, h3, h4, h5, h6, blockquote, pre, tr').forEach(block => block.after('\n'));
    return (content.textContent ?? '').replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
