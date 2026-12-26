from unittest.mock import AsyncMock, Mock

import httpx
import pytest
from fastapi import HTTPException

from routers import setup
from services import vyact_runtime, runtime_settings, runtime_startup
from services.llm.context_window import select_context_allocation


@pytest.mark.asyncio
async def test_model_profile_rejects_a_non_downloaded_gguf_as_not_found(monkeypatch):
    def reject_non_downloaded_model(_model_path: str):
        raise ValueError("not downloaded")

    monkeypatch.setattr(setup, "get_model_profile", AsyncMock(return_value=None))
    monkeypatch.setattr(setup, "get_downloaded_model_path", reject_non_downloaded_model)

    with pytest.raises(HTTPException) as error:
        await setup.read_vyact_model_profile(
            "gemini-3.1-flash-lite-preview",
            runtime="gguf",
            repository=None,
            recommended_context=32768,
        )

    assert error.value.status_code == 404


@pytest.mark.asyncio
async def test_new_model_profile_uses_hardware_recommendation(monkeypatch):
    save_profile = AsyncMock(side_effect=lambda profile: profile)
    monkeypatch.setattr(setup, "get_model_profile", AsyncMock(return_value=None))
    monkeypatch.setattr(setup, "hardware_model_profile", Mock(return_value=setup.recommended_model_profile("mlx/owner/model", "mlx", "owner/model", 65536)))
    monkeypatch.setattr(setup, "save_model_profile", save_profile)

    profile = await setup._get_or_create_model_profile(
        "mlx/owner/model", "mlx", "owner/model", persist=True,
    )

    assert profile["context_size"] == 65536
    assert profile["history_token_budget"] is None
    assert profile["max_output_tokens"] is None
    save_profile.assert_awaited_once()


@pytest.mark.asyncio
async def test_existing_model_profile_is_not_recommended_again(monkeypatch):
    existing = {"model_path": "mlx/owner/model", "context_size": 32768}
    recommend_context = Mock()
    monkeypatch.setattr(setup, "get_model_profile", AsyncMock(return_value=existing))
    monkeypatch.setattr(setup, "hardware_model_profile", recommend_context)

    profile = await setup._get_or_create_model_profile(
        "mlx/owner/model", "mlx", "owner/model", persist=True,
    )

    assert profile is existing
    recommend_context.assert_not_called()


@pytest.mark.asyncio
@pytest.mark.parametrize("choice", [None, "skip", "update"])
async def test_selecting_vyact_starts_model_before_persisting_provider(monkeypatch, choice):
    config = {
        "type": "gemini",
        "model": "gemini-3.1-flash-lite-preview",
        "vyact_config": {"model_path": "mlx/owner/model", "runtime": "mlx"},
    }
    packages = [{"name": "omlx", "installed": "old", "available": "new"}] if choice else []
    check = AsyncMock(return_value={"packages": packages})
    install = AsyncMock()
    monkeypatch.setattr(setup, "check_runtime_versions", check)
    monkeypatch.setattr(setup, "install_runtime_packages", install)
    save_config = AsyncMock()
    warm = AsyncMock()
    monkeypatch.setattr(setup, "warm_loaded_vyact_model", warm)
    start_runtime = Mock(return_value="owner/model")
    monkeypatch.setattr(setup, "load_config_async", AsyncMock(return_value=config))
    monkeypatch.setattr(setup, "save_config_async", save_config)
    profile = setup.recommended_model_profile("mlx/owner/model", "mlx", "owner/model", 4096)
    profile.update({"top_k": 17, "seed": 42})
    monkeypatch.setattr(setup, "_get_or_create_model_profile", AsyncMock(return_value=profile))
    apply_settings = Mock()
    monkeypatch.setattr(setup, "apply_runtime_settings", apply_settings)
    monkeypatch.setattr(vyact_runtime, "start_configured_runtime", start_runtime)

    request = setup.ProviderSelectRequest(provider="vyact")
    if choice:
        response = await setup.select_provider(request)
        assert response["runtime_prompt"]["packages"] == packages
        assert check.await_args.args[0]["type"] == "vyact"
        assert config["type"] == "gemini"
        save_config.assert_not_awaited()
        install.assert_not_awaited()
        start_runtime.assert_not_called()
        request.runtime_choice = choice
    if choice == "update":
        install.side_effect = RuntimeError("install failed")
        with pytest.raises(HTTPException, match="runtime_install_failed"):
            await setup.select_provider(request)
        start_runtime.assert_not_called()
        save_config.assert_not_awaited()
        assert config["type"] == "gemini"
        install.reset_mock(side_effect=True)
    await setup.select_provider(request)
    if choice == "update":
        install.assert_awaited_once_with(packages)
    else:
        install.assert_not_awaited()
    start_runtime.assert_called_once()
    warm.assert_awaited_once_with("owner/model", runtime="mlx")
    assert start_runtime.call_args.args[0]["context_size"] == 4096
    assert apply_settings.call_args.args[0]["top_k"] == 17
    assert config["type"] == "vyact"
    assert config["model"] == "owner/model"
    save_config.assert_awaited_once_with(config)


