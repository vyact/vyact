import {Check, ChevronDown, Globe, LayoutGrid} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import CustomSelect from '../CustomSelect/CustomSelect';
import {STOCK_MARKETS, type StockMarket} from '../../services/stockAnalysis';
import StockMarketFlag from './StockMarketFlag';
import './StockMarketSelect.css';

export type MarketSelection = StockMarket | 'global' | 'sector';
type MarketSelectProps = {compact?: boolean; portal?: boolean; disabled?: boolean} & (
    {includeGlobal: true; includeSectors?: boolean; value: MarketSelection; onChange: (market: MarketSelection) => void}
    | {includeGlobal?: false; value: StockMarket; onChange: (market: StockMarket) => void}
);

export default function StockMarketSelect(props: MarketSelectProps) {
    const {value, compact = false, portal = true, disabled = false} = props;
    const {t} = useTranslation('main');
    const label = (market: MarketSelection) => t(market === 'sector' ? 'stockAnalysis.koreanSectors' : market === 'global'
        ? 'stockAnalysis.globalIndicators.title' : `stockAnalysis.${compact ? `countries.${market}` : market}`);
    const content = (market: MarketSelection) => <span className="stock-market-label">
        {market === 'sector' ? <LayoutGrid size={16} aria-hidden="true"/> : market === 'global' ? <Globe size={16} aria-hidden="true"/> : <StockMarketFlag market={market}/>}
        <span>{label(market)}</span>
    </span>;
    const markets: readonly MarketSelection[] = !props.includeGlobal ? STOCK_MARKETS
        : props.includeSectors ? ['global', 'sector', ...STOCK_MARKETS] : ['global', ...STOCK_MARKETS];
    return <CustomSelect className="stock-market-select" value={value} portal={portal} disabled={disabled}
        ariaLabel={t('stockAnalysis.market')} options={markets.map(market => ({value: market, label: label(market)}))}
        onChange={market => {
            if ((market === 'global' || market === 'sector') && props.includeGlobal) props.onChange(market);
            else if (STOCK_MARKETS.includes(market as StockMarket)) props.onChange(market as StockMarket);
        }}
        renderTrigger={(_, open) => <>{content(value)}<ChevronDown size={14} aria-hidden="true" className={open ? 'stock-market-chevron-open' : undefined}/></>}
        renderOption={(option, selected) => <>{content(option.value as MarketSelection)}{selected && <Check size={14} aria-hidden="true"/>}</>}/>;
}
