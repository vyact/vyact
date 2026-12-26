import {renderToStaticMarkup} from 'react-dom/server';
import type {ReactNode} from 'react';
import {beforeEach, expect, it, vi} from 'vitest';
import StockSelectionDiscussion from './StockSelectionDiscussion';

const state = vi.hoisted(() => ({
    ids: [] as string[], groups: [] as {symbols: string[]}[], toggle: (_id: string) => {},
}));
vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}));
vi.mock('./StockDiscussionSidebar', () => ({default: ({groups, groupPicker}: {
    groups: typeof state.groups; groupPicker: ReactNode;
}) => {
    state.groups = groups;
    return groupPicker;
}}));
vi.mock('../CustomSelect/CustomSelect', () => ({default: ({onChange, options}: {
    onChange: typeof state.toggle; options: {label: string}[];
}) => {
    state.toggle = onChange;
    return options.map(item => item.label).join(',');
}}));

beforeEach(() => {state.ids = [];});

it('sends only explicitly selected stocks, deduplicating positions and excluding stale selections', () => {
    const stocks = ['A', 'B', 'C', 'D', 'A'].map(symbol => ({symbol, name: symbol}));
    const render = () => renderToStaticMarkup(<StockSelectionDiscussion title="Rank" stocks={stocks} ids={state.ids} onChange={ids => {state.ids = ids;}}/>);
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