@pytest.mark.asyncio
async def test_provider_keeps_cloud_model_if_mlx_warmup_runs_out_of_memory(monkeypatch):
    profile = setup.recommended_model_profile("mlx/owner/model", "mlx", "owner/model", 36000)
    config = {"type": "gemini", "vyact_config": profile.copy()}
    save, stop = AsyncMock(), Mock()
    response = httpx.Response(507, request=httpx.Request("POST", "http://localhost/v1/chat/completions"),
                              json={"detail": "Model does not fit under the dynamic memory ceiling (5.52GB)"})
    with pytest.raises(httpx.HTTPStatusError) as exc:
        response.raise_for_status()
    monkeypatch.setattr(setup, "load_config_async", AsyncMock(return_value=config))
    monkeypatch.setattr(setup, "save_config_async", save)
    monkeypatch.setattr(setup, "_get_or_create_model_profile", AsyncMock(return_value=profile))
    monkeypatch.setattr(vyact_runtime, "start_configured_runtime", Mock(return_value="model"))
    monkeypatch.setattr(setup, "warm_loaded_vyact_model", AsyncMock(side_effect=exc.value))
    monkeypatch.setattr(setup, "stop_all_vyact_runtimes", stop)
    with pytest.raises(HTTPException) as error:
        await setup.select_provider(setup.ProviderSelectRequest(provider="vyact", runtime_choice="skip"))
    assert error.value.detail == "model_insufficient_memory"
    assert config["type"] == "gemini"
    stop.assert_called_once()
    save.assert_not_awaited()


@pytest.mark.asyncio
async def test_failed_vyact_activation_keeps_previous_provider(monkeypatch):
    config = {
        "type": "gemini",
        "model": "gemini-3.1-flash-lite-preview",
        "vyact_config": {"model_path": "mlx/owner/model", "runtime": "mlx"},
    }
    monkeypatch.setattr(setup, "check_runtime_versions", AsyncMock(return_value={"packages": []}))
    save_config = AsyncMock()
    start_runtime = Mock(side_effect=RuntimeError("failed to load"))
    monkeypatch.setattr(setup, "load_config_async", AsyncMock(return_value=config))
    monkeypatch.setattr(setup, "save_config_async", save_config)
    profile = setup.recommended_model_profile("mlx/owner/model", "mlx", "owner/model", 4096)
    profile.update({"top_k": 17, "seed": 42})
    monkeypatch.setattr(setup, "_get_or_create_model_profile", AsyncMock(return_value=profile))
    apply_settings = Mock()
    monkeypatch.setattr(setup, "apply_runtime_settings", apply_settings)
    monkeypatch.setattr(vyact_runtime, "start_configured_runtime", start_runtime)

    with pytest.raises(HTTPException) as error:
        await setup.select_provider(setup.ProviderSelectRequest(provider="vyact"))

    assert error.value.status_code == 503
    assert config["type"] == "gemini"
    assert config["model"] == "gemini-3.1-flash-lite-preview"
    save_config.assert_not_awaited()


@pytest.mark.asyncio
async def test_selecting_vyact_without_configured_model_keeps_previous_provider(monkeypatch):
    config = {
        "type": "gemini",
        "model": "gemini-3.1-flash-lite-preview",
        "vyact_config": {},
    }
    save_config = AsyncMock()
    monkeypatch.setattr(setup, "load_config_async", AsyncMock(return_value=config))
    monkeypatch.setattr(setup, "save_config_async", save_config)

    with pytest.raises(HTTPException) as error:
        await setup.select_provider(setup.ProviderSelectRequest(provider="vyact"))

    assert error.value.status_code == 400
    assert config["type"] == "gemini"
    assert config["model"] == "gemini-3.1-flash-lite-preview"
    save_config.assert_not_awaited()


