import type {ReactNode, Dispatch, SetStateAction} from 'react';
import {Eye, EyeOff, Plus, Trash2} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import type {HeaderRow} from './headerRows';

interface Props {
    action?: ReactNode;
    headers: HeaderRow[];
    setHeaders: Dispatch<SetStateAction<HeaderRow[]>>;
}

export default function ProviderHeaders({headers, setHeaders, action}: Props) {
    const {t} = useTranslation('main');
    const addHeader = () => setHeaders(current => [...current, {
        id: `new-${Date.now()}-${current.length}`,
        name: '',
        value: '',
        hasExistingValue: false,
        isValueVisible: false,
    }]);

    const updateHeader = (id: string, field: 'name' | 'value', value: string) => {
        setHeaders(current => current.map(header => header.id === id ? {...header, [field]: value} : header));
    };

    const removeHeader = (id: string) => setHeaders(current => current.filter(header => header.id !== id));

    const toggleHeaderValueVisibility = (id: string) => {
        setHeaders(current => current.map(header => header.id === id
            ? {...header, isValueVisible: !header.isValueVisible}
            : header));
    };

    return (
        <section className="provider-editor-section provider-headers-section">
            <div className="provider-editor-section-heading provider-headers-heading"><div><strong>{t('customProvider.headers')}</strong><span>{t('customProvider.headersDesc')}</span></div>
                {action}
                <button type="button" onClick={addHeader}><Plus size={15}/>{t('customProvider.addHeader')}</button></div>
            {headers.length === 0 ? <button type="button" className="provider-headers-empty" onClick={addHeader}><Plus size={18}/><span>{t('customProvider.noHeaders')}</span></button> : <div className="provider-header-list">
                <div className="provider-header-labels"><span>{t('customProvider.headerName')}</span><span>{t('customProvider.headerValue')}</span><span/></div>
                {headers.map(header => <div className="provider-header-row" key={header.id}>
                    <input value={header.name} onChange={event => updateHeader(header.id, 'name', event.target.value)} placeholder="X-API-Key"/>
                    <div className="provider-header-value-field">
                        <input type={header.isValueVisible ? 'text' : 'password'} value={header.value} onChange={event => updateHeader(header.id, 'value', event.target.value)} placeholder={header.hasExistingValue ? t('customProvider.headerValueExisting') : t('customProvider.headerValuePlaceholder')}/>
                        <button type="button" onClick={() => toggleHeaderValueVisibility(header.id)} aria-label={t(header.isValueVisible ? 'customProvider.hideHeaderValue' : 'customProvider.showHeaderValue')}>
                            {header.isValueVisible ? <EyeOff size={16}/> : <Eye size={16}/>}
                        </button>
                    </div>
                    <button type="button" onClick={() => removeHeader(header.id)} aria-label={t('customProvider.removeHeader')}><Trash2 size={16}/></button>
                </div>)}
            </div>}
        </section>
    );
}
