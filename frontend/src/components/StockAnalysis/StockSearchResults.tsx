import {useId} from 'react';
import {Check, Plus} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import type {StockSymbol} from '../../services/stockAnalysis';
import useStockSearchNavigation from './useStockSearchNavigation';
import './StockSearch.css';
import './StockSearchDialog.css';

export default function StockSearchResults<T extends StockSymbol>({results, query, onQueryChange, onSelect,
    placeholder, groupHeading, renderResult, emptyMessage, disabled, inputId, selectedSymbols, limit, showAdd, hideSymbol}: {
    results: T[];
    query: string;
    onQueryChange: (value: string) => void;
    onSelect: (stock: T) => void;
    placeholder?: string;
    groupHeading?: (index: number) => string | undefined;
    renderResult?: (result: T) => React.ReactNode;
    emptyMessage?: string;
    disabled?: boolean;
    inputId?: string;
    selectedSymbols?: string[];
    limit?: number;
    showAdd?: boolean;
    hideSymbol?: boolean;
}) {
    const {t} = useTranslation('main');
    const listId = useId();
    const {activeIndex, activeOption, moveSelection, selectedResult, resetSelection} = useStockSearchNavigation(results);
    const atLimit = limit !== undefined && (selectedSymbols?.length ?? 0) >= limit;
    const label = placeholder ?? t('stockAnalysis.search');
    return <>
        <input id={inputId} type="search" role="combobox" aria-label={label} placeholder={label}
            autoFocus={!selectedSymbols} disabled={disabled} value={query}
            aria-autocomplete="list" aria-expanded={results.length > 0} aria-controls={listId}
            aria-activedescendant={activeIndex < 0 ? undefined : `${listId}-${activeIndex}`}
            onChange={event => {resetSelection(); onQueryChange(event.target.value);}}
            onKeyDown={event => {
                moveSelection(event);
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                if (event.repeat || !selectedResult || (selectedSymbols && activeIndex < 0 && !query.trim())) return;
                if (!atLimit || selectedSymbols?.includes(selectedResult.symbol)) onSelect(selectedResult);
            }}/>
        <div className="stock-search-results">
            <ul id={listId} role="listbox" aria-label={label} aria-multiselectable={selectedSymbols ? true : undefined} hidden={!results.length}>
                {results.map((stock, index) => {
                    const selected = selectedSymbols?.includes(stock.symbol);
                    const active = index === activeIndex;
                    const heading = groupHeading?.(index);
                    return <li key={stock.symbol} role="presentation">
                        {heading && <div className="stock-search-heading">{heading}</div>}
                        <button type="button" role="option" tabIndex={-1} id={`${listId}-${index}`}
                            aria-selected={selected ?? active} data-active={active} ref={active ? activeOption : undefined}
                            disabled={disabled || (atLimit && !selected)} onMouseDown={event => event.preventDefault()}
                            onClick={() => onSelect(stock)}>
                            {renderResult ? renderResult(stock) : <><strong>{stock.name}</strong>{!hideSymbol && <span>{stock.symbol}</span>}</>}
                            {selected ? <Check size={14} aria-hidden="true"/> : showAdd && <Plus size={14} aria-hidden="true"/>}
                        </button>
                    </li>;
                })}
            </ul>
            {!results.length && emptyMessage && <p className="stock-search-empty" role="status">{emptyMessage}</p>}
        </div>
    </>;
}