@pytest.mark.asyncio
async def test_selecting_model_warms_it_before_reporting_done(monkeypatch):
    monkeypatch.setattr(runtime_startup, "save_model_profile", AsyncMock(side_effect=lambda value: value))
    config = {"type": "vyact", "runtime_settings": {}, "vyact_config": {}}
    profile = {
        "repository": "owner/model", "context_size": 32768,
        "cache_quantization": True, "mtp_enabled": False,
        "kv_cache_precision": "none", "performance_mode": "auto",
        "cpu_threads": None, "seed": None, "max_output_tokens": 2048,
        "history_token_budget": 16384, "temperature": 0.2,
        "top_k": None, "top_p": None,
    }
    warm_model = AsyncMock(return_value=True)
    save_config = AsyncMock()
    monkeypatch.setattr(setup, "load_config_async", AsyncMock(return_value=config))
    monkeypatch.setattr(setup, "load_ui_language_async", AsyncMock(return_value="ko"))
    monkeypatch.setattr(setup, "_get_or_create_model_profile", AsyncMock(return_value=profile))
    monkeypatch.setattr(setup, "is_apple_silicon", lambda: True)
    monkeypatch.setattr(setup, "warm_loaded_vyact_model", warm_model)
    monkeypatch.setattr(setup, "save_config_async", save_config)
    monkeypatch.setattr(setup, "apply_runtime_settings", Mock())
    monkeypatch.setattr(vyact_runtime, "start_configured_runtime", Mock(return_value="model"))

    response = await setup.select_model(setup.ModelSelectRequest(type="vyact", model="mlx/owner/model"))
    chunks = [chunk async for chunk in response.body_iterator]

    warm_model.assert_awaited_once_with("model", "ko", "mlx")
    save_config.assert_awaited_once_with(config)
    assert '"type": "done"' in "".join(chunks)


@pytest.mark.asyncio
async def test_failed_model_warmup_restores_previous_model_and_reports_memory_error(monkeypatch):
    monkeypatch.setattr(runtime_startup, "save_model_profile", AsyncMock(side_effect=lambda value: value))
    config = {
        "type": "vyact", "model": "previous-model", "runtime_settings": {},
        "vyact_config": {
            "model": "previous-model", "model_path": "mlx/owner/previous-model", "runtime": "mlx",
        },
    }
    profile = {
        "repository": "owner/new-model", "context_size": 32768,
        "cache_quantization": True, "mtp_enabled": False,
        "kv_cache_precision": "none", "performance_mode": "auto",
        "cpu_threads": None, "seed": None, "max_output_tokens": 2048,
        "history_token_budget": 16384, "temperature": 0.2,
        "top_k": None, "top_p": None,
    }
    start_runtime = Mock(side_effect=["new-model", "previous-model"])
    warm_model = AsyncMock(side_effect=[
        RuntimeError("does not fit under the dynamic memory ceiling"), True,
    ])
    save_config = AsyncMock()
    monkeypatch.setattr(setup, "load_config_async", AsyncMock(return_value=config))
    monkeypatch.setattr(setup, "load_ui_language_async", AsyncMock(return_value="ko"))
    monkeypatch.setattr(setup, "_get_or_create_model_profile", AsyncMock(return_value=profile))
    monkeypatch.setattr(setup, "is_apple_silicon", lambda: True)
    monkeypatch.setattr(setup, "warm_loaded_vyact_model", warm_model)
    monkeypatch.setattr(setup, "save_config_async", save_config)
    monkeypatch.setattr(setup, "apply_runtime_settings", Mock())
    monkeypatch.setattr(vyact_runtime, "start_configured_runtime", start_runtime)

    response = await setup.select_model(setup.ModelSelectRequest(type="vyact", model="mlx/owner/new-model"))
    chunks = [chunk async for chunk in response.body_iterator]

    assert start_runtime.call_count == 2
    assert warm_model.await_args_list[1].args == ("previous-model", "ko", "mlx")
    assert config["model"] == "previous-model"
    assert config["vyact_config"]["model_path"] == "mlx/owner/previous-model"
    save_config.assert_not_awaited()
    assert "model_insufficient_memory" in "".join(chunks)


