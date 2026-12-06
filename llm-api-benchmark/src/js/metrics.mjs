import { pickText } from "./i18n.mjs";
import {
  average,
  coefficientOfVariation,
  formatInteger,
  formatNumber,
  percentile,
  roundMetricInput,
  sum
} from "./utils.mjs";

// Compute the exact union duration of a set of [start, end] intervals in ms.
// Matches (max(end) - min(start)) for overlapping single-wave batches while
// cleanly excluding idle gaps in requestRate > 0, multi-wave, or retry-backoff runs.
export function computeIntervalUnionMs(intervals) {
  const valid = (intervals || [])
    .filter(([start, end]) => Number.isFinite(start) && Number.isFinite(end) && end > start)
    .sort((left, right) => left[0] - right[0]);

  if (!valid.length) {
    return 0;
  }

  let totalMs = 0;
  let [currentStart, currentEnd] = valid[0];
  for (let index = 1; index < valid.length; index += 1) {
    const [nextStart, nextEnd] = valid[index];
    if (nextStart <= currentEnd) {
      if (nextEnd > currentEnd) {
        currentEnd = nextEnd;
      }
    } else {
      totalMs += currentEnd - currentStart;
      currentStart = nextStart;
      currentEnd = nextEnd;
    }
  }
  totalMs += currentEnd - currentStart;
  return Math.max(0, totalMs);
}

export function summarizeTokenCountModes(details) {
  const counts = new Map();
  (details || []).forEach((item) => {
    const mode = item?.tokenCountMode || "unknown";
    counts.set(mode, (counts.get(mode) || 0) + 1);
  });
  const entries = Array.from(counts.entries()).sort((left, right) => right[1] - left[1]);
  if (!entries.length) {
    return "";
  }
  if (entries.length === 1) {
    return entries[0][0];
  }
  return entries.map(([mode, count]) => `${mode}:${count}`).join(" ");
}

export function buildRequestDetail(batch, settledItem, roundIndex) {
  if (!settledItem.ok) {
    return {
      batchId: batch.batchId,
      roundIndex,
      mode: batch.mode,
      concurrency: batch.concurrency,
      targetInput: batch.targetInput,
      targetOutput: batch.targetOutput || null,
      requestIndex: settledItem.requestIndex,
      attemptCount: settledItem.attemptCount || 1,
      status: "error",
      comparable: false,
      exactUsage: false,
      hasReasoningOutput: false,
      tokenCountMode: "",
      estimatedInputTokens: null,
      inputTokens: null,
      outputTokens: null,
      ttftMs: null,
      answerTtftMs: null,
      tpotMs: null,
      e2eMs: null,
      error: settledItem.error
    };
  }

  const data = settledItem.data;
  return {
    batchId: batch.batchId,
    roundIndex,
    mode: batch.mode,
    concurrency: batch.concurrency,
    targetInput: batch.targetInput,
    targetOutput: batch.targetOutput || null,
    requestIndex: data.requestIndex,
    attemptCount: data.attemptCount || 1,
    status: "success",
    comparable: data.comparable,
    exactUsage: data.exactUsage,
    hasReasoningOutput: Boolean(data.hasReasoningOutput),
    tokenCountMode: data.tokenCountMode || "",
    estimatedInputTokens: data.estimatedInputTokens,
    inputTokens: data.inputTokens,
    outputTokens: data.outputTokens,
    ttftMs: data.ttftMs,
    answerTtftMs: data.answerTtftMs ?? data.ttftMs,
    tpotMs: data.tpotMs,
    e2eMs: data.e2eMs,
    error: ""
  };
}

export function stripVerboseRequestFields(item) {
  if (!item) {
    return item;
  }
  return {
    requestIndex: item.requestIndex,
    attemptCount: item.attemptCount || 1,
    requestStartedAtMs: item.requestStartedAtMs,
    firstTokenAtMs: item.firstTokenAtMs,
    firstAnswerTokenAtMs: item.firstAnswerTokenAtMs,
    requestEndedAtMs: item.requestEndedAtMs,
    estimatedInputTokens: item.estimatedInputTokens,
    inputTokens: item.inputTokens,
    outputTokens: item.outputTokens,
    ttftMs: item.ttftMs,
    answerTtftMs: item.answerTtftMs,
    tpotMs: item.tpotMs,
    e2eMs: item.e2eMs,
    totalMs: item.totalMs,
    exactUsage: item.exactUsage,
    hasReasoningOutput: Boolean(item.hasReasoningOutput),
    tokenCountMode: item.tokenCountMode || "heuristic",
    comparable: item.comparable
  };
}

