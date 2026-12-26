import asyncio
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import AsyncMock, patch
from services import pinned_runtime as runtime


class PinnedRuntimeTests(unittest.TestCase):
    def test_manifest_contains_only_versioned_assets_with_checksums(self):
        manifest = runtime.runtime_manifest()
        self.assertNotIn('reviewed_platforms', manifest)
        for name in ('llama.cpp', 'llama-swap', 'omlx'):
            for asset in manifest[name]['assets'].values():
                self.assertNotIn('latest', asset['url'])
                self.assertIn('/releases/download/', asset['url'])
                self.assertEqual(len(asset['sha256']), 64)

    def test_pin_change_alone_offers_update_without_review_metadata(self):
        for target, expected in [("v1", False), ("v2", True)]:
            with patch.object(runtime, "runtime_manifest", return_value={"omlx": {"version": target}}), \
                 patch.object(runtime, "installed_runtime", return_value={"omlx": {"version": "v1"}}):
                self.assertEqual(bool(runtime.pinned_updates(["omlx"])), expected)

    def test_archive_traversal_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            archive = root / 'bad.zip'
            with zipfile.ZipFile(archive, 'w') as bundle:
                bundle.writestr('../escape', 'bad')
            with self.assertRaisesRegex(RuntimeError, 'Unsafe'):
                runtime._extract(archive, root / 'output')
            self.assertFalse((root / 'escape').exists())

    def test_publication_is_atomic_on_success_failure_and_cancellation(self):
        for failure in (None, RuntimeError('checksum mismatch'), asyncio.CancelledError()):
            async def download(asset, target):
                if 'swap' in asset['url'] and failure is not None:
                    raise failure
                name = 'llama-swap' if 'swap' in asset['url'] else 'llama-server'
                with zipfile.ZipFile(target, 'w') as bundle:
                    bundle.writestr('bin/' + name, 'binary')
            with tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                previous = {'llama.cpp': {'version': 'old', 'executable': 'old/bin'}}
                (root / 'installed-versions.json').write_text(json.dumps(previous))
                with patch.object(runtime, 'RUNTIME_ROOT', root), \
                     patch.object(runtime, 'platform_key', return_value='Darwin-arm64'), \
                     patch.object(runtime.platform, 'system', return_value='Darwin'), \
                     patch.object(runtime, '_download', side_effect=download), \
                     patch.object(runtime, 'run_install_command', new=AsyncMock(return_value=0)):
                    if failure is not None:
                        with self.assertRaises(type(failure)):
                            asyncio.run(runtime.install_pinned_components(['llama.cpp', 'llama-swap']))
                        self.assertEqual(runtime.installed_runtime(), previous)
                        self.assertEqual(list((root / 'versions').iterdir()), [])
                    else:
                        asyncio.run(runtime.install_pinned_components(['llama.cpp', 'llama-swap']))
                        self.assertEqual(runtime.installed_runtime()['llama.cpp']['version'], runtime.runtime_manifest()['llama.cpp']['version'])
                        self.assertEqual(runtime.managed_executable('llama-swap').name, 'llama-swap')

    def test_omlx_bootstraps_verified_pip_in_private_environment(self):
        async def run(command, *args, **kwargs):
            if "venv" in command:
                binary = Path(command[-1]) / "bin" / "omlx"
                binary.parent.mkdir()
                binary.touch()
            return 0

        with (tempfile.TemporaryDirectory() as directory,
              patch.object(runtime, "RUNTIME_ROOT", Path(directory)),
              patch.object(runtime, "platform_key", return_value="Darwin-arm64"),
              patch.object(runtime.platform, "mac_ver", return_value=("15.0", (), "")),
              patch.object(runtime, "_download", new_callable=AsyncMock) as download,
              patch.object(runtime, "run_install_command", side_effect=run) as command):
            asyncio.run(runtime.install_pinned_components(["omlx"]))
            pip_asset = runtime.runtime_manifest()["omlx"]["pip"]
            self.assertEqual(download.await_args_list[1].args[0], pip_asset)
            create, bootstrap, install, verify = [call.args[0] for call in command.await_args_list]
            self.assertEqual(bootstrap[0], str(Path(create[-1]) / "bin" / "python"))
            self.assertEqual(bootstrap[0], install[0])
            self.assertIn("--no-index", bootstrap)
            self.assertEqual(Path(bootstrap[-1]).name, Path(pip_asset["url"]).name)
            self.assertTrue(Path(install[-1]).name.startswith("omlx-"))
            self.assertEqual(verify[-1], "--version")

    def test_download_rejects_wrong_checksum(self):
        class Response:
            status_code = 200
            async def __aenter__(self): return self
            async def __aexit__(self, *args): pass
            def raise_for_status(self): pass
            async def aiter_bytes(self): yield b'wrong bytes'
        class Client(Response):
            def stream(self, *args): return Response()
        with tempfile.TemporaryDirectory() as directory, \
             patch.object(runtime.httpx, 'AsyncClient', return_value=Client()):
            with self.assertRaisesRegex(RuntimeError, 'checksum mismatch'):
                asyncio.run(runtime._download({'url': 'https://example.test', 'sha256': '0' * 64}, Path(directory) / 'archive'))

    def test_existing_external_runtimes_need_migration_on_macos_and_windows(self):
        for system, key in [("Darwin", "Darwin-arm64"), ("Windows", "Windows-x86_64")]:
            with self.subTest(system=system), \
                 patch.object(runtime.platform, "system", return_value=system), \
                 patch.object(runtime, "platform_key", return_value=key), \
                 patch.object(runtime, "managed_executable", return_value=None), \
                 patch.object(runtime, "omlx_executable", return_value="/opt/homebrew/bin/omlx"), \
                 patch.object(runtime, "installed_runtime", return_value={}):
                packages = runtime.migration_packages({"type": "vyact", "vyact_config": {"model_path": "model.gguf"}})
            self.assertEqual([item["name"] for item in packages],
                             ["llama.cpp", "llama-swap", "omlx"] if system == "Darwin" else ["llama.cpp", "llama-swap"])

    def test_completed_managed_install_does_not_repeat_migration(self):
        with patch.object(runtime, "managed_executable", return_value=Path("/managed/binary")):
            packages = runtime.migration_packages({"type": "vyact", "vyact_config": {"model_path": "model.gguf"}})
        self.assertEqual(packages, [])

    def test_remote_provider_does_not_download_unused_local_runtimes(self):
        self.assertEqual(runtime.migration_packages({"type": "openai"}), [])

    def test_bundled_linux_install_does_not_need_migration(self):
        with patch.object(runtime.platform, "system", return_value="Linux"), \
             patch.object(runtime, "platform_key", return_value="Linux-x86_64"), \
             patch.object(runtime, "managed_executable", return_value=None), \
             patch.object(runtime, "installed_runtime", return_value={"llama.cpp": {"version": "b10809"}, "llama-swap": {"version": "v255"}}), \
             patch.object(Path, "is_file", return_value=True), \
             patch.object(runtime.os, "access", return_value=True):
            self.assertEqual(runtime.migration_packages({"type": "vyact", "vyact_config": {"model_path": "model.gguf"}}), [])

    def test_old_copied_bundle_metadata_does_not_override_new_bundle_version(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            bundle = root / "bundle"
            bundle.mkdir()
            (bundle / "runtime-versions.json").write_text(json.dumps({"llama.cpp": {"version": "b2"}}))
            (root / "installed-versions.json").write_text(json.dumps({"llama.cpp": {"version": "b1"}}))
            with patch.object(runtime, "RUNTIME_ROOT", root), \
                 patch.object(runtime, "BUNDLED_RUNTIME_DIR", bundle), \
                 patch.object(runtime.platform, "system", return_value="Linux"):
                self.assertEqual(runtime.installed_runtime()["llama.cpp"]["version"], "b2")

    def test_linux_environment_points_to_private_libraries(self):
        with patch.object(runtime.platform, "system", return_value="Linux"):
            environment = runtime.runtime_environment(Path("/private/runtime/llama-server"))
        self.assertEqual(environment["LD_LIBRARY_PATH"].split(":")[0], "/private/runtime")

    def test_upgrade_and_downgrade_compare_numbers_instead_of_strings(self):
        for current, target, expected in [
            ("b10956", "b10809", "downgrade"),
            ("v255", "v253", "downgrade"),
            ("v0.6.10", "v0.6.4", "downgrade"),
            ("v0.6.4", "v0.6.10", "upgrade"),
            ("b9999", "b10000", "upgrade"),
            ("v0.6", "v0.6.0", "change"),
            ("custom-build", "v255", "change"),
            ("b10809", "v0.4.0", "change"),
        ]:
            with self.subTest(current=current, target=target):
                self.assertEqual(runtime.runtime_version_direction(current, target), expected)

    def test_older_app_pin_offers_downgrade_with_both_versions(self):
        with patch.object(runtime, "runtime_manifest", return_value={"omlx": {"version": "v0.6.3"}}), \
             patch.object(runtime, "installed_runtime", return_value={"omlx": {"version": "v0.6.4"}}):
            self.assertEqual(runtime.pinned_updates(["omlx"]), [{
                "name": "omlx", "installed": "v0.6.4", "available": "v0.6.3", "direction": "downgrade",
            }])

    def test_downgrade_switches_active_record_without_deleting_newer_runtime(self):
        async def download(asset, target):
            with zipfile.ZipFile(target, "w") as bundle:
                bundle.writestr("llama-swap", "older runtime")
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            previous_binary = root / "versions" / "newer" / "llama-swap"
            previous_binary.parent.mkdir(parents=True)
            previous_binary.write_text("newer runtime")
            (root / "installed-versions.json").write_text(json.dumps({
                "llama-swap": {"version": "v999", "executable": str(previous_binary.relative_to(root))},
            }))
            with patch.object(runtime, "RUNTIME_ROOT", root), \
                 patch.object(runtime, "platform_key", return_value="Darwin-arm64"), \
                 patch.object(runtime.platform, "system", return_value="Darwin"), \
                 patch.object(runtime, "_download", side_effect=download), \
                 patch.object(runtime, "run_install_command", new=AsyncMock(return_value=0)):
                asyncio.run(runtime.install_pinned_components(["llama-swap"]))
                self.assertEqual(runtime.installed_runtime()["llama-swap"]["version"], runtime.runtime_manifest()["llama-swap"]["version"])
                self.assertEqual(runtime.managed_executable("llama-swap").read_text(), "older runtime")
                self.assertEqual(previous_binary.read_text(), "newer runtime")

class CachedRuntimeTests(unittest.TestCase):
    def test_retained_version_is_selected_only_after_successful_matching_probe(self):
        version = runtime.runtime_manifest()['llama.cpp']['version']
        number = version[1:]
        for output, code, accepted in [(f'version: {number}'.encode(), 0, True), (f'version: {number}0'.encode(), 0, False), (number.encode(), 1, False)]:
            with self.subTest(output=output, code=code), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                executable = root / f'versions/llama.cpp-{version}-old/bin/llama-server'
                executable.parent.mkdir(parents=True)
                executable.write_text('fixture')
                previous = {'llama.cpp': {'version': 'b10900', 'executable': 'new/llama-server'}}
                (root / 'installed-versions.json').write_text(json.dumps(previous))
                process = AsyncMock()
                process.returncode = code
                process.communicate.return_value = (output, None)
                with patch.object(runtime, 'RUNTIME_ROOT', root), \
                     patch.object(runtime.platform, 'system', return_value='Darwin'), \
                     patch.object(runtime.asyncio, 'create_subprocess_exec', return_value=process), \
                     patch.object(runtime, '_download', new=AsyncMock()) as download:
                    asyncio.run(runtime.reuse_pinned_components(['llama.cpp']))
                    record = json.loads((root / 'installed-versions.json').read_text())['llama.cpp']
                    self.assertEqual(record['version'], version if accepted else 'b10900')
                    download.assert_not_called()
                    self.assertTrue(executable.exists())

    def test_omlx_package_directory_does_not_hide_cached_executable(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(runtime, "RUNTIME_ROOT", Path(directory)):
            folder = Path(directory) / "versions/omlx-v0.8.9-test"
            (folder / "lib/site-packages/omlx").mkdir(parents=True)
            (folder / "bin").mkdir()
            (folder / "bin/omlx").touch()
            process = AsyncMock(returncode=0)
            process.communicate.return_value = (b"omlx 0.8.9", b"")
            with patch.object(runtime.asyncio, "create_subprocess_exec", return_value=process), \
                 patch.object(runtime.platform, "system", return_value="Darwin"):
                cached = asyncio.run(runtime._cached_runtime("omlx", "v0.8.9"))
            self.assertEqual(cached["executable"], "versions/omlx-v0.8.9-test/bin/omlx")

    def test_install_reuses_cached_version_without_download(self):
        with tempfile.TemporaryDirectory() as directory:
            record = {'version': 'b10809', 'executable': 'versions/cached/llama-server'}
            with patch.object(runtime, 'RUNTIME_ROOT', Path(directory)), \
                 patch.object(runtime, '_cached_runtime', new=AsyncMock(return_value=record)), \
                 patch.object(runtime, '_download', new=AsyncMock()) as download:
                asyncio.run(runtime.install_pinned_components(['llama.cpp']))
                download.assert_not_called()
                self.assertEqual(json.loads((Path(directory) / 'installed-versions.json').read_text())['llama.cpp'], record)


class InstallationDiagnosticsTests(unittest.TestCase):
    def test_failure_records_component_target_platform_stage_and_traceback(self):
        with tempfile.TemporaryDirectory() as directory, \
             patch.object(runtime, "RUNTIME_ROOT", Path(directory)), \
             patch.object(runtime, "_cached_runtime", new=AsyncMock(side_effect=OSError("permission denied"))), \
             self.assertLogs(runtime.logger, level="INFO") as captured:
            with self.assertRaises(OSError):
                asyncio.run(runtime.install_pinned_components(["llama.cpp"]))
        output = "\n".join(captured.output)
        for evidence in ("platform=", "target=" + runtime.runtime_manifest()["llama.cpp"]["version"], "component=llama.cpp", "stage=cache_check", "Traceback", "permission denied"):
            self.assertIn(evidence, output)
