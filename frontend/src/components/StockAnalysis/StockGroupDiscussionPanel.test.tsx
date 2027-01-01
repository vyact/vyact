import {prompts} from './stockDiscussion.fixture';
import {renderToStaticMarkup} from 'react-dom/server';
import type {ReactElement, ReactNode} from 'react';
import {beforeEach, expect, it, vi} from 'vitest';
import StockGroupDiscussionPanel from './StockGroupDiscussionPanel';

const state = vi.hoisted(() => ({
    bulk: [] as ReactElement<{onClick: (event: {stopPropagation: () => void}) => void}>[],
    stockIds: [] as string[], hook: 0, onStockChange: (_value: string) => {},
    props: {} as Record<string, unknown>, selectedIds: [] as string[], sampleSize: 3 as number | 'all',
    onChange: (_value: string) => {}, onSampleChange: (_value: string) => {},
}));
vi.mock('react', () => ({useState: (initial: unknown) => typeof initial === 'function'
    ? [state.sampleSize, (size: number | 'all') => {state.sampleSize = size;}]
    : state.hook++ % 2 === 0 ? [state.selectedIds, (ids: string[]) => {state.selectedIds = ids;}]
    : [state.stockIds, (ids: string[]) => {state.stockIds = ids;}]}));
beforeEach(() => {state.hook = 0; state.stockIds = []; state.selectedIds = []; state.sampleSize = 3;});
vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}));
vi.mock('./StockDiscussionSidebar', () => ({default: (props: Record<string, unknown>) => {
    state.props = props;
    return <div>{props.groupPicker as ReactNode}{props.groupSampling as ReactNode}</div>;
}}));
vi.mock('../CustomSelect/CustomSelect', () => ({default: ({ariaLabel, options, onChange, searchAction}: {
    searchAction?: ReactElement<{children: typeof state.bulk}>;
    ariaLabel: string; options: {value: string; label: string}[]; onChange: (value: string) => void;
}) => {
    if (searchAction) state.bulk = searchAction.props.children;
    if (ariaLabel === 'stockAnalysis.groups.topPerSector') state.onSampleChange = onChange;
    else if (ariaLabel === 'stockAnalysis.groups.selectStocks') state.onStockChange = onChange;
    else state.onChange = onChange;
    return <select>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>;
}}));

it('offers all groups and individual groups and passes their complete membership', () => {
    const groups = [{id: 'ai', market: 'KR' as const, name: 'AI', symbols: ['005930', '000660']},
        {id: 'power', market: 'KR' as const, name: 'Power', symbols: ['267260']}];
    const html = renderToStaticMarkup(<StockGroupDiscussionPanel prompts={prompts} groups={groups} market="KR" directory={[]}/>);
    expect(html).toContain('stockAnalysis.groups.all');
    expect(html).toContain('AI');
    expect(html).toContain('Power');
    expect(state.props.groups).toEqual(groups);
    expect(state.props.stock).toMatchObject({symbol: 'MARKET-KR', name: 'stockAnalysis.groups.all'});
});

it('samples all sectors but lets users pick individual stocks in a selected sector', () => {
    const groups = [{id: 'tech', market: 'KR' as const, name: 'Tech', symbols: ['A', 'B', 'C', 'D']}];
    const weights = {A: 1, B: 3, C: 2, D: 4};
    const render = () => renderToStaticMarkup(
        <StockGroupDiscussionPanel prompts={prompts} groups={groups} market="KR" directory={[]} scopeType="sector" weights={weights}/>,
    );
    expect(render()).toContain('<option value="all">stockAnalysis.allStocks</option>');
    expect(state.props.groups).toEqual([{...groups[0], symbols: ['D', 'B', 'C'], totalStocks: 4, selectionLimit: 3}]);
    state.onChange('tech');
    const html = render();
    expect(html).toContain('<option value="A">A</option>');
    expect(html).not.toContain('stockAnalysis.allStocks');
    expect(state.props.groups).toEqual([]);
    state.onStockChange('A'); render();
    state.onStockChange('C'); render();
    expect(state.props.groups).toEqual([{...groups[0], symbols: ['A', 'C']}]);
    const event = {stopPropagation: vi.fn()};
    state.bulk[0].props.onClick(event); render();
    expect(state.props.groups).toEqual(groups);
    state.bulk[1].props.onClick(event); render();
    expect(state.props.groups).toEqual([]);
    expect(event.stopPropagation).toHaveBeenCalledTimes(2);
    state.onChange(''); render();
    state.onSampleChange('all'); render();
    expect(state.props.groups).toEqual(groups);
});

