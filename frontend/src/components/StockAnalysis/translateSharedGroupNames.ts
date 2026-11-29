import {assertOk} from '../../utils/apiError';

const GROUP_NAMES_PER_REQUEST = 7;
const TRANSLATION_TIMEOUT_MS = 310_000;

export async function translateSharedGroupNames(names: string[], language: string, signal: AbortSignal): Promise<string[]> {
    const target = new Intl.DisplayNames(['en'], {type: 'language'}).of(language) ?? language;
    const translatedNames: string[] = [];
    for (let start = 0; start < names.length; start += GROUP_NAMES_PER_REQUEST) {
        const fields = names.slice(start, start + GROUP_NAMES_PER_REQUEST);
        const response = await fetch('/api/community/translate', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            signal: AbortSignal.any([signal, AbortSignal.timeout(TRANSLATION_TIMEOUT_MS)]),
            body: JSON.stringify({fields, target_lang: target}),
        });
        await assertOk(response);
        const {translated} = await response.json();
        const values: unknown = JSON.parse(translated);
        if (!Array.isArray(values) || values.length !== fields.length ||
            !values.every(value => typeof value === 'string' && value.trim())) throw new Error('Invalid group name translation');
        translatedNames.push(...values.map(value => value.trim()));
    }
    return translatedNames;
}
