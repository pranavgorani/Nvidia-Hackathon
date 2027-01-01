import asyncio
import ipaddress
import json
import socket
from urllib.parse import urlsplit

import httpx
from jsonschema import ValidationError as JsonSchemaValidationError
from jsonschema import validate
from pydantic import BaseModel, ValidationError

from app.core.config import settings
from app.providers.base import AgentTurnResult, BaseAIProvider, ProviderUnavailableError, ToolCallProposal, reported_model

_MAX_RESPONSE_BYTES = 2 * 1024 * 1024  # 2 MB cap on outbound LLM JSON responses


def _validate_inference_url(base_url: str) -> None:
    endpoint = urlsplit(base_url)
    if (
        endpoint.scheme != "https"
        or not endpoint.hostname
        or endpoint.username
        or endpoint.password
        or endpoint.query
        or endpoint.fragment
    ):
        raise ProviderUnavailableError("Configure an HTTPS inference base URL without credentials or query parameters.")
    host = endpoint.hostname
    if host.lower() in ("localhost", "metadata.google.internal"):
        raise ProviderUnavailableError("Inference base URL cannot point to a local or metadata host.")
    # Reject explicit IP literals pointing to non-global addresses
    try:
        ip = ipaddress.ip_address(host)
        if not ip.is_global:
            raise ProviderUnavailableError("Inference base URL cannot target private or loopback IP addresses.")
    except ValueError:
        pass
    # Block DNS names resolving directly to non-global IPs in production
    if settings.is_production_runtime:
        try:
            infos = socket.getaddrinfo(host, endpoint.port or 443, proto=socket.IPPROTO_TCP)
            for info in infos:
                addr = ipaddress.ip_address(info[4][0])
                if not addr.is_global:
                    raise ProviderUnavailableError("Inference host resolves to a disallowed non-public address.")
        except socket.gaierror:
            pass


