import {
  BASE_PROMPT_CALIBRATION,
  CACHE_BUST_TOKEN_COUNT,
  LEGACY_WORD_POOL,
  REALISTIC_OUTPUT_TOPICS,
  REALISTIC_WORD_POOL
} from "./constants.mjs";
import { getResolvedLanguage, pickText } from "./i18n.mjs";
import { clampNumber, isOllamaNativeChatEndpoint, isOpenAiResponsesEndpoint, mergeDeep, parseOptionalJson } from "./utils.mjs";

// Single-pass zero-allocation token estimator (safe and fast even on 1M-token prompts).
export function estimateTokens(text) {
  if (!text) {
    return 0;
  }
  const len = text.length;
  let asciiWords = 0;
  let numberGroups = 0;
  let cjkChars = 0;
  let punctuationChars = 0;
  let hasNonSpace = false;
  let inAscii = false;
  let inDigit = false;

  for (let i = 0; i < len; i += 1) {
    const code = text.charCodeAt(i);
    if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) {
      hasNonSpace = true;
      if (!inAscii) {
        asciiWords += 1;
        inAscii = true;
      }
      inDigit = false;
    } else if (code >= 48 && code <= 57) {
      hasNonSpace = true;
      if (!inDigit) {
        numberGroups += 1;
        inDigit = true;
      }
      inAscii = false;
    } else {
      inAscii = false;
      inDigit = false;
      if (code === 32 || code === 10 || code === 13 || code === 9 || code === 12 || code === 11) {
        continue;
      }
      hasNonSpace = true;
      if (code >= 0x3400 && code <= 0x9fff) {
        cjkChars += 1;
      } else if (code !== 95) { // exclude '_' like [^\w]
        punctuationChars += 1;
      }
    }
  }

  if (!hasNonSpace) {
    return 0;
  }
  const estimate = asciiWords + (numberGroups * 0.4) + (cjkChars * 1.2) + (punctuationChars * 0.15);
  return Math.max(1, Math.round(estimate));
}

function estimateFillerTokens(wordCount, promptMode) {
  const safeWords = Math.max(0, Math.round(wordCount));
  if (promptMode === "fixed_word") {
    return safeWords;
  }
  // Every 20 words in realistic mode appends one period (0.15 token weight).
  return safeWords + (Math.floor(safeWords / 20) * 0.15);
}

export function buildRequestMarker(batch, workerIndex, settings, benchmarkRunId) {
  if (settings.cacheBustMode !== "on") {
    return "";
  }
  const roundPart = batch.roundIndex ? `-r${batch.roundIndex}` : "";
  const runPart = benchmarkRunId || "run";
  return `bench-${runPart}-b${batch.batchId}${roundPart}-w${workerIndex}-c${batch.concurrency}-t${batch.targetInput}`;
}

export function generateCacheBustWords(seedText, count) {
  const seedSource = String(seedText || "cache-bust");
  let seed = 2166136261;

  for (let index = 0; index < seedSource.length; index += 1) {
    seed ^= seedSource.charCodeAt(index);
    seed = Math.imul(seed, 16777619) >>> 0;
  }

  const words = [];
  for (let index = 0; index < count; index += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const token = seed.toString(36).padStart(7, "0").slice(0, 7);
    words.push(`cb${index.toString(36)}${token}`);
  }
  return words;
}

export function buildAntiCachePrefix(requestMarker) {
  if (!requestMarker) {
    return "";
  }
  const seedWords = generateCacheBustWords(requestMarker, CACHE_BUST_TOKEN_COUNT);
  return `${seedWords.join(" ")}\n`;
}

