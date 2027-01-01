import type {DetailStockAction} from './detailStockAction';
import {prompts} from './stockDiscussion.fixture';
import {renderToStaticMarkup} from 'react-dom/server';
import type {ReactNode} from 'react';
import {beforeEach, expect, it, vi} from 'vitest';
import StockSelectionDiscussion from './StockSelectionDiscussion';

const state = vi.hoisted(() => ({
    detailAction: undefined as DetailStockAction | undefined, bulkActions: false, ids: [] as string[], groups: [] as {symbols: string[]}[], toggle: (_id: string) => {},
}));
vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}));
vi.mock('./StockDiscussionSidebar', () => ({default: ({groups, groupPicker, detailAction}: {
    detailAction?: typeof state.detailAction;
    groups: typeof state.groups; groupPicker: ReactNode;
}) => {
    state.detailAction = detailAction;
    state.groups = groups;
    return groupPicker;
}}));
vi.mock('../CustomSelect/CustomSelect', () => ({default: ({onChange, options, searchAction}: {
    searchAction?: ReactNode;
    onChange: typeof state.toggle; options: {label: string}[];
}) => {
    state.bulkActions = Boolean(searchAction);
    state.toggle = onChange;
    return options.map(item => item.label).join(',');
}}));

beforeEach(() => {state.ids = [];});

it('sends only explicitly selected stocks, deduplicating positions and excluding stale selections', () => {
    const stocks = ['A', 'B', 'C', 'D', 'A'].map(symbol => ({symbol, name: symbol}));
    const render = () => renderToStaticMarkup(<StockSelectionDiscussion prompts={prompts} title="Rank" stocks={stocks} ids={state.ids} onChange={ids => {state.ids = ids;}}/>);
    expect(render()).toBe('A · A,B · B,C · C,D · D');
    expect(state.groups).toEqual([]);
    state.toggle('D');
    render();
    state.toggle('A');
    render();
    expect(state.groups[0].symbols).toEqual(['A', 'D']);
    state.toggle('A');
    render();
    expect(state.groups[0].symbols).toEqual(['D']);
    stocks.splice(3);
    render();
    expect(state.groups).toEqual([]);
});

it('offers bulk actions and keeps the watchlist market for selected stocks', () => {
    const stocks = [{symbol: 'NVDA', name: 'NVIDIA'}];
    const html = renderToStaticMarkup(<StockSelectionDiscussion prompts={prompts} market="US" title="Favorites"
        stocks={stocks} ids={['NVDA', '005930']} onChange={() => {}}/>);
    expect(html).toBe('NVIDIA · NVDA');
    expect(state.bulkActions).toBe(true);
    expect(state.groups).toEqual([{id: 'selection', market: 'US', name: 'Favorites', symbols: ['NVDA']}]);
});

it('preserves multiple stocks until the detail action is clicked and keeps the result on return', () => {
    const stocks = ['A', 'B', 'C'].map(symbol => ({symbol, name: symbol}));
    state.ids = ['A', 'B'];
    const render = (detailStock?: typeof stocks[number]) => renderToStaticMarkup(
        <StockSelectionDiscussion prompts={prompts} title="Rank" stocks={stocks} detailStock={detailStock}
            ids={state.ids} onChange={ids => {state.ids = ids;}}/>);
    render(stocks[2]);
    expect(state.groups[0].symbols).toEqual(['A', 'B']);
    state.detailAction!.add!();
    render(stocks[2]);
    expect(state.groups[0].symbols).toEqual(['A', 'B', 'C']);
    expect(state.detailAction?.add).toBeUndefined();
    state.detailAction!.select();
    render(stocks[2]);
    expect(state.detailAction).toBeUndefined();
    render();
    expect(state.detailAction).toBeUndefined();
    expect(state.groups[0].symbols).toEqual(['C']);
});
