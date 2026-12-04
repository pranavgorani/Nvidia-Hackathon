import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';

// Run against a local QA database with AI_PROVIDER=deterministic.
const origin = process.env.QA_ORIGIN || 'http://localhost:3000';
assert(['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname));
const output = resolve(process.env.QA_ARTIFACTS || '../docs/evidence');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.QA_BROWSER_CHANNEL || 'chrome', headless: true,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce' });
page.setDefaultTimeout(12000);
const registration = { email: 'qa-' + randomUUID() + '@example.com', password: randomUUID() };
const errors = [];
const responses = [];
const pages = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
page.on('response', response => {
  if (response.status() >= 400) responses.push([response.status(), new URL(response.url()).pathname]);
});
const visit = async path => {
  await page.goto(origin + path);
  await page.waitForLoadState('networkidle');
};
const snap = name => page.screenshot({ path: join(output, name + '.png'), animations: 'disabled' });
const button = name => page.getByRole('button', { name, exact: true });
const apiPath = (path, method) => res => new URL(res.url()).pathname === path && res.request().method() === method;

async function request(path, method = 'GET', body) {
  const session = await page.evaluate(() => ({
    Authorization: 'Bearer ' + sessionStorage.getItem('docuflow_token'),
    'X-Organization-Id': sessionStorage.getItem('docuflow_org_id'),
  }));
  const response = await page.request.fetch(origin + path, { method, data: body, headers: session });
  assert(response.ok(), method + ' ' + path + ' returned ' + response.status());
  return response.json();
}

async function register() {
  await visit('/');
  await page.getByText('Backend ready', { exact: false }).waitFor();
  await button('Create account').click();
  await page.getByLabel('Full name', { exact: true }).fill('Ava Quinn');
  await page.getByLabel('Organization', { exact: true }).fill('Juniper Property Group');
  await page.getByLabel('Email', { exact: true }).fill(registration.email);
  await page.getByLabel('Password', { exact: true }).fill(registration.password);
  await page.getByLabel('Confirm password', { exact: true }).fill(registration.password);
  await page.locator('form').getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
}

async function uploadAndRun(name, email) {
  await visit('/documents');
  const upload = page.waitForResponse(apiPath('/api/documents/upload', 'POST'));
  await page.locator('input[type=file]').setInputFiles({
    name: name.replaceAll(' ', '-') + '.txt', mimeType: 'text/plain',
    buffer: Buffer.from(['Name: ' + name, 'Email: ' + email, 'Budget: $850,000',
      'Preferred location: Austin', 'Property type: Condo', 'Bedrooms: 2'].join('\n')),
  });
  const uploaded = await upload;
  assert(uploaded.ok(), 'Upload returned ' + uploaded.status());
  const document = await uploaded.json();
  await visit('/workspace');
  await page.getByLabel('Document', {exact:true}).selectOption(document.id);
  await page.getByLabel('Instruction', {exact:true}).fill('Prepare the property intake for human review.');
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
  await register();
  const dashboard = await request('/api/dashboard/metrics');
  assert.equal(dashboard.ai_provider.name, 'deterministic', 'Use a dedicated local deterministic QA backend.');
  const first = await uploadAndRun('Mira Patel', 'mira.patel@example.com');
  assert.equal((await request('/api/crm/leads')).length, 0);
  await visit('/workspace?workflow=' + first.run.workflow_id);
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
  assert.deepEqual((await request('/api/crm/leads')).map(row => row.id), [leadId]);
  const rejected = await request('/api/agent/workflows/' + second.run.workflow_id);
  assert.notEqual(rejected.workflow.status, 'paused_for_approval');
  const decision = await request('/api/approvals/' + second.run.approval_id);
  assert.equal(decision.status, 'rejected');

  const paths = ['/', '/workspace', '/documents', '/crm', '/automations', '/approvals', '/skills', '/audit', '/settings'];
  for (const width of [360, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: width === 360 ? 800 : 960 });
    for (const path of paths) {
      const start = performance.now();
      await visit(path);
      const measured = await page.evaluate(() => ({
        title: document.querySelector('main h1')?.textContent,
        scrollWidth: document.documentElement.scrollWidth,
        controls: [...document.querySelectorAll('main a,main button,main input,main select,main textarea')]
          .filter(el => el.getClientRects().length).length,
      }));
      assert(measured.title, 'Missing page title at ' + path);
      assert(measured.scrollWidth <= width, 'Page overflows at ' + path + ' / ' + width + ': ' + measured.scrollWidth);
      pages.push({ path, width, ...measured, navigationAndIdleMs: Math.round(performance.now() - start) });
      if (width === 360 || width === 1440) await snap((path.slice(1) || 'overview') + '-' + width);
    }
  }
  assert.deepEqual(responses, [], 'HTTP errors during browser QA');
  assert.deepEqual(errors, [], 'Browser console/runtime errors');

  // Verify 100-record synthetic demo dataset, Overview counts, CRM pagination, and safe reset
  await visit('/settings');
  const seedResp = page.waitForResponse(apiPath('/api/demo/seed', 'POST'));
  await button('Seed 100 synthetic leads').click();
  const seeded = await seedResp;
  assert(seeded.ok(), 'Demo seed returned ' + seeded.status());
  await visit('/');
  await page.getByText('DEMO DATA', { exact: false }).waitFor();
  await snap('overview-demo-100');

  await visit('/crm');
  await page.getByText('Showing 1–25 of 101 leads').waitFor();
  await snap('crm-demo-100');
  await button('Next').click();
  await page.getByText('Showing 26–50 of 101 leads').waitFor();

  await visit('/settings');
  const resetResp = page.waitForResponse(apiPath('/api/demo/reset', 'POST'));
  await button('Reset demo records only').click();
  const reset = await resetResp;
  assert(reset.ok(), 'Demo reset returned ' + reset.status());
  assert.deepEqual((await request('/api/crm/leads')).map(row => row.id), [leadId]);

  // Verify Sign out -> Launch Judge Demo one-click isolated entry
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await button('Launch Judge Demo').waitFor();
  await snap('auth-signin');
  const demoSession = page.waitForResponse(apiPath('/api/demo/session', 'POST'));
  await button('Launch Judge Demo').click();
  assert((await demoSession).ok(), 'Demo session returned error');
  await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  await page.getByText('DEMO DATA — SYNTHETIC RECORDS', { exact: false }).waitFor();

  assert.deepEqual(responses, [], 'HTTP errors during demo QA');
  assert.deepEqual(errors, [], 'Browser console/runtime errors during demo QA');
  await writeFile(join(output, 'browser.json'), JSON.stringify({
    browser: browser.version(), provider: dashboard.ai_provider.name, approvedWorkflow: first.run.workflow_id,
    rejectedWorkflow: second.run.workflow_id, leadId, verification, demoVerifiedLeads: 100, pages, responses, errors,
  }, null, 2) + '\n');
  console.log('Verified approval, rejection, CRM persistence, receipt, 100-lead demo pagination/reset, and ' + pages.length + ' page/viewport combinations.');
} catch (error) {
  console.error('Browser QA stopped at ' + new URL(page.url()).pathname, {errors, responses});
  throw error;
} finally {
  await browser.close();
}
