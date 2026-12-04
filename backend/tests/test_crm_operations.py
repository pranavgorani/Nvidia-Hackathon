async def test_manual_lead_task_and_note_persist(client, auth_headers):
    async def call(method, path, **kwargs):
        response = await client.request(method, f"/api/crm/{path}", headers=auth_headers, **kwargs)
        assert response.status_code == 200, response.text
        return response.json()

    lead = await call("POST", "leads", json={"contact_name": "Ava Quinn"})
    detail = f"leads/{lead['id']}"
    await call("PUT", detail, json={"status": "qualified"})
    await call("POST", f"{detail}/notes", json={"content": "Requested a visit."})
    task = await call("POST", "tasks", json={
        "lead_id": lead["id"], "title": "Confirm visit", "due_date": "2026-12-15T12:00:00Z"
    })
    await call("PUT", f"tasks/{task['id']}/status", params={"status": "completed"})

    result = await call("GET", detail)
    assert result["lead"]["status"] == "qualified"
    assert [note["content"] for note in result["notes"]] == ["Requested a visit."]
    assert [item["status"] for item in result["tasks"]] == ["completed"]
    assert result["tasks"][0]["due_date"].startswith("2026-12-15")
    assert len(result["activities"]) == 2


async def test_catalog_only_lists_runnable_skills(client, auth_headers):
    result = await client.get("/api/skills", headers=auth_headers)
    assert result.status_code == 200
    assert [item["skill_id"] for item in result.json()] == ["property_intake_agent"]
