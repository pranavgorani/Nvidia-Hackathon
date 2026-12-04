import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token, get_password_hash
from app.db.models import Organization, OrganizationMember, User


@pytest.mark.asyncio
async def test_demo_seed_100_records_idempotency_pagination_and_safe_reset(
    client: AsyncClient, auth_headers: dict, db_session: AsyncSession
):
    # 1. Create a real customer lead before seeding demo records
    real_res = await client.post(
        "/api/crm/leads",
        json={"contact_name": "Real Customer Lead", "email": "real.buyer@example.com", "status": "qualified"},
        headers=auth_headers,
    )
    assert real_res.status_code == 200
    real_lead_id = real_res.json()["id"]

    # 2. Seed exactly 100 synthetic leads (+ 30 docs, 20 workflows, 15 approvals, 100 audit events)
    seed_res = await client.post("/api/demo/seed", json={"count": 100}, headers=auth_headers)
    assert seed_res.status_code == 200, seed_res.text
    seed_body = seed_res.json()
    assert seed_body["totals"]["demo_leads"] == 100
    assert seed_body["totals"]["demo_properties"] == 12
    assert seed_body["totals"]["demo_tasks"] == 25
    assert seed_body["totals"]["demo_documents"] == 30
    assert seed_body["totals"]["demo_workflows"] == 20
    assert seed_body["totals"]["demo_approvals"] == 15
    assert seed_body["totals"]["demo_audit_events"] == 100

    # 3. Verify idempotency: running seed again creates 0 new records
    seed_again = await client.post("/api/demo/seed", json={"count": 100}, headers=auth_headers)
    assert seed_again.status_code == 200
    assert seed_again.json()["created"] == {
        "leads": 0,
        "contacts": 0,
        "properties": 0,
        "tasks": 0,
        "documents": 0,
        "workflows": 0,
        "approvals": 0,
        "audit_events": 0,
    }

    # 4. Verify CRM pagination across all 101 leads (100 demo + 1 real)
    page1 = await client.get("/api/crm/leads/paged?page=1&page_size=25", headers=auth_headers)
    assert page1.status_code == 200
    p1 = page1.json()
    assert p1["total"] == 101
    assert p1["total_pages"] == 5
    assert len(p1["items"]) == 25

    page5 = await client.get("/api/crm/leads/paged?page=5&page_size=25", headers=auth_headers)
    assert len(page5.json()["items"]) == 1

    # Verify search & demo filter
    demo_only = await client.get("/api/crm/leads/paged?is_demo=true&page_size=100", headers=auth_headers)
    assert demo_only.json()["total"] == 100
    assert len(demo_only.json()["items"]) == 100
    assert all(item["is_demo"] is True for item in demo_only.json()["items"])

    # 5. Verify Dashboard Metrics reflect real DB counts accurately
    metrics = await client.get("/api/dashboard/metrics", headers=auth_headers)
    assert metrics.status_code == 200
    m = metrics.json()
    assert m["metrics"]["total_leads"] == 101
    assert m["metrics"]["total_documents"] == 30
    assert m["metrics"]["agent_runs"] == 20
    assert m["demo_summary"]["demo_leads"] == 100
    assert m["demo_summary"]["real_leads"] == 1
    assert m["demo_summary"]["has_demo_records"] is True
    assert m["demo_summary"]["all_demo_records"] is False

    # 6. Verify non-admin role cannot seed or reset
    org = await db_session.scalar(select(Organization).where(Organization.slug == "acme-holdings"))
    viewer = User(
        email="viewer.demo@example.com",
        full_name="Viewer",
        hashed_password=get_password_hash("Password123!"),
        is_active=True,
    )
    db_session.add(viewer)
    await db_session.flush()
    db_session.add(OrganizationMember(user_id=viewer.id, organization_id=org.id, role="viewer"))
    await db_session.commit()
    viewer_headers = {
        "Authorization": f"Bearer {create_access_token({'sub': viewer.id, 'email': viewer.email})}",
        "X-Organization-Id": org.id,
    }
    denied = await client.post("/api/demo/seed", json={"count": 10}, headers=viewer_headers)
    assert denied.status_code == 403

    # 7. Verify safe reset deletes ONLY demo records and preserves real customer lead
    reset_res = await client.post("/api/demo/reset", headers=auth_headers)
    assert reset_res.status_code == 200
    assert reset_res.json()["deleted"]["leads"] == 100

    remaining = await client.get("/api/crm/leads/paged?page=1&page_size=25", headers=auth_headers)
    assert remaining.json()["total"] == 1
    assert remaining.json()["items"][0]["id"] == real_lead_id


@pytest.mark.asyncio
async def test_demo_session_endpoint_isolates_tenant(client: AsyncClient):
    res = await client.post("/api/demo/session")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["user"]["email"].endswith("@demo.example.com")
    assert body["organizations"][0]["name"].startswith("DocuFlow Judge Demo")
    assert body["organizations"][0]["is_demo_guest"] is True
    headers = {
        "Authorization": f"Bearer {body['access_token']}",
        "X-Organization-Id": body["active_organization_id"],
    }
    metrics = await client.get("/api/dashboard/metrics", headers=headers)
    assert metrics.status_code == 200
    assert metrics.json()["metrics"]["total_leads"] == 15
    assert metrics.json()["demo_summary"]["all_demo_records"] is True

    # Guest can expand their own isolated demo workspace up to 100 leads
    expand = await client.post("/api/demo/seed", json={"count": 100}, headers=headers)
    assert expand.status_code == 200
    assert expand.json()["totals"]["demo_leads"] == 100
