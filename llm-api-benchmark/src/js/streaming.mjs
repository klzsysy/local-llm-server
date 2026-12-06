import { pickText } from "./i18n.mjs";
import { estimateTokens } from "./prompt.mjs";
import { formatError, trimText } from "./utils.mjs";

export function normalizeUsage(usage) {
  if (!usage || typeof usage !== "object") {
    return {};
  }

  const normalizeUsageValue = (...candidates) => {
    for (const candidate of candidates) {
      if (candidate == null || candidate === "") {
        continue;
      }
      const value = Number(candidate);
      if (Number.isFinite(value)) {
        return Math.max(0, value);
      }
    }
    return null;
  };

  return {
    promptTokens: normalizeUsageValue(usage.prompt_tokens, usage.promptTokens, usage.input_tokens),
    completionTokens: normalizeUsageValue(usage.completion_tokens, usage.completionTokens, usage.output_tokens),
    totalTokens: normalizeUsageValue(usage.total_tokens, usage.totalTokens),
    reasoningTokens: normalizeUsageValue(
      usage.output_tokens_details?.reasoning_tokens,
      usage.completion_tokens_details?.reasoning_tokens,
      usage.reasoning_tokens
    )
  };
}

export function normalizeOllamaUsage(payload) {
  const promptTokens = payload?.prompt_eval_count ?? payload?.prompt_tokens;
  const completionTokens = payload?.eval_count ?? payload?.completion_tokens;
  const p = promptTokens == null || promptTokens === "" ? null : Number(promptTokens);
  const c = completionTokens == null || completionTokens === "" ? null : Number(completionTokens);
  return {
    promptTokens: Number.isFinite(p) ? Math.max(0, p) : null,
    completionTokens: Number.isFinite(c) ? Math.max(0, c) : null
  };
}

export function extractApiError(payload) {
  if (!payload || typeof payload !== "object") {
    return "";
  }

  if (payload.error) {
    if (typeof payload.error === "string") {
      return payload.error;
    }
    if (typeof payload.error === "object") {
      return payload.error.message
        || payload.error.code
        || payload.error.type
        || trimText(JSON.stringify(payload.error), 220);
    }
  }

  if (payload.type === "response.failed" && payload.response?.error) {
    const err = payload.response.error;
    return typeof err === "string"
      ? err
      : err.message || err.code || err.type || trimText(JSON.stringify(err), 220);
  }

  if (payload.type === "error") {
    return payload.error?.message || payload.message || payload.code || trimText(JSON.stringify(payload), 220);
  }

  if (payload.object === "error") {
    return payload.message
      || payload.error_msg
      || payload.detail
      || trimText(JSON.stringify(payload), 220);
  }

  if (!Array.isArray(payload.choices) && typeof payload.message === "string" && (payload.code || payload.status)) {
    return payload.message;
  }

  if (Array.isArray(payload.choices)) {
    for (const choice of payload.choices) {
      if (choice?.error) {
        if (typeof choice.error === "string") {
          return choice.error;
        }
        if (typeof choice.error === "object") {
          return choice.error.message
            || choice.error.code
            || choice.error.type
            || trimText(JSON.stringify(choice.error), 220);
        }
      }
    }
  }

  return "";
}

// Parse BOTH content and reasoning fields without returning early when content === "".
export function extractTextParts(candidate) {
  const parts = {
    contentText: "",
    reasoningText: ""
  };

  if (!candidate || typeof candidate !== "object") {
    return parts;
  }

  if (typeof candidate.content === "string") {
    parts.contentText += candidate.content;
  } else if (Array.isArray(candidate.content)) {
    candidate.content.forEach((item) => {
      const itemType = String(item?.type || "").toLowerCase();
      const textValue = item?.text || item?.content || "";
      if (!textValue) {
        return;
      }
      if (itemType.includes("reason") || itemType.includes("think")) {
        parts.reasoningText += textValue;
      } else {
        parts.contentText += textValue;
      }
    });
  } else if (typeof candidate.text === "string") {
    parts.contentText += candidate.text;
  }

  if (typeof candidate.reasoning_content === "string") {
    parts.reasoningText += candidate.reasoning_content;
  } else if (Array.isArray(candidate.reasoning_content)) {
    parts.reasoningText += candidate.reasoning_content
      .map((item) => item?.text || item?.content || "")
      .join("");
  }

  if (typeof candidate.reasoning === "string") {
    parts.reasoningText += candidate.reasoning;
  } else if (Array.isArray(candidate.reasoning)) {
    parts.reasoningText += candidate.reasoning
      .map((item) => item?.text || item?.content || "")
      .join("");
  }

  if (typeof candidate.thinking === "string") {
    parts.reasoningText += candidate.thinking;
  }

  return parts;
}

