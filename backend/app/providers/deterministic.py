"""Local judge provider for labeled synthetic property inquiries."""
import re

from app.providers.base import AgentTurnResult, BaseAIProvider, ProviderUnavailableError


class DeterministicProvider(BaseAIProvider):
    provider_name = "deterministic"
    model_name = "property-fixture-v1"

    async def generate_response(self, prompt, system_instruction=None, temperature=0.2):
        raise ProviderUnavailableError("The local fixture provider supports labeled property extraction only.")

    async def generate_structured_response(self, prompt, response_schema, system_instruction=None, temperature=0.1):
        if getattr(response_schema, "__name__", "") != "PropertyInquiryExtractionSchema":
            raise ProviderUnavailableError("The local fixture provider supports only the property inquiry schema.")
        from app.services.document_intelligence import ExtractedFieldDetail

        if "<untrusted_document>\n" in prompt:
            document = prompt.partition("<untrusted_document>\n")[2].rpartition("\n</untrusted_document>")[0]
        else:
            document = prompt.partition("Document Content:\n")[2].rpartition("\n\nExtract the requested")[0]
        aliases = {"name": "customer_name", "from": "customer_name", "tel": "phone", "location": "preferred_location"}
        fields = {}
        page = 1
        for line in document.splitlines():
            page_header = re.fullmatch(r"--- Page (\d+) ---", line)
            if page_header:
                page = int(page_header[1])
            label, sep, value = line.partition(":")
            field = label.strip().lower().replace(" ", "_")
            field = aliases.get(field, field)
            if sep and field in response_schema.model_fields and value.strip():
                fields[field] = ExtractedFieldDetail(
                    value=value.strip(), supporting_text_snippet=line.strip(), page_number=page,
                    confidence_heuristic=1, validation_status="valid",
                )
        return response_schema(**fields)

    async def execute_agent_turn(self, contents, tools, system_instruction=None):
        return AgentTurnResult(
            model_name=self.model_name, finish_reason="stop",
            text_response="The local fixture provider supports the document-based Property Intake workflow.",
        )

    async def provider_health(self):
        return {"status": "deterministic", "provider": self.provider_name, "model": self.model_name, "verified": False}