def test_model_profile_replaces_previous_gpu_split():
    profile = setup.recommended_model_profile("owner/model.gguf", "gguf", None, 4096)
    profile.update({"gpu_split_percentages": [70, 30], "gpu_manual_split_enabled": True})
    config = {"gpu_split_percentages": [50, 50], "gpu_manual_split_enabled": False}
    setup._apply_model_profile(config, profile)
    assert config["gpu_split_percentages"] == [70, 30]
    assert config["gpu_manual_split_enabled"] is True


@pytest.mark.asyncio
async def test_failed_model_switch_restores_sampling_and_logs_traceback(monkeypatch):

    monkeypatch.setattr(runtime_settings, "_settings", dict(runtime_settings.DEFAULT_RUNTIME_SETTINGS))
    previous = setup.recommended_model_profile("owner/old.gguf", "gguf", None, 4096)
    previous.update(temperature=0.2, top_k=10, seed=1)
    new = {**previous, "model_path": "owner/new.gguf", "temperature": 0.8, "top_k": 80, "seed": 99}
    config = {"type": "vyact", "model": "old", "vyact_config": previous.copy()}
    setup.apply_runtime_settings(setup._profile_runtime_settings(previous))
    monkeypatch.setattr(setup, "load_config_async", AsyncMock(return_value=config))
    monkeypatch.setattr(setup, "_get_or_create_model_profile", AsyncMock(return_value=new))
    monkeypatch.setattr(setup, "load_ui_language_async", AsyncMock(return_value="ko"))
    monkeypatch.setattr(setup, "warm_loaded_vyact_model", AsyncMock(side_effect=[RuntimeError("warmup failed"), True]))
    monkeypatch.setattr(vyact_runtime, "start_configured_runtime", Mock(side_effect=["new", "old"]))
    exception_log = Mock()
    monkeypatch.setattr(setup.logger, "exception", exception_log)
    response = await setup.select_model(setup.ModelSelectRequest(type="vyact", model="owner/new.gguf"))
    chunks = [chunk async for chunk in response.body_iterator]
    assert "error" in "".join(chunks)
    assert config["model"] == "old"
    settings = setup.get_runtime_settings()
    assert (settings["llm_temperature"], settings["top_k"], settings["seed"]) == (0.2, 10, 1)
    exception_log.assert_called_once()


@pytest.mark.asyncio
@pytest.mark.parametrize("entry", ["model", "provider"])
async def test_selection_persists_mtp_fallback(monkeypatch, entry):

    profile = setup.recommended_model_profile("owner/model.gguf", "gguf", None, 4096)
    profile.update(mtp_enabled=True, kv_cache_precision="none", cache_quantization=False)
    config = {"type": "vyact", "model": "old", "vyact_config": profile.copy()}
    def start(_config, _debug, status):
        status.update(mtp_fallback=True, mtp_failure_code="out_of_memory", mtp_failure_message="allocation failed")
        return "model"
    save_profile = AsyncMock(side_effect=lambda value: value)
    monkeypatch.setattr(runtime_startup, "save_model_profile", save_profile)
    monkeypatch.setattr(setup, "load_config_async", AsyncMock(return_value=config))
    monkeypatch.setattr(setup, "_get_or_create_model_profile", AsyncMock(return_value=profile))
    monkeypatch.setattr(setup, "load_ui_language_async", AsyncMock(return_value="ko"))
    monkeypatch.setattr(setup, "warm_loaded_vyact_model", AsyncMock())
    monkeypatch.setattr(setup, "save_config_async", AsyncMock())
    monkeypatch.setattr(setup, "apply_runtime_settings", Mock())
    monkeypatch.setattr(vyact_runtime, "start_configured_runtime", start)
    if entry == "model":
        response = await setup.select_model(setup.ModelSelectRequest(type="vyact", model=profile["model_path"]))
        chunks = [chunk async for chunk in response.body_iterator]
        assert '"type": "done"' in "".join(chunks)
    else:
        await setup.select_provider(setup.ProviderSelectRequest(provider="vyact"))
    saved = save_profile.await_args.args[0]
    assert saved["mtp_enabled"] is False
    assert saved["mtp_failure_code"] == "out_of_memory"
    assert saved["mtp_failed_at"]
    assert config["vyact_config"]["mtp_enabled"] is False


def test_small_context_matches_runtime_cache_and_allocation(monkeypatch):

    monkeypatch.setattr(runtime_settings, "_settings", dict(runtime_settings.DEFAULT_RUNTIME_SETTINGS))
    settings = runtime_settings.apply_runtime_settings({"llm_num_ctx": 4096})
    assert settings["llm_num_ctx"] == 4096
    context, _ = select_context_allocation([], 4096, 2.0, 512)
    assert context == 4096