class ChatCompletionsProvider(BaseAIProvider):
    """Server-side adapter shared by NVIDIA NIM and Nebius Token Factory."""

    def __init__(self, name: str, model: str, base_url: str, api_key: str):
        _validate_inference_url(base_url)
        self.provider_name = name
        self.model_name = model
        self.url = f"{base_url.rstrip('/')}/chat/completions"
        self.headers = {"Authorization": f"Bearer {api_key}"}
        self.timeout = settings.TOOL_EXECUTION_TIMEOUT_SECONDS

    def _body(self, contents, instruction, **options):
        messages = [{"role": "system", "content": instruction}] if instruction else []
        for message in contents:
            messages.append(message if isinstance(message, dict) else {"role": "user", "content": message})
        return {"model": self.model_name, "messages": messages, **options}

    @staticmethod
    def _check_status(response):
        if response.is_success:
            return
        reason = {
            400: "rejected the request or requested feature",
            401: "rejected the configured credentials",
            403: "denied access to the configured model",
            404: "could not find the configured endpoint or model",
            429: "reported a rate or quota limit",
        }.get(response.status_code, "is unavailable")
        raise ProviderUnavailableError(f"Inference provider {reason} (HTTP {response.status_code}).")

    async def _completion(self, body):
        try:
            async with asyncio.timeout(self.timeout), httpx.AsyncClient(
                timeout=self.timeout, follow_redirects=False
            ) as client:
                for attempt in range(2):
                    response = await client.post(self.url, json=body, headers=self.headers)
                    if attempt == 0 and response.status_code in (429, 502, 503):
                        delay = response.headers.get("retry-after", "1")
                        if delay.isdigit() and int(delay) <= 2:
                            await asyncio.sleep(int(delay))
                            continue
                    self._check_status(response)
                    if len(response.content) > _MAX_RESPONSE_BYTES:
                        raise ProviderUnavailableError("Inference provider response exceeded allowed size.")
                    result = response.json()
                    if not isinstance(result.get("choices"), list) or not result["choices"]:
                        raise ProviderUnavailableError("Inference provider returned no completion.")
                    reported_model.set(result.get("model"))
                    return result
        except (httpx.RequestError, TimeoutError) as exc:
            raise ProviderUnavailableError("Could not reach the inference provider within its request deadline.") from exc
        except (ValueError, AttributeError) as exc:
            raise ProviderUnavailableError("Inference provider returned an invalid response.") from exc

    @staticmethod
    def _content(result):
        content = result["choices"][0].get("message", {}).get("content")
        if not isinstance(content, str) or not content.strip():
            raise ProviderUnavailableError("Inference provider returned no answer text.")
        return content

    async def generate_response(self, prompt, system_instruction=None, temperature=0.2):
        body = self._body([prompt], system_instruction, temperature=temperature)
        return self._content(await self._completion(body))

    async def generate_structured_response(self, prompt, response_schema, system_instruction=None, temperature=0.1):
        typed = isinstance(response_schema, type) and issubclass(response_schema, BaseModel)
        schema = response_schema.model_json_schema() if typed else response_schema
        body = self._body([prompt], system_instruction, temperature=temperature, response_format={
            "type": "json_schema", "json_schema": {"name": "extraction", "schema": schema},
        })
        content = self._content(await self._completion(body))
        try:
            if typed:
                return response_schema.model_validate_json(content)
            result = json.loads(content)
            validate(result, schema)
            return result
        except (ValueError, ValidationError, JsonSchemaValidationError) as exc:
            raise ProviderUnavailableError("Inference provider returned malformed structured output.") from exc

    async def execute_agent_turn(self, contents, tools, system_instruction=None):
        body = self._body(contents, system_instruction, temperature=0.1)
        if tools:
            body["tools"] = [{"type": "function", "function": tool} for tool in tools]
        result = await self._completion(body)
        choice = result["choices"][0]
        message = choice["message"]
        calls = []
        for call in message.get("tool_calls") or []:
            try:
                fn = call["function"]
                raw_args = fn.get("arguments", "{}")
                parsed_args = json.loads(raw_args) if isinstance(raw_args, str) else raw_args
                if not isinstance(parsed_args, dict):
                    raise ValueError("Tool call arguments must be a JSON object.")
                calls.append(ToolCallProposal(tool_name=fn["name"], arguments=parsed_args, call_id=call.get("id")))
            except (KeyError, TypeError, ValueError) as exc:
                raise ProviderUnavailableError("Inference provider returned malformed tool call arguments.") from exc
        usage = result.get("usage") or {}
        return AgentTurnResult(
            text_response=message.get("content"), tool_calls=calls, finish_reason=choice.get("finish_reason"),
            prompt_tokens=usage.get("prompt_tokens"), candidates_tokens=usage.get("completion_tokens"),
            total_tokens=usage.get("total_tokens"), model_name=result.get("model") or self.model_name,
        )

    async def stream_response(self, prompt, system_instruction=None):
        body = self._body([prompt], system_instruction, stream=True)
        try:
            async with asyncio.timeout(self.timeout), httpx.AsyncClient(
                timeout=self.timeout, follow_redirects=False
            ) as client:
                async with client.stream("POST", self.url, json=body, headers=self.headers) as response:
                    self._check_status(response)
                    async for line in response.aiter_lines():
                        if line.startswith("data:"):
                            data = line[5:].strip()
                            if data == "[DONE]":
                                return
                            for choice in json.loads(data).get("choices", []):
                                content = choice.get("delta", {}).get("content")
                                if content:
                                    yield content
        except (httpx.RequestError, TimeoutError, ValueError) as exc:
            raise ProviderUnavailableError("The provider stream was interrupted.") from exc

    async def provider_health(self):
        result = {"provider": self.provider_name, "model": self.model_name}
        try:
            body = self._body(["Reply with the word READY."], None, temperature=0, max_tokens=128)
            completion = await self._completion(body)
            self._content(completion)
            actual_model = completion.get("model")
            # Require exact endpoint model identity before verifying this configuration.
            if actual_model != self.model_name:
                raise ProviderUnavailableError("The response model did not match the configured model.")
            return {**result, "response_model": actual_model, "status": "healthy", "verified": True}
        except ProviderUnavailableError as exc:
            return {**result, "status": "unhealthy", "verified": False, "error": str(exc)}
