import {
  DEFAULT_COMPLETION_ENDPOINT,
  DEFAULT_MODELS_ENDPOINT,
  DEFAULT_RESPONSES_ENDPOINT,
  REQUEST_RETRY_BASE_DELAY_MS,
  REQUEST_RETRY_LIMIT
} from "./constants.mjs";
import { getResolvedLanguage, pickText } from "./i18n.mjs";

export function clampNumber(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function normalizeTokenCount(value) {
  if (value == null || typeof value === "boolean") {
    return null;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) {
      return null;
    }
    return Math.max(1, Math.round(value));
  }
  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.trim().replace(/,/g, "");
  if (!normalized) {
    return null;
  }

  if (/^\d+(?:\.\d+)?$/.test(normalized)) {
    const numeric = Number(normalized);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      return null;
    }
    return Math.max(1, Math.round(numeric));
  }

  const suffixMatch = normalized.match(/^(\d+(?:\.\d+)?)\s*([kKmM])$/);
  if (!suffixMatch) {
    return null;
  }

  const base = Number(suffixMatch[1]);
  if (!Number.isFinite(base) || base <= 0) {
    return null;
  }

  const multiplier = suffixMatch[2].toLowerCase() === "m" ? 1_000_000 : 1_000;
  return Math.max(1, Math.round(base * multiplier));
}

export function normalizeBaseUrl(value) {
  const trimmed = String(value || "").trim();
  if (!trimmed) {
    return "";
  }
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed)) {
    return trimmed;
  }
  return `http://${trimmed}`;
}

export function normalizeEndpoint(endpoint, fallback) {
  return String(endpoint || "").trim() || fallback;
}

export function joinUrl(baseUrl, endpoint) {
  const rawEndpoint = String(endpoint || "").trim();
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(rawEndpoint)) {
    return rawEndpoint;
  }

  const parsedBase = new URL(normalizeBaseUrl(baseUrl));
  if (!rawEndpoint) {
    return parsedBase.toString();
  }

  const basePath = parsedBase.pathname.replace(/\/+$/, "");
  if (!basePath || basePath === "") {
    return new URL(rawEndpoint, parsedBase.origin).toString();
  }

  // Separate query/hash from endpoint path.
  const qIndex = rawEndpoint.search(/[?#]/);
  const endpointPathRaw = qIndex >= 0 ? rawEndpoint.slice(0, qIndex) : rawEndpoint;
  const endpointSuffix = qIndex >= 0 ? rawEndpoint.slice(qIndex) : "";
  const normalizedEndpointPath = endpointPathRaw.startsWith("/") ? endpointPathRaw : `/${endpointPathRaw}`;

  // Avoid duplicating version segment when baseUrl ends with /v1 and endpoint starts with /v1/.
  const baseSegments = basePath.split("/").filter(Boolean);
  const endpointSegments = normalizedEndpointPath.split("/").filter(Boolean);
  let mergedPath;
  if (
    baseSegments.length > 0 &&
    endpointSegments.length > 0 &&
    baseSegments[baseSegments.length - 1] === endpointSegments[0]
  ) {
    mergedPath = `/${[...baseSegments, ...endpointSegments.slice(1)].join("/")}`;
  } else {
    mergedPath = `${basePath}${normalizedEndpointPath}`;
  }

  return `${parsedBase.origin}${mergedPath}${endpointSuffix}`;
}

export function isOllamaNativeChatEndpoint(settings) {
  const endpoint = normalizeEndpoint(settings?.completionEndpoint || "", DEFAULT_COMPLETION_ENDPOINT).toLowerCase();
  return endpoint === "/api/chat" || endpoint === "/api/chat/" || endpoint.endsWith("/api/chat");
}

export function isOpenAiResponsesEndpoint(settings) {
  const endpoint = normalizeEndpoint(settings?.completionEndpoint || "", DEFAULT_COMPLETION_ENDPOINT).toLowerCase();
  const clean = endpoint.replace(/\/+$/, "");
  return clean === DEFAULT_RESPONSES_ENDPOINT || clean === "/responses" || clean.endsWith("/responses");
}

export function inferEndpointProfile(completionEndpoint, modelsEndpoint) {
  const completion = normalizeEndpoint(completionEndpoint, DEFAULT_COMPLETION_ENDPOINT).replace(/\/+$/, "");
  const models = normalizeEndpoint(modelsEndpoint, DEFAULT_MODELS_ENDPOINT).replace(/\/+$/, "");
  if (completion === DEFAULT_COMPLETION_ENDPOINT && models === DEFAULT_MODELS_ENDPOINT) {
    return "openai";
  }
  if ((completion === DEFAULT_RESPONSES_ENDPOINT || completion === "/responses") && models === DEFAULT_MODELS_ENDPOINT) {
    return "openai_responses";
  }
  if (completion === "/api/chat" && models === "/api/tags") {
    return "ollama_native";
  }
  return "custom";
}

export function escapeCsv(value) {
  const text = String(value ?? "");
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, "\"\"")}"`;
  }
  return text;
}