export function extractMessageText(payload) {
  if (!Array.isArray(payload?.choices)) {
    return "";
  }
  return payload.choices
    .map((choice) => extractTextParts(choice?.message || choice).contentText)
    .filter(Boolean)
    .join("");
}

export function extractResponsesOutputParts(responseObj) {
  const parts = { contentText: "", reasoningText: "" };
  if (!responseObj || typeof responseObj !== "object") {
    return parts;
  }

  if (typeof responseObj.output_text === "string" && responseObj.output_text) {
    parts.contentText += responseObj.output_text;
  }

  if (Array.isArray(responseObj.output)) {
    responseObj.output.forEach((item) => {
      if (!item || typeof item !== "object") return;
      const itemType = String(item.type || "").toLowerCase();
      if (itemType === "reasoning") {
        if (Array.isArray(item.summary)) {
          item.summary.forEach((s) => {
            if (typeof s?.text === "string") parts.reasoningText += s.text;
          });
        }
        if (Array.isArray(item.content)) {
          item.content.forEach((c) => {
            if (typeof c?.text === "string") parts.reasoningText += c.text;
          });
        }
      } else if (Array.isArray(item.content)) {
        item.content.forEach((c) => {
          const cType = String(c?.type || "").toLowerCase();
          const textVal = c?.text || c?.refusal || "";
          if (!textVal) return;
          if (cType.includes("reason") || cType.includes("think")) {
            parts.reasoningText += textVal;
          } else if (!responseObj.output_text) {
            parts.contentText += textVal;
          }
        });
      }
    });
  }

  return parts;
}

// Streaming splitter for inline <think>...</think> blocks emitted inside delta.content when server has no reasoning-parser.
export function createThinkTagSplitter() {
  const OPEN_TAG = "<think>";
  const CLOSE_TAG = "</think>";
  let state = "start"; // "start" | "inside" | "answer"
  let pending = "";

  const push = (chunk) => {
    let contentText = "";
    let reasoningText = "";
    if (!chunk) {
      return { contentText, reasoningText };
    }

    if (state === "answer") {
      return { contentText: chunk, reasoningText: "" };
    }

    pending += chunk;

    if (state === "start") {
      const trimmedStart = pending.trimStart();
      if (!trimmedStart) {
        return { contentText: "", reasoningText: "" };
      }
      if (OPEN_TAG.startsWith(trimmedStart) && trimmedStart.length < OPEN_TAG.length) {
        return { contentText: "", reasoningText: "" };
      }
      if (trimmedStart.startsWith(OPEN_TAG)) {
        const idx = pending.indexOf(OPEN_TAG);
        pending = pending.slice(idx + OPEN_TAG.length);
        state = "inside";
      } else {
        contentText = pending;
        pending = "";
        state = "answer";
        return { contentText, reasoningText };
      }
    }

    if (state === "inside") {
      const closeIdx = pending.indexOf(CLOSE_TAG);
      if (closeIdx >= 0) {
        reasoningText += pending.slice(0, closeIdx);
        contentText += pending.slice(closeIdx + CLOSE_TAG.length);
        pending = "";
        state = "answer";
      } else {
        // Keep trailing chars that might be a partial "</think>" prefix.
        const keepLen = Math.min(pending.length, CLOSE_TAG.length - 1);
        const safeEmitLen = Math.max(0, pending.length - keepLen);
        if (safeEmitLen > 0) {
          reasoningText += pending.slice(0, safeEmitLen);
          pending = pending.slice(safeEmitLen);
        }
      }
    }

    return { contentText, reasoningText };
  };

  const flush = () => {
    if (!pending) {
      return { contentText: "", reasoningText: "" };
    }
    const rem = pending;
    pending = "";
    if (state === "inside") {
      return { contentText: "", reasoningText: rem };
    }
    return { contentText: rem, reasoningText: "" };
  };

  return { push, flush };
}

