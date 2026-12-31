import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import DirectTradeEditor from './DirectTradeEditor';

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key, i18n: {language: 'en'}})}));
vi.mock('../../services/vyvow', () => ({VYVOW_TOKEN_CHANGED: 'token-change'}));
vi.mock('../../services/vyvowStock', () => ({stockRequest: vi.fn()}));

it.each([1, 2])('keeps add sale enabled after selling %i of two shares', quantity => {
    const html = renderToStaticMarkup(<DirectTradeEditor stockKey="US:ABC"
        money={new Intl.NumberFormat('en', {style: 'currency', currency: 'USD'})}
        closingPrice={{day: "2025-12-30", close: 176100}}
        rates={{buy: 1, sell: 1, tax: 2}} onSave={vi.fn()} onCancel={vi.fn()}
        entry={{id: '1', key: 'US:ABC', source: 'direct', side: 'BUY', date: '2026-01-01', price: 100, quantity: 2,
            sales: [{date: '2026-01-02', price: 120, quantity}]}}/>);
    const buttons = html.match(/<button[^>]*>stockAnalysis.journal.useClose/g);
    expect(buttons).toHaveLength(2);
    expect(buttons?.join('')).not.toContain('disabled');
    expect(html.match(/2025-12-30 · 176,100/g)).toHaveLength(2);
    expect(html.match(/stockAnalysis.journal.sellAll/g)).toHaveLength(1);
    for (const step of [10, 100, 1000, 10000]) {
        expect(html.split('>+stockAnalysis.journal.step' + step + '<')).toHaveLength(3);
    }
    expect(html).not.toContain('data-instant-tooltip="common:delete"');
    expect(html.match(/<button[^>]*class="journal-sale-add"[^>]*>/)?.[0]).toMatch(/^<button(?![^>]*disabled)/);
    expect(html.includes('stockAnalysis.journal.breakEven')).toBe(quantity === 1);
    expect(html).toContain(quantity === 1 ? '15.40' : '30.80');
});

it('groups the displayed price and quantity while keeping native input values numeric', () => {
    const html = renderToStaticMarkup(<DirectTradeEditor stockKey="KR:005930" money={new Intl.NumberFormat('ko')}
        onSave={vi.fn()} onCancel={vi.fn()} entry={{id: '1', key: 'KR:005930', source: 'direct', side: 'BUY',
            date: '2026-01-01', price: 176100.25, quantity: 10000}}/>);
    expect(html).toContain('value="176100.25"');
    expect(html).toContain('>176,100.25</span>');
    expect(html).toContain('>10,000</span>');
});

it('shows an additional editable purchase without treating it as a sale', () => {
    const html = renderToStaticMarkup(<DirectTradeEditor stockKey="KR:005930"
        money={new Intl.NumberFormat('ko', {style: 'currency', currency: 'KRW'})}
        onSave={vi.fn()} onCancel={vi.fn()} entry={{id: '1', key: 'KR:005930', source: 'direct', side: 'BUY',
            date: '2026-01-01', price: 175000, quantity: 10, purchases: [{date: '2026-01-02', price: 176000, quantity: 5}]}}/>);
    expect(html.match(/data-sale="false"/g)).toHaveLength(2);
    expect(html).toContain('journal.addBuy');
    expect(html).toContain('journal.addSale');
    expect(html).not.toContain('journal.sellAll');
    expect(html).not.toMatch(/₩|KRW/);
});
