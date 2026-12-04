import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';

// Run against a local QA database with AI_PROVIDER=deterministic.
const origin = process.env.QA_ORIGIN || 'http://localhost:3000';
assert(['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname));
const output = resolve(process.env.QA_ARTIFACTS || '../docs/evidence');
await mkdir(output, { recursive: true });

const browser = await chromium.launch({
  channel: process.env.QA_BROWSER_CHANNEL || 'chrome',
  headless: true,
});

const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce' });
const page = await context.newPage();
page.setDefaultTimeout(15000);

const registration = { email: 'qa-' + randomUUID() + '@example.com', password: randomUUID() };
const errors = [];
const responses = [];
const pages = [];

page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('response', (response) => {
  if (response.status() >= 400) responses.push([response.status(), new URL(response.url()).pathname]);
});

const visit = async (path) => {
  await page.goto(origin + path);
  await page.waitForLoadState('networkidle');
};
const snap = (name) => page.screenshot({ path: join(output, name + '.png'), animations: 'disabled' });
const button = (name) => page.getByRole('button', { name, exact: true });
const apiPath = (path, method) => (res) => new URL(res.url()).pathname === path && res.request().method() === method;

async function request(path, method = 'GET', body) {
  const session = await page.evaluate(() => ({
    Authorization: 'Bearer ' + sessionStorage.getItem('docuflow_token'),
    'X-Organization-Id': sessionStorage.getItem('docuflow_org_id'),
  }));
  const response = await page.request.fetch(origin + path, { method, data: body, headers: session });
  assert(response.ok(), method + ' ' + path + ' returned ' + response.status());
  return response.json();
}

async function uploadAndRun(name, email) {
  await visit('/documents');
  const upload = page.waitForResponse(apiPath('/api/documents/upload', 'POST'));
  await page.locator('input[type=file]').setInputFiles({
    name: name.replaceAll(' ', '-') + '.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      [
        'Name: ' + name,
        'Email: ' + email,
        'Budget: $850,000',
        'Preferred location: Austin',
        'Property type: Condo',
        'Bedrooms: 2',
      ].join('\n')
    ),
  });
  const uploaded = await upload;
  assert(uploaded.ok(), 'Upload returned ' + uploaded.status());
  const document = await uploaded.json();
  await visit('/workspace');
  await page.getByLabel('Document', { exact: true }).selectOption(document.id);
  await page.getByLabel('Instruction', { exact: true }).fill('Prepare the property intake for human review.');
  const running = page.waitForResponse(apiPath('/api/agent/run', 'POST'));
  await button('Run workflow').click();
  const response = await running;
  assert(response.ok(), 'Workflow returned ' + response.status());
  const run = await response.json();
  assert.equal(run.status, 'paused_for_approval', JSON.stringify(run));
  return { run, document };
}

async function decide(run, label) {
  const pending = page.waitForResponse(apiPath('/api/approvals/' + run.approval_id + '/decide', 'POST'));
  await button(label).click();
  const decision = await pending;
  assert(decision.ok(), 'Decision returned ' + decision.status());
  await page.waitForLoadState('networkidle');
  return decision.json();
}

