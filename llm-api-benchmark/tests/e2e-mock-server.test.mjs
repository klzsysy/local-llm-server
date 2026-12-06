import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { buildRequestBody, prepareCasePrompts } from "../src/js/prompt.mjs";
import { readOllamaChatResponse, readOpenAiResponsesResponse, readOpenAiSseResponse } from "../src/js/streaming.mjs";
import { aggregateBatch } from "../src/js/metrics.mjs";
import { buildServerMetricsDelta, parseMetricsCapabilities } from "../src/js/prometheus.mjs";
import { joinUrl, normalizeTokenCount } from "../src/js/utils.mjs";

test("E2E over real HTTP mock server (OpenAI SSE with proxy prefix, render calibration, Ollama NDJSON, Prometheus delta)", async (t) => {
  let reqCounter = 0;
  let totalPromptTokensServed = 500; // Pre-existing server history before benchmark!
  let totalGenTokensServed = 100;

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const bodyText = Buffer.concat(chunks).toString("utf8");

    if (req.url === "/proxy/v1/models") {
      res.writeHead(200, { "Content-Type": "application/json", "Server": "vLLM/0.8.5" });
      res.end(JSON.stringify({
        data: [
          { id: "null-ctx-model", max_model_len: null },
          { id: "qwen3-32b", max_model_len: 32768 }
        ]
      }));
      return;
    }

    if (req.url === "/proxy/v1/chat/completions/render") {
      const parsed = JSON.parse(bodyText || "{}");
      const content = parsed.messages.map((m) => m.content).join(" ");
      const tokenCount = Math.round(content.split(/\s+/).filter(Boolean).length * 1.4 + 40);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ token_ids: new Array(tokenCount).fill(42) }));
      return;
    }

    if (req.url === "/proxy/metrics") {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end([
        `vllm:num_requests_running{model_name="qwen3-32b"} 2`,
        `vllm:prompt_tokens_total{model_name="qwen3-32b"} ${totalPromptTokensServed}`,
        `vllm:generation_tokens_total{model_name="qwen3-32b"} ${totalGenTokensServed}`
      ].join("\n"));
      return;
    }

    if (req.url === "/proxy/v1/chat/completions") {
      reqCounter += 1;
      const parsed = JSON.parse(bodyText || "{}");
      const words = parsed.messages.map((m) => m.content).join(" ").split(/\s+/).filter(Boolean).length;
      const promptToks = Math.round(words * 1.4 + 40);
      const genToks = parsed.max_tokens || 64;
      totalPromptTokensServed += promptToks;
      totalGenTokensServed += genToks;

      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "", reasoning_content: "brief thought" } }] })}\n\n`);
      await new Promise((r) => setTimeout(r, 20));
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "Detailed answer" } }] })}\n\n`);
      await new Promise((r) => setTimeout(r, 20));
      res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: promptToks, completion_tokens: genToks } })}\n\n`);
      res.write("data: [DONE]\n\n");
      res.end();
      return;
    }

    if (req.url === "/proxy/v1/responses/input_tokens") {
      const parsed = JSON.parse(bodyText || "{}");
      const text = [parsed.instructions, parsed.input].filter(Boolean).join(" ");
      const count = Math.round(text.split(/\s+/).filter(Boolean).length * 1.2 + 24);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ input_tokens: count }));
      return;
    }

    if (req.url === "/proxy/v1/responses") {
      const parsed = JSON.parse(bodyText || "{}");
      assert.equal(typeof parsed.input, "string");
      assert.equal(parsed.store, false);
      const text = [parsed.instructions, parsed.input].filter(Boolean).join(" ");
      const pToks = Math.round(text.split(/\s+/).filter(Boolean).length * 1.2 + 24);
      const gToks = parsed.max_output_tokens || 64;

      res.writeHead(200, { "Content-Type": "text/event-stream", "Server": "vLLM/0.9.0" });
      res.write(`event: response.created\ndata: ${JSON.stringify({ type: "response.created", response: { id: "resp_e2e" } })}\n\n`);
      await new Promise((r) => setTimeout(r, 15));
      res.write(`event: response.output_text.delta\ndata: ${JSON.stringify({ type: "response.output_text.delta", delta: "Responses API " })}\n\n`);
      await new Promise((r) => setTimeout(r, 15));
      res.write(`event: response.output_text.delta\ndata: ${JSON.stringify({ type: "response.output_text.delta", delta: "streaming ok." })}\n\n`);
      res.write(`event: response.completed\ndata: ${JSON.stringify({ type: "response.completed", response: { id: "resp_e2e", usage: { input_tokens: pToks, output_tokens: gToks, total_tokens: pToks + gToks } } })}\n\n`);
      res.end();
      return;
    }

    if (req.url === "/proxy/api/chat") {
      const parsed = JSON.parse(bodyText || "{}");
      assert.ok(parsed.options.num_ctx >= 2048);
      assert.equal(parsed.think, false);
      res.writeHead(200, { "Content-Type": "application/x-ndjson" });
      res.write(`${JSON.stringify({ message: { role: "assistant", thinking: "plan", content: "" }, done: false })}\n`);
      await new Promise((r) => setTimeout(r, 15));
      res.write(`${JSON.stringify({ message: { role: "assistant", content: "Ollama reply" }, done: true, prompt_eval_count: 300, eval_count: 64 })}\n`);
      res.end();
      return;
    }

    res.writeHead(404);
    res.end("not found");
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/proxy`;

  // 1. Verify /v1/models with null max_model_len doesn't normalize to 1
  const modelsRes = await fetch(joinUrl(baseUrl, "/v1/models"));
  const modelsJson = await modelsRes.json();
  assert.equal(normalizeTokenCount(modelsJson.data[0].max_model_len), null);
  assert.equal(normalizeTokenCount(modelsJson.data[1].max_model_len), 32768);

  // 2. Capture Prometheus before snapshot
  const metricsBefore = parseMetricsCapabilities(await (await fetch(joinUrl(baseUrl, "/metrics"))).text(), "qwen3-32b").snapshot;

  // 3. Pre-calibrate prompts BEFORE timing starts
  const settings = {
    baseUrl,
    completionEndpoint: "/v1/chat/completions",
    manualModel: "qwen3-32b",
    targetOutput: 64,
    temperature: 0,
    strictComparable: true,
    reasoningMode: "auto_off",
    cacheBustMode: "on",
    promptMode: "realistic",
    ignoreEosMode: "auto",
    maxTokenField: "max_tokens",
    extraBodyText: ""
  };
  const batch = { batchId: 1, mode: "parallel", concurrency: 2, targetInput: 512, targetOutput: 64, requestCount: 2 };
  const prompts = await prepareCasePrompts({
    batch,
    settings,
    requestTotal: 2,
    roundIndex: 1,
    benchmarkRunId: "e2e",
    tokenMode: "render",
    countTokensFn: async (s, p) => {
      const r = await fetch(joinUrl(s.baseUrl, "/v1/chat/completions/render"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildRequestBody(s, p, { isVllm: true }))
      });
      const data = await r.json();
      return data.token_ids.length;
    }
  });

  // 4. Execute timed concurrent requests over real HTTP
  const t0 = performance.now();
  const settled = await Promise.all(prompts.map(async (p, i) => {
    const start = performance.now();
    const res = await fetch(joinUrl(settings.baseUrl, settings.completionEndpoint), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildRequestBody(settings, p, { isVllm: true }))
    });
    return readOpenAiSseResponse({
      response: res,
      requestStartedAt: start,
      requestIndex: i + 1,
      sharedPrompt: p,
      settings
    });
  }));
  const wallMs = performance.now() - t0;
  const agg = aggregateBatch(batch, settled, [], wallMs);
  assert.equal(agg.status, "success");
  assert.equal(reqCounter, 2);
  assert.ok(Math.abs(agg.inputTokens - 512) <= 10, `Calibrated input tokens should be ~512, got ${agg.inputTokens}`);
  assert.equal(agg.outputTokens, 64);
  assert.equal(agg.hasReasoningCount, 2);
  assert.ok(agg.observedPrefillThroughput > 0);
  assert.ok(agg.observedDecodeThroughput > 0);

  // 5. Capture Prometheus after snapshot & check run delta matches client served tokens
  const metricsAfter = parseMetricsCapabilities(await (await fetch(joinUrl(baseUrl, "/metrics"))).text(), "qwen3-32b").snapshot;
  const delta = buildServerMetricsDelta(metricsBefore, metricsAfter);
  assert.equal(delta.generationTokens, 128);
  assert.equal(delta.promptTokens, agg.totalPromptTokens);

  // 6. Verify Ollama Native over real HTTP
  const ollamaSettings = { ...settings, completionEndpoint: "/api/chat" };
  const ollamaStart = performance.now();
  const ollamaRes = await fetch(joinUrl(baseUrl, "/api/chat"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(buildRequestBody(ollamaSettings, prompts[0], { maxModelLen: 32768 }))
  });
  const ollamaResult = await readOllamaChatResponse({
    response: ollamaRes,
    requestStartedAt: ollamaStart,
    requestIndex: 1,
    sharedPrompt: prompts[0],
    settings: ollamaSettings
  });
  assert.equal(ollamaResult.comparable, true);
  assert.equal(ollamaResult.hasReasoningOutput, true);
  assert.equal(ollamaResult.outputTokens, 64);

  // 7. Verify OpenAI Responses API (/v1/responses + /v1/responses/input_tokens) over real HTTP
  const respSettings = { ...settings, completionEndpoint: "/v1/responses" };
  const respPrompts = await prepareCasePrompts({
    batch: { batchId: 2, mode: "single", concurrency: 1, targetInput: 512, targetOutput: 64, requestCount: 1 },
    settings: respSettings,
    requestTotal: 1,
    roundIndex: 1,
    benchmarkRunId: "e2e-resp",
    tokenMode: "responses_input_tokens",
    countTokensFn: async (s, p) => {
      const r = await fetch(joinUrl(s.baseUrl, "/v1/responses/input_tokens"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: s.manualModel, input: p.userPrompt, ...(p.systemPrompt ? { instructions: p.systemPrompt } : {}) })
      });
      const data = await r.json();
      return data.input_tokens;
    }
  });
  const respStart = performance.now();
  const respHttp = await fetch(joinUrl(baseUrl, "/v1/responses"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(buildRequestBody(respSettings, respPrompts[0], { isVllm: true }))
  });
  const respResult = await readOpenAiResponsesResponse({
    response: respHttp,
    requestStartedAt: respStart,
    requestIndex: 1,
    sharedPrompt: respPrompts[0],
    settings: respSettings
  });
  assert.equal(respResult.comparable, true);
  assert.equal(respResult.exactUsage, true);
  assert.ok(Math.abs(respResult.inputTokens - 512) <= 10, `Expected calibrated ~512 tokens, got ${respResult.inputTokens}`);
  assert.equal(respResult.outputTokens, 64);
});
