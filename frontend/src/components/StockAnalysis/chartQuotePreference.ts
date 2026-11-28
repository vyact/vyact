import type {QuoteDisplayMode} from './ChartQuoteDetails';

const QUOTE_MODE_STORAGE_KEY = 'vyact:stock-analysis:quote-mode';

export function readChartQuoteMode(): QuoteDisplayMode {
    try {return localStorage.getItem(QUOTE_MODE_STORAGE_KEY) === 'header' ? 'header' : 'tooltip';}
    catch {return 'tooltip';}
}

export function saveChartQuoteMode(mode: QuoteDisplayMode) {
    try {localStorage.setItem(QUOTE_MODE_STORAGE_KEY, mode);}
    catch { /* Retain session selection. */ }
}
