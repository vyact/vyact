"""
es_native.py — Docker 없이 Elasticsearch 바이너리를 직접 설치/실행한다.

Docker가 보안정책(EDR·가상화 차단 등)에 막히는 환경을 위한 대안.
지원: Windows(x86_64), Apple Silicon macOS(arm64), Linux(x86_64).

흐름:
  1. OS 감지 → 해당 아티팩트 URL 결정
  2. zip/tar.gz 다운로드 (~/.vyact/es_download)
  3. 압축 해제 → ~/.vyact/elasticsearch-<ver>/
  4. config/elasticsearch.yml 에 path.data/logs, security off, single-node, 포트 주입
  5. nori(한국어 분석기) 플러그인 설치
  6. 백그라운드 실행
  7. Vyact 세션 소유권 기록 (로그인 자동실행 등록 없음)
  8. 포트 응답 대기

각 단계는 (진행률, 메시지, level) 을 yield 한다.
"""
import asyncio
import os
import platform
import shutil
import sys
from pathlib import Path
from typing import AsyncGenerator

import httpx

from config import INSTALL_DIR
from config.models import ES_VERSION, ES_DOWNLOAD_BASE, ES_ARTIFACTS
from services.db import ES_PORT, ES_TRANSPORT_PORT
from services.es_distribution import detect_platform, extract, PLUGINS, DISK_WATERMARKS
from services.es_lifecycle import ElasticsearchLifecycle, read_json
from services.shutdown_guard import protected
from logger import get_logger

logger = get_logger(__name__)

ES_HOME = INSTALL_DIR / f"elasticsearch-{ES_VERSION}"
ES_DATA = INSTALL_DIR / "data"
ES_LOGS = INSTALL_DIR / "logs"
DOWNLOAD_DIR = INSTALL_DIR / "es_download"
ES_INSTALL_COMPLETE = ES_HOME / ".vyact_install_complete"
ES_HEAP_SIZE_MB = 512  # Match the bundled Docker configuration; leave RAM for models.


def is_native_supported() -> bool:
    return detect_platform() is not None


def _es_binary() -> Path:
    """OS별 elasticsearch 실행 파일 경로."""
    if platform.system() == "Windows":
        return ES_HOME / "bin" / "elasticsearch.bat"
    return ES_HOME / "bin" / "elasticsearch"


def _es_plugin_binary() -> Path:
    if platform.system() == "Windows":
        return ES_HOME / "bin" / "elasticsearch-plugin.bat"
    return ES_HOME / "bin" / "elasticsearch-plugin"


@protected("installation")
def _write_es_config():
    """elasticsearch.yml 에 vyact 설정 주입."""
    cfg = ES_HOME / "config" / "elasticsearch.yml"
    ES_DATA.mkdir(parents=True, exist_ok=True)
    ES_LOGS.mkdir(parents=True, exist_ok=True)
    # 경로는 OS 구분자 이슈를 피하려 forward slash 사용 (ES가 양쪽 다 허용)
    data_path = str(ES_DATA).replace("\\", "/")
    logs_path = str(ES_LOGS).replace("\\", "/")
    lines = [
        "# ── vyact auto-config ──",
        "cluster.name: vyact-es",
        "node.name: vyact-node",
        *(f"{key}: {value}" for key, value in DISK_WATERMARKS.items()),
        f"path.data: {data_path}",
        f"path.logs: {logs_path}",
        "network.host: 127.0.0.1",
        f"http.port: {ES_PORT}",
        f"transport.port: {ES_TRANSPORT_PORT}",
        "discovery.type: single-node",
        "xpack.security.enabled: false",
        "xpack.security.http.ssl.enabled: false",
        "xpack.security.transport.ssl.enabled: false",
        "",
    ]
    cfg.write_text("\n".join(lines), encoding="utf-8")
    # Elasticsearch's server default reserves half of all RAM. On a desktop it
    # shares memory with the embedding, speech and chat models.
    jvm_options_dir = ES_HOME / "config" / "jvm.options.d"
    jvm_options_dir.mkdir(parents=True, exist_ok=True)
    (jvm_options_dir / "vyact.options").write_text(
        f"-Xms{ES_HEAP_SIZE_MB}m\n-Xmx{ES_HEAP_SIZE_MB}m\n", encoding="utf-8",
    )


async def _already_running() -> bool:
    try:
        async with httpx.AsyncClient(timeout=3) as client:
            r = await client.get(f"http://127.0.0.1:{ES_PORT}")
            return r.status_code == 200
    except Exception:
        return False


