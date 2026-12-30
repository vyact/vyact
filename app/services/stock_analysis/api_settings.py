"""Per-market external API adapters using the stock workspace's JSON contracts."""
import json
import re
from datetime import date
from dataclasses import dataclass
from typing import Annotated, Literal
from urllib.parse import parse_qsl, quote, urlencode, urlsplit, urlunsplit

import httpx
from elasticsearch import NotFoundError
from fastapi import HTTPException
from pydantic import AliasChoices, AliasGenerator, BaseModel, ConfigDict, Field, TypeAdapter, ValidationError, model_validator

from services.db import SETTINGS_INDEX, get_es
from services.stock_analysis.symbols import is_market_index, normalize_market_indices, normalize_stock, normalize_sector_map, public_symbol, symbol_market

EndpointKind = Literal['symbols', 'prices', 'chart', 'sparkline', 'marketIndices', 'sectorMap', 'quotes', 'earnings']
STOCK_SYMBOL_PATTERN = r'^(?:[A-Z0-9][A-Z0-9.-]{0,15}|\^(?:TNX|VIX|GSPC|IXIC|RUT|KS11|KQ11|N225|TWII|HSI)|(?:CL|GC|HG|ES|NQ|RTY|NIY)=F|DX-Y\.NYB)$'
TOKEN_PATTERN = re.compile(r'\{(symbols|symbol|market|language|period|interval|before|limit)\}')


class ApiEndpoint(BaseModel):
    url: str = Field(default='', max_length=4000)
    method: Literal['GET', 'POST'] = 'GET'
    body: dict = Field(default_factory=dict)

    @model_validator(mode='after')
    def validate_url(self):
        if self.url:
            if self.url.startswith('//') or '\\' in self.url or any(c.isspace() for c in self.url):
                raise ValueError('Invalid endpoint')
            parsed = urlsplit(self.url)
            if not parsed.scheme and not parsed.netloc and parsed.path:
                return self
            if parsed.scheme not in ('http', 'https') or not parsed.hostname or parsed.username or parsed.password:
                raise ValueError('Use an HTTP(S) URL without embedded credentials')
        return self


class ApiHeader(BaseModel):
    name: str = Field(pattern=r'^[A-Za-z0-9-]+$', max_length=100)
    value: str | None = Field(default=None, max_length=8000)

    @model_validator(mode='after')
    def validate_header(self):
        if self.name.lower() in ('host', 'content-length', 'connection', 'transfer-encoding') or any(character in (self.value or '') for character in ('\r', '\n')):
            raise ValueError('Invalid HTTP header')
        return self


class MarketApiSettings(BaseModel):
    model_config = ConfigDict(extra='forbid')
    baseUrl: str | None = Field(default=None, max_length=260)
    endpoints: dict[EndpointKind, ApiEndpoint] = Field(default_factory=dict)
    apiKey: str | None = Field(default=None, max_length=8000)
    clearApiKey: bool = False
    headers: list[ApiHeader] = Field(default_factory=list, max_length=64)
    headerName: str = Field(default='Authorization', pattern=r'^[A-Za-z0-9-]+$', max_length=100)
    keyPrefix: str = Field(default='Bearer ', max_length=100)

    @model_validator(mode='after')
    def validate_headers(self):
        if self.baseUrl:
            base = urlsplit(self.baseUrl)
            if (base.scheme not in ('http', 'https') or not base.hostname or '@' in base.netloc
                    or base.path not in ('', '/') or base.query or base.fragment or base.port == 0
                    or re.search(r'[\s\\{}?#]', self.baseUrl)):
                raise ValueError('Invalid base URL')
            self.baseUrl = self.baseUrl.rstrip('/')
        for endpoint in self.endpoints.values():
            if endpoint.url and not urlsplit(endpoint.url).scheme and not self.baseUrl:
                raise ValueError('A relative endpoint requires a base URL')
        names = [header.name.lower() for header in self.headers]
        if len(names) != len(set(names)):
            raise ValueError('Duplicate HTTP header')
        if any('\r' in value or '\n' in value for value in (self.apiKey or '', self.keyPrefix)):
            raise ValueError('Invalid header value')
        if self.headerName.lower() in ('host', 'content-length', 'connection', 'transfer-encoding'):
            raise ValueError('Reserved HTTP header')
        return self


class StockSymbolResponse(BaseModel):
    symbol: str = Field(pattern=STOCK_SYMBOL_PATTERN)
    name: str
    preferred: bool = False
    exchange: Literal['KOSPI', 'KOSDAQ'] | None = None


