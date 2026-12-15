import type {CustomProviderSettings} from '../../../services/api';

export interface HeaderRow {
    id: string;
    name: string;
    originalName?: string;
    value: string;
    hasExistingValue: boolean;
    isValueVisible: boolean;
}

export const headerRows = (stored: CustomProviderSettings['headers'] = []): HeaderRow[] =>
    stored.map((header, index) => ({
        id: `existing-${index}`,
        name: header.name,
        originalName: header.has_value ? header.name : undefined,
        value: '',
        hasExistingValue: header.has_value,
        isValueVisible: false,
    }));

export const invalidHeaders = (headers: HeaderRow[]) =>
    headers.some(header => !header.name.trim() || (!header.value.trim() && !header.hasExistingValue));

export const headerPayload = (headers: HeaderRow[]) =>
    headers.map(header => ({
        name: header.name.trim(),
        value: header.value.trim(),
        ...(header.originalName && header.originalName !== header.name.trim() && !header.value.trim()
            ? {original_name: header.originalName} : {}),
    }));
