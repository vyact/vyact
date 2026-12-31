import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import {DirectResults} from './JournalFees';
import TradeJournal, {type Journal} from './TradeJournal';

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key, i18n: {language: 'en'}})}));
vi.mock('./DirectTradeEditor', () => ({default: () => null}));

it('labels trade columns and shows whole won charges in the summary and rows', () => {
    const key = 'KR:005930';
    const leg = {date: '2026-12-31', price: 176100, quantity: 110};
    const journal: Journal = {
        entries: new Map([[key, [{...leg, key, id: '1', source: 'direct', side: 'BUY',
            sales: [100, 10].map(quantity => ({...leg, quantity}))}]]]),
        fees: {rates: {buy: 0.015, sell: 0.015, tax: 0.2}, failed: false, saving: false, update: vi.fn(), retry: vi.fn()},
        saving: false, save: vi.fn(), retrySave: vi.fn(), failed: false, loading: false, loaded: true,
    };
    const html = renderToStaticMarkup(<TradeJournal journal={journal} stockKey={key} currency="KRW"/>);
    expect(html.match(/scope="col"/g)).toHaveLength(7);
    expect(html).not.toContain('journal.direct');
    expect(html).not.toMatch(/journal-(buy|sale)-add/);
    expect(html).toContain('journal-edit');
    expect(html).toContain('journal-delete');
    for (const amount of ['2,905', '2,641', '264', '35,220', '3,522', '44,552']) {
        expect(html).toContain(amount + '<');
        expect(html).not.toContain('₩');
    }
});

it.each([[176100, '+0.25%'], [200000, '-1.10%']])('shows break-even change relative to purchase price after selling at %i', (price, expected) => {
    const buy = {date: '2026-12-31', price: 176100, quantity: 110};
    const html = renderToStaticMarkup(<DirectResults buy={buy} sales={[{...buy, quantity: 10, price}]}
        rates={{buy: 0.015, sell: 0.015, tax: 0.2}}
        money={new Intl.NumberFormat('en', {style: 'currency', currency: 'KRW'})}/>);
    expect(html).toContain('(' + expected + ')');
});
