import test from "node:test";
import assert from "node:assert/strict";
import {
  escapeCsv,
  estimateTextWidth,
  formatCsvNumber,
  formatTokenCountCompact,
  inferEndpointProfile,
  isOpenAiResponsesEndpoint,
  isRetryableRequestError,
  joinUrl,
  normalizeTokenCount,
  nullableCsvNumber,
  nullableCsvSeconds,
  sleep
} from "../src/js/utils.mjs";
import { buildCaseResultsCsv, buildRequestDetailsCsv } from "../src/js/export.mjs";

test("normalizeTokenCount rejects null, empty string, booleans, and non-positive values", () => {
  assert.equal(normalizeTokenCount(null), null);
  assert.equal(normalizeTokenCount(undefined), null);
  assert.equal(normalizeTokenCount(""), null);
  assert.equal(normalizeTokenCount("   "), null);
  assert.equal(normalizeTokenCount(false), null);
  assert.equal(normalizeTokenCount(true), null);
  assert.equal(normalizeTokenCount(0), null);
  assert.equal(normalizeTokenCount("0"), null);
  assert.equal(normalizeTokenCount(-128), null);
  assert.equal(normalizeTokenCount(NaN), null);

  assert.equal(normalizeTokenCount(32768), 32768);
  assert.equal(normalizeTokenCount("32,768"), 32768);
  assert.equal(normalizeTokenCount("128K"), 128000);
  assert.equal(normalizeTokenCount("1M"), 1000000);
});

test("joinUrl preserves reverse-proxy path prefixes and deduplicates version segment", () => {
  assert.equal(
    joinUrl("http://127.0.0.1:8000", "/v1/chat/completions"),
    "http://127.0.0.1:8000/v1/chat/completions"
  );
  assert.equal(
    joinUrl("https://api.example.com/proxy/vllm", "/v1/chat/completions"),
    "https://api.example.com/proxy/vllm/v1/chat/completions"
  );
  assert.equal(
    joinUrl("https://api.example.com/proxy/v1", "/v1/chat/completions"),
    "https://api.example.com/proxy/v1/chat/completions"
  );
  assert.equal(
    joinUrl("https://api.example.com/proxy/vllm/", "/v1/loads?format=prometheus"),
    "https://api.example.com/proxy/vllm/v1/loads?format=prometheus"
  );
  assert.equal(
    joinUrl("http://127.0.0.1:8000", "https://other.host/v1/models"),
    "https://other.host/v1/models"
  );
});

test("CSV numeric formatting omits thousands commas and exports UTF-8 BOM + metadata", () => {
  assert.equal(formatCsvNumber(12345.67891, 4), "12345.6789");
  assert.equal(nullableCsvNumber(16384), "16384");
  assert.equal(nullableCsvNumber(null), "");
  assert.equal(nullableCsvSeconds(1234567), "1234.567");
  assert.equal(escapeCsv("hello\r\nworld"), "\"hello\r\nworld\"");

  const csv = buildCaseResultsCsv([
    {
      batchId: 1,
      mode: "parallel",
      concurrency: 4,
      targetInput: 16384,
      targetOutput: 512,
      inputTokens: 16390.5,
      outputTokens: 512,
      observedPrefillThroughput: 24500.25,
      observedDecodeThroughput: 1200.5,
      requestThroughput: 1.25,
      totalTokenThroughput: 4200.75,
      ttftP50Ms: 1250,
      ttftP95Ms: 1450,
      tpotP50Ms: 12.34,
      tpotP95Ms: 15.67,
      e2elP50Ms: 7500,
      e2elP95Ms: 8200,
      wallClockMs: 8200,
      status: "success",
      successCount: 4,
      requestCount: 4,
      comparableCount: 4,
      exactUsageCount: 4,
      approximateCount: 0,
      errors: []
    }
  ], { model: "Qwen3-32B", framework: "vLLM 0.8.5", gpu: "RTX 4090", promptMode: "realistic" });

  assert.ok(csv.startsWith("\uFEFF"), "CSV should begin with UTF-8 BOM");
  const lines = csv.slice(1).split("\n");
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes("model,framework,gpu"));
  assert.ok(lines[0].includes("avg_output_tokens"));
  assert.ok(lines[1].includes("Qwen3-32B,vLLM 0.8.5,RTX 4090"));
  assert.ok(lines[1].includes(",16390.5,512,24500.25,"), "Numbers >= 1000 must not have thousands commas");

  const detailsCsv = buildRequestDetailsCsv([
    {
      batchId: 1,
      roundIndex: 1,
      mode: "single",
      concurrency: 1,
      targetInput: 4096,
      targetOutput: 512,
      requestIndex: 1,
      status: "success",
      comparable: true,
      exactUsage: true,
      hasReasoningOutput: true,
      inputTokens: 4098,
      outputTokens: 512,
      ttftMs: 1200,
      answerTtftMs: 2400,
      tpotMs: 10.5,
      e2eMs: 6500
    }
  ], { model: "DeepSeek-R1", framework: "SGLang" });
  assert.ok(detailsCsv.startsWith("\uFEFF"));
  assert.ok(detailsCsv.includes("has_reasoning_output"));
  assert.ok(detailsCsv.includes(",4098,512,1.2,2.4,10.5,6.5,"));
});

