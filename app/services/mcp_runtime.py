"""Resolve app-managed runtimes for stdio MCP servers."""
import os
from pathlib import Path

from config import INSTALL_DIR


def bundled_runtime_bin(command: str) -> Path | None:
    runtime_dir = os.environ.get("VYACT_MCP_RUNTIME_DIR")
    if not runtime_dir:
        return None

    root = Path(runtime_dir)
    windows = os.name == "nt"
    node_dir = root / "node" if windows else root / "node" / "bin"
    if command in {"node", "npm", "npx"}:
        suffix = ".exe" if command == "node" else ".cmd"
        executable = node_dir / (command + suffix if windows else command)
    elif command in {"uv", "uvx"}:
        executable = root / "uv" / (command + ".exe" if windows else command)
    else:
        return None
    return executable if executable.is_file() else None


def resolve_stdio_runtime(command: str, args: list[str], env: dict[str, str]) -> tuple[str, list[str], dict[str, str]]:
    """Use packaged tools for bare commands and respect explicit executable paths."""
    command_name = command.lower().removesuffix(".cmd").removesuffix(".exe") if os.name == "nt" else command
    executable = bundled_runtime_bin(command_name)
    if executable is None:
        return command, args, env

    root = Path(os.environ["VYACT_MCP_RUNTIME_DIR"])
    node_dir = root / "node" if os.name == "nt" else root / "node" / "bin"
    data_dir = INSTALL_DIR / "mcp"
    child_env = dict(env)
    path_key = next((key for key in child_env if key.upper() == "PATH"), "PATH") if os.name == "nt" else "PATH"
    inherited_path = child_env.pop(path_key, os.environ.get("PATH", ""))
    child_env["PATH"] = os.pathsep.join(filter(None, (str(node_dir), str(root / "uv"), inherited_path)))
    child_env.setdefault("npm_config_cache", str(data_dir / "npm"))
    child_env.setdefault("UV_CACHE_DIR", str(data_dir / "uv-cache"))
    child_env.setdefault("UV_PYTHON_INSTALL_DIR", str(data_dir / "python"))
    child_env["PYTHONDONTWRITEBYTECODE"] = "1"

    if command_name in {"npm", "npx"}:
        # Start the CLI directly so Windows does not have to quote arguments through cmd.exe.
        modules_dir = root / "node" / ("node_modules" if os.name == "nt" else "lib/node_modules")
        cli = modules_dir / "npm" / "bin" / f"{command_name}-cli.js"
        node = bundled_runtime_bin("node")
        if node is not None and cli.is_file():
            return str(node), [str(cli), *args], child_env

    return str(executable), args, child_env