async def _download(url: str, dest: Path) -> AsyncGenerator[tuple, None]:
    """스트리밍 다운로드하며 진행률(5~55%)을 yield."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    async with httpx.AsyncClient(timeout=None, follow_redirects=True) as client:
        async with client.stream("GET", url) as resp:
            resp.raise_for_status()
            total = int(resp.headers.get("content-length", 0))
            got = 0
            last_pct = 0
            with open(dest, "wb") as f:
                async for chunk in resp.aiter_bytes(chunk_size=1 << 20):
                    f.write(chunk)
                    got += len(chunk)
                    if total:
                        pct = 5 + int(got / total * 50)  # 5→55
                        if pct >= last_pct + 5:
                            last_pct = pct
                            mb = got / (1024 * 1024)
                            tmb = total / (1024 * 1024)
                            yield (pct, f"다운로드 중... {mb:.0f}/{tmb:.0f} MB", "info")
    yield (55, "다운로드 완료", "ok")


@protected("installation")
def _extract(archive: Path, kind: str):
    """zip/tar.gz 를 INSTALL_DIR 에 풀면 elasticsearch-<ver>/ 폴더가 생긴다."""
    if ES_HOME.exists():
        shutil.rmtree(ES_HOME)
    extract(archive, kind, INSTALL_DIR)


@protected("installation")
async def _start_es_background():
    """Start ES under the desktop session; never register login autostart."""
    lifecycle = ElasticsearchLifecycle(INSTALL_DIR, ES_PORT)
    await asyncio.to_thread(lifecycle.start_native, ES_HOME)


async def install_native_es() -> AsyncGenerator[tuple, None]:
    """설치형 ES 전체 설치 파이프라인. (progress, message, level) 을 yield."""
    plat = detect_platform()
    if plat is None:
        yield (0, "설치형 ES는 Windows, Apple Silicon Mac 및 Linux x64에서 지원됩니다. Docker를 사용하세요.", "error")
        return

    # 이미 떠 있으면 스킵
    if await _already_running():
        logger.info(f"Elasticsearch가 이미 실행 중입니다(포트 {ES_PORT}).")
        yield (100, f"Elasticsearch가 이미 실행 중입니다(포트 {ES_PORT}).", "ok")
        return

    # A migrated installation has its own validated data directory. Never rewrite it
    # to point back to the original pre-upgrade store during setup retries.
    lifecycle = ElasticsearchLifecycle(INSTALL_DIR, ES_PORT)
    selection = read_json(lifecycle.selection_file) or {}
    if selection.get("mode") == "native" and selection.get("home") != str(ES_HOME.resolve()):
        await asyncio.to_thread(lifecycle.start)
        async for event in _wait_for_native():
            yield event
        return

    # 이미 설치돼 있으면 다운로드/해제 스킵하고 실행만
    filename, kind = ES_ARTIFACTS[plat]
    if _es_binary().exists() and ES_INSTALL_COMPLETE.exists():
        logger.info("기존 설치 감지됨 — 다운로드를 건너뜁니다.")
        yield (60, "기존 설치 감지됨 — 다운로드를 건너뜁니다.", "ok")
    else:
        url = f"{ES_DOWNLOAD_BASE}/{filename}"
        yield (5, f"Elasticsearch {ES_VERSION} 다운로드 시작...", "info")
        archive = DOWNLOAD_DIR / filename
        try:
            async for ev in _download(url, archive):
                yield ev
        except Exception as e:
            logger.error(f"다운로드 실패: {e}")
            yield (0, f"다운로드 실패: {e}", "error")
            return

        logger.info("압축 해제 중...")
        yield (58, "압축 해제 중...", "info")
        try:
            # 중단된 압축 해제 결과는 완전한 설치로 간주하지 않는다.
            await asyncio.get_event_loop().run_in_executor(None, _extract, archive, kind)
            if not _es_binary().exists():
                raise RuntimeError("Elasticsearch binary is missing after extraction")
            ES_INSTALL_COMPLETE.touch()
        except Exception as e:
            logger.error(f"압축 해제 실패: {e}")
            yield (0, f"압축 해제 실패: {e}", "error")
            return
        # 다운로드 파일 정리
        try:
            archive.unlink()
        except Exception:
            pass

    # 설정 주입
    logger.info("설정 파일 구성 중 (포트/경로/보안)...")
    yield (65, "설정 파일 구성 중 (포트/경로/보안)...", "info")
    try:
        _write_es_config()
    except Exception as e:
        logger.error(f"설정 실패: {e}")
        yield (0, f"설정 실패: {e}", "error")
        return

    # 다국어 RAG 분석 플러그인 설치. 영어·프랑스어·스페인어·태국어는 ES 내장 analyzer다.
    analysis_plugins = PLUGINS
    logger.info("다국어 분석기 설치 중: %s", ", ".join(analysis_plugins))
    yield (72, "다국어 검색 분석기 설치 중...", "info")
    try:
        plugin = _es_plugin_binary()
        if platform.system() != "Windows":
            os.chmod(plugin, 0o755)
        proc = await asyncio.create_subprocess_exec(
            str(plugin), "install", "--batch", *analysis_plugins,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL,
        )
        await proc.wait()
        # 이미 설치돼 있으면 non-zero 나올 수 있으나 치명적 아님
    except Exception as e:
        logger.error(f"분석기 설치 경고: {e}")
        yield (72, f"분석기 설치 경고: {e}", "info")

    # 기동
    logger.info("Elasticsearch 시작 중...")
    yield (85, "Elasticsearch 시작 중...", "info")
    try:
        await _start_es_background()
    except Exception as e:
        logger.error(f"시작 실패: {e}")
        yield (0, f"시작 실패: {e}", "error")
        return

    async for event in _wait_for_native():
        yield event


async def _wait_for_native() -> AsyncGenerator[tuple, None]:
    # 응답 대기 (최대 ~120초 — 첫 기동은 JVM 부팅에 시간 걸림)
    logger.info("기동 대기 중... (최초 실행은 1~2분 걸릴 수 있음)")
    yield (88, "기동 대기 중... (최초 실행은 1~2분 걸릴 수 있음)", "info")
    for i in range(40):
        await asyncio.sleep(3)
        if await _already_running():
            yield (100, f"Elasticsearch 준비 완료 (포트 {ES_PORT})", "ok")
            return
    logger.error("Elasticsearch 기동 확인 시간 초과")
    yield (0, "Elasticsearch 기동 확인 시간이 초과되었습니다.", "error")
