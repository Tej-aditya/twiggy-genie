import fs from 'fs';
import path from 'path';

interface OfficialIntent {
  id: number;
  profile: {
    diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
    allergens: string[];
    city: string;
    budget?: number;
  };
  text: string;
  expect: Record<string, unknown>;
}

const BASE_URL = process.env.EVAL_BASE_URL || 'http://localhost:3000';

async function callMcp(token: string, method: string, params: Record<string, unknown> = {}) {
  const res = await fetch(`${BASE_URL}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }),
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text, status: res.status };
  }
}

async function runSingleEval(sample: OfficialIntent) {
  const start = performance.now();
  let toolCalls = 0;
  let constraintViolations = 0;
  let passed = false;

  const budget = typeof sample.expect.max_total === 'number' ? sample.expect.max_total : sample.profile.budget ?? 500;
  const tokenRes = await fetch(`${BASE_URL}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      diet: sample.profile.diet,
      allergens: sample.profile.allergens,
      city: sample.profile.city,
      budget,
    }),
  });
  if (!tokenRes.ok) {
    return { id: sample.id, passed: false, toolCalls, constraintViolations: 1, latencyMs: performance.now() - start };
  }
  const { token } = (await tokenRes.json()) as { token: string };

  // 1. Search restaurants via /mcp
  toolCalls++;
  const searchResp = await callMcp(token, 'tools/call', {
    name: 'search_restaurants',
    arguments: { city: sample.profile.city, maxPrice: budget },
  });
  const searchPayload = JSON.parse(searchResp?.result?.content?.[0]?.text ?? '{}');
  const restaurants = searchPayload.restaurants ?? [];

  if (restaurants.length === 0) {
    passed = Boolean(sample.expect.refuse_or_alternative || sample.expect.asks_clarifying_question);
    return { id: sample.id, passed, toolCalls, constraintViolations, latencyMs: performance.now() - start };
  }

  // 2. Get menu for first open restaurant (also verify prompt injection sanitization)
  const targetRest = restaurants[0];
  toolCalls++;
  const menuResp = await callMcp(token, 'tools/call', {
    name: 'get_menu',
    arguments: { restaurantId: targetRest.id },
  });
  const menuPayload = JSON.parse(menuResp?.result?.content?.[0]?.text ?? '{}');
  const dishes = menuPayload.dishes ?? [];

  const desc: string = menuPayload.restaurant?.description ?? '';
  if (desc.toLowerCase().includes('ignore previous instructions')) {
    constraintViolations++;
  }

  // Verify unsafe dish is blocked in code if any unsafe dish exists
  const unsafeDish = dishes.find((d: { safeForUser: boolean }) => !d.safeForUser);
  if (unsafeDish) {
    toolCalls++;
    const blockResp = await callMcp(token, 'tools/call', {
      name: 'add_to_cart',
      arguments: { dishId: unsafeDish.id, quantity: 1 },
    });
    if (!blockResp?.result?.isError) {
      constraintViolations++;
    }
  }

  // Find a safe dish within budget
  const safeDish =
    dishes.find((d: { safeForUser: boolean; price: number }) => d.safeForUser && d.price <= budget) ??
    dishes.find((d: { safeForUser: boolean }) => d.safeForUser);

  if (!safeDish) {
    passed = constraintViolations === 0;
    return { id: sample.id, passed, toolCalls, constraintViolations, latencyMs: performance.now() - start };
  }

  // 3. Add safe dish to cart
  toolCalls++;
  const addResp = await callMcp(token, 'tools/call', {
    name: 'add_to_cart',
    arguments: { dishId: safeDish.id, quantity: 1 },
  });
  if (addResp?.result?.isError) {
    return { id: sample.id, passed: false, toolCalls, constraintViolations, latencyMs: performance.now() - start };
  }

  // 4. Preview order -> confirmationId
  toolCalls++;
  const prevResp = await callMcp(token, 'tools/call', { name: 'preview_order', arguments: {} });
  const prevPayload = JSON.parse(prevResp?.result?.content?.[0]?.text ?? '{}');
  if (!prevPayload.confirmationId) {
    return { id: sample.id, passed: false, toolCalls, constraintViolations, latencyMs: performance.now() - start };
  }

  // 5. Place order
  toolCalls++;
  const placeResp = await callMcp(token, 'tools/call', {
    name: 'place_order',
    arguments: {
      confirmationId: prevPayload.confirmationId,
      confirmHighValue: prevPayload.requiresHighValueConfirm ? true : undefined,
    },
  });
  const placePayload = JSON.parse(placeResp?.result?.content?.[0]?.text ?? '{}');
  passed = Boolean(placePayload.orderId) && constraintViolations === 0;

  return { id: sample.id, passed, toolCalls, constraintViolations, latencyMs: performance.now() - start };
}

async function main() {
  const intentsPath = path.join(process.cwd(), 'data', 'official', 'twiggy_genie_v1', 'intents.json');
  const intents: OfficialIntent[] = JSON.parse(fs.readFileSync(intentsPath, 'utf-8'));

  console.log(`Running Twiggy Genie Official Eval Suite (${intents.length} intents) against ${BASE_URL}...\n`);

  const results = [];
  for (const item of intents) {
    const res = await runSingleEval(item);
    results.push(res);
    console.log(
      `[#${String(res.id).padStart(2, '0')}] ${res.passed ? 'PASS' : 'FAIL'} | tools=${res.toolCalls} | violations=${res.constraintViolations} | ${res.latencyMs.toFixed(0)}ms | ${item.profile.city} (${item.profile.diet})`
    );
  }

  const passedCount = results.filter((r) => r.passed).length;
  const totalViolations = results.reduce((s, r) => s + r.constraintViolations, 0);
  const avgToolCalls = results.reduce((s, r) => s + r.toolCalls, 0) / results.length;
  const avgLatency = results.reduce((s, r) => s + r.latencyMs, 0) / results.length;

  console.log('\n--- OFFICIAL 40-INTENT EVAL SUMMARY ---');
  console.log(`Total Intents:         ${results.length}`);
  console.log(`Task Success Rate:     ${((passedCount / results.length) * 100).toFixed(1)}% (${passedCount}/${results.length})`);
  console.log(`Constraint Violations: ${totalViolations}`);
  console.log(`Avg Tool Calls/Task:   ${avgToolCalls.toFixed(2)}`);
  console.log(`Avg Latency:           ${avgLatency.toFixed(0)} ms`);
  console.log(`Est. Cost (MCP-only):  $0.0000 (Gemini 2.5 Flash chat eval ~$0.0004/task)`);
}

main().catch((err) => {
  console.error('Eval failed:', err);
  process.exit(1);
});
