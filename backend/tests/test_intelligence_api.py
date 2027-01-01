import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token, get_password_hash
from app.db.models import Lead, Organization, OrganizationMember, User


@pytest.mark.asyncio
async def test_intelligence_graph_nl_analytics_digital_twin_and_copilot(
    client: AsyncClient, auth_headers: dict
):
    seed_res = await client.post("/api/demo/seed", json={"count": 15}, headers=auth_headers)
    assert seed_res.status_code == 200

    graph_res = await client.get("/api/intelligence/graph", headers=auth_headers)
    assert graph_res.status_code == 200
    graph = graph_res.json()
    assert graph["summary"]["leads"] == 15
    assert len(graph["nodes"]) >= 15

    nl_res = await client.post(
        "/api/intelligence/analytics/query",
        json={"question": "How many approvals are pending?"},
        headers=auth_headers,
    )
    assert nl_res.status_code == 200
    assert nl_res.json()["intent"] == "pending_approvals"
    assert isinstance(nl_res.json()["numeric_result"], int)

    twin_res = await client.post(
        "/api/intelligence/digital-twin/preview",
        json={
            "proposed_payload": {
                "contact_name": "Digital Twin Prospect",
                "email": "twin.prospect@example.com",
                "preferred_location": "Pune",
                "budget_range": "₹95L - ₹1.4Cr",
            }
        },
        headers=auth_headers,
    )
    assert twin_res.status_code == 200
    twin = twin_res.json()
    assert twin["simulated"] is True
    assert twin["mutated"] is False
    assert twin["projected_after_record"]["contact_name"] == "Digital Twin Prospect"

    # Confirm Digital Twin did NOT mutate CRM
    leads_res = await client.get("/api/crm/leads?search=twin.prospect@example.com", headers=auth_headers)
    assert leads_res.status_code == 200
    assert len(leads_res.json()) == 0

    models_res = await client.get("/api/intelligence/models", headers=auth_headers)
    assert models_res.status_code == 200
    assert any(p["id"] == "nvidia_nim" for p in models_res.json()["providers"])

    sec_res = await client.get("/api/intelligence/security-events", headers=auth_headers)
    assert sec_res.status_code == 200
    assert "events" in sec_res.json()

    copilot_res = await client.post(
        "/api/intelligence/copilot",
        json={"prompt": "Summarize pending approvals and leads", "current_route": "/"},
        headers=auth_headers,
    )
    assert copilot_res.status_code == 200
    copilot_body = copilot_res.json()
    assert copilot_body["answer"]
    if copilot_body["used_live_model"]:
        assert "CONFIRMED Mock response" in copilot_body["answer"]
    else:
        assert "Workspace has" in copilot_body["answer"]


@pytest.mark.asyncio
async def test_intelligence_graph_is_tenant_isolated(client: AsyncClient, db_session: AsyncSession):
    other_org = Organization(name="Isolated Org", slug="isolated-intel-org")
    other_user = User(
        email="intel.other@example.com",
        full_name="Other Operator",
        hashed_password=get_password_hash("StrongPass123!"),
        is_active=True,
    )
    db_session.add_all([other_org, other_user])
    await db_session.flush()
    db_session.add(OrganizationMember(user_id=other_user.id, organization_id=other_org.id, role="owner"))
    db_session.add(
        Lead(
            organization_id=other_org.id,
            contact_name="Secret Lead B",
            email="secret.b@example.com",
            status="new",
        )
    )
    await db_session.commit()

    # Guest demo org must never see Secret Lead B in graph
    demo_res = await client.post("/api/demo/session")
    assert demo_res.status_code == 200
    guest_headers = {
        "Authorization": f"Bearer {demo_res.json()['access_token']}",
        "X-Organization-Id": demo_res.json()["active_organization_id"],
    }
    graph = (await client.get("/api/intelligence/graph", headers=guest_headers)).json()
    assert all(n["label"] != "Secret Lead B" for n in graph["nodes"])