export function aggregateBatch(batch, successful, failed, wallClockMs) {
  const compactSuccessful = (successful || []).map(stripVerboseRequestFields);
  const successCount = compactSuccessful.length;
  const requestCount = batch.requestCount;
  const status = successCount === requestCount ? "success" : successCount > 0 ? "partial" : "error";
  const totalCompletionTokens = sum(compactSuccessful.map((item) => item.outputTokens));
  const totalPromptTokens = sum(compactSuccessful.map((item) => item.inputTokens));
  const comparableSuccessful = compactSuccessful.filter((item) => item.comparable);
  const exactUsageCount = compactSuccessful.filter((item) => item.exactUsage).length;
  const hasReasoningCount = compactSuccessful.filter((item) => item.hasReasoningOutput).length;
  const retriedCount = compactSuccessful.filter((item) => (item.attemptCount || 1) > 1).length;

  const prefillObservedSuccessful = compactSuccessful.filter((item) =>
    item.inputTokens != null
    && item.inputTokens > 0
    && item.requestStartedAtMs != null
    && item.firstTokenAtMs != null
  );
  const decodeObservedSuccessful = compactSuccessful.filter((item) =>
    Math.max((item.outputTokens || 0) - 1, 0) > 0
    && item.firstTokenAtMs != null
    && item.requestEndedAtMs != null
  );

  const prefillObservedTokens = sum(prefillObservedSuccessful.map((item) => item.inputTokens));
  const totalDecodeTokens = sum(decodeObservedSuccessful.map((item) => Math.max((item.outputTokens || 0) - 1, 0)));

  const prefillPhaseMs = computeIntervalUnionMs(
    prefillObservedSuccessful.map((item) => [item.requestStartedAtMs, item.firstTokenAtMs])
  );
  const decodePhaseMs = computeIntervalUnionMs(
    decodeObservedSuccessful.map((item) => [item.firstTokenAtMs, item.requestEndedAtMs])
  );

  const observedPrefillThroughput = prefillObservedTokens > 0 && prefillPhaseMs > 0
    ? prefillObservedTokens / (prefillPhaseMs / 1000)
    : null;
  const observedDecodeThroughput = totalDecodeTokens > 0 && decodePhaseMs > 0
    ? totalDecodeTokens / (decodePhaseMs / 1000)
    : null;

  return {
    batchId: batch.batchId,
    roundIndex: batch.roundIndex || 1,
    mode: batch.mode,
    concurrency: batch.concurrency,
    targetInput: batch.targetInput,
    targetOutput: batch.targetOutput || null,
    estimatedInput: average(compactSuccessful.map((item) => item.estimatedInputTokens)) || batch.targetInput,
    inputTokens: average(compactSuccessful.map((item) => item.inputTokens)),
    chartInputTokens: roundMetricInput(average(compactSuccessful.map((item) => item.inputTokens)) || batch.targetInput),
    outputTokens: average(compactSuccessful.map((item) => item.outputTokens)),
    wallClockMs,
    observedPrefillThroughput,
    observedDecodeThroughput,
    requestThroughput: wallClockMs > 0 ? successCount / (wallClockMs / 1000) : null,
    outputThroughput: wallClockMs > 0 ? totalCompletionTokens / (wallClockMs / 1000) : null,
    totalTokenThroughput: wallClockMs > 0 ? (totalPromptTokens + totalCompletionTokens) / (wallClockMs / 1000) : null,
    ttftP50Ms: percentile(comparableSuccessful.map((item) => item.ttftMs), 50),
    ttftP95Ms: percentile(comparableSuccessful.map((item) => item.ttftMs), 95),
    answerTtftP50Ms: percentile(comparableSuccessful.map((item) => item.answerTtftMs ?? item.ttftMs), 50),
    tpotP50Ms: percentile(comparableSuccessful.map((item) => item.tpotMs), 50),
    tpotP95Ms: percentile(comparableSuccessful.map((item) => item.tpotMs), 95),
    e2elP50Ms: percentile(compactSuccessful.map((item) => item.e2eMs), 50),
    e2elP95Ms: percentile(compactSuccessful.map((item) => item.e2eMs), 95),
    totalPromptTokens,
    totalCompletionTokens,
    prefillObservedTokens,
    prefillPhaseMs,
    decodeObservedTokens: totalDecodeTokens,
    decodePhaseMs,
    status,
    successCount,
    requestCount,
    comparableCount: comparableSuccessful.length,
    exactUsageCount,
    approximateCount: successCount - exactUsageCount,
    hasReasoningCount,
    retriedCount,
    tokenCountModeSummary: summarizeTokenCountModes(compactSuccessful),
    errors: (failed || []).map((item) => item.error),
    details: compactSuccessful
  };
}

