import {renderToStaticMarkup as render} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import {TopStocks, TrendTable} from './MarketFlowDialog';
import KoreaMarketSummary from './KoreaMarketSummary';
import BacktestDeciles from './BacktestDeciles';

vi.mock('../../i18n', () => ({default: {language: 'ko'}}));
vi.mock('react-i18next', () => ({useTranslation: () => ({
    t: (key: string) => key.split('.').pop(), i18n: {resolvedLanguage: 'ko'},
})}));

it('separates each investor name from its amount even when flows are zero', () => {
    const html = render(<KoreaMarketSummary summary={{reports: [], k200: null, k200Future: null,
        flows: {foreign: -12, individual: 0, institution: 12}}}/>);
    expect(html.match(/aria-haspopup="dialog"/g)).toHaveLength(6);
});

it('uses the prior close without counting the baseline in totals', () => {
    const row = {createdAt: '2026-12-24', forInvTtP: -3586, indInvTtP: 0, insInvTtP: 1, penInvTtP: 2,
        itcInvTtP: 3, pefInvTtP: 4, finInvTtP: 5, kospiCp: 110, kosdaqCp: 99, kospiPbr: 1.15, kosdaqPbr: 1.4};
    const html = render(<TrendTable period="daily" rows={[row, {...row, createdAt: '2026-12-23', kospiCp: 100, kosdaqCp: 100}]}/>);
    expect(html).toContain('2026/12/24 (목)');
    expect(html).not.toContain('2026/12/23');
    expect(html).toContain('110 (10%)');
    expect(html).toContain('99 (-1%)');
    expect(html.match(/-3,586hundredMillion/g)).toHaveLength(2);
});

it('keeps signed buy and sell totals in won', () => {
    const stock = {stocksId: 1, name: 'A', netPrice: 100000000, frate: -0.93};
    const html = render(<TopStocks data={{buyTrends: [stock, {...stock, stocksId: 2}], sellTrends: [{...stock, netPrice: -300000000}]}}/>);
    expect(html).toContain('2hundredMillion');
    expect(html).toContain('-3hundredMillion');
    expect(html).toContain('-0.93%');
});

it('highlights daily deciles beating KOSPI without backtest positions', () => {
    const html = render(<BacktestDeciles timing="CP" row={{baseDate: '2026-12-24', kospiChangeRate: 0.44, kosdaqChangeRate: -0.45,
        decileResults: [{decileRank: 1, changeRate: 0.65, equalWeightRate: -0.36, riseCount: 88, flatCount: 6, fallCount: 148}]}}/>);
    expect(html).toContain('data-selected="true"');
    expect(html).toContain('36%');
});

it('does not report an authentication failure for missing periods in a successful response', () => {
    const html = render(<TrendTable period="daily" rows={null}/>);
    expect(html).toContain('empty');
    expect(html).not.toContain('auth');
});