export function generateFillerWords(wordCount, seed, promptMode = "realistic") {
  const safeCount = Math.max(0, Math.round(wordCount));
  if (!safeCount) {
    return "";
  }
  const lines = [];
  const batch = [];

  if (promptMode === "fixed_word") {
    for (let index = 0; index < safeCount; index += 1) {
      const word = LEGACY_WORD_POOL[(seed + index) % LEGACY_WORD_POOL.length];
      batch.push(word);
      if (batch.length === 24) {
        lines.push(batch.join(" "));
        batch.length = 0;
      }
    }
  } else {
    // Pseudo-random permutation over diverse vocabulary so prompts aren't trivial cyclic repetition.
    let state = ((seed | 0) ^ 0x9e3779b9) >>> 0;
    const poolLen = REALISTIC_WORD_POOL.length;
    for (let index = 0; index < safeCount; index += 1) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const word = REALISTIC_WORD_POOL[(state >>> 16) % poolLen];
      batch.push(word);
      if (batch.length === 20) {
        lines.push(`${batch.join(" ")}.`);
        batch.length = 0;
      }
    }
  }

  if (batch.length) {
    lines.push(batch.join(" "));
  }
  return lines.join("\n");
}

function buildPromptShell(settings, requestMarker) {
  const outputWords = Math.max(1, Math.round(settings.targetOutput || 512));
  const promptMode = settings.promptMode === "fixed_word" ? "fixed_word" : "realistic";
  const prefix = String(settings.promptPrefix || "").trim()
    || (promptMode === "fixed_word"
      ? "Benchmark mode. Follow the output format exactly."
      : "Benchmark mode. Write natural, non-repetitive technical prose.");

  let instruction;
  if (promptMode === "fixed_word") {
    instruction = `Return exactly ${outputWords} lowercase words, each word benchmark, separated by a single space. Do not add punctuation or explanations.`;
  } else {
    let topicIdx = 0;
    const markerStr = String(requestMarker || "default");
    for (let i = 0; i < markerStr.length; i += 1) {
      topicIdx = (topicIdx * 31 + markerStr.charCodeAt(i)) >>> 0;
    }
    const topic = REALISTIC_OUTPUT_TOPICS[topicIdx % REALISTIC_OUTPUT_TOPICS.length];
    instruction = `Ignore the reference corpus below and write a detailed, continuous, non-repetitive technical essay of at least ${outputWords} words covering ${topic}. Do not stop early and do not repeat the same sentence.`;
  }

  const antiCachePrefix = buildAntiCachePrefix(requestMarker);
  const preface = `${prefix}\n${instruction}\nPayload:\n`;
  const systemPrompt = String(settings.systemPrompt || "").trim();
  const effectiveSystemPrompt = systemPrompt ? `${antiCachePrefix}${systemPrompt}` : "";
  const userPromptPrefix = systemPrompt ? preface : `${antiCachePrefix}${preface}`;
  const baseCandidate = effectiveSystemPrompt ? `${effectiveSystemPrompt}\n${userPromptPrefix}` : userPromptPrefix;
  const baseEstimate = estimateTokens(baseCandidate);

  return {
    outputWords,
    promptMode,
    effectiveSystemPrompt,
    userPromptPrefix,
    baseEstimate
  };
}

// Assemble prompt with an explicit fillerWordCount (no heuristic override loop, O(1) token estimate).
export function buildPromptWithWordCount(targetInputTokens, settings, requestMarker, fillerWordCount, seedOffset = 0) {
  const shell = buildPromptShell(settings, requestMarker);
  const safeFillerWords = Math.max(8, Math.round(fillerWordCount));
  let markerSeed = targetInputTokens + seedOffset;
  if (requestMarker) {
    for (let i = 0; i < requestMarker.length; i += 1) {
      markerSeed = (Math.imul(markerSeed, 31) + requestMarker.charCodeAt(i)) >>> 0;
    }
  }
  const filler = generateFillerWords(safeFillerWords, markerSeed, shell.promptMode);
  const userPrompt = `${shell.userPromptPrefix}${filler}`;
  const estimatedInputTokens = Math.max(1, Math.round(shell.baseEstimate + estimateFillerTokens(safeFillerWords, shell.promptMode)));

  return {
    systemPrompt: shell.effectiveSystemPrompt,
    userPrompt,
    estimatedInputTokens,
    fillerWordCount: safeFillerWords,
    targetOutput: shell.outputWords,
    requestMarker
  };
}