@pytest.mark.asyncio
@pytest.mark.parametrize("restore_fails", [False, True])
async def test_settings_activation_reports_rollback_result(monkeypatch, restore_fails):
    monkeypatch.setattr(setup, "profile_model_info", Mock(return_value={"limits": {"context_min": 4096, "context_max": 32768}}))
    profile = setup.recommended_model_profile("owner/old.gguf", "gguf", None, 4096)
    profile.update(temperature=0.2, seed=1)
    config = {"type": "vyact", "model": "old", "vyact_config": profile.copy()}
    monkeypatch.setattr(runtime_settings, "_settings", dict(runtime_settings.DEFAULT_RUNTIME_SETTINGS))
    setup.apply_runtime_settings(setup._profile_runtime_settings(profile))
    monkeypatch.setattr(setup, "load_config_async", AsyncMock(return_value=config))
    monkeypatch.setattr(setup, "save_config_async", AsyncMock())
    monkeypatch.setattr(setup, "save_model_profile", AsyncMock(side_effect=lambda value: value))
    monkeypatch.setattr(setup, "load_ui_language_async", AsyncMock(return_value="ko"))
    monkeypatch.setattr(setup, "warm_loaded_vyact_model", AsyncMock(side_effect=[RuntimeError("warmup failed"), True]))
    monkeypatch.setattr(vyact_runtime, "get_downloaded_model_path", Mock(return_value="new.gguf"))
    monkeypatch.setattr(vyact_runtime, "start_single_model", Mock(return_value="new"))
    monkeypatch.setattr(vyact_runtime, "get_loaded_context_size", Mock(return_value=4096))
    restore = Mock(side_effect=RuntimeError("restore failed")) if restore_fails else Mock(return_value="old")
    monkeypatch.setattr(setup, "start_configured_runtime", restore)
    response = await setup.activate_vyact_model(setup.VyactModelActivateRequest(
        model_path="owner/new.gguf", context_size=4096, temperature=0.8, seed=99,
    ))
    chunks = [chunk async for chunk in response.body_iterator]
    assert f'"recovery": "{"failed" if restore_fails else "restored"}"' in "".join(chunks)
    restore.assert_called_once()
    settings = setup.get_runtime_settings()
    assert (settings["llm_temperature"], settings["seed"]) == (0.2, 1)


@pytest.mark.asyncio
async def test_profile_save_bounds_context_and_preserves_user_budgets(monkeypatch):
    limits = {"context_min": 4096, "context_max": 131072, "output_max": 65536}
    monkeypatch.setattr(setup, "profile_model_info", Mock(return_value={"limits": limits}))
    monkeypatch.setattr(setup, "get_local_hardware_info", Mock(return_value={"gpus": []}))
    save = AsyncMock(side_effect=lambda profile: profile)
    monkeypatch.setattr(setup, "save_model_profile", save)
    result = await setup.write_vyact_model_profile(setup.VyactModelProfileRequest(
        model_path="owner/model.gguf", context_size=512, max_output_tokens=1, history_token_budget=999999,
    ))
    assert (result["context_size"], result["max_output_tokens"], result["history_token_budget"]) == (4096, 1, 999999)
    result = await setup.write_vyact_model_profile(setup.VyactModelProfileRequest(
        model_path="owner/model.gguf", context_size=131072, max_output_tokens=65536,
    ))
    assert result["max_output_tokens"] == 65536
    assert save.await_count == 2


