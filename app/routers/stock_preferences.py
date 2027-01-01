"""Elasticsearch-backed stock groups and watchlist settings."""
from decimal import Decimal
from datetime import date as calendar_date
from typing import Annotated, Literal

from elasticsearch import NotFoundError
from fastapi import APIRouter, Response
from pydantic import BaseModel, Field, StringConstraints, model_validator

from services.db import get_es
from services.settings_data import STOCK_INDICES
from services.stock_analysis.catalog import Market
from services.stock_analysis.global_indicators import GLOBAL_INDICATOR_SYMBOLS
from services.stock_analysis.symbols import public_symbol

router = APIRouter()
StockCode = Annotated[str, Field(pattern=r'^[A-Z0-9][A-Z0-9.-]{0,15}$')]


COMMON_PROMPT_KEY = 'stock_analysis_common_prompt'
CHART_SETTINGS_KEY = 'stock_analysis_chart_settings'


class MovingAveragePreference(BaseModel):
    period: int = Field(ge=1, le=250, strict=True)
    color: str = Field(pattern=r'^#[0-9a-fA-F]{6}$')


class ChartProfile(BaseModel):
    enabled: bool = Field(strict=True)
    averages: list[MovingAveragePreference]


class ChartSettings(BaseModel):
    quoteMode: Literal['tooltip', 'header']
    stock: ChartProfile


class ChartPreferences(BaseModel):
    items: ChartSettings


class StockGroupPreference(BaseModel):
    id: str = Field(min_length=1, max_length=200)
    market: Market
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
    symbols: list[StockCode] = Field(max_length=100)

    @model_validator(mode='after')
    def normalize_symbols(self):
        self.symbols = list(dict.fromkeys(public_symbol(symbol) for symbol in self.symbols))
        return self


class StockGroupPreferences(BaseModel):
    items: list[StockGroupPreference] = Field(max_length=1000)

    @model_validator(mode='after')
    def unique_ids(self):
        if len({item.id for item in self.items}) != len(self.items):
            raise ValueError('Duplicate group id')
        return self


StockKey = Annotated[str, Field(pattern=r'^(KR|US|JP|TW|HK|CN):[A-Z0-9][A-Z0-9.-]{0,15}$')]


class TradeLeg(BaseModel):
    date: str = Field(pattern=r'^\d{4}-\d{2}-\d{2}$')
    price: float = Field(gt=0, allow_inf_nan=False, strict=True)
    quantity: float = Field(gt=0, allow_inf_nan=False, strict=True)

    @model_validator(mode='after')
    def validate_date(self):
        calendar_date.fromisoformat(self.date)
        return self


class StockTradeEntry(TradeLeg):
    id: str = Field(min_length=1, max_length=64)
    key: StockKey
    source: Literal['direct']
    side: Literal['BUY', 'SELL']
    purchases: list[TradeLeg] = Field(default_factory=list, exclude_if=lambda purchases: not purchases)
    sales: list[TradeLeg] = Field(default_factory=list, exclude_if=lambda sales: not sales)

    @model_validator(mode='after')
    def validate_sales(self):
        if (self.sales or self.purchases) and self.side != 'BUY':
            raise ValueError('Only purchases may have additional trades')
        balance = Decimal(0)
        trades = [(leg.date, Decimal(str(leg.quantity))) for leg in [self, *self.purchases]]
        trades.extend((leg.date, -Decimal(str(leg.quantity))) for leg in self.sales)
        for _, change in sorted(trades, key=lambda item: item[0]):
            balance += change
            if balance < 0:
                raise ValueError('Sale quantity exceeds available shares on the trade date')
        return self


class StockTradeJournal(BaseModel):
    items: list[StockTradeEntry]

    @model_validator(mode='after')
    def validate_entries(self):
        if len({item.id for item in self.items}) != len(self.items):
            raise ValueError('Duplicate trade id')
        return self


class StockWatchlistPreferences(BaseModel):
    items: list[StockKey] = Field(max_length=10000)

    @model_validator(mode='after')
    def normalize_items(self):
        self.items = list(dict.fromkeys(f'{market}:{public_symbol(symbol)}' for market, symbol in
                                       (item.split(':', 1) for item in self.items)))
        return self


async def load_preferences(key, model, *, index=None):
    es = get_es()
    try:
        try:
            result = await es.get(index=index or STOCK_INDICES[key], id=key)
        except NotFoundError:
            return {'items': None}
        value = result['_source']['value']
        if key == GLOBAL_INDICATOR_LAYOUT_ID and isinstance(value.get('items'), list):
            value = {'items': [item for item in value['items'] if item.get('id') in GLOBAL_INDICATOR_IDS]}
        return model.model_validate(value).model_dump()
    finally:
        await es.close()


async def store_preferences(key, body, *, index=None):
    es = get_es()
    try:
        await es.index(index=index or STOCK_INDICES[key], id=key, document={'key': key, 'value': body.model_dump()}, refresh='wait_for')
        return {'ok': True}
    finally:
        await es.close()


PromptMenu = Annotated[str, Field(pattern=r'^[a-zA-Z]{1,32}$')]


class StockPromptItem(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ''
    id: str = Field(min_length=1, max_length=64)
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]
    enabled: bool = Field(strict=True)
    enabledByMenu: dict[PromptMenu, Annotated[bool, Field(strict=True)]] = Field(
        default_factory=dict, exclude_if=lambda value: not value, max_length=64,
    )


