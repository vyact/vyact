import {LoaderCircle} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import './ImageConversionStatus.css';

export default function ImageConversionStatus() {
    const {t} = useTranslation('main');
    return <div className="image-conversion-status" role="status">
        <LoaderCircle size={15} aria-hidden="true"/>
        {t('fileUpload.convertingImage')}
    </div>;
}
