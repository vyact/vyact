const MIN_TICKER_SIZE = 8;

export function fitTickerSize(width: number, preferred: number, emWidth: number) {
    const size = Math.min(preferred, Math.floor((width - 4) / emWidth));
    return size >= MIN_TICKER_SIZE ? size : 0;
}

export function fitSectorTickers(surface: HTMLElement) {
    const labels = surface.querySelectorAll<HTMLElement>('[data-ticker-width]');
    const context = labels.length && document.createElement('canvas').getContext('2d');
    if (!context) return;
    const style = getComputedStyle(labels[0]);
    context.font = `${style.fontWeight} 100px ${style.fontFamily}`;
    for (const label of labels) {
        const emWidth = context.measureText(label.textContent ?? '').width / 100;
        const size = fitTickerSize(Number(label.dataset.tickerWidth), Number(label.dataset.preferredSize), emWidth);
        label.hidden = !size;
        label.style.fontSize = `${size}px`;
    }
}