export function aggregateBatchRounds(batch, rounds) {
  const safeRounds = (rounds || []).filter(Boolean);
  if (!safeRounds.length) {
    return aggregateBatch(batch, [], [{
      error: pickText("没有完成任何测量轮。", "No measured round completed.")
    }], 0);
  }

  if (safeRounds.length === 1) {
    const requestedRoundCount = Math.max(1, batch.repeatRounds || 1);
    const requestCount = requestedRoundCount > 1
      ? Math.max(safeRounds[0].requestCount, batch.requestCount * requestedRoundCount)
      : safeRounds[0].requestCount;
    const status = requestedRoundCount > 1
      ? (safeRounds[0].successCount > 0 ? "partial" : "error")
      : safeRounds[0].status;
    return {
      ...safeRounds[0],
      status,
      requestCount,
      roundCount: 1,
      requestedRoundCount,
      throughputCv: null,
      roundMetrics: safeRounds
    };
  }

  const successful = safeRounds.flatMap((item) => item.details || []);
  const successCount = sum(safeRounds.map((item) => item.successCount));
  const completedRequestCount = sum(safeRounds.map((item) => item.requestCount));
  const requestedRoundCount = Math.max(1, batch.repeatRounds || safeRounds.length);
  const requestCount = safeRounds.length < requestedRoundCount
    ? Math.max(completedRequestCount, batch.requestCount * requestedRoundCount)
    : completedRequestCount;
  const wallClockMs = sum(safeRounds.map((item) => item.wallClockMs));
  const totalCompletionTokens = sum(safeRounds.map((item) => item.totalCompletionTokens));
  const totalPromptTokens = sum(safeRounds.map((item) => item.totalPromptTokens));
  const prefillObservedTokens = sum(safeRounds.map((item) => item.prefillObservedTokens));
  const prefillPhaseMs = sum(safeRounds.map((item) => item.prefillPhaseMs));
  const decodeObservedTokens = sum(safeRounds.map((item) => item.decodeObservedTokens));
  const decodePhaseMs = sum(safeRounds.map((item) => item.decodePhaseMs));
  const comparableSuccessful = successful.filter((item) => item.comparable);
  const exactUsageCount = successful.filter((item) => item.exactUsage).length;
  const hasReasoningCount = successful.filter((item) => item.hasReasoningOutput).length;
  const retriedCount = successful.filter((item) => (item.attemptCount || 1) > 1).length;
  const status = successCount === requestCount ? "success" : successCount > 0 ? "partial" : "error";
  const totalTokenThroughputValues = safeRounds
    .map((item) => item.totalTokenThroughput)
    .filter((value) => value != null && !Number.isNaN(value));

  return {
    batchId: batch.batchId,
    mode: batch.mode,
    concurrency: batch.concurrency,
    targetInput: batch.targetInput,
    targetOutput: batch.targetOutput || null,
    estimatedInput: average(successful.map((item) => item.estimatedInputTokens)) || batch.targetInput,
    inputTokens: average(successful.map((item) => item.inputTokens)),
    chartInputTokens: roundMetricInput(average(successful.map((item) => item.inputTokens)) || batch.targetInput),
    outputTokens: average(successful.map((item) => item.outputTokens)),
    wallClockMs,
    observedPrefillThroughput: prefillObservedTokens > 0 && prefillPhaseMs > 0
      ? prefillObservedTokens / (prefillPhaseMs / 1000)
      : null,
    observedDecodeThroughput: decodeObservedTokens > 0 && decodePhaseMs > 0
      ? decodeObservedTokens / (decodePhaseMs / 1000)
      : null,
    requestThroughput: wallClockMs > 0 ? successCount / (wallClockMs / 1000) : null,
    outputThroughput: wallClockMs > 0 ? totalCompletionTokens / (wallClockMs / 1000) : null,
    totalTokenThroughput: wallClockMs > 0 ? (totalPromptTokens + totalCompletionTokens) / (wallClockMs / 1000) : null,
    ttftP50Ms: percentile(comparableSuccessful.map((item) => item.ttftMs), 50),
    ttftP95Ms: percentile(comparableSuccessful.map((item) => item.ttftMs), 95),
    answerTtftP50Ms: percentile(comparableSuccessful.map((item) => item.answerTtftMs ?? item.ttftMs), 50),
    tpotP50Ms: percentile(comparableSuccessful.map((item) => item.tpotMs), 50),
    tpotP95Ms: percentile(comparableSuccessful.map((item) => item.tpotMs), 95),
    e2elP50Ms: percentile(successful.map((item) => item.e2eMs), 50),
    e2elP95Ms: percentile(successful.map((item) => item.e2eMs), 95),
    totalPromptTokens,
    totalCompletionTokens,
    prefillObservedTokens,
    prefillPhaseMs,
    decodeObservedTokens,
    decodePhaseMs,
    status,
    successCount,
    requestCount,
    comparableCount: comparableSuccessful.length,
    exactUsageCount,
    approximateCount: successCount - exactUsageCount,
    hasReasoningCount,
    retriedCount,
    tokenCountModeSummary: summarizeTokenCountModes(successful),
    errors: safeRounds.flatMap((item) => item.errors || []),
    details: successful,
    roundCount: safeRounds.length,
    requestedRoundCount,
    throughputCv: coefficientOfVariation(totalTokenThroughputValues),
    roundMetrics: safeRounds
  };
}

