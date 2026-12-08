import { clampNumber, normalizeTokenCount } from "./utils.mjs";

export function parsePrometheusLabels(text) {
  const labels = {};
  const pattern = /([a-zA-Z_][\w]*)="((?:\\"|[^"])*)"/g;
  let match;
  while ((match = pattern.exec(text || ""))) {
    labels[match[1]] = match[2].replace(/\\"/g, "\"");
  }
  return labels;
}

export function parsePrometheusSamples(text) {
  const samples = [];
  const lines = String(text || "").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const match = trimmed.match(/^([a-zA-Z_:][a-zA-Z0-9_:]*)(?:\{([^}]*)\})?\s+(-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?|NaN|[+-]?Inf)(?:\s+\d+)?$/);
    if (!match) {
      continue;
    }
    const value = Number(match[3]);
    if (!Number.isFinite(value)) {
      continue;
    }
    samples.push({
      name: match[1],
      labels: match[2] ? parsePrometheusLabels(match[2]) : {},
      value
    });
  }
  return samples;
}

function matchesTargetModel(labels, targetModel) {
  if (!targetModel) {
    return true;
  }
  const labelModel = labels?.model_name || labels?.model || labels?.served_model_name || "";
  if (!labelModel) {
    return true;
  }
  return labelModel === targetModel || labelModel.toLowerCase() === targetModel.toLowerCase();
}

function filterSamples(samples, metricNames, targetModel) {
  const names = new Set(Array.isArray(metricNames) ? metricNames : [metricNames]);
  const allMatching = samples.filter((sample) => names.has(sample.name));
  if (!targetModel || !allMatching.length) {
    return allMatching;
  }
  const modelFiltered = allMatching.filter((sample) => matchesTargetModel(sample.labels, targetModel));
  return modelFiltered.length ? modelFiltered : allMatching;
}

export function extractPrometheusSumValue(textOrSamples, metricNames, targetModel) {
  const samples = Array.isArray(textOrSamples) ? textOrSamples : parsePrometheusSamples(textOrSamples);
  const matching = filterSamples(samples, metricNames, targetModel);
  if (!matching.length) {
    return null;
  }
  // Pick the first metric name that exists so aliases don't double-count.
  const orderedNames = Array.isArray(metricNames) ? metricNames : [metricNames];
  for (const name of orderedNames) {
    const byName = matching.filter((sample) => sample.name === name);
    if (byName.length) {
      return byName.reduce((total, sample) => total + sample.value, 0);
    }
  }
  return null;
}

export function extractPrometheusAverageValue(textOrSamples, metricNames, targetModel) {
  const samples = Array.isArray(textOrSamples) ? textOrSamples : parsePrometheusSamples(textOrSamples);
  const matching = filterSamples(samples, metricNames, targetModel);
  if (!matching.length) {
    return null;
  }
  const orderedNames = Array.isArray(metricNames) ? metricNames : [metricNames];
  for (const name of orderedNames) {
    const byName = matching.filter((sample) => sample.name === name);
    if (byName.length) {
      return byName.reduce((total, sample) => total + sample.value, 0) / byName.length;
    }
  }
  return null;
}

export function extractPrometheusLatestValue(textOrSamples, metricNames, targetModel) {
  const samples = Array.isArray(textOrSamples) ? textOrSamples : parsePrometheusSamples(textOrSamples);
  const matching = filterSamples(samples, metricNames, targetModel);
  if (!matching.length) {
    return null;
  }
  return matching[matching.length - 1].value;
}

export function extractPrometheusHistogramBuckets(textOrSamples, metricNames, targetModel) {
  const samples = Array.isArray(textOrSamples) ? textOrSamples : parsePrometheusSamples(textOrSamples);
  const orderedNames = Array.isArray(metricNames) ? metricNames : [metricNames];
  for (const name of orderedNames) {
    const bucketName = `${name}_bucket`;
    const matching = filterSamples(samples, [bucketName], targetModel);
    if (!matching.length) {
      continue;
    }
    const buckets = new Map();
    for (const sample of matching) {
      const upperBound = sample.labels.le === "+Inf" ? Infinity : Number(sample.labels.le);
      if (Number.isFinite(upperBound) || upperBound === Infinity) {
        buckets.set(upperBound, (buckets.get(upperBound) || 0) + sample.value);
      }
    }
    if (buckets.size) {
      return Array.from(buckets.entries()).sort((left, right) => left[0] - right[0]);
    }
  }
  return null;
}

