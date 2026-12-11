"""Prepare local Python environments for scheduled task dependencies."""

import asyncio
import hashlib
import os
import shutil
import sys
from pathlib import Path

from packaging.requirements import Requirement

from config import INSTALL_DIR

_environment_lock = asyncio.Lock()


def normalize_requirements(value: str) -> str:
    requirements = []
    for line in value.splitlines():
        line = line.strip()
        if line and not line.startswith("#"):
            requirements.append(str(Requirement(line)))
    return "\n".join(requirements)


class PackageInstallError(ValueError):
    pass


async def _run_setup(*command: str):
    process = await asyncio.create_subprocess_exec(
        *command, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT,
        cwd=INSTALL_DIR, env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"},
    )
    try:
        output, _ = await process.communicate()
    finally:
        if process.returncode is None:
            process.kill()
            await process.wait()
    if process.returncode:
        raise PackageInstallError(output.decode("utf-8", errors="replace").strip()[-4000:])


async def task_python(requirements: str) -> str:
    if not requirements:
        return sys.executable

    fingerprint = f"{sys.executable}\n{sys.version}\n{requirements}"
    key = hashlib.sha256(fingerprint.encode()).hexdigest()
    environment = INSTALL_DIR / "scheduled-task-environments" / key
    executable = environment / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    marker = environment / ".ready"

    async with _environment_lock:
        if marker.is_file() and executable.is_file():
            return str(executable)

        if environment.exists():
            await asyncio.to_thread(shutil.rmtree, environment)

        await _run_setup(sys.executable, "-I", "-B", "-m", "venv", str(environment))
        await _run_setup(
            str(executable), "-I", "-B", "-m", "pip", "install",
            "--quiet", "--no-input", "--disable-pip-version-check", "--",
            *requirements.splitlines(),
        )
        marker.touch()
        return str(executable)