test("estimateTextWidth treats CJK characters as wider than ASCII", () => {
  const asciiW = estimateTextWidth("abcd", 12, 0.56);
  const cjkW = estimateTextWidth("测试文本", 12, 0.56);
  assert.ok(cjkW > asciiW * 1.5, `Expected CJK width (${cjkW}) > 1.5x ASCII width (${asciiW})`);
});

test("isRetryableRequestError handles Stopped manually and transient HTTP codes correctly", () => {
  assert.equal(isRetryableRequestError(new Error("Stopped manually")), false);
  assert.equal(isRetryableRequestError(new Error("手动停止")), false);
  assert.equal(isRetryableRequestError(new Error("Strict comparability requires streamed tokens.")), false);
  assert.equal(isRetryableRequestError(new Error("HTTP 400: invalid param")), false);
  assert.equal(isRetryableRequestError(new Error("HTTP 429: rate limit")), true);
  assert.equal(isRetryableRequestError(new Error("HTTP 503: overloaded")), true);
  assert.equal(isRetryableRequestError(new Error("Request timeout (>180 s).")), true);
});

test("sleep aborts immediately when signal aborts", async () => {
  const controller = new AbortController();
  const start = Date.now();
  setTimeout(() => controller.abort(), 30);
  await sleep(5000, controller.signal);
  const elapsed = Date.now() - start;
  assert.ok(elapsed < 500, `Expected sleep to abort quickly, took ${elapsed}ms`);
});

test("formatTokenCountCompact formats K and M units cleanly up to 1M+", () => {
  assert.equal(formatTokenCountCompact(256), "256");
  assert.equal(formatTokenCountCompact(4096), "4K");
  assert.equal(formatTokenCountCompact(262144), "256K");
  assert.equal(formatTokenCountCompact(524288), "512K");
  assert.equal(formatTokenCountCompact(1048576), "1M");
  assert.equal(formatTokenCountCompact(1572864), "1.5M");
  assert.equal(formatTokenCountCompact(2097152), "2M");
});

test("isOpenAiResponsesEndpoint and inferEndpointProfile detect Responses API endpoints", () => {
  assert.equal(isOpenAiResponsesEndpoint({ completionEndpoint: "/v1/responses" }), true);
  assert.equal(isOpenAiResponsesEndpoint({ completionEndpoint: "/v1/responses/" }), true);
  assert.equal(isOpenAiResponsesEndpoint({ completionEndpoint: "/proxy/v1/responses" }), true);
  assert.equal(isOpenAiResponsesEndpoint({ completionEndpoint: "/v1/chat/completions" }), false);
  assert.equal(inferEndpointProfile("/v1/responses", "/v1/models"), "openai_responses");
  assert.equal(inferEndpointProfile("/v1/chat/completions", "/v1/models"), "openai");
  assert.equal(inferEndpointProfile("/api/chat", "/api/tags"), "ollama_native");
});