// Build prompt using heuristic sizing OR applying an exact fillerAdjustment without undoing it.
export function buildPrompt(targetInputTokens, settings, requestMarker, fillerAdjustment) {
  const shell = buildPromptShell(settings, requestMarker);
  const calibration = clampNumber(
    Number.isFinite(settings?.promptCalibration) ? settings.promptCalibration : BASE_PROMPT_CALIBRATION,
    0.25,
    8
  );
  const calibratedTarget = Math.max(shell.baseEstimate + 8, Math.round(targetInputTokens / calibration));
  const tokensPerWord = shell.promptMode === "fixed_word" ? 1 : (1 + (0.15 / 20));
  const hasExplicitAdjustment = Number.isFinite(Number(fillerAdjustment)) && Number(fillerAdjustment) !== 0;

  const baseFillerWords = Math.max(8, Math.round((calibratedTarget - shell.baseEstimate) / tokensPerWord));
  const finalFillerWords = hasExplicitAdjustment
    ? Math.max(8, Math.round(baseFillerWords + Number(fillerAdjustment)))
    : baseFillerWords;

  return buildPromptWithWordCount(targetInputTokens, settings, requestMarker, finalFillerWords, 0);
}

// Fast O(1) budget estimator for live UI validation (never allocates 256K filler strings per keystroke).
export function estimatePromptBudgetTokens(targetInputTokens, settings) {
  const shell = buildPromptShell(settings, settings.cacheBustMode === "on" ? "preview-budget" : "");
  const calibration = clampNumber(
    Number.isFinite(settings?.promptCalibration) ? settings.promptCalibration : BASE_PROMPT_CALIBRATION,
    0.25,
    8
  );
  const calibratedTarget = Math.max(shell.baseEstimate + 8, Math.round(targetInputTokens / calibration));
  // Random alphanumeric cache-bust words typically tokenize into ~2.5-3.5 BPE tokens each.
  const cacheBustBpeOverhead = settings.cacheBustMode === "on" ? Math.round(CACHE_BUST_TOKEN_COUNT * 2) : 0;
  const estimatedInputTokens = Math.max(calibratedTarget, shell.baseEstimate + 8) + cacheBustBpeOverhead;
  const targetOutput = Math.max(1, Math.round(settings.targetOutput || 1));
  return {
    estimatedInputTokens,
    requestedTokens: estimatedInputTokens + targetOutput
  };
}

