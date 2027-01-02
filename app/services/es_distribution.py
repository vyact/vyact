"""Shared native distribution settings. No third-party imports during desktop startup."""
import platform
import tarfile
import zipfile

GIB = 1024 ** 3
DISK_RESERVE_GIB = 10
WATERMARK_PREFIX = 'cluster.routing.allocation.disk.watermark.'
DISK_WATERMARKS = {
    WATERMARK_PREFIX + 'low': f'{DISK_RESERVE_GIB}gb',
    WATERMARK_PREFIX + 'high': '5gb',
    WATERMARK_PREFIX + 'flood_stage': '2gb',
}

PLUGINS = ("analysis-nori", "analysis-kuromoji", "analysis-smartcn", "analysis-icu")


def detect_platform() -> str | None:
    """지원 플랫폼 키 반환. 미지원이면 None."""
    system = platform.system()
    machine = platform.machine().lower()
    if system == "Windows":
        return "windows"
    if system == "Darwin" and machine in ("arm64", "aarch64"):
        return "darwin-arm64"
    if system == "Linux" and machine in ("x86_64", "amd64"):
        return "linux-x86_64"
    # Intel Mac / Linux ARM 등은 설치형 미지원 (Docker 권장)
    return None


def extract(archive, kind, destination):
    if kind == "zip":
        with zipfile.ZipFile(archive) as bundle:
            bundle.extractall(destination)
    else:
        with tarfile.open(archive, "r:gz") as bundle:
            bundle.extractall(destination, filter="data")
