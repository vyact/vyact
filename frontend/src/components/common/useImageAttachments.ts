import {useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction} from 'react';
import {useTranslation} from 'react-i18next';
import {isHeifImage, prepareImage} from '../../utils/attachmentImage';
import {toast} from './ToastNotifications/ToastNotifications';

export function useImageAttachments(setImages: Dispatch<SetStateAction<File[]>>, limit: number) {
    const {t} = useTranslation('main');
    const [isConverting, setIsConverting] = useState(false);
    const pending = useRef<Promise<void> | null>(null);
    const generation = useRef(0);
    const cancel = useCallback(() => {
        setIsConverting(false);
        generation.current++;
        pending.current = null;
    }, []);
    useEffect(() => cancel, [cancel]);

    const addImages = useCallback((imageFiles: File[]) => {
        if (imageFiles.length) {
            const append = (files: File[]) => setImages(previous => [...previous, ...files].slice(0, limit));
            if (!pending.current && !imageFiles.some(isHeifImage)) {
                append(imageFiles);
            } else {
                setIsConverting(true);
                const batch = generation.current;
                // Decode one photo at a time and keep selection order across drops.
                const task = (pending.current ?? Promise.resolve()).then(async () => {
                    const ready: File[] = [];
                    for (const file of imageFiles) {
                        if (batch !== generation.current || ready.length === limit) break;
                        try {
                            ready.push(await prepareImage(file));
                        } catch {
                            if (batch === generation.current) toast.warning(t('fileUpload.failed', {name: file.name}));
                        }
                    }
                    if (batch === generation.current) append(ready);
                }).finally(() => {
                    if (pending.current === task) {
                        pending.current = null;
                        setIsConverting(false);
                    }
                });
                pending.current = task;
            }
        }
    }, [limit, setImages, t]);

    const ready = () => {
        if (!pending.current) return true;
        toast.warning(t('fileUpload.convertingImage'));
        return false;
    };
    return {addImages, cancel, ready, isConverting};
}