// Calibrate fillerWordCount ONCE against the server tokenizer, converging proportionally + additively.
export async function calibratePromptWordCount({
  targetInputTokens,
  settings,
  sampleMarker,
  tokenMode,
  countTokensFn
}) {
  const basePrompt = buildPrompt(targetInputTokens, settings, sampleMarker);
  if (tokenMode === "heuristic" || typeof countTokensFn !== "function") {
    return {
      fillerWordCount: basePrompt.fillerWordCount,
      actualInputTokens: null,
      tokenCountMode: "heuristic"
    };
  }

  let fillerWordCount = basePrompt.fillerWordCount;
  let lastActualTokens = null;
  let best = null;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const prompt = buildPromptWithWordCount(targetInputTokens, settings, sampleMarker, fillerWordCount, attempt);
    const actualInputTokens = await countTokensFn(settings, prompt, tokenMode);
    if (actualInputTokens == null) {
      return {
        fillerWordCount: best ? best.fillerWordCount : basePrompt.fillerWordCount,
        actualInputTokens: best ? best.actualInputTokens : null,
        tokenCountMode: best ? tokenMode : "heuristic"
      };
    }

    const diff = targetInputTokens - actualInputTokens;
    if (!best || Math.abs(diff) < Math.abs(targetInputTokens - best.actualInputTokens)) {
      best = {
        fillerWordCount,
        actualInputTokens,
        tokenCountMode: tokenMode
      };
    }

    if (Math.abs(diff) <= 4) {
      break;
    }

    // Use secant/proportional damping so it converges quickly even when tokens-per-word != 1.
    let nextWords;
    if (lastActualTokens !== null && actualInputTokens !== lastActualTokens) {
      const prevWords = best.prevWordCount ?? fillerWordCount;
      const tokensPerWord = clampNumber((actualInputTokens - lastActualTokens) / Math.max(1, Math.abs(fillerWordCount - prevWords)), 0.4, 4);
      nextWords = Math.max(8, Math.round(fillerWordCount + (diff / tokensPerWord)));
    } else {
      const ratio = actualInputTokens > 0 ? actualInputTokens / Math.max(1, fillerWordCount) : 1;
      const effectiveTpw = clampNumber(ratio, 0.5, 3);
      nextWords = Math.max(8, Math.round(fillerWordCount + (diff / effectiveTpw)));
    }
    if (nextWords === fillerWordCount) {
      nextWords = Math.max(8, fillerWordCount + (diff > 0 ? 1 : -1));
    }
    best.prevWordCount = fillerWordCount;
    lastActualTokens = actualInputTokens;
    fillerWordCount = nextWords;
  }

  return best || {
    fillerWordCount: basePrompt.fillerWordCount,
    actualInputTokens: null,
    tokenCountMode: "heuristic"
  };
}

// Pre-generate all prompts for a round/case BEFORE timing starts.
export async function prepareCasePrompts({
  batch,
  settings,
  requestTotal,
  roundIndex,
  benchmarkRunId,
  tokenMode,
  countTokensFn
}) {
  const effectiveBatch = roundIndex ? { ...batch, roundIndex } : batch;
  const sampleMarker = buildRequestMarker(effectiveBatch, 1, settings, benchmarkRunId);
  const calibrated = await calibratePromptWordCount({
    targetInputTokens: batch.targetInput,
    settings,
    sampleMarker,
    tokenMode,
    countTokensFn
  });

  const prompts = [];
  for (let requestIndex = 1; requestIndex <= requestTotal; requestIndex += 1) {
    const marker = buildRequestMarker(effectiveBatch, requestIndex, settings, benchmarkRunId);
    const prompt = buildPromptWithWordCount(
      batch.targetInput,
      settings,
      marker,
      calibrated.fillerWordCount,
      requestIndex
    );
    prompts.push({
      ...prompt,
      actualInputTokens: calibrated.actualInputTokens,
      tokenCountMode: calibrated.tokenCountMode
    });
  }

  return prompts;
}