it('combines selected groups, toggles them, and restores all groups', () => {
    const groups = [{id: 'ai', market: 'KR' as const, name: 'AI', symbols: ['005930']},
        {id: 'power', market: 'KR' as const, name: 'Power', symbols: ['005930', '267260']},
        {id: 'ships', market: 'KR' as const, name: 'Ships', symbols: ['009540']}];
    const render = () => renderToStaticMarkup(<StockGroupDiscussionPanel prompts={prompts} groups={groups} market="KR" directory={[]}/>);
    render(); state.onChange('ai'); render();
    expect(state.props.groups).toEqual([]);
    expect(state.props.scopeType).toBe('selection');
    state.onStockChange('005930'); render();
    expect(state.props.groups).toEqual([groups[0]]);
    state.onChange('power');
    const html = render();
    expect(html.match(/value="005930"/g)).toHaveLength(1);
    expect(html).not.toContain('009540');
    state.bulk[0].props.onClick({stopPropagation: vi.fn()}); render();
    expect(state.props.groups).toEqual(groups.slice(0, 2));
    expect(state.props.stock).toMatchObject({symbol: 'MARKET-KR', name: 'AI, Power'});
    state.onChange('ai'); render();
    expect(state.props.groups).toEqual([groups[1]]);
    state.onChange('power'); render();
    expect(state.props.groups).toEqual([groups[1]]);
    state.onChange(''); render();
    expect(state.props.groups).toEqual(groups);
});

it('labels the ranking picker separately from the market map and user groups', () => {
    const render = (allLabel?: string) => renderToStaticMarkup(<StockGroupDiscussionPanel prompts={prompts} market="KR"
        directory={[]} groups={[]} scopeType="sector" allLabel={allLabel}/>);
    expect(render()).toContain('stockAnalysis.groups.allSectors');
    expect(render('섹터순위')).toContain('섹터순위');
    expect(state.props.stock).toMatchObject({name: '섹터순위'});
});

it('changes the sector and stock only when the detail action is clicked', () => {
    const groups = [{id: 'tech', market: 'KR' as const, name: 'Tech', symbols: ['A', 'B']}];
    const render = () => renderToStaticMarkup(<StockGroupDiscussionPanel prompts={prompts} market="KR"
        directory={[]} groups={groups} scopeType="sector" detailStock={{symbol: 'B', name: 'Beta'}}/>);
    render();
    expect(state.props.scopeType).toBe('sector');
    (state.props.detailAction as {select: () => void}).select();
    render();
    expect(state.props.groups).toEqual([{...groups[0], symbols: ['B']}]);
    state.onStockChange('A');
    render();
    expect(state.props.groups).toEqual(groups);
});

it('adds a stock from a different sector without losing the original selection', () => {
    const groups = ['A', 'B'].map(id => ({id, market: 'KR' as const, name: id, symbols: [id]}));
    state.selectedIds = ['A'];
    state.stockIds = ['A'];
    const render = () => renderToStaticMarkup(<StockGroupDiscussionPanel prompts={prompts} market="KR"
        directory={[]} groups={groups} scopeType="sector" detailStock={{symbol: 'B', name: 'Beta'}}/>);
    render();
    (state.props.detailAction as {add: () => void}).add();
    render();
    expect(state.props.groups).toEqual(groups);
});
