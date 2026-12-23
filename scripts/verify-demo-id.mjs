#!/usr/bin/env node
/**
 * Live / local contract verification script for IRSW (project: my-fine-apps, org: demo-id).
 *
 * Usage:
 *   node scripts/verify-demo-id.mjs [--base-url http://localhost:3000]
 *
 * Optional environment variables (checks requiring them are marked SKIP if absent):
 *   BASE_URL                  Target server URL (default: http://localhost:3000)
 *   OWNER_ID_TOKEN            Firebase ID token for an Owner of organizations/demo-id
 *   STAFF_ID_TOKEN            Firebase ID token for non-owner staff (e.g. waiter/cashier) in demo-id
 *   VIEWER_ID_TOKEN           Firebase ID token for a read-only viewer in demo-id
 *   GUEST_ID_TOKEN            Firebase anonymous ID token for a QR guest
 *   OTHER_ORG_OWNER_ID_TOKEN  Firebase ID token for an Owner of a different org
 *   CHAPA_WEBHOOK_SECRET      Dedicated HMAC-SHA256 webhook secret (must match server)
 *   TEST_ORDER_ID             Unpaid order ID in demo-id for Chapa order checkout test
 *   TEST_ORDER_AMOUNT         Exact ETB grandTotal for TEST_ORDER_ID
 *   ALLOW_SANDBOX_MUTATIONS   Set to "true" to run live sandbox confirm + replay webhook tests
 */

import crypto from 'node:crypto';

const args = process.argv.slice(2);
const baseUrlFlagIdx = args.indexOf('--base-url');
const BASE_URL = (
  (baseUrlFlagIdx !== -1 && args[baseUrlFlagIdx + 1]) ||
  process.env.BASE_URL ||
  'http://localhost:3000'
).replace(/\/+$/, '');

const ORG_ID = 'demo-id';
const OWNER_ID_TOKEN = (process.env.OWNER_ID_TOKEN || '').trim();
const STAFF_ID_TOKEN = (process.env.STAFF_ID_TOKEN || '').trim();
const VIEWER_ID_TOKEN = (process.env.VIEWER_ID_TOKEN || '').trim();
const GUEST_ID_TOKEN = (process.env.GUEST_ID_TOKEN || '').trim();
const OTHER_ORG_OWNER_ID_TOKEN = (process.env.OTHER_ORG_OWNER_ID_TOKEN || '').trim();
const CHAPA_WEBHOOK_SECRET = (process.env.CHAPA_WEBHOOK_SECRET || '').trim();
const TEST_ORDER_ID = (process.env.TEST_ORDER_ID || '').trim();
const TEST_ORDER_AMOUNT = Number(process.env.TEST_ORDER_AMOUNT || 0);
const ALLOW_SANDBOX_MUTATIONS = process.env.ALLOW_SANDBOX_MUTATIONS === 'true';

const results = [];

function record(id, status, detail) {
  results.push({ id, status, detail });
  const tag = status === 'PASS' ? 'PASS' : status === 'FAIL' ? 'FAIL' : 'SKIP';
  console.log(`[${tag}] ${id}: ${detail}`);
}

function authHeaders(token, extra = {}) {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
    ...extra,
  };
}

function signChapaPayload(rawBody, secret) {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

async function fetchJson(path, options = {}) {
  const resp = await fetch(`${BASE_URL}${path}`, options);
  const text = await resp.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: resp.status, text, json };
}