export function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function formatCsvNumber(value, fractionDigits) {
  if (value == null || !Number.isFinite(Number(value))) {
    return "";
  }
  const fixed = Number(value).toFixed(fractionDigits);
  return fixed.includes(".") ? fixed.replace(/\.?0+$/, "") : fixed;
}

export function nullableCsvNumber(value) {
  return formatCsvNumber(value, 4);
}

export function nullableCsvSeconds(milliseconds) {
  if (milliseconds == null || !Number.isFinite(Number(milliseconds))) {
    return "";
  }
  return formatCsvNumber(millisecondsToSeconds(milliseconds), 6);
}

export function formatNumber(value, fractionDigits) {
  return Number(value).toLocaleString("en-US", {
    maximumFractionDigits: fractionDigits,
    minimumFractionDigits: 0
  });
}

export function formatInteger(value) {
  return Number(value).toLocaleString("en-US", {
    maximumFractionDigits: 0
  });
}

export function formatTokenCountCompact(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return "";
  }
  if (numeric < 1024) {
    return formatInteger(numeric);
  }
  if (numeric >= 1048576) {
    const megaTokens = numeric / 1048576;
    const fractionDigits = Number.isInteger(megaTokens) || megaTokens >= 100 ? 0 : 1;
    return `${formatNumber(megaTokens, fractionDigits)}M`;
  }
  const kiloTokens = numeric / 1024;
  const fractionDigits = Number.isInteger(kiloTokens) || kiloTokens >= 100 ? 0 : 1;
  return `${formatNumber(kiloTokens, fractionDigits)}K`;
}

export function renderNumberOrDash(value, fractionDigits, suffix) {
  if (value == null || !Number.isFinite(Number(value))) {
    return "-";
  }
  return `${formatNumber(value, fractionDigits)}${suffix || ""}`;
}

export function renderDurationOrDash(milliseconds) {
  if (milliseconds == null || !Number.isFinite(Number(milliseconds))) {
    return "-";
  }
  return formatDurationSeconds(milliseconds);
}

