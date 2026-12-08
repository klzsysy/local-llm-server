import test from "node:test";
import assert from "node:assert/strict";
import {
  aggregateBatch,
  buildResultDiagnostics,
  computeIntervalUnionMs,
  computeRunSummaryMetrics
} from "../src/js/metrics.mjs";
import {
  annotateMetricsSnapshotRates,
  buildServerMetricsDelta,
  parseMetricsCapabilities
} from "../src/js/prometheus.mjs";
import {
  buildChartSeriesData,
  buildLineChartSvg,
  resolveConcurrencyColor
} from "../src/js/charts.mjs";
import {
  buildJsonReportPayload,
  computeBaselineComparison,
  parseBaselineReportJson
} from "../src/js/compare.mjs";
import { buildShareSnapshotSvgDocument } from "../src/js/snapshot.mjs";

test("computeIntervalUnionMs matches single-wave span and excludes disjoint gaps", () => {
  // Overlapping single wave: [0, 500], [10, 600], [5, 550] -> union [0, 600] = 600ms
  assert.equal(computeIntervalUnionMs([[0, 500], [10, 600], [5, 550]]), 600);
  // Disjoint requestRate > 0 arrivals: [0, 200], [5000, 5200], [10000, 10200] -> union = 600ms (NOT 10200ms!)
  assert.equal(computeIntervalUnionMs([[0, 200], [5000, 5200], [10000, 10200]]), 600);
  // Mixed overlap + gap
  assert.equal(computeIntervalUnionMs([[0, 300], [200, 500], [2000, 2400]]), 900);
});

test("aggregateBatch uses interval union and buildResultDiagnostics detects early EOS output drift", () => {
  const batch = { batchId: 1, mode: "parallel", concurrency: 2, targetInput: 1024, targetOutput: 512, requestCount: 2 };
  const reqs = [
    {
      requestIndex: 1, requestStartedAtMs: 0, firstTokenAtMs: 250, requestEndedAtMs: 1250,
      estimatedInputTokens: 1024, inputTokens: 1024, outputTokens: 80, ttftMs: 250, tpotMs: 12.6, e2eMs: 1250,
      exactUsage: true, comparable: true, hasReasoningOutput: false, tokenCountMode: "render"
    },
    {
      requestIndex: 2, requestStartedAtMs: 5000, firstTokenAtMs: 5250, requestEndedAtMs: 6250,
      estimatedInputTokens: 1024, inputTokens: 1024, outputTokens: 80, ttftMs: 250, tpotMs: 12.6, e2eMs: 1250,
      exactUsage: true, comparable: true, hasReasoningOutput: false, tokenCountMode: "render"
    }
  ];
  const agg = aggregateBatch(batch, reqs, [], 6250);
  // Active prefill union is 250 + 250 = 500ms -> 2048 / 0.5s = 4096 tok/s (not 2048 / 5.25s = 390 tok/s!)
  assert.equal(Math.round(agg.observedPrefillThroughput), 4096);
  const diag = buildResultDiagnostics(agg).join(" | ");
  assert.ok(diag.includes("输出偏差") || diag.includes("output drift"), `Expected output drift diagnostic, got: ${diag}`);
  assert.ok(diag.includes("n=2"), `Expected small sample diagnostic, got: ${diag}`);
});

test("Prometheus parser sums multi-rank gauges, filters by model, and computes run-scoped histogram/counter deltas", () => {
  const beforeMetrics = `
vllm:num_requests_running{model_name="model-a",engine="0"} 1
vllm:num_requests_running{model_name="model-a",engine="1"} 2
vllm:num_requests_running{model_name="model-b",engine="0"} 9
vllm:prefix_cache_queries_total{model_name="model-a"} 1000
vllm:prefix_cache_hits_total{model_name="model-a"} 900
vllm:spec_decode_num_draft_tokens_total{model_name="model-a"} 1000
vllm:spec_decode_num_accepted_tokens_total{model_name="model-a"} 200
vllm:time_to_first_token_seconds_bucket{model_name="model-a",le="0.5"} 100
vllm:time_to_first_token_seconds_bucket{model_name="model-a",le="2.0"} 100
vllm:time_to_first_token_seconds_bucket{model_name="model-a",le="+Inf"} 100
`;
  const afterMetrics = `
vllm:num_requests_running{model_name="model-a",engine="0"} 3
vllm:num_requests_running{model_name="model-a",engine="1"} 4
vllm:num_requests_running{model_name="model-b",engine="0"} 9
vllm:prefix_cache_queries_total{model_name="model-a"} 1100
vllm:prefix_cache_hits_total{model_name="model-a"} 910
vllm:spec_decode_num_draft_tokens_total{model_name="model-a"} 1200
vllm:spec_decode_num_accepted_tokens_total{model_name="model-a"} 360
vllm:time_to_first_token_seconds_bucket{model_name="model-a",le="0.5"} 100
vllm:time_to_first_token_seconds_bucket{model_name="model-a",le="2.0"} 110
vllm:time_to_first_token_seconds_bucket{model_name="model-a",le="+Inf"} 110
`;
  const before = parseMetricsCapabilities(beforeMetrics, "model-a").snapshot;
  const after = parseMetricsCapabilities(afterMetrics, "model-a").snapshot;

  assert.equal(before.runningRequests, 3, "Should sum across engine=0 and engine=1 for model-a only");
  assert.equal(after.runningRequests, 7);

  const delta = buildServerMetricsDelta(before, after);
  assert.equal(delta.prefixCacheQueries, 100);
  assert.equal(delta.prefixCacheHits, 10);
  assert.ok(Math.abs(delta.prefixCacheHitRate - 0.1) < 1e-6, "Run prefix hit rate should be 10/100=10%, not cumulative 910/1100");
  assert.ok(Math.abs(delta.specAcceptanceRate - 0.8) < 1e-6, "Run spec acceptance should be 160/200=80%, not cumulative 360/1200");
  assert.ok(delta.serverTtftP95Ms > 1800 && delta.serverTtftP95Ms <= 2000, `Run TTFT P95 should come from delta bucket (0.5..2.0s), got ${delta.serverTtftP95Ms}`);

  annotateMetricsSnapshotRates(after, before, before);
  assert.equal(after.specAcceptanceScope, "run");
  assert.equal(after.serverTtftScope, "run");
});