export function computeHistogramQuantileFromBuckets(orderedBuckets, quantile) {
  if (!Array.isArray(orderedBuckets) || !orderedBuckets.length) {
    return null;
  }
  const total = orderedBuckets[orderedBuckets.length - 1][1];
  if (!Number.isFinite(total) || total <= 0) {
    return null;
  }

  const target = total * clampNumber(Number(quantile), 0, 1);
  let previousBound = 0;
  let previousCount = 0;
  for (const [upperBound, count] of orderedBuckets) {
    if (count >= target) {
      if (upperBound === Infinity) {
        return Number.isFinite(previousBound) ? previousBound : null;
      }
      if (count <= previousCount) {
        return upperBound;
      }
      const fraction = (target - previousCount) / (count - previousCount);
      return previousBound + ((upperBound - previousBound) * clampNumber(fraction, 0, 1));
    }
    previousBound = upperBound;
    previousCount = count;
  }
  return null;
}

export function diffHistogramBuckets(beforeBuckets, afterBuckets) {
  if (!Array.isArray(beforeBuckets) || !Array.isArray(afterBuckets)) {
    return null;
  }
  const beforeMap = new Map(beforeBuckets);
  const delta = [];
  for (const [upperBound, afterCount] of afterBuckets) {
    const beforeCount = beforeMap.get(upperBound) || 0;
    if (afterCount < beforeCount) {
      return null; // Server counter reset.
    }
    delta.push([upperBound, afterCount - beforeCount]);
  }
  const totalDelta = delta.length ? delta[delta.length - 1][1] : 0;
  return totalDelta > 0 ? delta : null;
}

export function extractPrometheusHistogramQuantile(textOrSamples, metricNames, quantile, targetModel) {
  const buckets = extractPrometheusHistogramBuckets(textOrSamples, metricNames, targetModel);
  return computeHistogramQuantileFromBuckets(buckets, quantile);
}