export function buildStreamedRequestMetrics({
  requestStartedAt,
  requestEndedAt,
  firstAnyTokenAt,
  firstAnswerTokenAt,
  requestIndex,
  sharedPrompt,
  outputChars,
  reasoningChars,
  estimatedOutputTokens,
  usage,
  settings
}) {
  const totalMs = Math.max(requestEndedAt - requestStartedAt, 0);
  const inputTokens = usage.promptTokens ?? sharedPrompt.actualInputTokens ?? sharedPrompt.estimatedInputTokens;
  const outputTokens = usage.completionTokens ?? estimatedOutputTokens;

  // Align hardware TTFT / TPOT with total completion_tokens (which includes reasoning + answer).
  const firstTokenAt = firstAnyTokenAt ?? firstAnswerTokenAt;
  const ttftMs = firstTokenAt === null ? null : Math.max(firstTokenAt - requestStartedAt, 0);
  const answerTtftMs = firstAnswerTokenAt === null ? null : Math.max(firstAnswerTokenAt - requestStartedAt, 0);
  const tpotMs = ttftMs != null && outputTokens > 1
    ? Math.max(totalMs - ttftMs, 0) / Math.max(outputTokens - 1, 1)
    : null;
  const exactUsage = usage.promptTokens != null && usage.completionTokens != null;
  const hasReasoningOutput = reasoningChars > 0 || (Number(usage.reasoningTokens) > 0);
  const comparable = Boolean(exactUsage && ttftMs != null);

  if (settings.strictComparable && !comparable) {
    if (!exactUsage) {
      throw new Error(pickText("严格可比模式要求接口返回准确输入/输出 token usage。", "Strict comparability requires accurate input/output token usage in the response."));
    }
    throw new Error(pickText("严格可比模式要求流式输出 token，以便计算 TTFT。", "Strict comparability requires streamed tokens so TTFT can be measured."));
  }

  return {
    requestIndex,
    attemptCount: 1,
    requestStartedAtMs: requestStartedAt,
    firstTokenAtMs: firstTokenAt,
    firstAnswerTokenAtMs: firstAnswerTokenAt,
    requestEndedAtMs: requestEndedAt,
    estimatedInputTokens: sharedPrompt.estimatedInputTokens,
    inputTokens,
    outputTokens,
    ttftMs,
    answerTtftMs,
    tpotMs,
    e2eMs: totalMs,
    totalMs,
    exactUsage,
    hasReasoningOutput,
    outputChars,
    reasoningChars,
    tokenCountMode: sharedPrompt.tokenCountMode || "heuristic",
    comparable
  };
}

