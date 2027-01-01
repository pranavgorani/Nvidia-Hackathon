import asyncio
import json
from typing import Optional

import httpx
from google import genai
from google.genai import types
from google.genai.errors import APIError
from jsonschema import validate
from pydantic import BaseModel

from app.core.config import settings
from app.providers.base import AgentTurnResult, BaseAIProvider, ProviderUnavailableError, ToolCallProposal, reported_model


class GeminiProviderError(ProviderUnavailableError):
    pass


class GeminiQuotaExhaustedError(GeminiProviderError):
    pass


class GeminiAuthenticationError(GeminiProviderError):
    pass


def map_gemini_api_error(exc: APIError) -> GeminiProviderError:
    if exc.code == 429:
        return GeminiQuotaExhaustedError("Gemini reported a rate or quota limit (HTTP 429).")
    if exc.code in (401, 403):
        return GeminiAuthenticationError(f"Gemini rejected the configured credentials (HTTP {exc.code}).")
    return GeminiProviderError(f"Gemini rejected the inference request (HTTP {exc.code}).")


class GoogleGeminiProvider(BaseAIProvider):
    provider_name = "google_gemini"

    def __init__(self, api_key: Optional[str] = None, model_name: Optional[str] = None, timeout_seconds=None):
        self.api_key = settings.GEMINI_API_KEY if api_key is None else api_key
        if not self.api_key:
            raise ValueError("GEMINI_API_KEY is missing. Configure it on the server.")
        self.model_name = model_name or settings.GEMINI_MODEL
        self.timeout_seconds = timeout_seconds or settings.TOOL_EXECUTION_TIMEOUT_SECONDS
        self.client = genai.Client(api_key=self.api_key, http_options=types.HttpOptions(
            timeout=1000 * self.timeout_seconds,
            retry_options=types.HttpRetryOptions(attempts=2, initial_delay=0.5, max_delay=1.0),
        ))

    async def _generate(self, contents, **options):
        try:
            async with asyncio.timeout(self.timeout_seconds):
                response = await self.client.aio.models.generate_content(
                    model=self.model_name, contents=contents, config=types.GenerateContentConfig(**options),
                )
            reported_model.set(response.model_version)
            return response
        except APIError as exc:
            raise map_gemini_api_error(exc) from exc
        except (httpx.RequestError, TimeoutError) as exc:
            raise GeminiProviderError("Could not reach Google Gemini within its request deadline.") from exc

    async def generate_response(self, prompt, system_instruction=None, temperature=0.2):
        response = await self._generate(prompt, system_instruction=system_instruction, temperature=temperature)
        if not response.text:
            raise GeminiProviderError("Gemini returned no answer text.")
        return response.text

    async def generate_structured_response(self, prompt, response_schema, system_instruction=None, temperature=0.1):
        typed = isinstance(response_schema, type) and issubclass(response_schema, BaseModel)
        schema = response_schema.model_json_schema() if typed else response_schema
        response = await self._generate(
            prompt, system_instruction=system_instruction, temperature=temperature,
            response_mime_type="application/json", response_json_schema=schema,
        )
        if not response.text:
            raise GeminiProviderError("Gemini returned no structured output.")
        if typed:
            return response_schema.model_validate_json(response.text)
        result = json.loads(response.text)
        validate(result, schema)
        return result

    async def execute_agent_turn(self, contents, tools, system_instruction=None):
        declarations = [
            types.FunctionDeclaration(name=tool["name"], description=tool["description"],
                                      parameters_json_schema=tool["parameters"])
            for tool in tools
        ]
        messages = [
            types.Content(role="model" if item["role"] == "assistant" else "user",
                          parts=[types.Part.from_text(text=item["content"])])
            if isinstance(item, dict) else item for item in contents
        ]
        response = await self._generate(
            messages, system_instruction=system_instruction, temperature=0.1,
            tools=[types.Tool(function_declarations=declarations)] if declarations else None,
            automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
        )
        calls = [ToolCallProposal(tool_name=call.name, arguments=dict(call.args or {}), call_id=call.id)
                 for call in response.function_calls or []]
        usage = response.usage_metadata
        return AgentTurnResult(
            text_response=response.text, tool_calls=calls, finish_reason="tool_call" if calls else "stop",
            prompt_tokens=usage.prompt_token_count if usage else None,
            candidates_tokens=usage.candidates_token_count if usage else None,
            total_tokens=usage.total_token_count if usage else None, model_name=response.model_version or self.model_name,
        )

    async def stream_response(self, prompt, system_instruction=None):
        try:
            async with asyncio.timeout(self.timeout_seconds):
                stream = await self.client.aio.models.generate_content_stream(
                    model=self.model_name, contents=prompt, config=types.GenerateContentConfig(system_instruction=system_instruction),
                )
                async for chunk in stream:
                    if chunk.text:
                        yield chunk.text
        except APIError as exc:
            raise map_gemini_api_error(exc) from exc
        except (httpx.RequestError, TimeoutError) as exc:
            raise GeminiProviderError("Could not complete Google Gemini stream within its request deadline.") from exc

    async def provider_health(self):
        result = {"provider": self.provider_name, "model": self.model_name}
        try:
            response = await self._generate("Reply READY.", temperature=0, max_output_tokens=64)
            if not response.text:
                raise GeminiProviderError("Gemini returned no answer text.")
            return {**result, "response_model": response.model_version, "status": "healthy", "verified": True}
        except ProviderUnavailableError as exc:
            return {**result, "status": "unhealthy", "verified": False, "error": str(exc)}
