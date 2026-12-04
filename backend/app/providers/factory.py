from datetime import datetime, timezone
from time import monotonic
import asyncio

from app.core.config import settings
from app.providers.base import BaseAIProvider, ProviderUnavailableError

_provider_instance: BaseAIProvider | None = None
_last_check: dict | None = None
_check_time = 0.0
_check_lock = asyncio.Lock()


def configured_provider() -> dict:
    name = settings.AI_PROVIDER
    model, key, infrastructure = {
        "google_gemini": (settings.GEMINI_MODEL, settings.GEMINI_API_KEY, "Google Gen AI SDK"),
        "nvidia_nim": (settings.NVIDIA_MODEL, settings.NVIDIA_API_KEY, "NVIDIA NIM"),
        "nebius": (settings.NEBIUS_MODEL, settings.NEBIUS_API_KEY, "Nebius Token Factory"),
        "deterministic": ("property-fixture-v1", None, "Local labeled-field parser"),
    }.get(name, ("", None, "Unknown provider"))
    status = "unverified" if model and key else "unconfigured"
    if name == "deterministic":
        status = "deterministic"
    data = dict(name=name, model=model or None, status=status, verified=False, infrastructure=infrastructure)
    if status == "unconfigured":
        data["error"] = "Check the selected provider, server API key and model identifier."
    return data


def get_ai_provider() -> BaseAIProvider:
    global _provider_instance
    if _provider_instance is not None:
        return _provider_instance
    config = configured_provider()
    if config["status"] == "unconfigured":
        raise ProviderUnavailableError(config["error"])
    name = config["name"]
    if name == "google_gemini":
        from app.providers.gemini import GoogleGeminiProvider
        _provider_instance = GoogleGeminiProvider()
    elif name == "deterministic":
        from app.providers.deterministic import DeterministicProvider
        _provider_instance = DeterministicProvider()
    else:
        from app.providers.chat_completions import ChatCompletionsProvider
        prefix = "NVIDIA" if name == "nvidia_nim" else "NEBIUS"
        _provider_instance = ChatCompletionsProvider(
            name, config["model"], getattr(settings, f"{prefix}_BASE_URL"), getattr(settings, f"{prefix}_API_KEY")
        )
    return _provider_instance


def set_ai_provider(provider: BaseAIProvider | None) -> None:
    global _provider_instance, _last_check
    _provider_instance = provider
    _last_check = None


def provider_status() -> dict:
    config = configured_provider()
    if _last_check and monotonic() - _check_time < 60:
        if config["name"] == _last_check["name"] and config["model"] == _last_check["model"]:
            return _last_check.copy()
    return config


async def check_provider() -> dict:
    global _last_check, _check_time
    async with _check_lock:
        result = provider_status()
        if result["status"] in ("unconfigured", "deterministic") or result.get("checked_at"):
            return result
        try:
            health = await get_ai_provider().provider_health()
            result.update(status=health["status"], verified=bool(health.get("verified")))
            if health.get("error"):
                result["error"] = health["error"]
            if health.get("response_model"):
                result["response_model"] = health["response_model"]
        except ProviderUnavailableError as exc:
            result.update(status="unhealthy", verified=False, error=str(exc))
        result["checked_at"] = datetime.now(timezone.utc).isoformat()
        _last_check, _check_time = result, monotonic()
        return result.copy()