@pytest.mark.asyncio
async def test_read_marks_adjusted_saved_settings_for_application(monkeypatch):
    saved = setup.recommended_model_profile("owner/model.gguf", "gguf", None, 32768)
    saved.update(context_size=512, max_output_tokens=1, history_token_budget=0)
    monkeypatch.setattr(setup, "_get_or_create_model_profile", AsyncMock(return_value=saved))
    monkeypatch.setattr(setup, "profile_model_info", Mock(return_value={"limits": {"context_min": 4096, "context_max": 32768}}))
    monkeypatch.setattr(setup, "get_downloaded_model_path", Mock(return_value="model.gguf"))
    monkeypatch.setattr(setup, "get_local_hardware_info", Mock(return_value={"gpus": []}))
    monkeypatch.setattr(setup, "get_gguf_reasoning_capabilities", Mock(return_value={}))
    monkeypatch.setattr(setup, "get_model_modalities", Mock(return_value=[]))
    monkeypatch.setattr(setup, "profile_memory_assessment", Mock(return_value={}))
    monkeypatch.setattr(setup, "read_model_settings_metadata", AsyncMock(return_value={
        "info": {"limits": {"context_min": 4096, "context_max": 32768}}, "reasoning": {}, "modalities": [],
    }))
    monkeypatch.setattr(setup, "get_settings_hardware_info", Mock(return_value={"gpus": []}))
    result = await setup.read_vyact_model_profile("owner/model.gguf", "gguf", None, 32768)
    setup.profile_memory_assessment.assert_not_called()
    assert result["context_size"] == 4096
    assert result["max_output_tokens"] == 1
    assert result["requires_apply"] is True
    assert saved["context_size"] == 512  # A GET must not overwrite the saved profile.


@pytest.mark.parametrize("request_type", [setup.VyactModelProfileRequest, setup.VyactModelActivateRequest])
def test_model_sampling_defaults_are_accepted_by_save_and_activate(request_type):
    request = request_type(model_path="owner/model.gguf", temperature=1.5, top_k=200)
    assert request.temperature == 1.5
    assert request.top_k == 200


@pytest.mark.parametrize("field,value", [
    ("context_size", None), ("context_size", 0),
    ("max_output_tokens", 0),
    ("history_token_budget", -1),
    ("temperature", None), ("temperature", -1), ("temperature", 11),
    ("temperature", float("inf")), ("temperature", float("nan")),
    ("top_k", -1), ("top_k", 1048577), ("top_p", -1), ("top_p", 1.1),
    ("cpu_threads", 0), ("cpu_threads", 1025), ("seed", -1), ("seed", 2147483648),
    ("context_size", 16777217), ("max_output_tokens", 16777217),
    ("history_token_budget", 16777217),
])
def test_profile_request_rejects_invalid_numeric_inputs(field, value):
    with pytest.raises(ValueError):
        setup.VyactModelProfileRequest(model_path="owner/model.gguf", **{field: value})


def test_profile_request_preserves_valid_zero_and_optional_empty_values():
    request = setup.VyactModelProfileRequest(
        model_path="owner/model.gguf", history_token_budget=0, temperature=0,
        top_k=None, top_p=None, cpu_threads=None, seed=None,
    )
    assert request.history_token_budget == request.temperature == 0
    assert request.top_k is request.top_p is request.cpu_threads is request.seed is None
    zeros = setup.VyactModelProfileRequest(model_path="owner/model.gguf", top_k=0, top_p=0, seed=0)
    assert zeros.top_k == zeros.top_p == zeros.seed == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["estimated", "insufficient", "unavailable"])
async def test_legacy_automatic_profile_is_recalculated_once(monkeypatch, status):
    existing = {"model_path": "model.gguf", "context_size": 4096, "recommendation_status": status}
    updated = {**existing, "context_size": 65536, "recommendation_basis": "hardware_capacity"}
    recommend = Mock(return_value=updated)
    saved = AsyncMock(side_effect=lambda profile: profile)
    monkeypatch.setattr(setup, "get_model_profile", AsyncMock(return_value=existing))
    monkeypatch.setattr(setup, "hardware_model_profile", recommend)
    monkeypatch.setattr(setup, "save_model_profile", saved)
    result = await setup._get_or_create_model_profile("model.gguf", "gguf", None, persist=True)
    assert result["context_size"] == 65536
    saved.assert_awaited_once()
    monkeypatch.setattr(setup, "get_model_profile", AsyncMock(return_value=result))
    await setup._get_or_create_model_profile("model.gguf", "gguf", None, persist=True)
    recommend.assert_called_once()

@pytest.mark.parametrize("request_type", [setup.VyactModelProfileRequest, setup.VyactModelActivateRequest])
def test_model_token_caps_default_to_auto_and_preserve_explicit_zero_history(request_type):
    automatic = request_type(model_path="owner/model.gguf")
    assert automatic.max_output_tokens is automatic.history_token_budget is None
    assert request_type(**automatic.model_dump()).max_output_tokens is None
    explicit = request_type(model_path="owner/model.gguf", max_output_tokens=1536, history_token_budget=0)
    assert explicit.max_output_tokens == 1536
    assert explicit.history_token_budget == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("provider", ["openai", "gemini", "claude", "custom:groq"])
