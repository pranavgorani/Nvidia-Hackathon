import json
import httpx
import pytest

from app.providers.base import ProviderUnavailableError
from app.providers.chat_completions import ChatCompletionsProvider
from app.providers.deterministic import DeterministicProvider
from app.providers.factory import configured_provider
from app.services.document_intelligence import PropertyInquiryExtractionSchema


@pytest.mark.asyncio
async def test_chat_completions_rejects_insecure_url():
    with pytest.raises(ProviderUnavailableError, match="HTTPS"):
        ChatCompletionsProvider("nvidia_nim", "nvidia/nemotron", "http://insecure.example.com/v1", "key-123")


@pytest.mark.asyncio
async def test_chat_completions_provider_nvidia_nim_mocked(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url == httpx.URL("https://integrate.api.nvidia.com/v1/chat/completions")
        body = json.loads(request.content)
        if body.get("response_format"):
            return httpx.Response(
                200,
                json={
                    "model": "nvidia/llama-3.1-nemotron-70b-instruct",
                    "choices": [
                        {
                            "message": {
                                "content": json.dumps({
                                    "customer_name": {"value": "Mira Patel", "supporting_text_snippet": "Name: Mira Patel", "page_number": 1, "confidence_heuristic": 0.95, "validation_status": "valid"},
                                    "email": {"value": "mira@example.com", "supporting_text_snippet": "Email: mira@example.com", "page_number": 1, "confidence_heuristic": 0.95, "validation_status": "valid"},
                                })
                            }
                        }
                    ],
                },
            )
        return httpx.Response(
            200,
            json={
                "model": "nvidia/llama-3.1-nemotron-70b-instruct",
                "choices": [{"message": {"content": "READY"}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": 5, "completion_tokens": 1, "total_tokens": 6},
            },
        )

    transport = httpx.MockTransport(handler)
    orig_async_client = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda *a, **kw: orig_async_client(transport=transport, **kw))

    provider = ChatCompletionsProvider(
        "nvidia_nim",
        "nvidia/llama-3.1-nemotron-70b-instruct",
        "https://integrate.api.nvidia.com/v1",
        "nvapi-test-key",
    )
    health = await provider.provider_health()
    assert health["status"] == "healthy"
    assert health["verified"] is True
    assert health["response_model"] == "nvidia/llama-3.1-nemotron-70b-instruct"

    extraction = await provider.generate_structured_response(
        "Extract inquiry",
        PropertyInquiryExtractionSchema,
    )
    assert extraction.customer_name.value == "Mira Patel"
    assert extraction.email.value == "mira@example.com"


@pytest.mark.asyncio
async def test_chat_completions_model_mismatch_fails_health(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "model": "some-other-model",
                "choices": [{"message": {"content": "READY"}}],
            },
        )

    transport = httpx.MockTransport(handler)
    orig_async_client = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda *a, **kw: orig_async_client(transport=transport, **kw))

    provider = ChatCompletionsProvider(
        "nebius",
        "nvidia/Nemotron-3-Super-120B-A12B",
        "https://api.tokenfactory.nebius.com/v1",
        "nebius-test-key",
    )
    health = await provider.provider_health()
    assert health["status"] == "unhealthy"
    assert health["verified"] is False
    assert "did not match" in health["error"]


@pytest.mark.asyncio
async def test_deterministic_provider_extracts_labeled_fields():
    provider = DeterministicProvider()
    health = await provider.provider_health()
    assert health["status"] == "deterministic"
    assert health["verified"] is False

    prompt = (
        "Analyze document\nDocument Content:\n"
        "--- Page 1 ---\n"
        "Name: Mira Patel\n"
        "Email: mira.patel@example.com\n"
        "Preferred location: Austin\n"
        "Budget: $850,000\n"
        "Property type: Condo\n"
        "Bedrooms: 2\n"
        "\n\nExtract the requested fields."
    )
    res = await provider.generate_structured_response(prompt, PropertyInquiryExtractionSchema)
    assert res.customer_name.value == "Mira Patel"
    assert res.email.value == "mira.patel@example.com"
    assert res.preferred_location.value == "Austin"
    assert res.budget.value == "$850,000"
    assert res.bedrooms.value == "2"


def test_configured_provider_reflects_unconfigured_nvidia(monkeypatch):
    from app.core.config import settings

    monkeypatch.setattr(settings, "AI_PROVIDER", "nvidia_nim")
    monkeypatch.setattr(settings, "NVIDIA_API_KEY", "")
    monkeypatch.setattr(settings, "NVIDIA_MODEL", "")
    info = configured_provider()
    assert info["name"] == "nvidia_nim"
    assert info["status"] == "unconfigured"
    assert info["verified"] is False
