# Property Intake demonstration

Use a local disposable database and upload directory. For a reproducible demonstration select `AI_PROVIDER=deterministic` and create an organization through the console. In Settings, show the reviewer the provider and model before running a workflow.

| Time | Action and evidence |
| --- | --- |
| 0:00–0:35 | Open Documents and upload the text below as `inquiry.txt`. Open Agent Workspace and select the document. |
| 0:35–1:15 | Run Property Intake. Inspect the extraction, source evidence, CRM match and proposed operation. Refresh the workflow page to show the saved decision point. |
| 1:15–2:00 | Approve the proposal. Open the lead in CRM and compare the contact, budget and preferred location with the inquiry. |
| 2:00–2:35 | Reopen the completed run. Download Proof of Execution and verify its integrity. Show the workflow ID, approved payload hash and database read-back. |
| 2:35–3:00 | Run intake again, inspect the proposed update and reject it. Check the decision history and the existing CRM record. |

```text
Name: Mira Patel
Email: mira.patel@example.com
Preferred location: Austin
Budget: $850,000
Property type: Condo
Bedrooms: 2
```

The name, contact and inquiry are synthetic. A successful local run demonstrates the approval and persistence path. Live NVIDIA inference requires separate provider evidence.