import {describe, expect, it} from 'vitest';
import {headerPayload, headerRows, invalidHeaders} from './headerRows';

describe('provider headers', () => {
    it('retains masked values without returning UI state in the payload', () => {
        const rows = headerRows([{name: 'X-Test', has_value: true}]);
        expect(invalidHeaders(rows)).toBe(false);
        expect(headerPayload(rows)).toEqual([{name: 'X-Test', value: ''}]);
    });

    it('keeps the masked credential linked to its original name when renamed', () => {
        const rows = headerRows([{name: 'Authorization', has_value: true}]);
        rows[0].name = 'X-Auth';
        expect(headerPayload(rows)).toEqual([{name: 'X-Auth', value: '', original_name: 'Authorization'}]);
    });

    it('requires a value for a new header and trims both fields', () => {
        const rows = headerRows([{name: ' X-Test ', has_value: false}]);
        expect(invalidHeaders(rows)).toBe(true);
        rows[0].value = ' value ';
        expect(headerPayload(rows)).toEqual([{name: 'X-Test', value: 'value'}]);
    });
});