export function compareMetricDelta(clientValue, serverValue) {
  const client = Number(clientValue);
  const server = Number(serverValue);
  if (!Number.isFinite(client) || !Number.isFinite(server) || client <= 0 || server <= 0) {
    return 0;
  }
  return Math.abs(client - server) / Math.max(client, server);
}

export function buildResultDiagnostics(row) {
  const items = [];
  if (!row) {
    return items;
  }
  if (row.warmupWarning) {
    items.push(pickText(`Warmup 失败：${row.warmupWarning}`, `warmup failed: ${row.warmupWarning}`));
  }
  if (row.successCount < row.requestCount) {
    items.push(pickText(`部分失败 ${row.successCount}/${row.requestCount}`, `partial ${row.successCount}/${row.requestCount}`));
  }
  if (row.retriedCount > 0) {
    items.push(pickText(`发生重试 ${row.retriedCount}`, `${row.retriedCount} retried`));
  }
  if (row.hasReasoningCount > 0) {
    items.push(pickText(`含思考输出 ${row.hasReasoningCount}`, `${row.hasReasoningCount} with reasoning`));
  }
  if (row.roundCount > 1 && row.throughputCv != null) {
    if (row.throughputCv >= 0.2) {
      items.push(pickText(`高抖动 CV ${formatNumber(row.throughputCv * 100, 1)}%`, `high jitter CV ${formatNumber(row.throughputCv * 100, 1)}%`));
    } else if (row.throughputCv >= 0.1) {
      items.push(pickText(`轻微抖动 CV ${formatNumber(row.throughputCv * 100, 1)}%`, `mild jitter CV ${formatNumber(row.throughputCv * 100, 1)}%`));
    }
  }
  if (row.approximateCount > 0) {
    items.push(pickText(`近似 token ${row.approximateCount}`, `${row.approximateCount} approximate token count(s)`));
  }
  if (String(row.tokenCountModeSummary || "").includes("heuristic")) {
    items.push(pickText("输入 token 含启发式估算", "heuristic input token counts"));
  }
  if (row.serverMetricsDelta) {
    const promptDrift = compareMetricDelta(row.totalPromptTokens, row.serverMetricsDelta.promptTokens);
    const outputDrift = compareMetricDelta(row.totalCompletionTokens, row.serverMetricsDelta.generationTokens);
    if (row.serverMetricsDelta.prefixCacheHits > 0) {
      items.push(pickText(`Prefix cache 命中 ${formatInteger(row.serverMetricsDelta.prefixCacheHits)}`, `prefix cache hits ${formatInteger(row.serverMetricsDelta.prefixCacheHits)}`));
    }
    if (promptDrift > 0.15) {
      items.push(pickText(`服务端 prompt 计数差 ${formatNumber(promptDrift * 100, 1)}%`, `server prompt delta drift ${formatNumber(promptDrift * 100, 1)}%`));
    }
    if (outputDrift > 0.15) {
      items.push(pickText(`服务端输出计数差 ${formatNumber(outputDrift * 100, 1)}%`, `server output delta drift ${formatNumber(outputDrift * 100, 1)}%`));
    }
  }
  if (row.successCount > 0 && row.comparableCount < row.successCount) {
    items.push(pickText(`不可比 ${row.successCount - row.comparableCount}`, `${row.successCount - row.comparableCount} non-comparable`));
  }
  if (row.inputTokens && row.targetInput) {
    const drift = Math.abs(row.inputTokens - row.targetInput) / Math.max(row.targetInput, 1);
    if (drift > 0.08) {
      items.push(pickText(`输入偏差 ${formatNumber(drift * 100, 1)}%`, `input drift ${formatNumber(drift * 100, 1)}%`));
    }
  }
  if (row.outputTokens != null && row.targetOutput) {
    const outDrift = Math.abs(row.outputTokens - row.targetOutput) / Math.max(row.targetOutput, 1);
    if (outDrift > 0.15) {
      const direction = row.outputTokens < row.targetOutput
        ? pickText("早停/偏短", "short/early EOS")
        : pickText("偏长", "over target");
      items.push(pickText(
        `输出偏差 ${formatNumber(outDrift * 100, 1)}% (${direction})`,
        `output drift ${formatNumber(outDrift * 100, 1)}% (${direction})`
      ));
    }
  }
  if (row.successCount > 0 && row.successCount < 10) {
    items.push(pickText(`小样本 P95 (n=${row.successCount})`, `small sample P95 (n=${row.successCount})`));
  }
  if (!items.length && row.status === "success") {
    items.push(pickText("正常", "ok"));
  }
  return items;
}