export async function readOpenAiSseResponse({
  response,
  requestStartedAt,
  requestIndex,
  sharedPrompt,
  settings,
  onStreamProgress,
  clearStreamStallTimer,
  nowFn = () => performance.now()
}) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  const thinkSplitter = createThinkTagSplitter();
  let buffer = "";
  let eventLines = [];
  let firstAnyTokenAt = null;
  let firstAnswerTokenAt = null;
  let latestUsage = null;
  let outputTextForFallbackEstimate = "";
  let reasoningTextForFallbackEstimate = "";
  let outputChars = 0;
  let reasoningChars = 0;

  const recordParts = (contentChunk, reasoningChunk, eventTimestamp) => {
    if (reasoningChunk) {
      if (firstAnyTokenAt === null) {
        firstAnyTokenAt = eventTimestamp;
      }
      reasoningChars += reasoningChunk.length;
      if (!latestUsage?.completionTokens && reasoningTextForFallbackEstimate.length < 200000) {
        reasoningTextForFallbackEstimate += reasoningChunk;
      }
    }
    if (contentChunk) {
      if (firstAnyTokenAt === null) {
        firstAnyTokenAt = eventTimestamp;
      }
      if (firstAnswerTokenAt === null) {
        firstAnswerTokenAt = eventTimestamp;
      }
      outputChars += contentChunk.length;
      if (!latestUsage?.completionTokens && outputTextForFallbackEstimate.length < 200000) {
        outputTextForFallbackEstimate += contentChunk;
      }
    }
  };

  const processEvent = () => {
    if (!eventLines.length) {
      return;
    }

    const hasExplicitErrorEvent = eventLines.some((line) =>
      line.toLowerCase().startsWith("event:") && line.toLowerCase().includes("error")
    );
    const dataText = eventLines
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    eventLines = [];

    if (!dataText || dataText === "[DONE]") {
      return;
    }

    const eventTimestamp = nowFn();

    let payload;
    try {
      payload = JSON.parse(dataText);
    } catch (error) {
      if (hasExplicitErrorEvent || /cuda|oom|out of memory|error|exception/i.test(dataText)) {
        throw new Error(trimText(dataText, 220));
      }
      return;
    }

    const apiError = extractApiError(payload);
    if (apiError) {
      throw new Error(apiError);
    }

    if (payload.usage) {
      latestUsage = normalizeUsage(payload.usage);
    }

    if (Array.isArray(payload.choices)) {
      payload.choices.forEach((choice) => {
        const rawParts = extractTextParts(choice?.delta || choice?.message || choice);
        if (rawParts.reasoningText) {
          recordParts("", rawParts.reasoningText, eventTimestamp);
        }
        if (rawParts.contentText) {
          const split = thinkSplitter.push(rawParts.contentText);
          recordParts(split.contentText, split.reasoningText, eventTimestamp);
        }
      });
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      if (clearStreamStallTimer) {
        clearStreamStallTimer();
      }
      buffer += decoder.decode();
      if (buffer) {
        const remaining = buffer.split(/\r?\n/);
        remaining.forEach((line) => {
          if (!line.trim()) {
            processEvent();
          } else if (!line.startsWith(":")) {
            eventLines.push(line);
          }
        });
      }
      processEvent();
      const flushed = thinkSplitter.flush();
      recordParts(flushed.contentText, flushed.reasoningText, nowFn());
      break;
    }

    if (onStreamProgress) {
      onStreamProgress(firstAnyTokenAt !== null);
    }
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";

    lines.forEach((line) => {
      if (!line.trim()) {
        processEvent();
      } else if (!line.startsWith(":")) {
        eventLines.push(line);
      }
    });
  }

  const requestEndedAt = nowFn();
  const usage = latestUsage || {};
  const estimatedOutputTokens = estimateTokens(outputTextForFallbackEstimate) + estimateTokens(reasoningTextForFallbackEstimate);

  return buildStreamedRequestMetrics({
    requestStartedAt,
    requestEndedAt,
    firstAnyTokenAt,
    firstAnswerTokenAt,
    requestIndex,
    sharedPrompt,
    outputChars,
    reasoningChars,
    estimatedOutputTokens,
    usage,
    settings
  });
}

