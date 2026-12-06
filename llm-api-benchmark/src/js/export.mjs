import { buildResultDiagnostics } from "./metrics.mjs";
import { escapeCsv, nullableCsvNumber, nullableCsvSeconds } from "./utils.mjs";

const UTF8_BOM = "\uFEFF";

export function buildCaseResultsCsv(results, runMeta = {}) {
  const header = [
    "batch_id", "model", "framework", "gpu", "features", "prompt_mode", "target_output_tokens",
    "round_count", "requested_round_count", "throughput_cv", "token_count_mode", "mode", "concurrency",
    "target_input_tokens", "avg_input_tokens", "avg_output_tokens", "prefill_throughput",
    "request_throughput", "decode_throughput", "total_token_throughput",
    "ttft_p50_seconds", "ttft_p95_seconds", "answer_ttft_p50_seconds",
    "tpot_p50_milliseconds", "tpot_p95_milliseconds", "e2el_p50_seconds", "e2el_p95_seconds", "wall_clock_seconds",
    "success_count", "request_count", "comparable_count", "exact_usage_count", "approximate_count",
    "has_reasoning_count", "retried_count",
    "server_prompt_token_delta", "server_generation_token_delta", "server_request_delta",
    "server_prefix_cache_hits_delta", "server_spec_acceptance_rate",
    "diagnostics", "status", "errors"
  ];

  const rows = (results || []).map((item) => [
    item.batchId,
    runMeta.model || "",
    runMeta.framework || "",
    runMeta.gpu || "",
    runMeta.features || "",
    runMeta.promptMode || "",
    item.targetOutput ?? runMeta.targetOutput ?? "",
    item.roundCount || 1,
    item.requestedRoundCount || item.roundCount || 1,
    nullableCsvNumber(item.throughputCv),
    item.tokenCountModeSummary || "",
    item.mode,
    item.concurrency,
    item.targetInput,
    nullableCsvNumber(item.inputTokens),
    nullableCsvNumber(item.outputTokens),
    nullableCsvNumber(item.observedPrefillThroughput),
    nullableCsvNumber(item.requestThroughput),
    nullableCsvNumber(item.observedDecodeThroughput),
    nullableCsvNumber(item.totalTokenThroughput),
    nullableCsvSeconds(item.ttftP50Ms),
    nullableCsvSeconds(item.ttftP95Ms),
    nullableCsvSeconds(item.answerTtftP50Ms),
    nullableCsvNumber(item.tpotP50Ms),
    nullableCsvNumber(item.tpotP95Ms),
    nullableCsvSeconds(item.e2elP50Ms),
    nullableCsvSeconds(item.e2elP95Ms),
    nullableCsvSeconds(item.wallClockMs),
    item.successCount,
    item.requestCount,
    item.comparableCount,
    item.exactUsageCount,
    item.approximateCount,
    item.hasReasoningCount || 0,
    item.retriedCount || 0,
    nullableCsvNumber(item.serverMetricsDelta?.promptTokens),
    nullableCsvNumber(item.serverMetricsDelta?.generationTokens),
    nullableCsvNumber(item.serverMetricsDelta?.requests),
    nullableCsvNumber(item.serverMetricsDelta?.prefixCacheHits),
    nullableCsvNumber(item.serverMetricsDelta?.specAcceptanceRate),
    buildResultDiagnostics(item).join(" | "),
    item.status,
    (item.errors || []).join(" | ")
  ]);

  return UTF8_BOM + [header, ...rows]
    .map((row) => row.map(escapeCsv).join(","))
    .join("\n");
}

export function buildRequestDetailsCsv(requestDetails, runMeta = {}) {
  const header = [
    "batch_id", "model", "framework", "round_index", "mode", "concurrency",
    "target_input_tokens", "target_output_tokens", "request_index", "status",
    "attempt_count", "comparable", "exact_usage", "has_reasoning_output", "token_count_mode",
    "estimated_input_tokens", "input_tokens", "output_tokens",
    "ttft_seconds", "answer_ttft_seconds", "tpot_milliseconds", "e2el_seconds", "error"
  ];

  const rows = (requestDetails || []).map((item) => [
    item.batchId,
    runMeta.model || "",
    runMeta.framework || "",
    item.roundIndex || 1,
    item.mode,
    item.concurrency,
    item.targetInput,
    item.targetOutput ?? runMeta.targetOutput ?? "",
    item.requestIndex,
    item.status,
    item.attemptCount || 1,
    item.comparable,
    item.exactUsage,
    Boolean(item.hasReasoningOutput),
    item.tokenCountMode || "",
    nullableCsvNumber(item.estimatedInputTokens),
    nullableCsvNumber(item.inputTokens),
    nullableCsvNumber(item.outputTokens),
    nullableCsvSeconds(item.ttftMs),
    nullableCsvSeconds(item.answerTtftMs),
    nullableCsvNumber(item.tpotMs),
    nullableCsvSeconds(item.e2eMs),
    item.error || ""
  ]);

  return UTF8_BOM + [header, ...rows]
    .map((row) => row.map(escapeCsv).join(","))
    .join("\n");
}
