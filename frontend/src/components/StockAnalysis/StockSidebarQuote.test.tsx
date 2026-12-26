import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import StockSidebarQuote from './StockSidebarQuote';

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key, i18n: {resolvedLanguage: 'ko'}})}));

it.each(['KOSPI', 'KOSDAQ'] as const)('shows the %s badge, price and signed percentage in both lists', exchange => {
    for (const nameFirst of [true, false]) {
        const html = renderToStaticMarkup(<StockSidebarQuote market="KR" nameFirst={nameFirst}
            stock={{symbol: '123456', name: '테스트', exchange}} quote={{price: 15000, change: -2.5}}/>);
        expect(html).toContain(`data-exchange="${exchange.toLowerCase()}"`);
        expect(html).toContain('15,000');
        expect(html).toContain('data-direction="down">-2.50%');
    }
});

it('keeps the regular close and its change together during premarket', () => {
    const html = renderToStaticMarkup(<StockSidebarQuote market="US" stock={{symbol: 'ABC', name: 'ABC'}}
        quote={{price: 85, change: -15, regularPrice: 100, regularChange: 1.2}}/>);
    expect(html).toContain('100.00');
    expect(html).toContain('data-direction="up">+1.20%');
});