test("Prometheus parser respects vLLM enable_prefix_caching flag and sums local + external prefix cache counters", () => {
  const disabledMetrics = `
vllm:prefix_cache_queries_total{engine="0",model_name="Qwen4-35B-A3B"} 0.0
vllm:prefix_cache_hits_total{engine="0",model_name="Qwen4-35B-A3B"} 0.0
vllm:external_prefix_cache_queries_total{engine="0",model_name="Qwen4-35B-A3B"} 0.0
vllm:external_prefix_cache_hits_total{engine="0",model_name="Qwen4-35B-A3B"} 0.0
vllm:cache_config_info{block_size="1152",enable_prefix_caching="False",engine="0",gpu_memory_utilization="0.88",num_gpu_blocks="1126"} 1.0
`;
  const disabled = parseMetricsCapabilities(disabledMetrics, "Qwen4-35B-A3B");
  assert.equal(disabled.capabilities.prefixCacheMetrics, true);
  assert.equal(disabled.capabilities.prefixCacheEnabled, false);
  assert.ok(!disabled.features.includes("prefix cache"), "Should not tag 'prefix cache' when enable_prefix_caching=False");
  assert.ok(disabled.notes.includes("enable_prefix_caching=False"));
  assert.equal(disabled.snapshot.prefixCacheHitRate, null);
  assert.equal(disabled.snapshot.prefixCacheHitRateScope, null);

  const enabledIdleMetrics = `
vllm:prefix_cache_queries_total{engine="0",model_name="Qwen4-35B-A3B"} 0.0
vllm:prefix_cache_hits_total{engine="0",model_name="Qwen4-35B-A3B"} 0.0
vllm:cache_config_info{block_size="128",enable_prefix_caching="True",engine="0"} 1.0
`;
  const enabledIdle = parseMetricsCapabilities(enabledIdleMetrics, "Qwen4-35B-A3B");
  assert.equal(enabledIdle.capabilities.prefixCacheEnabled, true);
  assert.ok(enabledIdle.features.includes("prefix cache"));
  assert.equal(enabledIdle.snapshot.prefixCacheHitRate, null);
  assert.equal(enabledIdle.snapshot.prefixCacheHitRateScope, null);

  const noConfigIdle = parseMetricsCapabilities(`
vllm:prefix_cache_queries_total{model_name="m"} 0
vllm:prefix_cache_hits_total{model_name="m"} 0
`, "m");
  assert.equal(noConfigIdle.capabilities.prefixCacheEnabled, undefined);
  assert.ok(!noConfigIdle.features.includes("prefix cache"), "Should not infer enabled from zero counters without cache_config_info");

  const noConfigActive = parseMetricsCapabilities(`
vllm:prefix_cache_queries_total{model_name="m"} 0
vllm:prefix_cache_hits_total{model_name="m"} 0
vllm:external_prefix_cache_queries_total{model_name="m"} 200
vllm:external_prefix_cache_hits_total{model_name="m"} 50
`, "m");
  assert.equal(noConfigActive.capabilities.prefixCacheEnabled, true);
  assert.ok(noConfigActive.features.includes("prefix cache"));
  assert.equal(noConfigActive.snapshot.prefixCacheQueries, 200);
  assert.equal(noConfigActive.snapshot.prefixCacheHits, 50);
  assert.ok(Math.abs(noConfigActive.snapshot.prefixCacheHitRate - 0.25) < 1e-6);
  assert.equal(noConfigActive.snapshot.prefixCacheHitRateScope, "cumulative");
});