try {
  // 1. Fresh browser session opens directly into Arctic Light Overview dashboard (NO login screen!)
  await visit('/');
  await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Intelligence into Action.', exact: true }).waitFor();
  const initialTheme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  assert.equal(initialTheme, 'light', 'Light theme must be the default');
  assert.equal(await page.getByText('Sign in to DocuFlow').count(), 0, 'Auth screen must not block initial visit');

  // 2. Background automatic guest session establishes & expands to 100 synthetic demo leads
  await page.getByText('DEMO DATA — SYNTHETIC RECORDS', { exact: false }).waitFor();
  await page.waitForFunction(async () => {
    const token = sessionStorage.getItem('docuflow_token');
    const orgId = sessionStorage.getItem('docuflow_org_id');
    if (!token || !orgId) return false;
    const res = await fetch('/api/dashboard/metrics', {
      headers: { Authorization: 'Bearer ' + token, 'X-Organization-Id': orgId },
    });
    if (!res.ok) return false;
    const body = await res.json();
    return body.metrics?.total_leads >= 100;
  });

  const guestOrgId = await page.evaluate(() => sessionStorage.getItem('docuflow_org_id'));
  assert(guestOrgId, 'Guest organization ID must exist automatically in sessionStorage');

  // 3. Refresh restores the same isolated guest workspace without triggering login
  await page.reload();
  await page.waitForLoadState('networkidle');
  await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  const guestOrgAfterReload = await page.evaluate(() => sessionStorage.getItem('docuflow_org_id'));
  assert.equal(guestOrgAfterReload, guestOrgId, 'Refresh must restore same isolated guest session');

  // 4. Verify second independent fresh browser context gets a different isolated org
  const secondCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const secondPage = await secondCtx.newPage();
  await secondPage.goto(origin + '/');
  await secondPage.waitForLoadState('networkidle');
  await secondPage.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  const secondOrgId = await secondPage.evaluate(() => sessionStorage.getItem('docuflow_org_id'));
  assert(secondOrgId && secondOrgId !== guestOrgId, 'Separate visitors must receive isolated demo workspaces');
  await secondCtx.close();

  // 5. Verify 100-record CRM pagination + Contacts/Properties/Follow-up Tasks tabs on Guest workspace
  await visit('/crm');
  await page.getByText('Showing 1–25 of 100 leads').waitFor();
  await snap('crm-demo-100');
  await button('Next').click();
  await page.getByText('Showing 26–50 of 100 leads').waitFor();
  await button('Contacts').click();
  await page.getByRole('heading', { name: 'Contacts Directory (50)', exact: true }).waitFor();
  await button('Properties').click();
  await page.getByRole('heading', { name: 'Property Inventory (12)', exact: true }).waitFor();
  await button('Follow-up Tasks').click();
  await page.getByRole('heading', { name: 'Follow-up Tasks (25)', exact: true }).waitFor();

  // 6. Verify optional account registration inside Settings switches into clean private org
  await visit('/settings');
  await page.getByRole('button', { name: 'Create private workspace account', exact: true }).click();
  await page.locator('input[name="name"]').fill('Ava Quinn');
  await page.locator('input[name="org"]').fill('Juniper Property Group');
  await page.locator('input[name="email"]').fill(registration.email);
  await page.locator('input[name="password"]').fill(registration.password);
  await page.locator('input[name="confirm_password"]').fill(registration.password);
  const regResp = page.waitForResponse(apiPath('/api/auth/register', 'POST'));
  await page.getByRole('button', { name: 'Create workspace account', exact: true }).click();
  assert((await regResp).ok(), 'Settings account registration failed');
  await page.getByText('Juniper Property Group', { exact: false }).first().waitFor();

  const dashboard = await request('/api/dashboard/metrics');
  assert.equal(dashboard.ai_provider.name, 'deterministic', 'Use a dedicated local deterministic QA backend.');

  // 7. End-to-end intake -> Digital Twin simulation -> approval -> CRM persistence -> receipt verification -> rejection
  const first = await uploadAndRun('Mira Patel', 'mira.patel@example.com');
  assert.equal((await request('/api/crm/leads')).length, 0);
  await visit('/workspace?workflow=' + first.run.workflow_id);
  await button('Simulate Digital Twin').click();
  await page.getByText('mutated: false', { exact: false }).waitFor();
  assert.equal((await request('/api/crm/leads')).length, 0, 'Digital Twin preview must not mutate CRM');
  await button('Approve & execute').waitFor();
  await snap('approval-review');
  const accepted = await decide(first.run, 'Approve & execute');
  const leadId = accepted.execution_result.lead_id;
  const lead = (await request('/api/crm/leads/' + leadId)).lead;
  assert.equal(lead.email, 'mira.patel@example.com');
  const workflowPath = '/api/agent/workflows/' + first.run.workflow_id;
  const receipt = await request(workflowPath + '/receipt');
  const verification = await request(workflowPath + '/receipt/verify');
  assert.equal(verification.verified, true);
  assert.equal(verification.receipt_hash, receipt.receipt_hash);
  await visit('/workspace?workflow=' + first.run.workflow_id);
  await snap('completed-workflow');

  const second = await uploadAndRun('Noah Chen', 'noah.chen@example.com');
  await decide(second.run, 'Reject action');
  assert.deepEqual((await request('/api/crm/leads')).map((row) => row.id), [leadId]);
  const rejected = await request('/api/agent/workflows/' + second.run.workflow_id);
  assert.notEqual(rejected.workflow.status, 'paused_for_approval');
  const decision = await request('/api/approvals/' + second.run.approval_id);
  assert.equal(decision.status, 'rejected');

  // 8. 45 page/viewport checks across all 9 routes
  const paths = ['/', '/workspace', '/documents', '/crm', '/automations', '/approvals', '/skills', '/audit', '/settings'];
  for (const width of [360, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: width === 360 ? 800 : 960 });
    for (const path of paths) {
      const start = performance.now();
      await visit(path);
      const measured = await page.evaluate(() => ({
        title: document.querySelector('main h1')?.textContent,
        scrollWidth: document.documentElement.scrollWidth,
        controls: [...document.querySelectorAll('main a,main button,main input,main select,main textarea')].filter(
          (el) => el.getClientRects().length
        ).length,
      }));
      assert(measured.title, 'Missing page title at ' + path);
      assert(measured.scrollWidth <= width, 'Page overflows at ' + path + ' / ' + width + ': ' + measured.scrollWidth);
      pages.push({ path, width, ...measured, navigationAndIdleMs: Math.round(performance.now() - start) });
      if (width === 360 || width === 1440) await snap((path.slice(1) || 'overview') + '-' + width);
    }
  }

  // 8b. Verify Knowledge Graph, Security Sentinel, Copilot Drawer & Theme persistence
  await visit('/audit');
  await button('Knowledge Graph').click();
  await page.getByRole('heading', { name: 'Tenant Knowledge Graph', exact: true }).waitFor();
  await button('Security Sentinel').click();
  await page.getByRole('heading', { name: 'AI Security Sentinel', exact: true }).waitFor();

  await page.getByRole('button', { name: /Copilot/ }).click();
  await page.getByPlaceholder('Ask Copilot about this workspace…').fill('Summarize workspace status');
  await page.getByRole('button', { name: 'Send prompt', exact: true }).click();
  await page.getByText('Workspace has', { exact: false }).waitFor();
  await page.getByRole('button', { name: 'Close Copilot', exact: true }).click();

  await visit('/settings');
  await button('Dark (Optional)').click();
  await page.reload();
  await page.waitForLoadState('networkidle');
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark');
  await button('Light (Default)').click();
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'light');

  // 9. Demo seed + safe reset preserving Mira Patel
  await visit('/settings');
  const seedResp = page.waitForResponse(apiPath('/api/demo/seed', 'POST'));
  await button('Seed 100 synthetic leads').click();
  assert((await seedResp).ok(), 'Demo seed returned error');
  await visit('/');
  await page.getByText('DEMO DATA', { exact: false }).waitFor();
  await snap('overview-demo-100');

  await visit('/settings');
  const resetResp = page.waitForResponse(apiPath('/api/demo/reset', 'POST'));
  await button('Reset demo records only').click();
  assert((await resetResp).ok(), 'Demo reset returned error');
  assert.deepEqual((await request('/api/crm/leads')).map((row) => row.id), [leadId]);

  // 10. Sign out back into a fresh isolated guest workspace (never hits login page)
  await button('Sign out to guest workspace').click();
  await page.getByText('Isolated Guest', { exact: false }).waitFor();

  assert.deepEqual(responses, [], 'HTTP errors during browser QA');
  assert.deepEqual(errors, [], 'Browser console/runtime errors');

  // 11. Verify explicitly labeled Local Sandbox fallback when backend /api/ready is unavailable (503)
  const sandboxCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const sandboxPage = await sandboxCtx.newPage();
  await sandboxPage.route('**/api/ready', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        ready: false,
        database: { ready: false, dialect: 'postgresql', reason: 'Simulated unready production DB' },
        ai_provider: { name: 'nvidia_nim', model: null, status: 'unconfigured' },
        guest_demo_enabled: true,
      }),
    })
  );
  await sandboxPage.goto(origin + '/');
  await sandboxPage.waitForLoadState('networkidle');
  await sandboxPage.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  await sandboxPage.getByText('LOCAL SANDBOX MODE', { exact: false }).waitFor();
  await sandboxPage.getByText('100').first().waitFor();
  await sandboxCtx.close();

  await writeFile(
    join(output, 'browser.json'),
    JSON.stringify(
      {
        browser: browser.version(),
        provider: dashboard.ai_provider.name,
        guestOrgId,
        secondOrgId,
        approvedWorkflow: first.run.workflow_id,
        rejectedWorkflow: second.run.workflow_id,
        leadId,
        verification,
        demoVerifiedLeads: 100,
        sandboxFallbackVerified: true,
        pages,
        responses,
        errors,
      },
      null,
      2
    ) + '\n'
  );
  console.log(
    'Verified zero-login Overview entry, isolated guest bootstrap & 100-record expansion, sandbox fallback, approval/rejection/receipt, and ' +
      pages.length +
      ' page/viewport combinations.'
  );
} catch (error) {
  console.error('Browser QA stopped at ' + new URL(page.url()).pathname, { errors, responses });
  throw error;
} finally {
  await browser.close();
}
