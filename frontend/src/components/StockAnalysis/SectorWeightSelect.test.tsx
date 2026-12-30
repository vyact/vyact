import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import SectorWeightSelect from './SectorWeightSelect';
import StockMarketSelect from './StockMarketSelect';

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}));
vi.mock('../CustomSelect/CustomSelect', () => ({
    default: ({options}: {options: {label: string}[]}) => <div>{options.map(option => option.label).join(',')}</div>,
}));

it('puts hover-only help on the question mark before both weight buttons', () => {
    const html = renderToStaticMarkup(<SectorWeightSelect value="M" onChange={() => {}}/>);
    expect(html.match(/data-instant-tooltip-hover-only/g)).toHaveLength(1);
    expect(html.indexOf('data-instant-tooltip-hover-only')).toBeLessThan(html.indexOf('<button'));
    expect(html.slice(html.indexOf('<button'))).not.toContain('data-instant-tooltip');
});

it('offers Korean sectors in comparison only when enabled', () => {
    const render = (enabled: boolean) => renderToStaticMarkup(
        <StockMarketSelect includeGlobal includeSectors={enabled} value="KR" onChange={() => {}}/>);
    expect(render(false)).not.toContain('stockAnalysis.koreanSectors');
    expect(render(true)).toContain('stockAnalysis.globalIndicators.title,stockAnalysis.koreanSectors,stockAnalysis.US');
});

it('places the hover target beside the optional ranking label above the buttons', () => {
    const html = renderToStaticMarkup(<SectorWeightSelect label="Weighting" value="E" onChange={() => {}}/>);
    expect(html).toContain('class="sector-weight-label"><span');
    expect(html).toContain('</span>Weighting</span>');
    expect(html.match(/data-instant-tooltip-hover-only/g)).toHaveLength(1);
});
