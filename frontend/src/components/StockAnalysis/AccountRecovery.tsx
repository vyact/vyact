import {useTranslation} from 'react-i18next';
import {recoveryRate} from '../../services/manualTrade';

export default function AccountRecovery({funds}: {funds: Parameters<typeof recoveryRate>[0]}) {
    const {t, i18n} = useTranslation('main');
    if (!(funds.profit < 0)) return null;
    const rate = recoveryRate(funds);
    const value = rate === null ? '–' : rate < 0.01 ? '<0.01%' :
        '+' + rate.toLocaleString(i18n.language, {minimumFractionDigits: 2, maximumFractionDigits: 2}) + '%';
    return <span className="account-recovery">
        <span>{t('stockAnalysis.trade.recoveryRate')}</span>
        <b data-direction={rate === null ? undefined : 'up'}>{value}</b>
    </span>;
}