export function parseMetricsCapabilities(text, targetModel) {
  const source = String(text || "");
  const result = {
    framework: "",
    capabilities: {},
    features: [],
    notes: [],
    snapshot: {}
  };

  if (!source) {
    return result;
  }

  const samples = parsePrometheusSamples(source);
  const addFeature = (value) => result.features.push(value);

  if (source.includes("vllm:")) {
    result.framework = "vLLM";
    result.capabilities.vllmMetrics = true;
  }
  if (source.includes("sglang:") || source.includes("sglang_")) {
    result.framework = "SGLang";
    result.capabilities.sglangMetrics = true;
    addFeature("SGLang metrics");
  }
  if (source.includes("ollama:")) {
    result.framework = "Ollama";
    result.capabilities.ollamaMetrics = true;
    addFeature("Ollama metrics");
  }
  if (/vllm:request_prefill_time_seconds/.test(source) && /vllm:request_decode_time_seconds/.test(source)) {
    result.capabilities.prefillDecodeMetrics = true;
    addFeature("prefill/decode metrics");
  }
  const hasVllmPrefixCacheMetric = /vllm:(?:external_)?prefix_cache_(?:hits|queries)_total|vllm:prompt_tokens_cached_total/.test(source);
  if (hasVllmPrefixCacheMetric || /enable_prefix_caching="(?:True|False)"/i.test(source)) {
    result.capabilities.prefixCacheMetrics = true;
  }
  if (/sglang[:_](prefix_cache|radix_cache|cache_hit_rate)/i.test(source)) {
    result.capabilities.prefixCacheMetrics = true;
    addFeature("prefix cache");
  }
  if (/vllm:spec_decode_/.test(source) || /sglang[:_]spec_accept/.test(source)) {
    result.capabilities.specDecodeMetrics = true;
    addFeature("spec decode");
  }
  if (/vllm:prompt_tokens_by_source_total/.test(source)) {
    result.capabilities.promptTokenSourceMetrics = true;
    addFeature("token source metrics");
  }
  if (/vllm:num_requests_waiting/.test(source)) {
    result.capabilities.queueMetrics = true;
    addFeature("queue metrics");
  }
  if (/sglang[:_](num_queue_reqs|num_waiting_reqs|num_running_reqs|num_used_tokens|token_usage|queues_waiting)/.test(source)) {
    result.capabilities.queueMetrics = true;
    addFeature("queue metrics");
  }

  const snapshot = result.snapshot;
  // Sum across DP ranks / replicas for active queue gauges.
  snapshot.runningRequests = extractPrometheusSumValue(samples, ["vllm:num_requests_running", "sglang:num_running_reqs", "sglang_num_running_reqs"], targetModel);
  snapshot.waitingRequests = extractPrometheusSumValue(samples, ["vllm:num_requests_waiting", "sglang:num_queue_reqs", "sglang:num_waiting_reqs", "sglang_num_waiting_reqs", "sglang_queues_waiting"], targetModel);
  snapshot.kvCacheUsage = extractPrometheusAverageValue(samples, ["vllm:gpu_cache_usage_perc", "vllm:kv_cache_usage_perc", "sglang:token_usage", "sglang:kv_cache_usage_perc", "sglang_token_usage"], targetModel);
  snapshot.kvCacheUsageIsRatio = true;
  snapshot.prefixCacheHitRateGauge = extractPrometheusAverageValue(samples, ["vllm:prefix_cache_hit_rate", "vllm:prefix_cache_hits_rate", "sglang:cache_hit_rate", "sglang_cache_hit_rate"], targetModel);
  const localPrefixQueries = extractPrometheusSumValue(samples, ["vllm:prefix_cache_queries_total"], targetModel);
  const externalPrefixQueries = extractPrometheusSumValue(samples, ["vllm:external_prefix_cache_queries_total"], targetModel);
  snapshot.prefixCacheQueries = (localPrefixQueries == null && externalPrefixQueries == null)
    ? null
    : (localPrefixQueries || 0) + (externalPrefixQueries || 0);
  const localPrefixHits = extractPrometheusSumValue(samples, ["vllm:prefix_cache_hits_total"], targetModel);
  const externalPrefixHits = extractPrometheusSumValue(samples, ["vllm:external_prefix_cache_hits_total"], targetModel);
  snapshot.prefixCacheHits = (localPrefixHits == null && externalPrefixHits == null)
    ? extractPrometheusSumValue(samples, ["vllm:prompt_tokens_cached_total"], targetModel)
    : (localPrefixHits || 0) + (externalPrefixHits || 0);
  snapshot.prefixCacheHitRate = snapshot.prefixCacheHitRateGauge;
  snapshot.prefixCacheHitRateScope = snapshot.prefixCacheHitRateGauge != null ? "gauge" : null;
  if (snapshot.prefixCacheHitRate == null && snapshot.prefixCacheQueries > 0) {
    snapshot.prefixCacheHitRate = (snapshot.prefixCacheHits || 0) / snapshot.prefixCacheQueries;
    snapshot.prefixCacheHitRateScope = "cumulative";
  }

  snapshot.promptTokenTotal = extractPrometheusSumValue(samples, ["vllm:prompt_tokens_total", "sglang:prompt_tokens_total", "sglang_prompt_tokens_total"], targetModel);
  if (snapshot.promptTokenTotal == null) {
    snapshot.promptTokenTotal = extractPrometheusSumValue(samples, ["vllm:prompt_tokens_by_source_total"], targetModel);
  }
  snapshot.generationTokenTotal = extractPrometheusSumValue(samples, ["vllm:generation_tokens_total", "sglang:generation_tokens_total", "sglang_generation_tokens_total"], targetModel);
  if (snapshot.generationTokenTotal == null) {
    snapshot.generationTokenTotal = extractPrometheusSumValue(samples, ["vllm:generation_tokens_by_source_total"], targetModel);
  }
  snapshot.generationTokenRate = extractPrometheusSumValue(samples, ["sglang_gen_throughput", "sglang:gen_throughput"], targetModel) ?? snapshot.generationTokenRate;
  snapshot.requestSuccessTotal = extractPrometheusSumValue(samples, ["vllm:request_success_total", "sglang:request_success_total", "sglang_request_success_total"], targetModel);

  const ttftBuckets = extractPrometheusHistogramBuckets(samples, ["vllm:time_to_first_token_seconds", "sglang:time_to_first_token_seconds", "sglang_time_to_first_token_seconds"], targetModel);
  snapshot.ttftBuckets = ttftBuckets;
  const serverTtftP95Seconds = computeHistogramQuantileFromBuckets(ttftBuckets, 0.95);
  if (serverTtftP95Seconds != null) {
    snapshot.serverTtftP95Ms = serverTtftP95Seconds * 1000;
    snapshot.serverTtftScope = "cumulative";
  }

  snapshot.specAcceptedTokens = extractPrometheusSumValue(samples, ["vllm:spec_decode_num_accepted_tokens_total", "vllm:spec_decode_accepted_tokens_total"], targetModel);
  snapshot.specDraftTokens = extractPrometheusSumValue(samples, ["vllm:spec_decode_num_draft_tokens_total", "vllm:spec_decode_draft_tokens_total"], targetModel);
  snapshot.specAcceptanceRateGauge = extractPrometheusAverageValue(samples, ["sglang_spec_accept_rate", "sglang:spec_accept_rate"], targetModel);
  snapshot.specAcceptanceRate = snapshot.specAcceptanceRateGauge;
  snapshot.specAcceptanceScope = snapshot.specAcceptanceRateGauge != null ? "gauge" : "cumulative";
  if (snapshot.specAcceptanceRate == null && snapshot.specDraftTokens > 0) {
    snapshot.specAcceptanceRate = (snapshot.specAcceptedTokens || 0) / snapshot.specDraftTokens;
  }
  snapshot.specAcceptLength = extractPrometheusAverageValue(samples, ["sglang_spec_accept_length", "sglang:spec_accept_length"], targetModel);

  if (/vllm:(gpu_cache_usage_perc|kv_cache_usage_perc)/.test(source)) {
    result.capabilities.kvCacheMetrics = true;
    addFeature("KV cache metrics");
  }
  if (/sglang[:_](cache_hit_rate|prefix_cache|radix_cache|kv_cache|token_usage)/i.test(source)) {
    result.capabilities.kvCacheMetrics = true;
    addFeature("KV cache metrics");
  }
  if (/Chunked prefill|chunked_prefill|enable_chunked_prefill/i.test(source)) {
    addFeature("chunked prefill");
  }

  const cacheConfigSamples = filterSamples(samples, ["vllm:cache_config_info"], targetModel);
  let explicitPrefixCacheEnabled = null;
  for (const sample of cacheConfigSamples) {
    const rawFlag = sample.labels?.enable_prefix_caching;
    if (/^true$/i.test(rawFlag || "")) {
      explicitPrefixCacheEnabled = true;
    } else if (/^false$/i.test(rawFlag || "") && explicitPrefixCacheEnabled == null) {
      explicitPrefixCacheEnabled = false;
    }
  }
  let cacheConfigLabels = cacheConfigSamples[0]?.labels || null;
  if (!cacheConfigLabels) {
    const cacheConfigMatch = source.match(/vllm:cache_config_info\{([^}]*)\}\s+1(?:\.0)?/);
    if (cacheConfigMatch) {
      cacheConfigLabels = parsePrometheusLabels(cacheConfigMatch[1]);
    }
  }
  if (explicitPrefixCacheEnabled == null) {
    const rawFlag = cacheConfigLabels?.enable_prefix_caching;
    if (/^true$/i.test(rawFlag || "") || /enable_prefix_caching="True"/i.test(source)) {
      explicitPrefixCacheEnabled = true;
    } else if (/^false$/i.test(rawFlag || "") || /enable_prefix_caching="False"/i.test(source)) {
      explicitPrefixCacheEnabled = false;
    }
  }
  if (explicitPrefixCacheEnabled === true) {
    result.capabilities.prefixCacheEnabled = true;
    addFeature("prefix cache");
  } else if (explicitPrefixCacheEnabled === false) {
    result.capabilities.prefixCacheEnabled = false;
    result.notes.push("enable_prefix_caching=False");
  } else if (
    hasVllmPrefixCacheMetric
    && (snapshot.prefixCacheQueries > 0 || snapshot.prefixCacheHits > 0 || snapshot.prefixCacheHitRateGauge != null)
  ) {
    // Without cache_config_info, only infer prefix cache enabled when actual queries/hits or a hit-rate gauge exist.
    result.capabilities.prefixCacheEnabled = true;
    addFeature("prefix cache");
  }

  if (cacheConfigLabels) {
    if (cacheConfigLabels.gpu_memory_utilization) {
      snapshot.gpuMemoryUtilization = Number(cacheConfigLabels.gpu_memory_utilization);
      result.notes.push(`gpu_memory_utilization=${cacheConfigLabels.gpu_memory_utilization}`);
    }
    if (cacheConfigLabels.num_gpu_blocks) {
      snapshot.numGpuBlocks = Number(cacheConfigLabels.num_gpu_blocks);
      result.notes.push(`num_gpu_blocks=${cacheConfigLabels.num_gpu_blocks}`);
    }
    if (cacheConfigLabels.block_size) {
      snapshot.blockSize = Number(cacheConfigLabels.block_size);
    }
    if (cacheConfigLabels.max_model_len) {
      snapshot.maxModelLen = normalizeTokenCount(cacheConfigLabels.max_model_len);
    }
  }

  return result;
}