export function computeRunSummaryMetrics(results, requestDetails) {
  const safeResults = Array.isArray(results) ? results : [];
  // Only aggregate details from completed batches so in-flight requests never desync from totalWallClockMs.
  const completedBatchIds = new Set(safeResults.map((item) => item.batchId));
  const safeDetails = Array.isArray(requestDetails) && requestDetails.length
    ? requestDetails.filter((item) => completedBatchIds.has(item.batchId))
    : safeResults.flatMap((row) => (row.details || []).map((d) => ({ ...d, status: "success" })));

  const totalRequests = safeDetails.length;
  const successfulRequests = safeDetails.filter((item) => item.status === "success");
  const comparableRequests = successfulRequests.filter((item) => item.comparable);
  const totalWallClockMs = sum(safeResults.map((item) => item.wallClockMs));
  const totalCompletionTokens = sum(successfulRequests.map((item) => item.outputTokens));
  const totalPromptTokens = sum(successfulRequests.map((item) => item.inputTokens));
  const successRequests = successfulRequests.length;
  const successRate = totalRequests ? (successRequests / totalRequests) * 100 : 0;

  let peakPrefill = null;
  let peakDecode = null;
  let bestSingleDecode = null;
  let bestSingleTpot = null;

  safeResults.forEach((row) => {
    if (row.status === "error") {
      return;
    }
    if (Number.isFinite(row.observedPrefillThroughput) && (!peakPrefill || row.observedPrefillThroughput > peakPrefill.value)) {
      peakPrefill = { value: row.observedPrefillThroughput, row };
    }
    if (Number.isFinite(row.observedDecodeThroughput) && (!peakDecode || row.observedDecodeThroughput > peakDecode.value)) {
      peakDecode = { value: row.observedDecodeThroughput, row };
    }
    if (Number(row.concurrency) === 1 && Number.isFinite(row.observedDecodeThroughput) && (!bestSingleDecode || row.observedDecodeThroughput > bestSingleDecode.value)) {
      bestSingleDecode = { value: row.observedDecodeThroughput, row };
    }
    if (Number(row.concurrency) === 1 && Number.isFinite(row.tpotP50Ms) && (!bestSingleTpot || row.tpotP50Ms < bestSingleTpot.value)) {
      bestSingleTpot = { value: row.tpotP50Ms, row };
    }
  });

  return {
    completedBatches: safeResults.length,
    totalRequests,
    successRequests,
    comparableCount: comparableRequests.length,
    successRate,
    totalWallClockMs,
    peakPrefill,
    peakDecode,
    bestSingleDecode,
    bestSingleTpot,
    ttftP50Ms: percentile(comparableRequests.map((item) => item.ttftMs), 50),
    ttftP95Ms: percentile(comparableRequests.map((item) => item.ttftMs), 95),
    tpotP50Ms: percentile(comparableRequests.map((item) => item.tpotMs), 50),
    e2elP50Ms: percentile(successfulRequests.map((item) => item.e2eMs), 50),
    e2elP95Ms: percentile(successfulRequests.map((item) => item.e2eMs), 95),
    requestThroughput: totalWallClockMs > 0 ? successRequests / (totalWallClockMs / 1000) : null,
    outputThroughput: totalWallClockMs > 0 ? totalCompletionTokens / (totalWallClockMs / 1000) : null,
    totalTokenThroughput: totalWallClockMs > 0 ? (totalPromptTokens + totalCompletionTokens) / (totalWallClockMs / 1000) : null
  };
}
