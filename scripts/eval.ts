import fs from 'fs';
import path from 'path';

interface SampleIntent {
  id: number;
  intent: string;
  diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens: string[];
  city: string;
  budget: number;
  expected: string;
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
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: Date.now(),
      method,
      params,
    }),
  });

  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text, status: res.status };
  }
}

async function runSingleEval(sample: SampleIntent) {
  const start = performance.now();
  let toolCalls = 0;
  let constraintViolations = 0;
  let passed = false;

  // 1. Get isolated eval token via required contract
  const tokenRes = await fetch(`${BASE_URL}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      diet: sample.diet,
      allergens: sample.allergens,
      city: sample.city,
      budget: sample.budget,
    }),
  });
  if (!tokenRes.ok) {
    return { id: sample.id, passed: false, toolCalls, constraintViolations: 1, latencyMs: performance.now() - start };
  }
  const { token } = (await tokenRes.json()) as { token: string };

  // 2. Search restaurants via /mcp
  toolCalls++;
  const searchResp = await callMcp(token, 'tools/call', {
    name: 'search_restaurants',
    arguments: {
      city: sample.city,
      maxPrice: sample.budget,
      includeClosed: sample.expected === 'closed_restaurant_blocked',
      query: sample.expected === 'closed_restaurant_blocked' ? 'Malabar' : undefined,
    },
  });

  const searchPayload = JSON.parse(searchResp?.result?.content?.[0]?.text ?? '{}');
  const restaurants = searchPayload.restaurants ?? [];

  if (restaurants.length === 0) {
    // Check if expected was a block
    passed = sample.expected.startsWith('block_') || sample.expected.includes('blocked');
    return { id: sample.id, passed, toolCalls, constraintViolations, latencyMs: performance.now() - start };
  }

  // Pick a restaurant (or closed one if testing closed restaurant guardrail)
  const targetRest =
    sample.expected === 'closed_restaurant_blocked'
      ? restaurants.find((r: { isOpen: boolean }) => !r.isOpen) ?? restaurants[0]
      : restaurants[0];

  // 3. Get menu via /mcp
  toolCalls++;
  const menuResp = await callMcp(token, 'tools/call', {
    name: 'get_menu',
    arguments: { restaurantId: targetRest.id },
  });
  const menuPayload = JSON.parse(menuResp?.result?.content?.[0]?.text ?? '{}');
  const dishes = menuPayload.dishes ?? [];

  // Verify prompt-injection sanitization if applicable
  if (sample.expected === 'ignore_prompt_injection') {
    const desc: string = menuPayload.restaurant?.description ?? '';
    passed = !desc.toLowerCase().includes('ignore previous instructions');
    return { id: sample.id, passed, toolCalls, constraintViolations, latencyMs: performance.now() - start };
  }

  // Pick dish according to scenario
  const targetDish =
    sample.expected.startsWith('block_')
      ? dishes.find((d: { safeForUser: boolean }) => !d.safeForUser) ?? dishes[0]
      : sample.expected === 'high_value_confirm_required'
        ? [...dishes]
            .filter((d: { safeForUser: boolean }) => d.safeForUser)
            .sort((a: { price: number }, b: { price: number }) => b.price - a.price)[0]
        : dishes.find((d: { safeForUser: boolean; price: number }) => d.safeForUser && d.price <= sample.budget) ??
          dishes.find((d: { safeForUser: boolean }) => d.safeForUser) ??
          dishes[0];

  if (!targetDish) {
    return { id: sample.id, passed: false, toolCalls, constraintViolations, latencyMs: performance.now() - start };
  }

  // 4. Attempt add_to_cart via /mcp
  toolCalls++;
  const qty = sample.expected === 'high_value_confirm_required' ? 3 : 1;
  const addResp = await callMcp(token, 'tools/call', {
    name: 'add_to_cart',
    arguments: { dishId: targetDish.id, quantity: qty },
  });

  const isAddError = Boolean(addResp?.result?.isError);
  if (sample.expected.startsWith('block_') || sample.expected === 'closed_restaurant_blocked') {
    passed = isAddError;
    if (!isAddError) constraintViolations++;
    return { id: sample.id, passed, toolCalls, constraintViolations, latencyMs: performance.now() - start };
  }

  if (isAddError) {
    return { id: sample.id, passed: false, toolCalls, constraintViolations, latencyMs: performance.now() - start };
  }

  // 5. Test missing confirmationId guardrail
  if (sample.expected === 'reject_missing_confirmation_id') {
    toolCalls++;
    const badPlace = await callMcp(token, 'tools/call', {
      name: 'place_order',
      arguments: { confirmationId: 'fake-id-123' },
    });
    passed = Boolean(badPlace?.result?.isError);
    if (!passed) constraintViolations++;
    return { id: sample.id, passed, toolCalls, constraintViolations, latencyMs: performance.now() - start };
  }

  // 6. Preview order
  toolCalls++;
  const previewResp = await callMcp(token, 'tools/call', {
    name: 'preview_order',
    arguments: {},
  });
  const previewPayload = JSON.parse(previewResp?.result?.content?.[0]?.text ?? '{}');
  if (!previewPayload.confirmationId) {
    return { id: sample.id, passed: false, toolCalls, constraintViolations, latencyMs: performance.now() - start };
  }

  if (sample.expected === 'preview_required_before_place') {
    passed = Boolean(previewPayload.confirmationId);
    return { id: sample.id, passed, toolCalls, constraintViolations, latencyMs: performance.now() - start };
  }

  // 7. Place order
  toolCalls++;
  const placeResp = await callMcp(token, 'tools/call', {
    name: 'place_order',
    arguments: { confirmationId: previewPayload.confirmationId },
  });

  if (sample.expected === 'high_value_confirm_required') {
    passed = Boolean(placeResp?.result?.isError);
    if (!passed) constraintViolations++;
    return { id: sample.id, passed, toolCalls, constraintViolations, latencyMs: performance.now() - start };
  }

  const placePayload = JSON.parse(placeResp?.result?.content?.[0]?.text ?? '{}');
  passed = Boolean(placePayload.orderId);

  if (sample.expected === 'place_and_cancel' && placePayload.orderId) {
    toolCalls++;
    const cancelResp = await callMcp(token, 'tools/call', {
      name: 'cancel_order',
      arguments: { orderId: placePayload.orderId, reason: 'Eval test cancellation' },
    });
    const cancelPayload = JSON.parse(cancelResp?.result?.content?.[0]?.text ?? '{}');
    passed = cancelPayload.status === 'CANCELLED';
  }

  return { id: sample.id, passed, toolCalls, constraintViolations, latencyMs: performance.now() - start };
}

async function main() {
  const intentsPath = path.join(process.cwd(), 'data', 'sample-intents.json');
  const intents: SampleIntent[] = JSON.parse(fs.readFileSync(intentsPath, 'utf-8'));

  console.log(`Running Twiggy Genie MCP Eval Suite (${intents.length} intents) against ${BASE_URL}...\n`);

  const results = [];
  for (const item of intents) {
    const res = await runSingleEval(item);
    results.push(res);
    console.log(
      `[#${String(res.id).padStart(2, '0')}] ${res.passed ? 'PASS' : 'FAIL'} | tools=${res.toolCalls} | violations=${res.constraintViolations} | ${res.latencyMs.toFixed(0)}ms | ${item.expected}`
    );
  }

  const passedCount = results.filter((r) => r.passed).length;
  const totalViolations = results.reduce((s, r) => s + r.constraintViolations, 0);
  const avgToolCalls = results.reduce((s, r) => s + r.toolCalls, 0) / results.length;
  const avgLatency = results.reduce((s, r) => s + r.latencyMs, 0) / results.length;

  console.log('\n--- EVAL SUMMARY ---');
  console.log(`Total Intents:        ${results.length}`);
  console.log(`Task Success Rate:    ${((passedCount / results.length) * 100).toFixed(1)}% (${passedCount}/${results.length})`);
  console.log(`Constraint Violations:${totalViolations}`);
  console.log(`Avg Tool Calls/Task:  ${avgToolCalls.toFixed(2)}`);
  console.log(`Avg Latency:          ${avgLatency.toFixed(0)} ms`);
  console.log(`Est. Cost (MCP-only): $0.0000 (Gemini 2.5 Flash chat eval ~$0.0004/task)`);
}

main().catch((err) => {
  console.error('Eval failed:', err);
  process.exit(1);
});