async function run() {
  console.log(`IRSW demo-id contract check against ${BASE_URL}\n`);

  // 1. Health & public subscription catalog
  let healthChapaMode = 'UNKNOWN';
  try {
    const res = await fetchJson('/api/health');
    if (res.status === 200 && res.json?.status === 'ok') {
      healthChapaMode = res.json.chapaMode || 'UNKNOWN';
      record('HEALTH', 'PASS', `200 ok (chapaMode=${healthChapaMode}, aiConfigured=${Boolean(res.json.aiConfigured)})`);
    } else {
      record('HEALTH', 'FAIL', `Expected 200 ok, got ${res.status}: ${res.text.slice(0, 140)}`);
    }
  } catch (err) {
    record('HEALTH', 'FAIL', `Request error: ${err?.message || err}`);
  }

  let proPlanPrice = 3990;
  try {
    const res = await fetchJson('/api/subscriptions/plans');
    const plans = Array.isArray(res.json?.plans) ? res.json.plans : [];
    const proPlan = plans.find((p) => p.id === 'PRO');
    if (res.status === 200 && res.json?.currency === 'ETB' && proPlan?.priceEtb > 0) {
      proPlanPrice = proPlan.priceEtb;
      record('SUB-PLANS', 'PASS', `200 ok (${plans.length} plans, PRO=${proPlanPrice} ETB)`);
    } else {
      record('SUB-PLANS', 'FAIL', `Unexpected response ${res.status}: ${res.text.slice(0, 140)}`);
    }
  } catch (err) {
    record('SUB-PLANS', 'FAIL', `Request error: ${err?.message || err}`);
  }

  // 2. Unauthenticated negative checks (must all reject with 401)
  const unauthChecks = [
    ['UNAUTH-SUB-STATUS', `/api/subscriptions/status?organizationId=${ORG_ID}`, { method: 'GET' }],
    ['UNAUTH-SUB-INIT', '/api/subscriptions/initialize', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ organizationId: ORG_ID, planId: 'PRO' }) }],
    ['UNAUTH-CHAPA-INIT', '/api/chapa/initialize', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderId: 'o_test', organizationId: ORG_ID, amount: 100 }) }],
    ['UNAUTH-CHAPA-CONFIRM', '/api/chapa/sandbox/confirm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ txRef: 'IRSW-TEST-123456' }) }],
    ['UNAUTH-CHAPA-VERIFY', '/api/chapa/verify/IRSW-TEST-123456', { method: 'GET' }],
    ['UNAUTH-AI-ASSISTANT', '/api/ai/assistant', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: 'hello', organizationId: ORG_ID }) }],
    ['UNAUTH-AI-VOICE', '/api/ai/voice-order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ transcript: 'coffee', organizationId: ORG_ID }) }],
    ['UNAUTH-AI-DIGITIZE', '/api/ai/digitize-menu', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ imageBase64: 'abc', organizationId: ORG_ID }) }],
  ];

  for (const [id, path, opts] of unauthChecks) {
    try {
      const res = await fetchJson(path, opts);
      if (res.status === 401) {
        record(id, 'PASS', `401 rejected (${path})`);
      } else {
        record(id, 'FAIL', `Expected 401 for ${path}, got ${res.status}: ${res.text.slice(0, 120)}`);
      }
    } catch (err) {
      record(id, 'FAIL', `Request error: ${err?.message || err}`);
    }
  }

  // 3. Unsigned & invalid-signature webhook checks
  try {
    const raw = JSON.stringify({ tx_ref: 'IRSW-SUB-UNSIGNED', status: 'success', amount: proPlanPrice, currency: 'ETB' });
    const unsigned = await fetchJson('/api/chapa/webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: raw,
    });
    if (unsigned.status === 401 || unsigned.status === 503) {
      record('WEBHOOK-UNSIGNED', 'PASS', `${unsigned.status} rejected unsigned webhook`);
    } else {
      record('WEBHOOK-UNSIGNED', 'FAIL', `Expected 401/503, got ${unsigned.status}: ${unsigned.text.slice(0, 120)}`);
    }

    const badSig = await fetchJson('/api/chapa/webhook', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Chapa-Signature': '0'.repeat(64),
      },
      body: raw,
    });
    if (badSig.status === 401 || badSig.status === 503) {
      record('WEBHOOK-BAD-SIG', 'PASS', `${badSig.status} rejected forged Chapa-Signature`);
    } else {
      record('WEBHOOK-BAD-SIG', 'FAIL', `Expected 401/503, got ${badSig.status}: ${badSig.text.slice(0, 120)}`);
    }
  } catch (err) {
    record('WEBHOOK-NEGATIVE', 'FAIL', `Request error: ${err?.message || err}`);
  }

  // 4. Role-based checks (require real Firebase ID tokens)
  if (OWNER_ID_TOKEN) {
    const statusRes = await fetchJson(`/api/subscriptions/status?organizationId=${ORG_ID}`, {
      method: 'GET',
      headers: authHeaders(OWNER_ID_TOKEN),
    });
    if (statusRes.status === 200 && statusRes.json?.success) {
      record(
        'OWNER-SUB-STATUS',
        'PASS',
        `200 ok (plan=${statusRes.json.organization?.plan}, status=${statusRes.json.organization?.status}, adminSdkReady=${statusRes.json.adminSdkReady})`
      );
    } else {
      record('OWNER-SUB-STATUS', 'FAIL', `Expected 200, got ${statusRes.status}: ${statusRes.text.slice(0, 160)}`);
    }

    const aiRes = await fetchJson('/api/ai/assistant', {
      method: 'POST',
      headers: authHeaders(OWNER_ID_TOKEN),
      body: JSON.stringify({ query: 'Summarize our menu options.', organizationId: ORG_ID, menu: [], cart: [] }),
    });
    if (aiRes.status === 200 && typeof aiRes.json?.text === 'string') {
      record('OWNER-AI-ASSISTANT', 'PASS', '200 ok (Bearer accepted)');
    } else if (aiRes.status === 503) {
      record('OWNER-AI-ASSISTANT', 'SKIP', '503 AI service not configured on server');
    } else {
      record('OWNER-AI-ASSISTANT', 'FAIL', `Expected 200, got ${aiRes.status}: ${aiRes.text.slice(0, 160)}`);
    }
  } else {
    record('OWNER-SUB-STATUS', 'SKIP', 'Set OWNER_ID_TOKEN to verify live demo-id Owner access');
    record('OWNER-AI-ASSISTANT', 'SKIP', 'Set OWNER_ID_TOKEN to verify authenticated AI assistant');
  }

  if (STAFF_ID_TOKEN) {
    const res = await fetchJson(`/api/subscriptions/status?organizationId=${ORG_ID}`, {
      method: 'GET',
      headers: authHeaders(STAFF_ID_TOKEN),
    });
    record(
      'STAFF-SUB-DENY',
      res.status === 403 ? 'PASS' : 'FAIL',
      res.status === 403 ? '403 non-owner staff blocked from billing status' : `Expected 403, got ${res.status}: ${res.text.slice(0, 140)}`
    );
  } else {
    record('STAFF-SUB-DENY', 'SKIP', 'Set STAFF_ID_TOKEN to verify non-owner billing denial');
  }

  if (VIEWER_ID_TOKEN) {
    const billingRes = await fetchJson(`/api/subscriptions/status?organizationId=${ORG_ID}`, {
      method: 'GET',
      headers: authHeaders(VIEWER_ID_TOKEN),
    });
    record(
      'VIEWER-SUB-DENY',
      billingRes.status === 403 ? 'PASS' : 'FAIL',
      billingRes.status === 403 ? '403 viewer blocked from billing status' : `Expected 403, got ${billingRes.status}`
    );

    const voiceRes = await fetchJson('/api/ai/voice-order', {
      method: 'POST',
      headers: authHeaders(VIEWER_ID_TOKEN),
      body: JSON.stringify({ transcript: 'two coffees', organizationId: ORG_ID, menuContext: [] }),
    });
    record(
      'VIEWER-VOICE-DENY',
      voiceRes.status === 403 ? 'PASS' : 'FAIL',
      voiceRes.status === 403 ? '403 viewer blocked from /api/ai/voice-order' : `Expected 403, got ${voiceRes.status}`
    );
  } else {
    record('VIEWER-SUB-DENY', 'SKIP', 'Set VIEWER_ID_TOKEN to verify viewer RBAC blocks');
  }

  if (GUEST_ID_TOKEN) {
    const voiceRes = await fetchJson('/api/ai/voice-order', {
      method: 'POST',
      headers: authHeaders(GUEST_ID_TOKEN),
      body: JSON.stringify({ transcript: 'two coffees', organizationId: ORG_ID, menuContext: [] }),
    });
    record(
      'GUEST-VOICE-DENY',
      voiceRes.status === 403 ? 'PASS' : 'FAIL',
      voiceRes.status === 403 ? '403 guest blocked from /api/ai/voice-order' : `Expected 403, got ${voiceRes.status}`
    );

    const digitizeRes = await fetchJson('/api/ai/digitize-menu', {
      method: 'POST',
      headers: authHeaders(GUEST_ID_TOKEN),
      body: JSON.stringify({ imageBase64: 'YWJj', organizationId: ORG_ID, categories: [] }),
    });
    record(
      'GUEST-DIGITIZE-DENY',
      digitizeRes.status === 403 ? 'PASS' : 'FAIL',
      digitizeRes.status === 403 ? '403 guest blocked from /api/ai/digitize-menu' : `Expected 403, got ${digitizeRes.status}`
    );

    const assistantRes = await fetchJson('/api/ai/assistant', {
      method: 'POST',
      headers: authHeaders(GUEST_ID_TOKEN),
      body: JSON.stringify({ query: 'What dishes are available?', organizationId: ORG_ID, menu: [], cart: [] }),
    });
    if (assistantRes.status === 200) {
      record('GUEST-ASSISTANT-ALLOW', 'PASS', '200 guest allowed on read-only /api/ai/assistant');
    } else if (assistantRes.status === 503) {
      record('GUEST-ASSISTANT-ALLOW', 'SKIP', '503 AI service not configured on server');
    } else {
      record('GUEST-ASSISTANT-ALLOW', 'FAIL', `Expected 200, got ${assistantRes.status}: ${assistantRes.text.slice(0, 140)}`);
    }
  } else {
    record('GUEST-RBAC', 'SKIP', 'Set GUEST_ID_TOKEN to verify anonymous QR guest boundaries');
  }

  if (OTHER_ORG_OWNER_ID_TOKEN) {
    const res = await fetchJson(`/api/subscriptions/status?organizationId=${ORG_ID}`, {
      method: 'GET',
      headers: authHeaders(OTHER_ORG_OWNER_ID_TOKEN),
    });
    record(
      'CROSS-TENANT-DENY',
      res.status === 403 ? 'PASS' : 'FAIL',
      res.status === 403 ? '403 cross-tenant owner denied access to demo-id' : `Expected 403, got ${res.status}`
    );
  } else {
    record('CROSS-TENANT-DENY', 'SKIP', 'Set OTHER_ORG_OWNER_ID_TOKEN to verify cross-tenant isolation');
  }

  // 5. Subscription initialize idempotency + price-tamper protection + webhook HMAC replay
  let subTxRef = null;
  if (OWNER_ID_TOKEN && ALLOW_SANDBOX_MUTATIONS) {
    const initPayload = {
      organizationId: ORG_ID,
      planId: 'PRO',
      amount: 1, // Attempted price tampering; server must enforce PRO catalog price
      email: 'owner@irsw.app',
      firstName: 'Demo',
      lastName: 'Owner',
      phoneNumber: '0911000000',
      returnUrl: 'https://evil.example.com/steal', // Must be sanitized to same-origin
      preferSandbox: true,
    };

    const init1 = await fetchJson('/api/subscriptions/initialize', {
      method: 'POST',
      headers: authHeaders(OWNER_ID_TOKEN),
      body: JSON.stringify(initPayload),
    });

    if (init1.status === 200 && init1.json?.success && init1.json?.amount === proPlanPrice && init1.json?.txRef) {
      subTxRef = init1.json.txRef;
      record('SUB-INIT-PRICE', 'PASS', `200 ok (server enforced ${proPlanPrice} ETB, txRef=${subTxRef}, mode=${init1.json.mode})`);

      const init2 = await fetchJson('/api/subscriptions/initialize', {
        method: 'POST',
        headers: authHeaders(OWNER_ID_TOKEN),
        body: JSON.stringify(initPayload),
      });
      if (init2.status === 200 && init2.json?.reusedSession === true && init2.json?.txRef === subTxRef) {
        record('SUB-INIT-IDEMPOTENCY', 'PASS', `200 ok (reusedSession=true, txRef=${init2.json.txRef})`);
      } else {
        record('SUB-INIT-IDEMPOTENCY', 'FAIL', `Expected reusedSession=true with ${subTxRef}, got ${init2.status}: ${init2.text.slice(0, 160)}`);
      }

      if (init1.json.mode === 'SANDBOX_SIMULATOR') {
        const confirmRes = await fetchJson('/api/chapa/sandbox/confirm', {
          method: 'POST',
          headers: authHeaders(OWNER_ID_TOKEN),
          body: JSON.stringify({ txRef: subTxRef, channel: 'TELEBIRR', outcome: 'SUCCESS' }),
        });
        const verifyRes = await fetchJson(`/api/chapa/verify/${encodeURIComponent(subTxRef)}`, {
          method: 'GET',
          headers: authHeaders(OWNER_ID_TOKEN),
        });
        if (confirmRes.status === 200 && verifyRes.status === 200 && verifyRes.json?.status === 'PAID') {
          record('SUB-SANDBOX-VERIFY', 'PASS', `200 ok (status=PAID, txRef=${subTxRef})`);
        } else {
          record('SUB-SANDBOX-VERIFY', 'FAIL', `confirm=${confirmRes.status}, verify=${verifyRes.status} (${verifyRes.text.slice(0, 140)})`);
        }
      } else {
        record('SUB-SANDBOX-VERIFY', 'SKIP', `Session used mode=${init1.json.mode}; skipping sandbox confirm`);
      }
    } else if (init1.status === 503 && init1.json?.iamConfigured === false) {
      record('SUB-INIT-PRICE', 'FAIL', `503 IAM not configured for server Firestore writes: ${init1.json.message}`);
    } else {
      record('SUB-INIT-PRICE', 'FAIL', `Expected 200 with ${proPlanPrice} ETB, got ${init1.status}: ${init1.text.slice(0, 180)}`);
    }
  } else {
    record(
      'SUB-INIT-IDEMPOTENCY',
      'SKIP',
      'Set OWNER_ID_TOKEN and ALLOW_SANDBOX_MUTATIONS=true to test initialize idempotency & tamper guard'
    );
  }

  // 6. Signed Chapa webhook & duplicate tx_ref replay check
  if (CHAPA_WEBHOOK_SECRET && ALLOW_SANDBOX_MUTATIONS) {
    const webhookTxRef = subTxRef || `IRSW-SUB-VERIFY-${Date.now()}`;
    const webhookRaw = JSON.stringify({
      tx_ref: webhookTxRef,
      status: 'success',
      amount: proPlanPrice,
      currency: 'ETB',
      reference: `CHAPA_REF_${Date.now()}`,
      meta: {
        kind: 'SUBSCRIPTION',
        organizationId: ORG_ID,
        planId: 'PRO',
      },
    });
    const signature = signChapaPayload(webhookRaw, CHAPA_WEBHOOK_SECRET);

    const wh1 = await fetchJson('/api/chapa/webhook', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Chapa-Signature': signature,
      },
      body: webhookRaw,
    });
    if (wh1.status === 200 && wh1.json?.received === true) {
      record('WEBHOOK-SIGNED', 'PASS', `200 ok (received=true, alreadyPaid=${Boolean(wh1.json.alreadyPaid)}, header=Chapa-Signature)`);

      const wh2 = await fetchJson('/api/chapa/webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-chapa-signature': signature,
        },
        body: webhookRaw,
      });
      if (wh2.status === 200 && wh2.json?.received === true && wh2.json?.alreadyPaid === true) {
        record('WEBHOOK-REPLAY', 'PASS', '200 ok (alreadyPaid=true, header=x-chapa-signature)');
      } else {
        record('WEBHOOK-REPLAY', 'FAIL', `Expected alreadyPaid=true, got ${wh2.status}: ${wh2.text.slice(0, 160)}`);
      }
    } else {
      record('WEBHOOK-SIGNED', 'FAIL', `Expected 200 received=true, got ${wh1.status}: ${wh1.text.slice(0, 180)}`);
    }
  } else {
    record(
      'WEBHOOK-REPLAY',
      'SKIP',
      'Set CHAPA_WEBHOOK_SECRET and ALLOW_SANDBOX_MUTATIONS=true to test signed HMAC webhook & replay'
    );
  }

  // 7. Optional order checkout & verify flow
  if (OWNER_ID_TOKEN && TEST_ORDER_ID && TEST_ORDER_AMOUNT > 0 && ALLOW_SANDBOX_MUTATIONS) {
    const orderInit = await fetchJson('/api/chapa/initialize', {
      method: 'POST',
      headers: authHeaders(OWNER_ID_TOKEN),
      body: JSON.stringify({
        organizationId: ORG_ID,
        orderId: TEST_ORDER_ID,
        amount: TEST_ORDER_AMOUNT,
        currency: 'ETB',
        email: 'owner@irsw.app',
        firstName: 'Demo',
        lastName: 'Owner',
        phoneNumber: '0911000000',
        preferSandbox: true,
      }),
    });
    if (orderInit.status === 200 && orderInit.json?.txRef) {
      const txRef = orderInit.json.txRef;
      if (orderInit.json.mode === 'SANDBOX_SIMULATOR') {
        const confirmOrder = await fetchJson('/api/chapa/sandbox/confirm', {
          method: 'POST',
          headers: authHeaders(OWNER_ID_TOKEN),
          body: JSON.stringify({ txRef, channel: 'TELEBIRR', outcome: 'SUCCESS' }),
        });
        const verifyOrder = await fetchJson(`/api/chapa/verify/${encodeURIComponent(txRef)}`, {
          method: 'GET',
          headers: authHeaders(OWNER_ID_TOKEN),
        });
        record(
          'ORDER-SANDBOX-E2E',
          confirmOrder.status === 200 && verifyOrder.status === 200 && verifyOrder.json?.status === 'PAID' ? 'PASS' : 'FAIL',
          `confirm=${confirmOrder.status}, verify=${verifyOrder.status}, txRef=${txRef}`
        );
      } else {
        record('ORDER-SANDBOX-E2E', 'SKIP', `Order init used mode=${orderInit.json.mode}; skipping sandbox confirm`);
      }
    } else {
      record('ORDER-SANDBOX-E2E', 'FAIL', `Expected 200 order init, got ${orderInit.status}: ${orderInit.text.slice(0, 160)}`);
    }
  } else {
    record(
      'ORDER-SANDBOX-E2E',
      'SKIP',
      'Set OWNER_ID_TOKEN, TEST_ORDER_ID, TEST_ORDER_AMOUNT, and ALLOW_SANDBOX_MUTATIONS=true for order checkout E2E'
    );
  }

  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;
  const skipped = results.filter((r) => r.status === 'SKIP').length;
  console.log(`\nSummary: PASS=${passed}, FAIL=${failed}, SKIP=${skipped}`);

  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Fatal verification error:', err);
  process.exit(1);
});
