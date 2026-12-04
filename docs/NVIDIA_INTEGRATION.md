# AI Provider & NVIDIA Integration Status

## Configured Adapters

DocuFlow supports four explicit server-side providers configured via `AI_PROVIDER`:

| `AI_PROVIDER` | Adapter Class | Target Infrastructure | Verification Status |
| --- | --- | --- | --- |
| `nvidia_nim` | `ChatCompletionsProvider` | `https://integrate.api.nvidia.com/v1` | Unit-tested via `httpx.MockTransport`; **live inference unverified** (no `NVIDIA_API_KEY` / `NVIDIA_MODEL` configured in workspace). |
| `nebius` | `ChatCompletionsProvider` | `https://api.tokenfactory.nebius.com/v1` | Unit-tested via `httpx.MockTransport`; **live inference unverified** (no `NEBIUS_API_KEY` / `NEBIUS_MODEL` configured in workspace). |
| `google_gemini` | `GoogleGeminiProvider` | Google GenAI Python SDK (`google-genai`) | **Configured & live-tested** in local `.env` (`gemini-2.5-flash`). |
| `deterministic` | `DeterministicProvider` | Local labeled-field parser (`property-fixture-v1`) | **Active offline QA/demo mode**; returns `verified: false` so it never masquerades as remote AI inference. |

## Verification Safeguards

- `provider_status()` reports `"unconfigured"` if credentials/model are empty, `"deterministic"` for local parser, and `"unverified"` until `POST /api/dashboard/provider/check` completes a minimal live inference check.
- `ChatCompletionsProvider.provider_health()` verifies that the HTTP completion returns non-empty text AND that the response payload's `model` matches the configured `model_name` before returning `verified: true`.
- Active provider and model provenance are stored in `WorkflowExecution.context_data_json` and included in every server-generated `ExecutionReceipt`.
