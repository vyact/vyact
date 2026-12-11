import os
from pathlib import Path
import sys

import pytest

from services import mcp_runtime


@pytest.fixture
def bundled_mcp_runtime(tmp_path, monkeypatch):
    root = tmp_path / "resources" / "mcp-runtime"
    node_bin = root / "node" if os.name == "nt" else root / "node" / "bin"
    node_bin.mkdir(parents=True)
    (node_bin / ("node.exe" if os.name == "nt" else "node")).touch()
    (node_bin / ("npx.cmd" if os.name == "nt" else "npx")).touch()
    npm_cli = root / "node" / ("node_modules" if os.name == "nt" else "lib/node_modules") / "npm/bin/npx-cli.js"
    npm_cli.parent.mkdir(parents=True)
    npm_cli.touch()
    monkeypatch.setenv("VYACT_MCP_RUNTIME_DIR", str(root))
    monkeypatch.setattr(mcp_runtime, "INSTALL_DIR", tmp_path / "data")
    return root, node_bin, npm_cli


def test_npx_runs_bundled_node_and_leaves_package_data_outside_resources(bundled_mcp_runtime):
    root, node_bin, npm_cli = bundled_mcp_runtime
    args = ["-y", "@koreainvestment/kis-trading-mcp"]
    cmd, argv, env = mcp_runtime.resolve_stdio_runtime("npx", args, {"PATH": "/custom", "ENV": "paper"})

    assert Path(cmd).parent == node_bin
    assert argv == [str(npm_cli), *args]
    assert env["PATH"].split(os.pathsep) == [str(node_bin), str(root / "uv"), "/custom"]
    assert Path(env["npm_config_cache"]).is_relative_to(mcp_runtime.INSTALL_DIR)
    assert Path(env["UV_PYTHON_INSTALL_DIR"]).is_relative_to(mcp_runtime.INSTALL_DIR)
    assert env["ENV"] == "paper"


@pytest.mark.parametrize("command", [sys.executable, "my-mcp-server"])
def test_unmanaged_commands_keep_their_existing_environment(bundled_mcp_runtime, command):
    env = {"PATH": "/custom", "TOKEN": "example"}
    args = ["--stdio"]
    assert mcp_runtime.resolve_stdio_runtime(command, args, env) == (command, args, env)


def test_unbundled_development_uses_system_npx(monkeypatch):
    monkeypatch.delenv("VYACT_MCP_RUNTIME_DIR", raising=False)
    assert mcp_runtime.resolve_stdio_runtime("npx", [], {}) == ("npx", [], {})