async def test_cloud_selection_stops_local_runtimes_before_saving(monkeypatch, provider):
    config = {
        "type": "vyact",
        "model": "local-model",
        "custom_providers": [{"id": "groq", "model": "remote-model"}],
        "openai_config": {"api_key": "test", "model": "remote-model"},
        "gemini_config": {"api_key": "test", "model": "remote-model"},
        "claude_config": {"api_key": "test", "model": "remote-model"},
    }
    events = []
    monkeypatch.setattr(setup, "load_config_async", AsyncMock(return_value=config))
    monkeypatch.setattr(setup, "stop_all_vyact_runtimes", Mock(side_effect=lambda: events.append("stop")))
    monkeypatch.setattr(setup, "save_config_async", AsyncMock(side_effect=lambda _: events.append("save")))

    await setup.select_provider(setup.ProviderSelectRequest(provider=provider))

    assert events == ["stop", "save"]
    assert config["type"] == provider


@pytest.mark.asyncio
async def test_invalid_cloud_selection_keeps_local_runtime(monkeypatch):
    monkeypatch.setattr(setup, "load_config_async", AsyncMock(return_value={"type": "vyact"}))
    stop_runtime = Mock()
    monkeypatch.setattr(setup, "stop_all_vyact_runtimes", stop_runtime)

    with pytest.raises(HTTPException):
        await setup.select_provider(setup.ProviderSelectRequest(provider="openai"))

    stop_runtime.assert_not_called()


@pytest.mark.asyncio
async def test_duplicate_connection_preserves_secrets_and_original(monkeypatch):
    source = {"id": "original", "name": "Groq", "api_key": "secret", "model": "old-model", "headers": [{"name": "X-Key", "value": "header-secret"}]}
    config = {"custom_providers": [source]}
    monkeypatch.setattr(setup, "load_config_async", AsyncMock(return_value=config))
    monkeypatch.setattr(setup, "save_config_async", AsyncMock())
    result = await setup.create_custom_provider(setup.CustomProviderRequest(
        copy_from_id="original", name="Groq (Copy)", base_url="https://api.groq.com/openai/v1",
        model="new-model", headers=[setup.CustomProviderHeaderRequest(name="X-Key", value="")],
    ))
    copied = config["custom_providers"][1]
    assert result["id"] != source["id"]
    assert copied["api_key"] == "secret"
    assert copied["headers"] == source["headers"]
    assert copied["model"] == "new-model"
    assert source["model"] == "old-model"


@pytest.mark.asyncio
async def test_duplicate_missing_source_does_not_save(monkeypatch):
    monkeypatch.setattr(setup, "load_config_async", AsyncMock(return_value={}))
    save = AsyncMock()
    monkeypatch.setattr(setup, "save_config_async", save)
    with pytest.raises(HTTPException) as error:
        await setup.create_custom_provider(setup.CustomProviderRequest(copy_from_id="missing", name="Copy", base_url="https://example.com/v1", model="model"))
    assert error.value.status_code == 404
    save.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize("legacy", [False, True])
async def test_last_custom_provider_survives_switch_and_clears_on_delete(monkeypatch, legacy):
    stored = {
        "type": "custom:b" if legacy else "claude",
        "custom_providers": [{"id": "a", "model": "shared"}, {"id": "b", "model": "shared"}],
        "claude_config": {"api_key": "test", "model": "remote"},
    }

    async def save_config(config):
        nonlocal stored
        stored = config.copy()

    monkeypatch.setattr(setup, "load_config_async", AsyncMock(side_effect=lambda: stored.copy()))
    monkeypatch.setattr(setup, "save_config_async", save_config)
    monkeypatch.setattr(setup, "stop_all_vyact_runtimes", Mock())
    monkeypatch.setattr(setup.ai4all, "enabled", AsyncMock(return_value=False))
    monkeypatch.setattr(setup, "get_provider_config", AsyncMock(return_value={}))
    if legacy:
        await setup.get_providers()
    else:
        await setup.select_provider(setup.ProviderSelectRequest(provider="custom:b"))
    await setup.select_provider(setup.ProviderSelectRequest(provider="claude"))
    providers = await setup.get_providers()
    assert providers["current_type"] == "claude"
    assert providers["last_custom_provider_id"] == "b"
    await setup.delete_custom_provider("b")
    assert (await setup.get_providers())["last_custom_provider_id"] is None
