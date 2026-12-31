import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import DirectTradeEditor from './DirectTradeEditor';

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key, i18n: {language: 'en'}})}));
vi.mock('../../services/vyvow', () => ({VYVOW_TOKEN_CHANGED: 'token-change'}));
vi.mock('../../services/vyvowStock', () => ({stockRequest: vi.fn()}));

it.each([1, 2])('keeps add sale enabled after selling %i of two shares', quantity => {
    const html = renderToStaticMarkup(<DirectTradeEditor stockKey="US:ABC"
        money={new Intl.NumberFormat('en', {style: 'currency', currency: 'USD'})}
        rates={{buy: 1, sell: 1, tax: 2}} onSave={vi.fn()} onCancel={vi.fn()}
        entry={{id: '1', key: 'US:ABC', source: 'direct', side: 'BUY', date: '2026-01-01', price: 100, quantity: 2,
            sales: [{date: '2026-01-02', price: 120, quantity}]}}/>);
    expect(html.match(/stockAnalysis.journal.useClose/g)).toHaveLength(2);
    expect(html.match(/stockAnalysis.journal.sellAll/g)).toHaveLength(1);
    expect(html.match(/>\+100</g)).toHaveLength(2);
    expect(html.match(/<button[^>]*class="journal-sale-add"[^>]*>/)?.[0]).toMatch(/^<button(?![^>]*disabled)/);
    expect(html.includes('stockAnalysis.journal.breakEven')).toBe(quantity === 1);
    expect(html).toContain(quantity === 1 ? '$15.40' : '$30.80');
});