// Parse OpenAI Responses API (/v1/responses) SSE stream.
export async function readOpenAiResponsesResponse({
  response,
  requestStartedAt,
  requestIndex,
  sharedPrompt,
  settings,
  onStreamProgress,
  clearStreamStallTimer,
  nowFn = () => performance.now()
}) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  const thinkSplitter = createThinkTagSplitter();
  let buffer = "";
  let eventLines = [];
  let firstAnyTokenAt = null;
  let firstAnswerTokenAt = null;
  let latestUsage = null;
  let outputTextForFallbackEstimate = "";
  let reasoningTextForFallbackEstimate = "";
  let outputChars = 0;
  let reasoningChars = 0;

  const recordParts = (contentChunk, reasoningChunk, eventTimestamp) => {
    if (reasoningChunk) {
      if (firstAnyTokenAt === null) {
        firstAnyTokenAt = eventTimestamp;
      }
      reasoningChars += reasoningChunk.length;
      if (!latestUsage?.completionTokens && reasoningTextForFallbackEstimate.length < 200000) {
        reasoningTextForFallbackEstimate += reasoningChunk;
      }
    }
    if (contentChunk) {
      if (firstAnyTokenAt === null) {
        firstAnyTokenAt = eventTimestamp;
      }
      if (firstAnswerTokenAt === null) {
        firstAnswerTokenAt = eventTimestamp;
      }
      outputChars += contentChunk.length;
      if (!latestUsage?.completionTokens && outputTextForFallbackEstimate.length < 200000) {
        outputTextForFallbackEstimate += contentChunk;
      }
    }
  };

  const processEvent = () => {
    if (!eventLines.length) {
      return;
    }

    let eventName = "";
    const dataParts = [];
    eventLines.forEach((line) => {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim().toLowerCase();
      } else if (line.startsWith("data:")) {
        dataParts.push(line.slice(5).trimStart());
      }
    });
    eventLines = [];

    const dataText = dataParts.join("\n");
    if (!dataText || dataText === "[DONE]") {
      return;
    }

    const eventTimestamp = nowFn();
    let payload;
    try {
      payload = JSON.parse(dataText);
    } catch (error) {
      if (eventName.includes("error") || /cuda|oom|out of memory|error|exception/i.test(dataText)) {
        throw new Error(trimText(dataText, 220));
      }
      return;
    }

    const apiError = extractApiError(payload);
    if (apiError) {
      throw new Error(apiError);
    }

    const payloadType = String(payload.type || eventName || "").toLowerCase();

    // Usage can appear on response.completed / response.incomplete / top-level usage.
    const rawUsage = payload.response?.usage || payload.usage;
    if (rawUsage) {
      latestUsage = normalizeUsage(rawUsage);
    }

    if (payloadType === "response.output_text.delta" || payloadType === "response.refusal.delta") {
      const delta = typeof payload.delta === "string" ? payload.delta : "";
      if (delta) {
        const split = thinkSplitter.push(delta);
        recordParts(split.contentText, split.reasoningText, eventTimestamp);
      }
      return;
    }

    if (
      payloadType === "response.reasoning_text.delta"
      || payloadType === "response.reasoning_summary_text.delta"
      || payloadType === "response.reasoning.delta"
      || payloadType === "response.thinking.delta"
    ) {
      const delta = typeof payload.delta === "string" ? payload.delta : "";
      if (delta) {
        recordParts("", delta, eventTimestamp);
      }
      return;
    }

    // Fallback for proxies that emit non-streamed text only inside response.completed (non-strict mode).
    if ((payloadType === "response.completed" || payloadType === "response.incomplete") && outputChars === 0 && reasoningChars === 0 && !settings.strictComparable) {
      const extracted = extractResponsesOutputParts(payload.response || payload);
      if (extracted.reasoningText) {
        reasoningChars += extracted.reasoningText.length;
        reasoningTextForFallbackEstimate += extracted.reasoningText.slice(0, 200000);
      }
      if (extracted.contentText) {
        outputChars += extracted.contentText.length;
        outputTextForFallbackEstimate += extracted.contentText.slice(0, 200000);
      }
      return;
    }

    // Defensive fallback if an endpoint wraps Chat Completions `choices` inside SSE.
    if (Array.isArray(payload.choices)) {
      payload.choices.forEach((choice) => {
        const rawParts = extractTextParts(choice?.delta || choice?.message || choice);
        if (rawParts.reasoningText) {
          recordParts("", rawParts.reasoningText, eventTimestamp);
        }
        if (rawParts.contentText) {
          const split = thinkSplitter.push(rawParts.contentText);
          recordParts(split.contentText, split.reasoningText, eventTimestamp);
        }
      });
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      if (clearStreamStallTimer) {
        clearStreamStallTimer();
      }
      buffer += decoder.decode();
      if (buffer) {
        const remaining = buffer.split(/\r?\n/);
        remaining.forEach((line) => {
          if (!line.trim()) {
            processEvent();
          } else if (!line.startsWith(":")) {
            eventLines.push(line);
          }
        });
      }
      processEvent();
      const flushed = thinkSplitter.flush();
      recordParts(flushed.contentText, flushed.reasoningText, nowFn());
      break;
    }

    if (onStreamProgress) {
      onStreamProgress(firstAnyTokenAt !== null);
    }
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";

    lines.forEach((line) => {
      if (!line.trim()) {
        processEvent();
      } else if (!line.startsWith(":")) {
        eventLines.push(line);
      }
    });
  }

  const requestEndedAt = nowFn();
  const usage = latestUsage || {};
  const estimatedOutputTokens = estimateTokens(outputTextForFallbackEstimate) + estimateTokens(reasoningTextForFallbackEstimate);

  return buildStreamedRequestMetrics({
    requestStartedAt,
    requestEndedAt,
    firstAnyTokenAt,
    firstAnswerTokenAt,
    requestIndex,
    sharedPrompt,
    outputChars,
    reasoningChars,
    estimatedOutputTokens,
    usage,
    settings
  });
}