class ListedStockResponse(StockSymbolResponse):
    sectorId: int | None = Field(default=None, exclude_if=lambda v: v is None)
    sectorName: str | None = Field(default=None, exclude_if=lambda v: v is None)
    sectorNameEn: str | None = Field(default=None, exclude_if=lambda v: v is None)
    indices: list[Literal['KOSPI200', 'KOSDAQ150', 'MSCI']] = Field(default_factory=list)


    @model_validator(mode='before')
    @classmethod
    def optional_sector(cls, row):
        # Older providers can use unrelated fields with the same names.
        if not isinstance(row, dict) or not ('sectorId' in row or 'sectorName' in row or 'sectorNameEn' in row):
            return row
        sector_id = row.get('sectorId')
        names = {key: value.strip() for key in ('sectorName', 'sectorNameEn')
                 if isinstance(value := row.get(key), str) and value.strip()}
        if type(sector_id) is int and 0 < sector_id < 100_000_000 and names:
            return {**row, 'sectorName': None, 'sectorNameEn': None, **names}
        return {k: v for k, v in row.items() if k not in ('sectorId', 'sectorName', 'sectorNameEn')}


InvestorGroup = Literal['ind', 'for', 'ins', 'pen', 'itc', 'pef', 'fin', 'sur', 'bng', 'etc', 'cor', 'eor']


def price_aliases(keys: dict[str, str]) -> AliasGenerator:
    # Legacy provider fields win even when an unrelated short field is present.
    return AliasGenerator(validation_alias=lambda name: AliasChoices(name, keys[name]),
                          serialization_alias=keys.__getitem__)


class InvestorTradeResponse(BaseModel):
    model_config = ConfigDict(alias_generator=price_aliases({
        'buyVolume': 'bv', 'buyAmount': 'ba', 'sellVolume': 'sv', 'sellAmount': 'sa',
        'netVolume': 'nv', 'netAmount': 'na', 'averagePrice': 'ap',
    }))
    buyVolume: int | None = None
    buyAmount: int | None = None
    sellVolume: int | None = None
    sellAmount: int | None = None
    netVolume: int | None = None
    netAmount: int | None = None
    averagePrice: int | None = None


class PriceResponse(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, alias_generator=price_aliases({
        'day': 'd', 'open': 'o', 'high': 'h', 'low': 'l', 'close': 'c', 'volume': 'v',
        'upCnt': 'uc', 'downCnt': 'dc', 'flatCnt': 'fc', 'tradingValue': 'tv',
        'sharesOutstanding': 'so', 'marketCap': 'mc', 'loanBalanceVolume': 'lv',
        'loanBalanceAmount': 'la', 'changePercent': 'cp', 'investors': 'i',
    }))
    day: date
    open: float = Field(gt=0)
    high: float = Field(gt=0)
    low: float = Field(gt=0)
    close: float = Field(gt=0)
    volume: float | None = Field(default=None, ge=0)
    upCnt: int | None = Field(default=None, ge=0, le=65535)
    downCnt: int | None = Field(default=None, ge=0, le=65535)
    flatCnt: int | None = Field(default=None, ge=0, le=65535)
    tradingValue: float | None = Field(default=None, ge=0)
    sharesOutstanding: int | None = Field(default=None, gt=0)
    marketCap: float | None = Field(default=None, ge=0)
    loanBalanceVolume: int | None = Field(default=None, ge=0)
    loanBalanceAmount: float | None = Field(default=None, ge=0)
    changePercent: float | None = None
    investors: dict[InvestorGroup, InvestorTradeResponse] | None = None


CHART_LIMIT = 500
LEGACY_CHART_LIMIT = 1000
MAX_CHART_LIMIT = 2000
ChartInterval = Literal['1d', '1wk', '1mo', '1y']


class ChartPage(BaseModel):
    items: list[PriceResponse] = Field(max_length=MAX_CHART_LIMIT)
    hasMore: bool = Field(strict=True)


