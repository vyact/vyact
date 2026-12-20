import {useTranslation} from 'react-i18next';
import {type Position} from '../../services/manualTrade';

export function useTradeLabels() {
    const {t, i18n} = useTranslation('main');
    const tr = (key: string) => t(`stockAnalysis.trade.${key}`);
    const format = (value?: number | null) => typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString(i18n.language) : '–';
    const profit = (amount: number, cost: number) => <b data-direction={amount > 0 ? 'up' : amount < 0 ? 'down' : undefined}>
        {format(amount)} {cost > 0 && Number.isFinite(amount) && `(${(amount / cost * 100).toFixed(2)}%)`}
    </b>;
    const name = (item: Pick<Position, 'stocksName' | 'stocksNameEn'>) => i18n.resolvedLanguage === 'ko' ? item.stocksName : item.stocksNameEn || item.stocksName;
    return {t, tr, format, profit, name};
}