test("Charts keep consistent colors without concurrency=1, widen right margin, compact X ticks, and overlay baseline", () => {
  const currentResults = [
    { batchId: 1, concurrency: 2, targetInput: 4096, inputTokens: 4100, observedPrefillThroughput: 12000, status: "success", successCount: 4 },
    { batchId: 2, concurrency: 4, targetInput: 4096, inputTokens: 4100, observedPrefillThroughput: 24000, status: "success", successCount: 8 }
  ];
  const baselineResults = [
    { batchId: 1, concurrency: 2, targetInput: 4096, inputTokens: 4100, observedPrefillThroughput: 10000, status: "success", successCount: 4 },
    { batchId: 2, concurrency: 4, targetInput: 4096, inputTokens: 4100, observedPrefillThroughput: 20000, status: "success", successCount: 8 }
  ];

  const { categories, series } = buildChartSeriesData({
    currentResults,
    baselineResults,
    baselineLabel: "vLLM 0.7",
    metricGetter: (r) => r.observedPrefillThroughput,
    allConcurrencies: [2, 4]
  });

  // Concurrency 2 should match resolveConcurrencyColor(2, [2, 4]) consistently across table and chart.
  assert.equal(series[0].color, resolveConcurrencyColor(2, [2, 4]));
  assert.equal(series[1].color, resolveConcurrencyColor(4, [2, 4]));
  assert.equal(series[2].isBaseline, true);
  assert.equal(series[2].color, series[0].color);

  const svg = buildLineChartSvg(series, "Input", "Prefill tok/s", categories, { isLightTheme: false });
  assert.ok(svg.includes('stroke-dasharray="6 4"'), "Baseline curve should render dashed");
  assert.ok(svg.includes(">4K</text>"), "X ticks should render compact 4K labels");
  // Right Y-axis text at width(720) - rightPadding(66) + 10 = 664 (plenty of room before 720).
  assert.ok(svg.includes('x="664"'), "Right Y-axis label should have adequate right margin");
});

test("JSON report export/import, A/B delta comparison, and SVG snapshot generation work end-to-end", () => {
  const baseRows = [
    {
      batchId: 1, mode: "single", concurrency: 1, targetInput: 2048, targetOutput: 512,
      inputTokens: 2050, outputTokens: 512, wallClockMs: 5000,
      observedPrefillThroughput: 4000, observedDecodeThroughput: 100,
      requestThroughput: 0.2, outputThroughput: 100, totalTokenThroughput: 500,
      ttftP50Ms: 500, ttftP95Ms: 550, tpotP50Ms: 10, tpotP95Ms: 11, e2elP50Ms: 5000, e2elP95Ms: 5200,
      status: "success", successCount: 2, requestCount: 2, comparableCount: 2, exactUsageCount: 2, approximateCount: 0, errors: []
    }
  ];
  const curRows = [
    {
      ...baseRows[0],
      observedPrefillThroughput: 5000, // +25%
      observedDecodeThroughput: 120,   // +20%
      ttftP50Ms: 400,                  // -20%
      e2elP50Ms: 4500                  // -10%
    }
  ];

  const report = buildJsonReportPayload({
    runConfig: { model: "Qwen3-32B" },
    hardware: { framework: "vLLM 0.8", gpu: "RTX 4090" },
    results: baseRows,
    requestDetails: []
  });
  const parsed = parseBaselineReportJson(JSON.stringify(report), "baseline.json");
  assert.equal(parsed.label, "Qwen3-32B / vLLM 0.8");

  const cmp = computeBaselineComparison(curRows, parsed);
  assert.equal(cmp.matchedCount, 1);
  assert.ok(Math.abs(cmp.prefillDeltaPct - 25) < 1e-6);
  assert.ok(Math.abs(cmp.decodeDeltaPct - 20) < 1e-6);
  assert.ok(Math.abs(cmp.ttftP50DeltaPct - (-20)) < 1e-6);
  assert.ok(Math.abs(cmp.e2elP50DeltaPct - (-10)) < 1e-6);

  const summary = computeRunSummaryMetrics(curRows, []);
  assert.equal(summary.peakPrefill.value, 5000);
  assert.equal(summary.bestSingleDecode.value, 120);

  const snap = buildShareSnapshotSvgDocument({
    width: 880,
    isLightTheme: false,
    results: curRows,
    requestDetails: [],
    planLength: 1,
    modelName: "Qwen3-32B",
    modelContext: 32768,
    testConfigValue: "16K / 512 out",
    testConfigNote: "Conc 1 · Rounds 2",
    strictComparable: true,
    hardware: { system: "macOS / Chrome", cpu: "16 cores", memory: "64 GB", gpu: "RTX 4090", framework: "vLLM 0.8" },
    features: ["mtp", "prefix cache"],
    baselineLabel: parsed.label,
    charts: []
  });
  assert.ok(snap.svg.includes("<svg ") && snap.svg.includes("</svg>"));
  assert.ok(snap.svg.includes("Peak Prefill tok/s"));
  assert.ok(snap.height > 400);
});