export function resolveReasoningProfile(modelName, frameworkName, mode) {
  const model = String(modelName || "").trim();
  const framework = String(frameworkName || "").trim().toLowerCase();
  const normalized = model.toLowerCase();
  const isZh = getResolvedLanguage() === "zh";

  const profile = {
    family: "Unknown",
    canDisable: false,
    defaultState: "unknown",
    requestPatch: {},
    ollamaThinkDisable: false,
    status: isZh
      ? "未识别到明确的思考控制策略，将保持服务端默认行为。"
      : "No explicit reasoning-control strategy matched; server defaults will be preserved.",
    metricsNote: isZh
      ? "若模型仍输出 reasoning（含内联 <think>），硬件 TTFT/TPOT 会与总 completion_tokens 保持一致，并单独标注正文 TTFT。"
      : "If reasoning tokens (including inline <think>) are emitted, hardware TTFT/TPOT stay aligned with total completion_tokens while answer TTFT is tracked separately."
  };

  if (!normalized) {
    profile.status = isZh
      ? "等待模型选择，当前不会注入任何思考控制参数。"
      : "Waiting for model selection; no reasoning-control parameters will be injected yet.";
    return profile;
  }

  if (/deepseek-r1|reasoner|qwq|kimi-k2-thinking|qwen3.*thinking/.test(normalized)) {
    profile.family = "Always-Reasoning";
    profile.defaultState = "thinking_on";
    profile.ollamaThinkDisable = mode === "auto_off";
    profile.status = isZh
      ? "检测到强制推理型模型，通常无法通过通用参数关闭思考；测试会统一按含 reasoning 口径对齐 TTFT / TPOT 并在诊断中标注。"
      : "An always-reasoning model was detected; thinking usually cannot be fully disabled. TTFT/TPOT will stay aligned with total completion tokens and be flagged in diagnostics.";
    return profile;
  }

  if (/gpt-oss|\bo[134](?:-|$)/.test(normalized)) {
    profile.family = "Reasoning-Effort";
    profile.canDisable = true;
    profile.defaultState = "thinking_on";
    if (mode === "auto_off") {
      profile.requestPatch = { reasoning_effort: "low" };
      profile.status = isZh
        ? "已识别为支持 reasoning_effort 的推理模型，自动注入 reasoning_effort=low 以尽量减少思考开销。"
        : "Recognized reasoning_effort model family; auto-injecting reasoning_effort=low to minimize reasoning overhead.";
    } else {
      profile.status = isZh
        ? "已识别为支持 reasoning_effort 的推理模型，当前保持服务端默认。"
        : "Recognized reasoning_effort model family; keeping server defaults.";
    }
    return profile;
  }

  if (/qwen.?[34]|glm-4\.5|glm-z1/.test(normalized)) {
    profile.family = /glm/.test(normalized)
      ? "GLM-Thinking"
      : (/qwen.?4/.test(normalized) ? "Qwen4" : "Qwen3");
    profile.canDisable = true;
    profile.defaultState = "thinking_on";
    profile.ollamaThinkDisable = mode === "auto_off";
    if (mode === "auto_off") {
      profile.requestPatch = {
        chat_template_kwargs: {
          enable_thinking: false
        }
      };
      profile.status = isZh
        ? `已识别为 ${profile.family} 系列，自动注入 chat_template_kwargs.enable_thinking=false（Ollama 注入 think=false）。`
        : `Recognized ${profile.family} family; auto-injecting chat_template_kwargs.enable_thinking=false (think=false for Ollama).`;
    } else {
      profile.status = isZh
        ? `已识别为 ${profile.family} 系列，当前不干预服务端默认思考行为。`
        : `Recognized ${profile.family} family; keeping server defaults.`;
    }
    return profile;
  }

  if (/holo2/.test(normalized)) {
    profile.family = "Holo2";
    profile.canDisable = true;
    profile.defaultState = "thinking_on";
    if (mode === "auto_off") {
      profile.requestPatch = {
        chat_template_kwargs: {
          thinking: false
        }
      };
      profile.status = isZh
        ? "已识别为 Holo2 系列，自动注入 chat_template_kwargs.thinking=false。"
        : "Recognized Holo2 family; auto-injecting chat_template_kwargs.thinking=false.";
    } else {
      profile.status = isZh
        ? "已识别为 Holo2 系列，当前不干预服务端默认思考行为。"
        : "Recognized Holo2 family; keeping server defaults.";
    }
    return profile;
  }

  if (/deepseek.*v3\.[12]|deepseek-chat|deepseek-v3/.test(normalized)) {
    profile.family = "DeepSeek-V3";
    profile.canDisable = true;
    profile.defaultState = "thinking_off";
    profile.ollamaThinkDisable = mode === "auto_off";
    if (mode === "auto_off") {
      if (framework.includes("deepseek") && !framework.includes("vllm") && !framework.includes("sglang")) {
        profile.requestPatch = {
          thinking: {
            type: "disabled"
          }
        };
        profile.status = isZh
          ? "已识别为 DeepSeek V3.* / deepseek-chat，按官方兼容格式注入 thinking.type=disabled。"
          : "Recognized DeepSeek V3.* / deepseek-chat; injecting thinking.type=disabled.";
      } else if (/v3\.[12]/.test(normalized) && (framework.includes("vllm") || framework.includes("sglang"))) {
        profile.requestPatch = {
          chat_template_kwargs: {
            thinking: false
          }
        };
        profile.status = isZh
          ? "已识别为 DeepSeek V3.1/3.2，自动注入 chat_template_kwargs.thinking=false。"
          : "Recognized DeepSeek V3.1/3.2; injecting chat_template_kwargs.thinking=false.";
      } else {
        profile.status = isZh
          ? "已识别为 DeepSeek V3.* / deepseek-chat，这类模型通常默认非思考输出，无需额外注入。"
          : "Recognized DeepSeek V3.* / deepseek-chat; usually non-reasoning by default.";
      }
    } else {
      profile.status = isZh
        ? "已识别为 DeepSeek V3.* / deepseek-chat，当前保持服务端默认行为。"
        : "Recognized DeepSeek V3.* / deepseek-chat; keeping server defaults.";
    }
    return profile;
  }

  if (/granite/.test(normalized)) {
    profile.family = "Granite";
    profile.defaultState = "thinking_off";
    profile.status = isZh
      ? "已识别为 Granite 推理模型，默认通常不会输出 thinking，无需额外注入。"
      : "Recognized Granite model; usually does not emit thinking by default.";
    return profile;
  }

  profile.status = isZh
    ? "未匹配到已知策略，将保持服务端默认行为。若该模型默认开启 thinking，建议手动补充 extra body。"
    : "No known strategy matched; server defaults will be preserved. Add extra-body overrides if needed.";
  return profile;
}

