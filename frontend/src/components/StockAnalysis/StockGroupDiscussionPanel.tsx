import type {AnalysisPanelProps} from './StockDiscussionPanel';
import {useState} from 'react';
import {sampleGroupStocks, GROUP_SAMPLE_SIZES, DEFAULT_GROUP_SAMPLE_SIZE} from './groupSampling';
import {ChevronDown} from 'lucide-react';
import './StockGroupDiscussionPanel.css';
import {useTranslation} from 'react-i18next';
import TradeMultiSelect from './TradeMultiSelect';
import CustomSelect from '../CustomSelect/CustomSelect';
import StockDiscussionSidebar from './StockDiscussionSidebar';
import type {StockGroup} from './useStockGroups';
import type {StockMarket, StockSymbol} from '../../services/stockAnalysis';

export default function StockGroupDiscussionPanel({selection, groups, market, directory, scopeType = 'group', allLabel, emptyMessage, weights, ...panelProps}: AnalysisPanelProps & {
    selection?: {
        selectedIds: string[] | undefined; setSelectedIds: (ids: string[]) => void;
        stockIds: string[]; setStockIds: (ids: string[]) => void;
    };
    emptyMessage?: string; allLabel?: string; weights?: Record<string, number>; scopeType?: 'group' | 'sector'; groups: StockGroup[]; market: StockMarket; directory: StockSymbol[];
}) {
    const {t} = useTranslation('main');
    const [localGroups, setLocalGroups] = useState<string[]>([]);
    const [localStocks, setLocalStocks] = useState<string[]>([]);
    const {selectedIds: explicitIds, setSelectedIds, stockIds, setStockIds} = selection ?? {
        selectedIds: localGroups, setSelectedIds: setLocalGroups, stockIds: localStocks, setStockIds: setLocalStocks,
    };
    const sampleKey = `vyact:stock-analysis:${scopeType}-sample:${market}`;
    const [sampleSize, setSampleSize] = useState<number | 'all'>(() => {
        try {
            const saved = localStorage.getItem(sampleKey);
            if (saved === 'all') return saved;
            const size = Number(saved);
            return GROUP_SAMPLE_SIZES.some(option => option === size) ? size : DEFAULT_GROUP_SAMPLE_SIZE;
        } catch { return DEFAULT_GROUP_SAMPLE_SIZE; }
    });
    // Sector membership can arrive after the stock detail opens.
    const selectedGroups = groups.filter(group => explicitIds
        ? explicitIds.includes(group.id) : group.symbols.some(symbol => stockIds.includes(symbol)));
    const allSelected = selectedGroups.length === 0;
    const scopeGroups = allSelected ? groups : selectedGroups;
    const symbols = [...new Set(scopeGroups.flatMap(group => group.symbols))];
    const names = new Map(directory.map(stock => [stock.symbol, stock.name]));
    const selected = new Set(stockIds);
    const contextGroups = !allSelected
        ? scopeGroups.map(group => ({...group, symbols: group.symbols.filter(id => selected.has(id))}))
            .filter(group => group.symbols.length > 0)
        : weights !== undefined && sampleSize !== 'all'
        ? sampleGroupStocks(scopeGroups, weights, sampleSize) : scopeGroups;
    const samplingLabel = t(`stockAnalysis.groups.${scopeType === 'sector' ? 'topPerSector' : 'topPerGroup'}`);
    const allName = allLabel ?? t(scopeType === 'sector' ? 'stockAnalysis.groups.allSectors' : 'stockAnalysis.groups.all');
    const groupCountLabel = (count: number) => t(scopeType === 'sector' ? 'stockAnalysis.groups.sectorCount' : 'stockAnalysis.groups.groupCount', {count});
    const allCountLabel = `${groupCountLabel(groups.length)} · ${t('stockAnalysis.groups.stocks', {count: new Set(groups.flatMap(group => group.symbols)).size})}`;
    const name = allSelected ? allName : selectedGroups.map(group => group.name).join(', ');
    const toggleGroup = (id: string) => {
        const current = explicitIds ?? selectedGroups.map(group => group.id);
        const next = !id ? [] : !current.includes(id) ? [...current, id]
            : current.length > 1 ? current.filter(value => value !== id) : current;
        setSelectedIds(next);
        const available = new Set(groups.filter(group => next.includes(group.id)).flatMap(group => group.symbols));
        setStockIds(stockIds.filter(symbol => available.has(symbol)));
    };
    const countLabel = (symbols: string[]) => t('stockAnalysis.groups.stocks', {count: new Set(symbols).size});
    const options = [{value: '', label: allName, description: allCountLabel},
        ...groups.map(group => ({value: group.id, label: group.name, description: countLabel(group.symbols)}))];
    const scopeCount = allSelected ? allCountLabel : countLabel(symbols);
    const renderLabel = (label: string, count: string) => <span className="stock-group-select-label">
        <span className="stock-group-select-name">{label}</span><span className="stock-group-select-count">{count}</span>
    </span>;
    const symbol = `MARKET-${market}`;
    return <StockDiscussionSidebar {...panelProps} market={market} directory={directory}
        stock={{symbol, name}} groups={contextGroups} emptyMessage={allSelected ? emptyMessage : undefined} scopeType={allSelected ? scopeType : 'selection'}
        groupPicker={<CustomSelect dropdownClassName="stock-group-select-dropdown" value="" selectedValues={allSelected ? [''] : selectedGroups.map(group => group.id)} closeOnSelect={false} ariaLabel={t(`stockAnalysis.discussion.${scopeType === 'sector' ? 'selectSector' : 'selectGroup'}`)}
                searchable options={options}
                renderTrigger={(_label, open) => <>{renderLabel(name, scopeCount)}
                    <ChevronDown size={14} className={`stock-group-select-chevron${open ? ' is-open' : ''}`} aria-hidden="true"/></>}
                renderOption={option => renderLabel(option.label, option.description ?? '')}
                onChange={toggleGroup} portal/>}
        groupSampling={!allSelected ? <div className="stock-group-sampling stock-group-stocks">
            <TradeMultiSelect bulkActions label={t('stockAnalysis.groups.selectStocks')} placeholder={t('stockAnalysis.groups.selectStocks')}
                ids={stockIds.filter(id => symbols.includes(id))} onChange={ids => {
                    if (!explicitIds) setSelectedIds(selectedGroups.map(group => group.id));
                    setStockIds(ids);
                }}
                options={symbols.map(value => {
                    const name = names.get(value);
                    return {value, label: name ? name + ' · ' + value : value, shortLabel: name};
                })}/>
        </div> : weights !== undefined && <div className="stock-group-sampling">
            <span className="stock-group-sampling-label">{samplingLabel}</span>
            <CustomSelect value={String(sampleSize)} ariaLabel={samplingLabel} alignRight
                options={[
                    {value: 'all', label: t('stockAnalysis.allStocks')},
                    ...GROUP_SAMPLE_SIZES.map(count => ({value: String(count), label: t('stockAnalysis.groups.stocks', {count})})),
                ]}
                onChange={value => {
                    setSampleSize(value === 'all' ? value : Number(value));
                    try { localStorage.setItem(sampleKey, value); } catch { /* Optional preference. */ }
                }}/>
        </div>}/>;
}