export function formatTpotMilliseconds(milliseconds) {
  const value = Number(milliseconds);
  const fractionDigits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${formatNumber(value, fractionDigits)} ms`;
}

export function renderTpotOrDash(milliseconds) {
  if (milliseconds == null || !Number.isFinite(Number(milliseconds))) {
    return "-";
  }
  return formatTpotMilliseconds(milliseconds);
}

export function roundMetricInput(value) {
  if (!Number.isFinite(value)) {
    return null;
  }
  return Math.max(1, Math.round(value));
}

export function percentile(numbers, p) {
  const filtered = (numbers || [])
    .filter((value) => value != null && value !== "")
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value));
  if (!filtered.length) {
    return null;
  }
  const sorted = filtered.slice().sort((left, right) => left - right);
  if (sorted.length === 1) {
    return sorted[0];
  }
  const rank = (clampNumber(p, 0, 100) / 100) * (sorted.length - 1);
  const lowerIndex = Math.floor(rank);
  const upperIndex = Math.ceil(rank);
  if (lowerIndex === upperIndex) {
    return sorted[lowerIndex];
  }
  const weight = rank - lowerIndex;
  return sorted[lowerIndex] + ((sorted[upperIndex] - sorted[lowerIndex]) * weight);
}

export function positiveNumber(value, label) {
  if (String(value ?? "").trim() === "") {
    throw new Error(pickText(`${label}不能为空。`, `${label} is required.`));
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0 || !Number.isInteger(number)) {
    throw new Error(pickText(`${label}必须是正整数。`, `${label} must be a positive integer.`));
  }
  return number;
}

export function nonNegativeNumber(value, label) {
  if (String(value ?? "").trim() === "") {
    throw new Error(pickText(`${label}不能为空。`, `${label} is required.`));
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || !Number.isInteger(number)) {
    throw new Error(pickText(`${label}必须是非负整数。`, `${label} must be a non-negative integer.`));
  }
  return number;
}

export function positiveFloat(value, label, min) {
  if (String(value ?? "").trim() === "") {
    throw new Error(pickText(`${label}不能为空。`, `${label} is required.`));
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number <= min) {
    throw new Error(pickText(`${label}必须大于 ${min}。`, `${label} must be greater than ${min}.`));
  }
  return number;
}

export function nonNegativeFloat(value, label) {
  if (String(value ?? "").trim() === "") {
    throw new Error(pickText(`${label}不能为空。`, `${label} is required.`));
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) {
    throw new Error(pickText(`${label}不能小于 0。`, `${label} cannot be negative.`));
  }
  return number;
}

export function boundedFloat(value, label, min, max) {
  if (String(value ?? "").trim() === "") {
    throw new Error(pickText(`${label}不能为空。`, `${label} is required.`));
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new Error(pickText(`${label}必须在 ${min} 到 ${max} 之间。`, `${label} must be between ${min} and ${max}.`));
  }
  return number;
}

export function parseOptionalJson(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) {
    return {};
  }
  try {
    const parsed = JSON.parse(trimmed);
    if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") {
      throw new Error(pickText("必须是 JSON 对象。", "A JSON object is required."));
    }
    return parsed;
  } catch (error) {
    throw new Error(pickText(`JSON 解析失败：${formatError(error)}`, `JSON parse failed: ${formatError(error)}`));
  }
}

export function mergeDeep(target, source) {
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    return target;
  }

  const output = { ...target };
  Object.keys(source).forEach((key) => {
    const sourceValue = source[key];
    const targetValue = output[key];

    if (
      sourceValue &&
      typeof sourceValue === "object" &&
      !Array.isArray(sourceValue) &&
      targetValue &&
      typeof targetValue === "object" &&
      !Array.isArray(targetValue)
    ) {
      output[key] = mergeDeep(targetValue, sourceValue);
    } else {
      output[key] = sourceValue;
    }
  });

  return output;
}

export function createRunId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function secondsToMs(seconds) {
  return Math.round(Number(seconds) * 1000);
}

export function millisecondsToSeconds(milliseconds) {
  return Number(milliseconds) / 1000;
}

export function formatDurationSeconds(milliseconds) {
  const seconds = millisecondsToSeconds(milliseconds);
  const fractionDigits = seconds >= 100 ? 1 : seconds >= 10 ? 2 : 3;
  return `${formatNumber(seconds, fractionDigits)} s`;
}

export function formatDateTime(timestamp) {
  return new Date(timestamp).toLocaleString(getResolvedLanguage() === "zh" ? "zh-CN" : "en-US", {
    hour12: false
  });
}

export function formatElapsedClock(milliseconds) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function average(numbers) {
  const filtered = (numbers || []).filter((value) => value != null && Number.isFinite(Number(value))).map(Number);
  if (!filtered.length) {
    return null;
  }
  return sum(filtered) / filtered.length;
}

export function coefficientOfVariation(numbers) {
  const filtered = (numbers || [])
    .filter((value) => value != null && value !== "")
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value >= 0);
  if (filtered.length < 2) {
    return null;
  }
  const mean = average(filtered);
  if (!mean) {
    return null;
  }
  const variance = average(filtered.map((value) => (value - mean) ** 2));
  return Math.sqrt(variance) / mean;
}

export function sum(numbers) {
  return (numbers || []).reduce((total, value) => total + (Number(value) || 0), 0);
}

export function sleep(milliseconds, signal) {
  if (milliseconds <= 0) {
    return Promise.resolve();
  }
  if (signal?.aborted) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timerId);
      resolve();
    };
    const timerId = setTimeout(() => {
      if (signal) {
        signal.removeEventListener("abort", onAbort);
      }
      resolve();
    }, milliseconds);
    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    }
  });
}

export function buildRetryDelay(attempt) {
  const cappedAttempt = Math.max(1, Math.min(attempt, REQUEST_RETRY_LIMIT));
  const jitter = 0.85 + (Math.random() * 0.3);
  return Math.round(REQUEST_RETRY_BASE_DELAY_MS * (2 ** (cappedAttempt - 1)) * jitter);
}

export function isRetryableRequestError(error) {
  const message = formatError(error).toLowerCase();
  if (!message) {
    return false;
  }
  if (message.includes("手动停止") || message.includes("stopped manually") || message.includes("manual stop")) {
    return false;
  }
  if (message.includes("严格可比模式") || message.includes("strict comparability")) {
    return false;
  }
  if (message.includes("json 解析失败") || message.includes("json parse failed")) {
    return false;
  }
  if (
    message.includes("failed to fetch")
    || message.includes("fetch failed")
    || message.includes("networkerror")
    || message.includes("network request failed")
    || message.includes("load failed")
  ) {
    return false;
  }
  if (
    message.includes("请求超时")
    || message.includes("流式空闲超时")
    || message.includes("request timeout")
    || message.includes("stream stall timeout")
  ) {
    return true;
  }

  const httpMatch = message.match(/http\s+(\d{3})/i);
  if (!httpMatch) {
    return false;
  }
  const status = Number(httpMatch[1]);
  return status === 408 || status === 409 || status === 425 || status === 429 || status >= 500;
}

export function trimText(text, maxLength) {
  const source = String(text || "");
  if (!source) {
    return "";
  }
  return source.length > maxLength ? `${source.slice(0, maxLength)}...` : source;
}

export function formatError(error) {
  if (!error) {
    return getResolvedLanguage() === "zh" ? "未知错误" : "Unknown error";
  }
  if (typeof error === "string") {
    return error;
  }
  if (error.message) {
    return error.message;
  }
  return String(error);
}

// CJK/full-width aware text width estimation for SVG cards, pills, and legends.
export function estimateTextWidth(text, fontSize, ratio) {
  const source = String(text || "");
  const asciiRatio = ratio || 0.58;
  const wideRatio = Math.max(0.98, asciiRatio * 1.65);
  let width = 0;
  for (const ch of source) {
    const code = ch.codePointAt(0) || 0;
    const isWide =
      (code >= 0x2e80 && code <= 0x9fff)
      || (code >= 0xac00 && code <= 0xd7af)
      || (code >= 0xf900 && code <= 0xfaff)
      || (code >= 0xff00 && code <= 0xff60)
      || (code >= 0xffe0 && code <= 0xffe6)
      || (code >= 0x3000 && code <= 0x303f);
    width += fontSize * (isWide ? wideRatio : asciiRatio);
  }
  return width;
}

export function buildLengthSchedule(startTokens, growthFactor, maxTokens) {
  if (!Number.isFinite(startTokens) || startTokens <= 0) {
    throw new Error(pickText("起始输入长度必须大于 0。", "Starting input length must be greater than 0."));
  }
  if (!Number.isFinite(growthFactor) || growthFactor <= 1) {
    throw new Error(pickText("增长倍率必须大于 1。", "Growth factor must be greater than 1."));
  }
  if (!Number.isFinite(maxTokens) || maxTokens < startTokens) {
    throw new Error(pickText("最大输入长度必须大于等于起始输入长度。", "Max input length must be greater than or equal to the starting input length."));
  }

  const schedule = [];
  let current = Math.round(startTokens);

  while (current <= maxTokens) {
    schedule.push(current);
    const next = Math.round(current * growthFactor);
    if (next <= current) {
      break;
    }
    current = next;
  }

  if (schedule[schedule.length - 1] !== Math.round(maxTokens)) {
    schedule.push(Math.round(maxTokens));
  }

  return Array.from(new Set(schedule));
}

export function parseConcurrencyList(text) {
  const normalized = String(text || "").trim();
  if (!normalized) {
    throw new Error(pickText("并发数量列表至少需要一个正整数。", "Concurrency list requires at least one positive integer."));
  }

  const rawItems = normalized
    .split(/[,，]/)
    .map((item) => item.trim())
    .filter(Boolean);

  if (!rawItems.length) {
    throw new Error(pickText("并发数量列表至少需要一个正整数。", "Concurrency list requires at least one positive integer."));
  }

  const values = rawItems.map((item) => {
    if (!/^\d+$/.test(item)) {
      throw new Error(pickText("并发数量列表只接受逗号分隔的正整数，例如 1,2,4。", "Concurrency list only accepts comma-separated positive integers such as 1,2,4."));
    }
    const value = Number(item);
    if (!Number.isFinite(value) || value <= 0) {
      throw new Error(pickText("并发数量列表只接受逗号分隔的正整数，例如 1,2,4。", "Concurrency list only accepts comma-separated positive integers such as 1,2,4."));
    }
    return value;
  });

  return Array.from(new Set(values)).sort((left, right) => left - right);
}

export function readValueAtPath(source, path) {
  return path.reduce((value, key) => value?.[key], source);
}

export function normalizeFeatureLabel(value) {
  return String(value || "").trim().replace(/\s+/g, " ");
}

export function normalizeFeatureKey(value) {
  return normalizeFeatureLabel(value).toLowerCase();
}

export function dedupeFeatureList(values) {
  const seen = new Set();
  const normalizedValues = [];
  for (const item of values || []) {
    const normalized = normalizeFeatureLabel(item);
    if (!normalized) {
      continue;
    }
    const key = normalizeFeatureKey(normalized);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    normalizedValues.push(normalized);
  }
  return normalizedValues;
}

export function parseFeatureList(value) {
  if (Array.isArray(value)) {
    return dedupeFeatureList(value);
  }
  if (typeof value !== "string") {
    return [];
  }
  return dedupeFeatureList(value.split(/[\n,，]+/));
}

export function isLocalhostLikeHost(hostname) {
  return hostname === "localhost"
    || hostname === "127.0.0.1"
    || hostname === "::1"
    || hostname.endsWith(".localhost");
}

export function isPrivateIpv4Host(hostname) {
  const match = String(hostname || "").match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) {
    return false;
  }
  const octets = match.slice(1).map((part) => Number(part));
  if (octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }
  return octets[0] === 10
    || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)
    || (octets[0] === 192 && octets[1] === 168)
    || octets[0] === 127;
}

export function hexToRgba(hex, alpha) {
  const normalized = String(hex || "").replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) {
    return `rgba(89, 212, 255, ${alpha})`;
  }
  const value = Number.parseInt(normalized, 16);
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}