export async function readOllamaChatResponse({
  response,
  requestStartedAt,
  requestIndex,
  sharedPrompt,
  settings,
  onStreamProgress,
  clearStreamStallTimer,
  nowFn = () => performance.now()
}) {
  if (!response.body) {
    const payload = await response.json();
    const apiError = extractApiError(payload) || payload?.error || "";
    if (apiError) {
      throw new Error(apiError);
    }
    const content = payload?.message?.content || payload?.response || "";
    const thinking = payload?.message?.thinking || "";
    return buildStreamedRequestMetrics({
      requestStartedAt,
      requestEndedAt: nowFn(),
      firstAnyTokenAt: null,
      firstAnswerTokenAt: null,
      requestIndex,
      sharedPrompt,
      outputChars: content.length,
      reasoningChars: thinking.length,
      estimatedOutputTokens: estimateTokens(content) + estimateTokens(thinking),
      usage: normalizeOllamaUsage(payload),
      settings
    });
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  const thinkSplitter = createThinkTagSplitter();
  let buffer = "";
  let firstAnyTokenAt = null;
  let firstAnswerTokenAt = null;
  let outputTextForEstimate = "";
  let reasoningTextForEstimate = "";
  let outputChars = 0;
  let reasoningChars = 0;
  let latestUsage = {};

  const recordParts = (contentChunk, reasoningChunk, timestamp) => {
    if (reasoningChunk) {
      if (firstAnyTokenAt === null) {
        firstAnyTokenAt = timestamp;
      }
      reasoningChars += reasoningChunk.length;
      if (latestUsage.completionTokens == null && reasoningTextForEstimate.length < 200000) {
        reasoningTextForEstimate += reasoningChunk;
      }
    }
    if (contentChunk) {
      if (firstAnyTokenAt === null) {
        firstAnyTokenAt = timestamp;
      }
      if (firstAnswerTokenAt === null) {
        firstAnswerTokenAt = timestamp;
      }
      outputChars += contentChunk.length;
      if (latestUsage.completionTokens == null && outputTextForEstimate.length < 200000) {
        outputTextForEstimate += contentChunk;
      }
    }
  };

  const processLine = (line) => {
    const text = line.trim();
    if (!text) {
      return;
    }
    let payload;
    try {
      payload = JSON.parse(text);
    } catch (error) {
      throw new Error(pickText(`Ollama 流式 JSON 解析失败：${formatError(error)}`, `Ollama stream JSON parse failed: ${formatError(error)}`));
    }
    if (payload.error) {
      throw new Error(String(payload.error));
    }
    const ts = nowFn();
    const thinkingDelta = payload?.message?.thinking || "";
    if (thinkingDelta) {
      recordParts("", thinkingDelta, ts);
    }
    const contentDelta = payload?.message?.content || payload?.response || "";
    if (contentDelta) {
      const split = thinkSplitter.push(contentDelta);
      recordParts(split.contentText, split.reasoningText, ts);
    }
    const nextUsage = normalizeOllamaUsage(payload);
    if (nextUsage.promptTokens != null) {
      latestUsage.promptTokens = nextUsage.promptTokens;
    }
    if (nextUsage.completionTokens != null) {
      latestUsage.completionTokens = nextUsage.completionTokens;
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      if (clearStreamStallTimer) {
        clearStreamStallTimer();
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        processLine(buffer);
      }
      const flushed = thinkSplitter.flush();
      recordParts(flushed.contentText, flushed.reasoningText, nowFn());
      break;
    }
    if (onStreamProgress) {
      onStreamProgress(firstAnyTokenAt !== null);
    }
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";
    lines.forEach(processLine);
  }

  return buildStreamedRequestMetrics({
    requestStartedAt,
    requestEndedAt: nowFn(),
    firstAnyTokenAt,
    firstAnswerTokenAt,
    requestIndex,
    sharedPrompt,
    outputChars,
    reasoningChars,
    estimatedOutputTokens: estimateTokens(outputTextForEstimate) + estimateTokens(reasoningTextForEstimate),
    usage: latestUsage,
    settings
  });
}