class StockQuoteResponse(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    symbol: str = Field(pattern=STOCK_SYMBOL_PATTERN)
    date: date
    price: float = Field(gt=0)
    change: float
    marketCap: float = Field(gt=0)


class IndexQuote(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    price: float
    changePercent: float


class InvestorFlows(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    foreign: float
    individual: float
    institution: float


class ReportCount(BaseModel):
    year: int
    quarter: int = Field(ge=1, le=4)
    count: int = Field(ge=0)


class KoreaSummary(BaseModel):
    k200: IndexQuote | None = None
    k200Future: IndexQuote | None = None
    flows: InvestorFlows | None = None
    reports: list[ReportCount]


class IndexResponse(BaseModel):
    koreaSummary: KoreaSummary | None = None
    model_config = ConfigDict(allow_inf_nan=False)
    symbol: str = Field(pattern=STOCK_SYMBOL_PATTERN)
    price: float | None
    change: float | None
    changePercent: float | None
    date: date | None
    closes: list[float]


class SectorStockResponse(StockSymbolResponse):
    industry: str | None = None
    regularPrice: float | None = Field(default=None, gt=0)
    regularChange: float | None = None
    quoteTime: str | None = None
    model_config = ConfigDict(allow_inf_nan=False)
    weight: float = Field(ge=0)
    change: float | None
    price: float | None


class SectorResponse(BaseModel):
    sectorId: int | None = Field(default=None, gt=0)
    stockCount: int | None = Field(default=None, ge=0)
    model_config = ConfigDict(allow_inf_nan=False)
    name: str
    weight: float = Field(ge=0)
    change: float | None
    stocks: list[SectorStockResponse]


class SectorIndexResponse(BaseModel):
    sectorId: int = Field(gt=0)
    name: str


class SectorMapResponse(BaseModel):
    sectorIndices: list[SectorIndexResponse] = Field(default_factory=list)
    session: Literal['regular', 'premarket'] | None = None
    quoteTime: str | None = None
    date: date
    quoteDate: date
    sectors: list[SectorResponse]


class EarningsResponse(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    frequency: Literal['yearly', 'quarterly']
    period: date
    fiscalYear: int = Field(ge=1900, le=2200)
    fiscalQuarter: int | None = Field(default=None, ge=1, le=4)
    currency: Literal['KRW']
    source: Literal['DART']
    preliminary: bool
    originLink: str | None = None
    receiptDate: date | None = None
    values: dict[Literal['revenue', 'operatingIncome', 'netIncome', 'netIncomeParent', 'costOfSales'], float | None]


RESPONSE_ADAPTERS = {
    'earnings': TypeAdapter(Annotated[list[EarningsResponse], Field(max_length=20)]),
    'quotes': TypeAdapter(list[StockQuoteResponse]),
    'symbols': TypeAdapter(list[ListedStockResponse]),
    'chart': TypeAdapter(ChartPage),
    'prices': TypeAdapter(list[PriceResponse]),
    'sparkline': TypeAdapter(Annotated[list[Annotated[float, Field(gt=0)]], Field(max_length=20)], config=ConfigDict(allow_inf_nan=False)),
    'marketIndices': TypeAdapter(list[IndexResponse]),
    'sectorMap': TypeAdapter(SectorMapResponse),
}


async def load_api_settings(market: str) -> MarketApiSettings:
    es = get_es()
    try:
        result = await es.get(index=SETTINGS_INDEX, id=f'stock_api:{market}')
        return MarketApiSettings.model_validate(result['_source']['value'])
    except NotFoundError:
        return MarketApiSettings()
    finally:
        await es.close()


def public_settings(settings: MarketApiSettings) -> dict:
    return {**settings.model_dump(exclude={'apiKey', 'clearApiKey', 'headers'}), 'hasApiKey': bool(settings.apiKey),
            'headers': [{'name': header.name, 'hasValue': bool(header.value)} for header in settings.headers]}


def resolve_api_secrets(settings: MarketApiSettings, previous: MarketApiSettings) -> MarketApiSettings:
    settings = settings.model_copy(deep=True)
    settings.apiKey = '' if settings.clearApiKey else settings.apiKey if settings.apiKey is not None else previous.apiKey
    previous_headers = {header.name.lower(): header.value for header in previous.headers}
    for header in settings.headers:
        if header.value is None:
            if header.name.lower() not in previous_headers:
                raise HTTPException(422, 'missing_header_value')
            header.value = previous_headers[header.name.lower()]
    settings.clearApiKey = False
    return settings


async def save_api_settings(market: str, settings: MarketApiSettings) -> dict:
    settings = resolve_api_secrets(settings, await load_api_settings(market))
    es = get_es()
    try:
        key = f'stock_api:{market}'
        await es.index(index=SETTINGS_INDEX, id=key, document={'key': key, 'value': settings.model_dump()}, refresh='wait_for')
    finally:
        await es.close()
    return public_settings(settings)


async def delete_api_key(market: str) -> dict:
    es = get_es()
    try:
        # Update only the saved key; preserve endpoints, headers and other settings.
        await es.update(index=SETTINGS_INDEX, id=f'stock_api:{market}', doc={'value': {'apiKey': ''}}, refresh='wait_for')
    except NotFoundError:
        pass
    finally:
        await es.close()
    return public_settings(await load_api_settings(market))


def render_template(value, tokens: dict, *, url: bool = False):
    if isinstance(value, str):
        def replace_token(match):
            token = tokens.get(match[1])
            if token is None:
                return match[0]
            return quote(token, safe='') if url else token
        return TOKEN_PATTERN.sub(replace_token, value)
    if isinstance(value, dict):
        return {key: render_template(item, tokens) for key, item in value.items()}
    if isinstance(value, list):
        return [render_template(item, tokens) for item in value]
    return value


def build_api_request(endpoint: ApiEndpoint, kind: EndpointKind, tokens: dict[str, str]) -> tuple[str, dict]:
    keys = ('symbol', 'period', 'interval') if kind in ('prices', 'sparkline') else ('market', 'language')
    if kind == 'chart':
        keys = ('symbol', 'interval', 'before', 'limit')
    if kind == 'earnings':
        keys = ('symbol', 'market')
    if kind == 'quotes':
        keys = ('symbols', 'market')
    if kind == 'sparkline' and tokens.get('symbols'):
        keys = ('symbols', 'period', 'interval')
    parts = urlsplit(render_template(endpoint.url, tokens, url=True))
    query = parse_qsl(parts.query, keep_blank_values=True)
    query_keys = {key for key, _ in query}
    query = [(key, tokens[key] if key in keys else value) for key, value in query]
    url_tokens = set(TOKEN_PATTERN.findall(endpoint.url))
    body = render_template(endpoint.body, tokens)
    body_tokens = set(TOKEN_PATTERN.findall(json.dumps(endpoint.body)))
    for key in keys:
        if endpoint.method == 'GET':
            if key not in query_keys and key not in url_tokens:
                query.append((key, tokens[key]))
        elif key in body or (key not in query_keys and key not in url_tokens and key not in body_tokens):
            body[key] = tokens[key].split(',') if key == 'symbols' else tokens[key]
    if kind == 'chart' and not tokens['before']:
        query = [(key, value) for key, value in query if key != 'before']
        body.pop('before', None)
    url = urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(query), parts.fragment))
    return url, {'json': body} if endpoint.method == 'POST' else {}


class ApiValidationRequest(BaseModel):
    settings: MarketApiSettings
    before: date | None = None
    limit: int = Field(default=CHART_LIMIT, ge=1, le=MAX_CHART_LIMIT)
    symbol: str | None = Field(default=None, pattern=STOCK_SYMBOL_PATTERN)
    symbols: list[Annotated[str, Field(pattern=STOCK_SYMBOL_PATTERN)]] | None = Field(default=None, min_length=1, max_length=100)
    language: str = Field(default='en', max_length=35)
    period: str | None = Field(default=None, min_length=1, max_length=24, pattern=r'^[A-Za-z0-9_-]+$')
    interval: str | None = Field(default=None, min_length=1, max_length=24, pattern=r'^[A-Za-z0-9_-]+$')


def vyvow_endpoint(settings: MarketApiSettings, kind: EndpointKind) -> bool:
    endpoint = settings.endpoints.get(kind)
    if not endpoint or endpoint.method != 'GET':
        return False
    url = urlsplit(endpoint.url)
    host = url.hostname or urlsplit(settings.baseUrl or '').hostname or ''
    route = 'sector-map' if kind == 'sectorMap' else kind
    return (host in ('localhost', '127.0.0.1', '::1', 'vyvow.com') or host.endswith('.vyvow.com')) and (
        not url.query and url.path == f'/api/vyact/stock-analysis/{route}')


SECTOR_TAG = re.compile(r'W/"vyact-[0-9a-f]{64}"')


@dataclass
class SectorValidation:
    previous: str | None
    etag: str | None = None
    unchanged: bool = False


COMPACT_KEYS = {
    's': 'symbol', 'n': 'name', 'pf': 'preferred', 'e': 'exchange', 'ix': 'indices',
    'id': 'sectorId', 'sn': 'sectorName', 'se': 'sectorNameEn', 'w': 'weight',
    'p': 'price', 'c': 'change', 'mc': 'marketCap', 'd': 'date', 'qd': 'quoteDate',
    'sc': 'sectors', 'st': 'stocks', 'si': 'sectorIndices',
}


def expand_market_keys(row: dict) -> dict:
    # Full-name providers may use id, s, etc. for unrelated metadata.
    if 'symbol' in row or 'name' in row or 'sectors' in row:
        return row
    return {COMPACT_KEYS.get(key, key): value for key, value in row.items()
            if key not in COMPACT_KEYS or COMPACT_KEYS[key] not in row}


@dataclass
class ApiResult:
    data: list | dict
    status: int


class ApiValidationFailure(Exception):
    def __init__(self, code: str, status: int | None = None, fields: list[str] | None = None):
        super().__init__(code)
        self.code = code
        self.status = status
        self.fields = fields or []


async def execute_api_request(settings: MarketApiSettings, market: str, kind: EndpointKind, *,
                              symbol: str = '', language: str = 'en', period: str | None = None,
                              interval: str | None = None, symbols: list[str] | None = None,
                              before: date | None = None, limit: int = CHART_LIMIT,
                              validation: SectorValidation | None = None) -> ApiResult:
    endpoint = settings.endpoints.get(kind)
    if endpoint is None or not endpoint.url.strip():
        raise ApiValidationFailure('url_required')
    tokens = {'market': market, 'symbol': public_symbol(symbol), 'language': language,
              'period': period or ('3mo' if kind == 'sparkline' else 'max' if is_market_index(symbol) else '10y'), 'interval': interval or '1d'}
    if kind == 'chart':
        tokens.update(before=before.isoformat() if before else '', limit=str(limit))
    if symbols is not None:
        tokens['symbols'] = ','.join(dict.fromkeys(public_symbol(item) for item in symbols))
    headers = {header.name: header.value or '' for header in settings.headers}
    if settings.apiKey:
        headers = {name: value for name, value in headers.items() if name.lower() != settings.headerName.lower()}
        headers[settings.headerName] = settings.keyPrefix + settings.apiKey
    if validation and (not vyvow_endpoint(settings, kind) or 'if-none-match' in map(str.lower, headers)):
        validation = None
    if validation and SECTOR_TAG.fullmatch(validation.previous or ''):
        headers['If-None-Match'] = validation.previous
    try:
        async with httpx.AsyncClient(timeout=30, follow_redirects=False, trust_env=False) as client:
            if not urlsplit(endpoint.url).scheme:
                endpoint = endpoint.model_copy(update={'url': f"{settings.baseUrl}/{endpoint.url.lstrip('/')}"})
            url, payload = build_api_request(endpoint, kind, tokens)
            response = await client.request(endpoint.method, url, headers=headers, **payload)
            if validation:
                tag = response.headers.get('etag', '')
                if SECTOR_TAG.fullmatch(tag):
                    validation.etag = tag
                    if response.status_code == 304 and tag == headers.get('If-None-Match'):
                        validation.unchanged = True
                        return ApiResult({}, 304)
            response.raise_for_status()
    except httpx.TimeoutException as exc:
        raise ApiValidationFailure('timeout') from exc
    except httpx.HTTPStatusError as exc:
        raise ApiValidationFailure('http_error', exc.response.status_code) from exc
    except (httpx.RequestError, httpx.InvalidURL, UnicodeError) as exc:
        raise ApiValidationFailure('connection_error') from exc
    try:
        if kind in ('symbols', 'sectorMap', 'quotes'):
            payload = response.json(object_hook=expand_market_keys)
        else:
            payload = response.json()
    except ValueError as exc:
        raise ApiValidationFailure('invalid_json', response.status_code) from exc
    adapter = (TypeAdapter(dict[str, Annotated[list[Annotated[float, Field(gt=0)]], Field(max_length=20)]],
                           config=ConfigDict(allow_inf_nan=False))
               if kind == 'sparkline' and symbols is not None else RESPONSE_ADAPTERS[kind])
    try:
        result = adapter.validate_python(payload)
    except ValidationError as exc:
        fields = ['.'.join(str(part) for part in error['loc']) or '$' for error in exc.errors()[:5]]
        raise ApiValidationFailure('invalid_schema', response.status_code, fields) from exc
    normalized = json.loads(adapter.dump_json(result, exclude_unset=kind in ('prices', 'chart')))
    if kind == 'sparkline' and symbols is not None:
        expected = {public_symbol(item) for item in symbols}
        normalized = {public_symbol(key): value for key, value in normalized.items()}
        if set(normalized) != expected:
            raise ApiValidationFailure('invalid_schema', response.status_code, ['symbols'])
    if kind == 'quotes':
        normalized = [normalize_stock(quote) for quote in normalized]
        codes = [quote['symbol'] for quote in normalized]
        if len(codes) != len(set(codes)) or not set(codes).issubset(set(symbols or [])):
            raise ApiValidationFailure('invalid_schema', response.status_code, ['symbol'])
    if kind == 'symbols':
        normalized = [normalize_stock(stock) for stock in normalized]
        symbols = [stock['symbol'] for stock in normalized]
        if len(symbols) != len(set(symbols)):
            raise ApiValidationFailure('invalid_schema', response.status_code, ['symbol'])
    elif kind == 'marketIndices':
        normalized = normalize_market_indices(normalized)
        for row in normalized:
            if row['koreaSummary'] is None:
                row.pop('koreaSummary')
    elif kind == 'sectorMap':
        normalized = normalize_sector_map(normalized)
    if kind in ('prices', 'chart'):
        rows = normalized if kind == 'prices' else normalized['items']
        if kind == 'chart' and (len(rows) > limit or (not rows and normalized['hasMore'])):
            raise ApiValidationFailure('invalid_schema', response.status_code, ['items'])
        for row in rows:
            row.setdefault('volume', None)
            investors = {group: {key: value for key, value in trade.items() if value is not None}
                         for group, trade in (row.get('investors') or {}).items()}
            investors = {group: trade for group, trade in investors.items() if trade}
            if investors:
                row['investors'] = investors
            else:
                row.pop('investors', None)
        days = [row['day'] for row in rows]
        if days != sorted(set(days)) or (kind == 'chart' and days and before and days[-1] >= before.isoformat()):
            raise ApiValidationFailure('invalid_dates', response.status_code)
    return ApiResult(normalized, response.status_code)


async def custom_data(market: str, kind: EndpointKind, *, symbol: str = '', language: str = 'en', symbols: list[str] | None = None,
                      interval: str | None = None, before: date | None = None, limit: int = CHART_LIMIT,
                      settings: MarketApiSettings | None = None, period: str | None = None,
                      validation: SectorValidation | None = None):
    settings = settings or await load_api_settings(market)
    endpoint = settings.endpoints.get(kind)
    if endpoint is None or not endpoint.url.strip():
        return None

    async def fetch_page(size: int):
        return (await execute_api_request(settings, market, kind, symbol=symbol, language=language, symbols=symbols,
                                          interval=interval, before=before, limit=size, period=period, validation=validation)).data

    try:
        try:
            return await fetch_page(limit)
        except ApiValidationFailure as error:
            if kind != 'chart' or limit <= LEGACY_CHART_LIMIT or error.status not in (400, 422):
                raise
            return await fetch_page(LEGACY_CHART_LIMIT)
    except Exception as exc:
        # Never expose credentials, URLs, request bodies, or provider responses.
        raise HTTPException(502, 'custom_stock_api_failed') from exc


async def validate_api_settings(market: str, kind: EndpointKind, draft: ApiValidationRequest) -> dict:
    endpoint = draft.settings.endpoints.get(kind)
    if endpoint is None or not endpoint.url.strip():
        return {'ok': False, 'code': 'url_required', 'status': None, 'fields': []}
    settings = resolve_api_secrets(draft.settings, await load_api_settings(market))
    symbol = draft.symbol or ({'KR': '005930', 'JP': '7203.T'}.get(market, 'AAPL'))
    try:
        result = await execute_api_request(settings, market, kind, symbol=symbol, language=draft.language, period=draft.period, interval=draft.interval,
                                           before=draft.before, limit=draft.limit, symbols=draft.symbols or ([symbol] if kind == 'quotes' else None))
    except ApiValidationFailure as exc:
        return {'ok': False, 'code': exc.code, 'status': exc.status, 'fields': exc.fields}
    if kind == 'chart':
        count = len(result.data['items'])
    elif kind == 'sectorMap':
        count = sum(len(sector['stocks']) for sector in result.data['sectors'])
    elif kind == 'marketIndices':
        count = sum(item['price'] is not None for item in result.data)
    else:
        count = len(result.data)
    return {'ok': True, 'code': 'valid' if count else 'empty', 'status': result.status, 'count': count, 'fields': []}
