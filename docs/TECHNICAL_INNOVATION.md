# Approval-bound business execution

The novel part of the Property Intake demonstration is what happens after extraction. A scoped workflow translates source fields into a concrete create or update proposal. The reviewer authorizes a specific payload. The service claims the decision, applies it through a typed CRM operation, reads the result back and records the execution receipt.

The receipt links the reviewed input, source document, approval, operation, provider identity, audit events and persisted fields. A reviewer can independently inspect the CRM row and recompute the canonical receipt hash. The local database remains part of the trust boundary. An externally anchored signature would provide a different assurance level.