class StockCommonPrompts(BaseModel):
    items: list[StockPromptItem]

    @model_validator(mode='after')
    def unique_ids(self):
        if len({item.id for item in self.items}) != len(self.items):
            raise ValueError('Duplicate stock prompt ID')
        return self


async def load_prompt_items():
    return (await load_preferences(COMMON_PROMPT_KEY, StockCommonPrompts))['items'] or []


async def load_common_prompt(menu: PromptMenu | None = None) -> str:
    return '\n\n'.join(
        item['text'] for item in await load_prompt_items()
        if item.get('enabledByMenu', {}).get(menu, item['enabled'])
    )


@router.get('/common-prompt')
async def get_common_prompt(response: Response):
    response.headers['Cache-Control'] = 'no-store'
    return {'items': await load_prompt_items()}


@router.put('/common-prompt')
async def put_common_prompt(body: StockCommonPrompts):
    return await store_preferences(COMMON_PROMPT_KEY, body)


@router.get('/chart-settings')
async def get_chart_settings(response: Response):
    response.headers['Cache-Control'] = 'no-store'
    return await load_preferences(CHART_SETTINGS_KEY, ChartPreferences)


@router.put('/chart-settings')
async def put_chart_settings(body: ChartPreferences):
    return await store_preferences(CHART_SETTINGS_KEY, body)


@router.get('/groups')
async def get_groups(response: Response):
    response.headers['Cache-Control'] = 'no-store'
    return await load_preferences('stock_analysis_groups', StockGroupPreferences)


@router.put('/groups')
async def put_groups(body: StockGroupPreferences):
    return await store_preferences('stock_analysis_groups', body)


@router.get('/trade-journal')
async def get_trade_journal(response: Response):
    response.headers['Cache-Control'] = 'no-store'
    return await load_preferences('stock_analysis_trade_journal', StockTradeJournal)


@router.put('/trade-journal')
async def put_trade_journal(body: StockTradeJournal):
    return await store_preferences('stock_analysis_trade_journal', body)


@router.get('/watchlist')
async def get_watchlist(response: Response):
    response.headers['Cache-Control'] = 'no-store'
    return await load_preferences('stock_analysis_watchlist', StockWatchlistPreferences)


@router.put('/watchlist')
async def put_watchlist(body: StockWatchlistPreferences):
    return await store_preferences('stock_analysis_watchlist', body)


class SavedStockQuestion(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


class SavedStockQuestions(BaseModel):
    items: list[SavedStockQuestion] = Field(max_length=200)

    @model_validator(mode='after')
    def unique_ids(self):
        if len({item.id for item in self.items}) != len(self.items):
            raise ValueError('Duplicate question id')
        return self


@router.get('/saved-questions/{scope}')
async def get_saved_questions(scope: Literal['stock', 'groups'], response: Response):
    response.headers['Cache-Control'] = 'no-store'
    return await load_preferences(f'stock_analysis_questions_{scope}', SavedStockQuestions)


@router.put('/saved-questions/{scope}')
async def put_saved_questions(scope: Literal['stock', 'groups'], body: SavedStockQuestions):
    return await store_preferences(f'stock_analysis_questions_{scope}', body)


GLOBAL_INDICATOR_IDS = frozenset(GLOBAL_INDICATOR_SYMBOLS)
GLOBAL_INDICATOR_LAYOUT_ID = 'stock_analysis_global_indicator_layout'


class GlobalIndicatorLayoutItem(BaseModel):
    id: str
    hidden: bool = False


class GlobalIndicatorLayout(BaseModel):
    items: list[GlobalIndicatorLayoutItem] = Field(max_length=len(GLOBAL_INDICATOR_IDS))

    @model_validator(mode='after')
    def validate_items(self):
        ids = {item.id for item in self.items}
        if len(ids) != len(self.items) or not ids <= GLOBAL_INDICATOR_IDS:
            raise ValueError('Global indicator IDs must be known and unique')
        return self


@router.get('/global-indicator-layout')
async def get_global_indicator_layout(response: Response):
    response.headers['Cache-Control'] = 'no-store'
    return await load_preferences(GLOBAL_INDICATOR_LAYOUT_ID, GlobalIndicatorLayout)


@router.put('/global-indicator-layout')
async def put_global_indicator_layout(body: GlobalIndicatorLayout):
    return await store_preferences(GLOBAL_INDICATOR_LAYOUT_ID, body)


class JournalFees(BaseModel):
    buy: float = Field(ge=0, lt=100, strict=True)
    sell: float = Field(ge=0, lt=100, strict=True)
    tax: float = Field(ge=0, lt=100, strict=True)

    @model_validator(mode='after')
    def validate_rates(self):
        if self.sell + self.tax >= 100:
            raise ValueError('Combined sale costs must be below 100%')
        return self


class JournalFeeSettings(BaseModel):
    items: JournalFees


@router.get('/trade-journal/fees/{market}')
async def get_journal_fees(market: Market, response: Response):
    response.headers['Cache-Control'] = 'no-store'
    return await load_preferences(f'fees:{market}', JournalFeeSettings, index=STOCK_INDICES['stock_analysis_trade_journal'])


@router.put('/trade-journal/fees/{market}')
async def put_journal_fees(market: Market, body: JournalFeeSettings):
    return await store_preferences(f'fees:{market}', body, index=STOCK_INDICES['stock_analysis_trade_journal'])