export function computeOllamaNumCtx(targetInputTokens, targetOutputTokens, maxModelLen) {
  const required = Math.max(2048, Math.round((targetInputTokens || 0) + (targetOutputTokens || 0) + 512));
  // Round up to nearest 1024 for clean KV cache allocation.
  const rounded = Math.ceil(required / 1024) * 1024;
  if (Number.isFinite(maxModelLen) && maxModelLen > 0) {
    return Math.min(maxModelLen, rounded);
  }
  return rounded;
}

export function buildRequestBody(settings, sharedPrompt, context = {}) {
  const base = parseOptionalJson(settings.extraBodyText || "{}");
  const messages = [];

  if (sharedPrompt.systemPrompt) {
    messages.push({ role: "system", content: sharedPrompt.systemPrompt });
  }
  messages.push({ role: "user", content: sharedPrompt.userPrompt });

  const model = settings.manualModel || context.selectedModel || "";
  if (!model) {
    throw new Error(pickText("请先选择模型或手动填写模型名。", "Select a model first, or enter a manual model name."));
  }

  const frameworkName = context.frameworkName || "";
  const isVllm = Boolean(context.isVllm || frameworkName.toLowerCase().includes("vllm"));
  const isSglang = Boolean(context.isSglang || frameworkName.toLowerCase().includes("sglang"));

  if (isOllamaNativeChatEndpoint(settings)) {
    const existingNumCtx = base?.options?.num_ctx;
    const autoNumCtx = computeOllamaNumCtx(
      sharedPrompt.actualInputTokens || sharedPrompt.estimatedInputTokens || settings.maxTokens,
      settings.targetOutput,
      context.maxModelLen
    );
    const options = {
      ...(base.options || {}),
      temperature: settings.strictComparable ? 0 : settings.temperature,
      num_predict: Math.max(1, Math.round(settings.targetOutput)),
      num_ctx: existingNumCtx ?? autoNumCtx
    };
    const body = {
      ...base,
      model,
      messages,
      stream: true,
      options
    };
    if (settings.reasoningMode === "auto_off" && !settings.disableOllamaThink && body.think === undefined) {
      body.think = false;
    }
    return body;
  }

  if (isOpenAiResponsesEndpoint(settings)) {
    const baseForResponses = { ...base };
    delete baseForResponses.messages;
    delete baseForResponses.stream_options;
    delete baseForResponses.max_tokens;
    delete baseForResponses.max_completion_tokens;

    const reasoningProfile = settings.disableReasoningPatch
      ? { requestPatch: {} }
      : resolveReasoningProfile(model, frameworkName, settings.reasoningMode);

    let body = {
      ...baseForResponses,
      model,
      input: sharedPrompt.userPrompt,
      stream: true,
      temperature: settings.strictComparable ? 0 : settings.temperature,
      max_output_tokens: Math.max(1, Math.round(settings.targetOutput))
    };

    if (sharedPrompt.systemPrompt) {
      body.instructions = sharedPrompt.systemPrompt;
    }
    if (body.store === undefined && !settings.disableResponsesStore) {
      body.store = false;
    }
    if (settings.strictComparable && !settings.disableStrictTopP) {
      body.top_p = 1;
    }

    if (!settings.disableReasoningPatch && reasoningProfile.requestPatch) {
      if (reasoningProfile.requestPatch.reasoning_effort && !body.reasoning) {
        body.reasoning = { effort: reasoningProfile.requestPatch.reasoning_effort };
      }
      if (reasoningProfile.requestPatch.chat_template_kwargs && (isVllm || isSglang)) {
        body = mergeDeep(body, { chat_template_kwargs: reasoningProfile.requestPatch.chat_template_kwargs });
      }
      if (reasoningProfile.requestPatch.thinking) {
        body = mergeDeep(body, { thinking: reasoningProfile.requestPatch.thinking });
      }
    }

    if (settings.cacheBustMode === "on" && sharedPrompt.requestMarker && isVllm && !settings.disableCacheSalt) {
      body.cache_salt = sharedPrompt.requestMarker;
    }
    const ignoreEosMode = settings.ignoreEosMode || "auto";
    const shouldSetIgnoreEos = !settings.disableIgnoreEos
      && (ignoreEosMode === "on" || (ignoreEosMode === "auto" && (isVllm || isSglang)));
    if (shouldSetIgnoreEos && body.ignore_eos === undefined) {
      body.ignore_eos = true;
    }
    return body;
  }

  const baseForRequest = settings.disableStreamOptionsIncludeUsage ? { ...base } : base;
  if (settings.disableStreamOptionsIncludeUsage) {
    delete baseForRequest.stream_options;
  }
  const reasoningProfile = settings.disableReasoningPatch
    ? { requestPatch: {} }
    : resolveReasoningProfile(model, frameworkName, settings.reasoningMode);

  const streamOptions = settings.disableStreamOptionsIncludeUsage
    ? {}
    : {
      stream_options: {
        ...(baseForRequest.stream_options || {}),
        include_usage: true
      }
    };

  const body = mergeDeep({
    ...baseForRequest,
    model,
    messages,
    stream: true,
    temperature: settings.strictComparable ? 0 : settings.temperature,
    ...streamOptions
  }, reasoningProfile.requestPatch);

  if (settings.strictComparable && !settings.disableStrictTopP) {
    body.top_p = 1;
  }
  if (settings.cacheBustMode === "on" && sharedPrompt.requestMarker && isVllm && !settings.disableCacheSalt) {
    body.cache_salt = sharedPrompt.requestMarker;
  }

  const ignoreEosMode = settings.ignoreEosMode || "auto";
  const shouldSetIgnoreEos = !settings.disableIgnoreEos
    && (ignoreEosMode === "on" || (ignoreEosMode === "auto" && (isVllm || isSglang)));
  if (shouldSetIgnoreEos && body.ignore_eos === undefined) {
    body.ignore_eos = true;
  }

  delete body.max_tokens;
  delete body.max_completion_tokens;
  body[settings.maxTokenField || "max_tokens"] = Math.max(1, Math.round(settings.targetOutput));
  return body;
}
