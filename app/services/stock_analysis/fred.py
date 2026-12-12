import csv
from datetime import date
from io import BytesIO
from math import isfinite
from zipfile import ZipFile, is_zipfile

import httpx

FRED_CSV_URL = 'https://fred.stlouisfed.org/graph/fredgraph.csv'
FRED_CSV_TIMEOUT = httpx.Timeout(8, read=30)


def parse_fred_csv(content: bytes, codes: tuple[str, ...]) -> dict[str, dict[str, float]]:
    observations: dict[str, dict[str, float]] = {code: {} for code in codes}
    found_columns = set()

    def read_csv(data: bytes):
        rows = csv.DictReader(data.decode('utf-8-sig').splitlines())
        columns = observations.keys() & set(rows.fieldnames or [])
        found_columns.update(columns)
        for row in rows:
            for series in columns:
                raw = row[series]
                if raw not in (None, '', '.'):
                    value = float(raw)
                    if isfinite(value):
                        observations[series][date.fromisoformat(row['observation_date']).isoformat()] = value

    if is_zipfile(BytesIO(content)):
        with ZipFile(BytesIO(content)) as archive:
            for entry in archive.infolist():
                if entry.filename.endswith('.csv'):
                    read_csv(archive.read(entry))
    else:
        read_csv(content)

    if found_columns != set(observations):
        raise ValueError('FRED download is missing requested series')
    return observations


async def download_fred_csv(params: dict[str, str]) -> bytes:
    async with httpx.AsyncClient(timeout=FRED_CSV_TIMEOUT, follow_redirects=True) as client:
        response = await client.get(FRED_CSV_URL, params=params)
        response.raise_for_status()
        return response.content