export function annotateMetricsSnapshotRates(snapshot, previousSnapshot, baselineSnapshot) {
  if (!snapshot) {
    return snapshot;
  }
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  const previousAt = Number(previousSnapshot?.sampledAtMs);
  snapshot.sampledAtMs = now;

  if (Number.isFinite(previousAt) && now > previousAt) {
    const elapsedSeconds = (now - previousAt) / 1000;
    const counterRate = (key) => {
      const previous = Number(previousSnapshot?.[key]);
      const current = Number(snapshot[key]);
      if (!Number.isFinite(previous) || !Number.isFinite(current) || current < previous || elapsedSeconds <= 0) {
        return null;
      }
      return (current - previous) / elapsedSeconds;
    };
    const promptTokenRate = counterRate("promptTokenTotal");
    const generationTokenRate = counterRate("generationTokenTotal");
    if (promptTokenRate != null) {
      snapshot.promptTokenRate = promptTokenRate;
    }
    if (generationTokenRate != null) {
      snapshot.generationTokenRate = generationTokenRate;
    }
  }

  // Compute run-scoped (interval) deltas against run baseline when available so metrics reflect THIS benchmark run.
  const ref = baselineSnapshot || previousSnapshot;
  if (ref) {
    const delta = buildServerMetricsDelta(ref, snapshot);
    if (delta) {
      if (delta.prefixCacheQueries > 0) {
        snapshot.prefixCacheHitRate = (delta.prefixCacheHits || 0) / delta.prefixCacheQueries;
        snapshot.prefixCacheHitRateScope = "run";
      }
      if (delta.specDraftTokens > 0) {
        snapshot.specAcceptanceRate = (delta.specAcceptedTokens || 0) / delta.specDraftTokens;
        snapshot.specAcceptanceScope = "run";
      }
      if (delta.serverTtftP95Ms != null) {
        snapshot.serverTtftP95Ms = delta.serverTtftP95Ms;
        snapshot.serverTtftScope = "run";
      }
    }
  }

  return snapshot;
}

