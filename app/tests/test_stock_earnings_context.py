from unittest.mock import AsyncMock, patch

import pytest
from pydantic import ValidationError

from services.stock_analysis import financial_context
from services.stock_analysis.earnings_context import build_earnings_context, dart_periods, supplement_financial_statements
from services.stock_analysis.api_settings import RESPONSE_ADAPTERS, ApiEndpoint, build_api_request


def earnings(period='2026-09-30', frequency='quarterly'):
    return {'frequency': frequency, 'period': period, 'fiscalYear': 2026,
            'fiscalQuarter': 3 if frequency == 'quarterly' else None,
            'source': 'DART', 'currency': 'KRW', 'preliminary': True,
            'receiptDate': '2026-10-29', 'originLink': 'https://dart.fss.or.kr/',
            'values': {'revenue': 100, 'netIncomeParent': -10}}


@pytest.mark.asyncio
async def test_statement_supplement_prefers_dart_and_respects_frequency_without_mutation():
    yahoo = {'currency': 'KRW', 'statements': {'income': [
        {'period': '2026-06-30', 'values': {'revenue': 0}}], 'balance': [], 'cashflow': []}}
    rows = [earnings('2026-06-30'), earnings(), earnings('2025-12-31', 'yearly')]
    with patch('services.stock_analysis.earnings_context.custom_data', new=AsyncMock(return_value=rows)):
        result = await supplement_financial_statements('005930', 'quarterly', yahoo)
    assert [row['period'] for row in result['statements']['income']] == ['2026-09-30', '2026-06-30']
    assert result['statements']['income'][0]['source'] == 'DART'
    assert result['statements']['income'][1]['values']['revenue'] == 100
    assert yahoo['statements']['income'][0]['values']['revenue'] == 0
    assert len(yahoo['statements']['income']) == 1


@pytest.mark.asyncio
async def test_statement_supplement_failure_keeps_yahoo():
    yahoo = {'currency': 'KRW', 'statements': {'income': [], 'balance': [], 'cashflow': []}}
    with patch('services.stock_analysis.earnings_context.custom_data', new=AsyncMock(side_effect=RuntimeError())):
        assert await supplement_financial_statements('005930', 'quarterly', yahoo) is yahoo


def test_dart_periods_keep_annual_and_quarterly_distinct_and_deduplicate():
    quarterly = earnings()
    annual = earnings(frequency='yearly')
    assert dart_periods([annual, quarterly, quarterly]) == [annual, quarterly]


def test_empty_dart_rows_are_skipped_and_zero_is_valid():
    row = earnings()
    row['values'] = {'revenue': None}
    assert dart_periods([row]) == []
    row['values']['revenue'] = 0
    assert dart_periods([row]) == [row]


@pytest.mark.asyncio
async def test_korean_earnings_reach_context_with_source_and_preliminary_warning():
    with patch('services.stock_analysis.earnings_context.custom_data', new=AsyncMock(return_value=[earnings()])) as api:
        text, available = await build_earnings_context('005930')
    api.assert_awaited_once_with('KR', 'earnings', symbol='005930')
    assert available and 'netIncomeParent' in text and 'provisional' in text and 'https://dart.fss.or.kr/' in text


@pytest.mark.asyncio
async def test_other_markets_do_not_call_dart_and_failures_are_explicit():
    with patch('services.stock_analysis.earnings_context.custom_data', new=AsyncMock(side_effect=RuntimeError())) as api:
        assert await build_earnings_context('AAPL') == ('', True)
        api.assert_not_awaited()
        text, available = await build_earnings_context('005930')
    assert not available and 'unavailable' in text


def test_api_contract_rejects_other_sources_and_sends_symbol_and_market():
    adapter = RESPONSE_ADAPTERS['earnings']
    assert len(adapter.validate_python([earnings()])) == 1
    row = earnings(); row['source'] = 'Yahoo'
    with pytest.raises(ValidationError):
        adapter.validate_python([row])
    url, _ = build_api_request(ApiEndpoint(url='https://example.com/earnings'), 'earnings', {'symbol': '005930', 'market': 'KR'})
    assert 'symbol=005930' in url and 'market=KR' in url


@pytest.mark.asyncio
async def test_supplement_is_included_in_financial_prompt_without_overwriting_yahoo():
    yahoo = {'currency': 'KRW', 'statements': {'income': [
        {'period': '2026-06-30', 'values': {'revenue': 90}}]}}
    with patch.object(financial_context, 'get_financials', new=AsyncMock(return_value=yahoo)), \
            patch('services.stock_analysis.earnings_context.custom_data', new=AsyncMock(return_value=[earnings()])):
        text = await financial_context.build_financial_chat_context('005930')
    assert '"revenue": 90' in text and '"revenue": 100' in text
    assert 'Yahoo Finance' in text and 'Vyvow / DART' in text
    assert yahoo['statements']['income'][0]['period'] == '2026-06-30'


@pytest.mark.asyncio
@pytest.mark.parametrize('frequency', ['yearly', 'quarterly'])
async def test_dart_overrides_only_present_metrics(frequency):
    row = earnings(frequency=frequency)
    original = {'revenue': 10, 'operatingIncome': 54, 'netIncome': -18, 'eps': 1}
    yahoo = {'currency': 'KRW', 'statements': {'income': [{'period': row['period'], 'values': original}]}}
    row['values'] = {'revenue': 0, 'operatingIncome': -19, 'netIncome': None}
    with patch('services.stock_analysis.earnings_context.custom_data', new=AsyncMock(return_value=[row])):
        result = await supplement_financial_statements('458870', frequency, yahoo)
    merged, = result['statements']['income']
    assert merged['values'] == {'revenue': 0, 'operatingIncome': -19, 'netIncome': -18, 'eps': 1}
    assert merged['dartMetrics'] == ['revenue', 'operatingIncome']
    assert original['operatingIncome'] == 54
