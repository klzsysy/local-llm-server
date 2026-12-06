import { APP_VERSION, REPORT_SCHEMA_VERSION } from "./constants.mjs";
import { pickText } from "./i18n.mjs";
import { computeRunSummaryMetrics } from "./metrics.mjs";
import { average } from "./utils.mjs";

export function buildJsonReportPayload({ runConfig, hardware, capabilitySummary, results, requestDetails, runStartedAt, runFinishedAt }) {
  const cleanResults = (results || []).map((row) => ({
    batchId: row.batchId,
    mode: row.mode,
    concurrency: row.concurrency,
    targetInput: row.targetInput,
    targetOutput: row.targetOutput,
    roundCount: row.roundCount || 1,
    requestedRoundCount: row.requestedRoundCount || row.roundCount || 1,
    throughputCv: row.throughputCv ?? null,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    wallClockMs: row.wallClockMs,
    observedPrefillThroughput: row.observedPrefillThroughput,
    observedDecodeThroughput: row.observedDecodeThroughput,
    requestThroughput: row.requestThroughput,
    outputThroughput: row.outputThroughput,
    totalTokenThroughput: row.totalTokenThroughput,
    ttftP50Ms: row.ttftP50Ms,
    ttftP95Ms: row.ttftP95Ms,
    answerTtftP50Ms: row.answerTtftP50Ms ?? null,
    tpotP50Ms: row.tpotP50Ms,
    tpotP95Ms: row.tpotP95Ms,
    e2elP50Ms: row.e2elP50Ms,
    e2elP95Ms: row.e2elP95Ms,
    status: row.status,
    successCount: row.successCount,
    requestCount: row.requestCount,
    comparableCount: row.comparableCount,
    exactUsageCount: row.exactUsageCount,
    approximateCount: row.approximateCount,
    hasReasoningCount: row.hasReasoningCount || 0,
    retriedCount: row.retriedCount || 0,
    tokenCountModeSummary: row.tokenCountModeSummary || "",
    serverMetricsDelta: row.serverMetricsDelta || null,
    errors: row.errors || []
  }));

  const summary = computeRunSummaryMetrics(cleanResults, requestDetails);

  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    runStartedAt: runStartedAt ? new Date(runStartedAt).toISOString() : null,
    runFinishedAt: runFinishedAt ? new Date(runFinishedAt).toISOString() : null,
    runConfig: runConfig || {},
    hardware: hardware || {},
    capabilitySummary: capabilitySummary || {},
    summary: {
      completedBatches: summary.completedBatches,
      totalRequests: summary.totalRequests,
      successRequests: summary.successRequests,
      successRate: summary.successRate,
      peakPrefillThroughput: summary.peakPrefill?.value ?? null,
      peakDecodeThroughput: summary.peakDecode?.value ?? null,
      bestSingleDecodeThroughput: summary.bestSingleDecode?.value ?? null,
      ttftP50Ms: summary.ttftP50Ms,
      ttftP95Ms: summary.ttftP95Ms,
      tpotP50Ms: summary.tpotP50Ms,
      e2elP50Ms: summary.e2elP50Ms,
      requestThroughput: summary.requestThroughput,
      outputThroughput: summary.outputThroughput,
      totalTokenThroughput: summary.totalTokenThroughput
    },
    results: cleanResults,
    requestDetails: (requestDetails || []).map((item) => ({ ...item }))
  };
}

export function parseBaselineReportJson(jsonText, fileName = "") {
  let parsed;
  try {
    parsed = JSON.parse(String(jsonText || ""));
  } catch (error) {
    throw new Error(pickText("无法解析基线 JSON 文件。", "Could not parse baseline JSON file."));
  }

  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.results) || !parsed.results.length) {
    throw new Error(pickText("基线 JSON 缺少有效的 results 数组。", "Baseline JSON does not contain a valid non-empty results array."));
  }

  const validResults = parsed.results.filter((row) =>
    row && typeof row === "object" && Number.isFinite(Number(row.concurrency)) && Number.isFinite(Number(row.targetInput))
  );
  if (!validResults.length) {
    throw new Error(pickText("基线 JSON 中没有可用的 case 结果。", "No valid case results found in baseline JSON."));
  }

  const model = parsed.runConfig?.model || "";
  const framework = parsed.hardware?.framework || parsed.capabilitySummary?.framework || "";
  const shortFileName = String(fileName || "").replace(/\.json$/i, "");
  const label = [model, framework].filter(Boolean).join(" / ") || shortFileName || pickText("基线", "Baseline");

  return {
    label,
    shortTag: pickText("基线", "Base"),
    fileName: fileName || "",
    exportedAt: parsed.exportedAt || "",
    runConfig: parsed.runConfig || {},
    hardware: parsed.hardware || {},
    results: validResults
  };
}

export function computeBaselineComparison(currentResults, baselineReport) {
  if (!baselineReport || !Array.isArray(baselineReport.results) || !baselineReport.results.length) {
    return null;
  }

  const baselineMap = new Map();
  baselineReport.results.forEach((row) => {
    if (row.status === "error") {
      return;
    }
    const key = `${row.concurrency}:${row.targetInput}`;
    baselineMap.set(key, row);
  });

  const matchedPairs = [];
  (currentResults || []).forEach((row) => {
    if (row.status === "error") {
      return;
    }
    const key = `${row.concurrency}:${row.targetInput}`;
    const base = baselineMap.get(key);
    if (base) {
      matchedPairs.push({ current: row, baseline: base });
    }
  });

  const calcAvgDeltaPct = (getter) => {
    const ratios = [];
    matchedPairs.forEach(({ current, baseline }) => {
      const cVal = Number(getter(current));
      const bVal = Number(getter(baseline));
      if (Number.isFinite(cVal) && Number.isFinite(bVal) && bVal > 0) {
        ratios.push(((cVal - bVal) / bVal) * 100);
      }
    });
    return average(ratios);
  };

  return {
    matchedCount: matchedPairs.length,
    baselineCount: baselineReport.results.length,
    prefillDeltaPct: calcAvgDeltaPct((r) => r.observedPrefillThroughput),
    decodeDeltaPct: calcAvgDeltaPct((r) => r.observedDecodeThroughput),
    ttftP50DeltaPct: calcAvgDeltaPct((r) => r.ttftP50Ms),
    e2elP50DeltaPct: calcAvgDeltaPct((r) => r.e2elP50Ms)
  };
}