export function buildServerMetricsDelta(before, after) {
  if (!before || !after) {
    return null;
  }
  const delta = (key) => {
    const left = before[key];
    const right = after[key];
    if (left == null || right == null) {
      return null;
    }
    const leftNum = Number(left);
    const rightNum = Number(right);
    if (!Number.isFinite(leftNum) || !Number.isFinite(rightNum) || rightNum < leftNum) {
      return null;
    }
    return rightNum - leftNum;
  };

  const ttftDeltaBuckets = diffHistogramBuckets(before.ttftBuckets, after.ttftBuckets);
  const ttftP95Sec = computeHistogramQuantileFromBuckets(ttftDeltaBuckets, 0.95);
  const specAcceptedTokens = delta("specAcceptedTokens");
  const specDraftTokens = delta("specDraftTokens");
  const prefixCacheQueries = delta("prefixCacheQueries");
  const prefixCacheHits = delta("prefixCacheHits");

  return {
    promptTokens: delta("promptTokenTotal"),
    generationTokens: delta("generationTokenTotal"),
    requests: delta("requestSuccessTotal"),
    prefixCacheQueries,
    prefixCacheHits,
    prefixCacheHitRate: prefixCacheQueries > 0 ? (prefixCacheHits || 0) / prefixCacheQueries : null,
    specAcceptedTokens,
    specDraftTokens,
    specAcceptanceRate: specDraftTokens > 0 ? (specAcceptedTokens || 0) / specDraftTokens : null,
    serverTtftP95Ms: ttftP95Sec != null ? ttftP95Sec * 1000 : null
  };
}

export function formatMetricPercent(value, isRatio = true) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return "-";
  }
  const percent = isRatio ? (numeric <= 1.0001 ? numeric * 100 : numeric) : numeric;
  return `${Number(percent).toFixed(1)}%`;
}
