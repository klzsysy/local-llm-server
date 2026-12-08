import {
  APP_VERSION,
  BASE_PROMPT_CALIBRATION,
  CAPABILITY_PROBE_TIMEOUT_MS,
  CAPABILITY_SIGNATURE_FIELD_IDS,
  CONTEXT_BUDGET_HEADROOM_TOKENS,
  DEFAULT_COMPLETION_ENDPOINT,
  DEFAULT_MODELS_ENDPOINT,
  DEFAULT_RESPONSES_ENDPOINT,
  FEATURE_PRESETS,
  HIDDEN_AUTO_CAPABILITY_TAGS,
  HTTP1_BROWSER_CONCURRENCY_LIMIT,
  LANGUAGE_MODES,
  MAX_TOKEN_PRESETS,
  MODEL_AUTO_LOAD_FIELD_IDS,
  POWERED_BY_MODEL,
  REQUEST_RETRY_LIMIT,
  SETTINGS_SCHEMA_VERSION,
  START_TOKEN_PRESETS,
  STORAGE_KEY,
  TARGET_OUTPUT_PRESETS
} from "./constants.mjs";
import {
  applyDeclarativeTranslations,
  fieldLabel,
  getResolvedLanguage,
  localizeKnownErrorText,
  pickText,
  setResolvedLanguage,
  t
} from "./i18n.mjs";
import {
  annotateMetricsSnapshotRates,
  buildServerMetricsDelta,
  formatMetricPercent,
  parseMetricsCapabilities
} from "./prometheus.mjs";
import {
  buildRequestBody,
  estimatePromptBudgetTokens,
  prepareCasePrompts,
  resolveReasoningProfile
} from "./prompt.mjs";
import {
  extractApiError,
  extractMessageText,
  extractResponsesOutputParts,
  normalizeUsage,
  readOllamaChatResponse,
  readOpenAiResponsesResponse,
  readOpenAiSseResponse
} from "./streaming.mjs";
import {
  aggregateBatch,
  aggregateBatchRounds,
  buildRequestDetail,
  buildResultDiagnostics,
  computeRunSummaryMetrics
} from "./metrics.mjs";
import {
  buildChartSeriesData,
  buildConcurrencyToneFromColor,
  buildLineChartSvg,
  resolveConcurrencyColor
} from "./charts.mjs";
import {
  buildJsonReportPayload,
  computeBaselineComparison,
  parseBaselineReportJson
} from "./compare.mjs";
import {
  buildCaseResultsCsv,
  buildRequestDetailsCsv
} from "./export.mjs";
import {
  buildShareSnapshotSvgDocument
} from "./snapshot.mjs";
import {
  average,
  boundedFloat,
  buildLengthSchedule,
  buildRetryDelay,
  createRunId,
  dedupeFeatureList,
  escapeHtml,
  formatDateTime,
  formatDurationSeconds,
  formatElapsedClock,
  formatError,
  formatInteger,
  formatNumber,
  formatTokenCountCompact,
  inferEndpointProfile,
  isLocalhostLikeHost,
  isOllamaNativeChatEndpoint,
  isOpenAiResponsesEndpoint,
  isPrivateIpv4Host,
  isRetryableRequestError,
  joinUrl,
  nonNegativeFloat,
  nonNegativeNumber,
  normalizeBaseUrl,
  normalizeEndpoint,
  normalizeFeatureKey,
  normalizeTokenCount,
  parseConcurrencyList,
  parseFeatureList,
  parseOptionalJson,
  positiveFloat,
  positiveNumber,
  readValueAtPath,
  renderDurationOrDash,
  renderNumberOrDash,
  renderTpotOrDash,
  secondsToMs,
  sleep,
  sum,
  trimText
} from "./utils.mjs";

function createEmptyCapabilityProbe() {
  return {
    status: "idle",
    framework: "Unknown",
    frameworkVersion: "",
    tokenCountMode: "heuristic",
    capabilities: {},
    metricsSnapshot: {},
    routes: [],
    detectedFeatures: [],
    notes: [],
    warnings: [],
    errors: [],
    raw: {}
  };
}

const state = {
  results: [],
  requestDetails: [],
  plan: [],
  baselineReport: null,
  isRunning: false,
  stopRequested: false,
  runAbortController: null,
  nextBatchId: 1,
  autoLoadTimer: null,
  settingsDebounceTimer: null,
  controllers: new Set(),
  modelsRequestSeq: 0,
  modelsAbortController: null,
  capabilityProbeSeq: 0,
  capabilityAbortController: null,
  promptCalibration: BASE_PROMPT_CALIBRATION,
  frameworkHint: "",
  benchmarkRunId: "",
  modelCatalogById: {},
  themeMode: "system",
  languageMode: "auto",
  resolvedLanguage: "zh",
  featureCustomValues: [],
  capabilityProbe: createEmptyCapabilityProbe(),
  runMetricsBaselineSnapshot: null,
  compatibilityWarnings: [],
  runStartedAt: null,
  runFinishedAt: null,
  runTimerId: null,
  metricsTimerId: null,
  metricsSamplingInFlight: false,
  statusState: { kind: "ready" },
  modelStatusState: { kind: "waiting" },
  activeBatch: null,
  activeBatchIndex: -1
};

const els = {};

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", init);
}

function init() {
  cacheElements();
  renderAppVersionLabels();
  loadSettings();
  bindEvents();
  bindThemeMedia();
  renderCasePreview();
  setStatusState("ready");
  renderProgress();
  renderSummary();
  renderBaselinePanel();
  renderResults();
  renderCharts();
  renderHardwareSummary();
  renderCapabilityPanel();
  renderEnvironmentHint();
  renderMobileAccessBanner();
  detectHardwareInfo(false);
  maybeAutoLoadModels(true);
  renderRunTiming();
  refreshStartButtonState();
}

function cacheElements() {
  const ids = [
    "base-url", "endpoint-profile", "completion-endpoint", "models-endpoint", "refresh-models", "selected-model",
    "manual-model", "api-key", "remember-api-key", "request-timeout", "batch-gap",
    "start-tokens", "start-tokens-preset", "growth-factor",
    "max-tokens", "max-tokens-preset", "concurrency-list", "target-output", "target-output-preset",
    "warmup-requests", "repeat-rounds", "requests-per-round", "request-rate",
    "system-prompt", "prompt-prefix", "prompt-mode", "ignore-eos-mode", "auto-retry-mode",
    "reasoning-mode", "cache-bust-mode", "reasoning-detect-status", "cache-bust-status",
    "temperature", "max-token-field", "auto-load-models", "extra-headers", "extra-body", "strict-comparable",
    "theme-toggle", "language-toggle", "detect-hardware", "detect-capabilities",
    "system-info", "cpu-info", "memory-preset", "memory-count", "memory-info", "gpu-info", "gpu-link", "framework-info",
    "feature-select", "feature-summary-value", "feature-summary-note", "feature-custom-input", "feature-custom-add", "feature-custom-tags",
    "capability-board", "capability-status", "capability-tags", "capability-details", "capability-notes",
    "hardware-summary-system", "hardware-summary-cpu", "hardware-summary-memory", "hardware-summary-gpu",
    "hardware-summary-framework", "hardware-summary-features", "hardware-detect-note",
    "preview-length-count", "preview-single-count", "preview-parallel-count", "preview-request-count",
    "preview-sequence", "preview-concurrency", "context-budget-status", "http1-concurrency-warning",
    "status-title", "status-message", "run-state-pill",
    "start-benchmark", "stop-benchmark", "clear-results",
    "share-snapshot", "export-json", "import-baseline", "clear-baseline", "baseline-file-input",
    "export-csv", "export-details", "copy-summary",
    "run-timing-hint", "run-start-label", "run-start-time", "run-elapsed-label", "run-elapsed-time",
    "progress-wrap", "progress-label", "progress-numbers", "progress-bar", "progress-bar-fill", "current-batch-hint",
    "summary-batches", "summary-batches-note", "summary-success-rate", "summary-success-note",
    "summary-peak-prefill", "summary-peak-prefill-note", "summary-peak-decode", "summary-peak-decode-note",
    "summary-single-ttft", "summary-single-note", "summary-parallel-throughput", "summary-parallel-note",
    "baseline-panel", "baseline-title", "baseline-meta", "baseline-delta-grid", "baseline-panel-clear",
    "results-body",
    "prefill-throughput-chart", "decode-throughput-chart", "prefill-latency-chart", "first-token-latency-chart",
    "prefill-throughput-legend", "decode-throughput-legend", "prefill-latency-legend", "first-token-latency-legend",
    "model-status", "model-context-size", "environment-hint", "mobile-access-banner",
    "summary-panel", "visualization-panel", "results-panel",
    "app-version-label", "powered-version-label"
  ];

  ids.forEach((id) => {
    els[id] = document.getElementById(id);
  });
}

function bindEvents() {
  const textInputIds = [
    "base-url", "completion-endpoint", "models-endpoint", "api-key", "request-timeout", "batch-gap",
    "start-tokens", "growth-factor", "max-tokens", "concurrency-list", "target-output",
    "warmup-requests", "repeat-rounds", "requests-per-round", "request-rate",
    "system-prompt", "prompt-prefix", "temperature", "extra-headers", "extra-body",
    "manual-model", "system-info", "cpu-info", "memory-count", "gpu-info", "framework-info"
  ];
  const changeOnlyIds = [
    "remember-api-key", "prompt-mode", "ignore-eos-mode", "auto-retry-mode",
    "reasoning-mode", "cache-bust-mode", "max-token-field", "auto-load-models",
    "strict-comparable", "memory-preset", "gpu-link"
  ];

  textInputIds.forEach((id) => {
    if (els[id]) {
      els[id].addEventListener("input", scheduleSettingsMutation);
    }
  });
  changeOnlyIds.forEach((id) => {
    if (els[id]) {
      els[id].addEventListener("change", handleSettingsMutation);
    }
  });

  els["selected-model"].addEventListener("change", () => {
    saveSettings();
    renderReasoningStatus();
    renderModelContextSize();
    refreshStartButtonState();
    renderCasePreview();
    maybeResetCapabilitiesForConnectionChange();
  });
  els["endpoint-profile"].addEventListener("change", applyEndpointProfileSelection);
  els["refresh-models"].addEventListener("click", () => loadModels(false));
  els["start-benchmark"].addEventListener("click", startBenchmark);
  els["stop-benchmark"].addEventListener("click", stopBenchmark);
  els["clear-results"].addEventListener("click", clearResults);
  els["share-snapshot"].addEventListener("click", shareSnapshot);
  els["export-json"].addEventListener("click", exportJsonReport);
  els["import-baseline"].addEventListener("click", () => els["baseline-file-input"]?.click());
  els["baseline-file-input"].addEventListener("change", handleBaselineFileImport);
  els["clear-baseline"].addEventListener("click", clearBaselineReport);
  els["baseline-panel-clear"].addEventListener("click", clearBaselineReport);
  els["export-csv"].addEventListener("click", exportCsv);
  els["export-details"].addEventListener("click", exportRequestDetails);
  els["copy-summary"].addEventListener("click", copySummary);
  els["theme-toggle"].addEventListener("click", toggleTheme);
  els["language-toggle"].addEventListener("click", toggleLanguage);
  els["detect-hardware"].addEventListener("click", () => detectHardwareInfo(true));
  els["detect-capabilities"].addEventListener("click", () => detectServerCapabilities(false));
  els["start-tokens-preset"].addEventListener("change", () => applyPresetValue("start-tokens-preset", "start-tokens"));
  els["max-tokens-preset"].addEventListener("change", () => applyPresetValue("max-tokens-preset", "max-tokens"));
  els["target-output-preset"].addEventListener("change", () => applyPresetValue("target-output-preset", "target-output"));
  getFeaturePresetCheckboxes().forEach((checkbox) => {
    checkbox.addEventListener("change", handleFeatureSelectionMutation);
  });
  els["feature-custom-add"].addEventListener("click", addCustomFeatureFromInput);
  els["feature-custom-input"].addEventListener("keydown", handleFeatureCustomInputKeydown);
  els["feature-custom-tags"].addEventListener("click", handleFeatureChipRemoval);
  window.addEventListener("resize", renderMobileAccessBanner, { passive: true });
}

function renderAppVersionLabels() {
  if (els["app-version-label"]) {
    els["app-version-label"].textContent = APP_VERSION;
  }
  if (els["powered-version-label"]) {
    els["powered-version-label"].textContent = `Powered by ${POWERED_BY_MODEL}`;
  }
}

function scheduleSettingsMutation(event) {
  const sourceId = event?.target?.id || "";
  window.clearTimeout(state.settingsDebounceTimer);
  state.settingsDebounceTimer = window.setTimeout(() => {
    handleSettingsMutation({ target: { id: sourceId } });
  }, 60);
}

function handleSettingsMutation(event) {
  const sourceId = event?.target?.id || "";
  syncPresetControl("start-tokens-preset", els["start-tokens"].value, START_TOKEN_PRESETS);
  syncPresetControl("max-tokens-preset", els["max-tokens"].value, MAX_TOKEN_PRESETS);
  syncPresetControl("target-output-preset", els["target-output"].value, TARGET_OUTPUT_PRESETS);
  syncEndpointProfileFromEndpoints();
  syncMemorySummary();
  saveSettings();
  refreshStartButtonState();
  renderModelContextSize();
  renderCasePreview();
  renderHardwareSummary();
  renderReasoningStatus();
  renderEnvironmentHint();
  if (CAPABILITY_SIGNATURE_FIELD_IDS.has(sourceId)) {
    maybeResetCapabilitiesForConnectionChange();
  }
  if (MODEL_AUTO_LOAD_FIELD_IDS.has(sourceId)) {
    maybeAutoLoadModels(false);
  }
}

function loadSettings() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
  } catch (error) {
    saved = {};
  }

  const savedSchemaVersion = Number(saved.settingsSchemaVersion || 0);
  if (savedSchemaVersion < 4 && String(saved.warmupRequests || "") === "1") {
    saved.warmupRequests = "0";
  }
  if (savedSchemaVersion < 7) {
    if (!Object.prototype.hasOwnProperty.call(saved, "repeatRounds") || String(saved.repeatRounds || "") === "2") {
      saved.repeatRounds = "1";
    }
    if (!Object.prototype.hasOwnProperty.call(saved, "requestTimeout") || String(saved.requestTimeout || "") === "180") {
      saved.requestTimeout = "300";
    }
  }

  const defaults = {
    baseUrl: "",
    endpointProfile: "openai",
    completionEndpoint: "",
    modelsEndpoint: "",
    selectedModel: "",
    manualModel: "",
    apiKey: "",
    rememberApiKey: false,
    requestTimeout: "300",
    batchGap: "0.3",
    startTokens: "256",
    growthFactor: "2",
    maxTokens: "16384",
    concurrencyList: "1,2,4",
    targetOutput: "512",
    warmupRequests: "0",
    repeatRounds: "1",
    requestsPerRound: "0",
    requestRate: "0",
    systemPrompt: "",
    promptPrefix: "",
    promptMode: "realistic",
    ignoreEosMode: "auto",
    autoRetryMode: "off",
    temperature: "0",
    reasoningMode: "auto_off",
    cacheBustMode: "on",
    strictComparable: "on",
    maxTokenField: "max_tokens",
    autoLoadModels: "true",
    themeMode: "system",
    languageMode: "auto",
    systemInfo: "",
    cpuInfo: "",
    memoryPreset: "",
    memoryCount: "1",
    memoryInfo: "",
    gpuInfo: "",
    gpuLink: "",
    frameworkInfo: "",
    featureSelections: [],
    featureCustomValues: [],
    extraHeaders: "",
    extraBody: ""
  };

  const values = { ...defaults, ...saved };
  const rememberApiKey = Boolean(values.rememberApiKey);
  els["base-url"].value = values.baseUrl;
  els["endpoint-profile"].value = values.endpointProfile || inferEndpointProfile(values.completionEndpoint, values.modelsEndpoint);
  els["completion-endpoint"].value = values.completionEndpoint;
  els["models-endpoint"].value = values.modelsEndpoint;
  els["selected-model"].dataset.savedValue = values.selectedModel || "";
  els["manual-model"].value = values.manualModel;
  els["remember-api-key"].checked = rememberApiKey;
  els["api-key"].value = rememberApiKey ? (values.apiKey || "") : "";
  els["request-timeout"].value = values.requestTimeout;
  els["batch-gap"].value = values.batchGap;
  els["start-tokens"].value = values.startTokens;
  els["growth-factor"].value = values.growthFactor;
  els["max-tokens"].value = values.maxTokens;
  els["concurrency-list"].value = values.concurrencyList;
  els["target-output"].value = values.targetOutput;
  els["warmup-requests"].value = values.warmupRequests;
  els["repeat-rounds"].value = values.repeatRounds;
  els["requests-per-round"].value = values.requestsPerRound;
  els["request-rate"].value = values.requestRate;
  els["system-info"].value = values.systemInfo;
  els["cpu-info"].value = values.cpuInfo;
  els["memory-preset"].value = values.memoryPreset;
  els["memory-count"].value = values.memoryCount;
  els["memory-info"].value = values.memoryInfo;
  els["memory-info"].dataset.detectedValue = values.memoryPreset ? "" : (values.memoryInfo || "");
  els["gpu-info"].value = values.gpuInfo;
  els["gpu-link"].value = values.gpuLink;
  els["framework-info"].value = values.frameworkInfo;
  applySavedFeatureSelections(values.featureSelections, values.featureCustomValues);
  els["system-prompt"].value = values.systemPrompt;
  els["prompt-prefix"].value = values.promptPrefix;
  els["prompt-mode"].value = values.promptMode || "realistic";
  els["ignore-eos-mode"].value = values.ignoreEosMode || "auto";
  els["auto-retry-mode"].value = values.autoRetryMode || "off";
  els["reasoning-mode"].value = values.reasoningMode;
  els["cache-bust-mode"].value = values.cacheBustMode;
  els["temperature"].value = values.temperature;
  els["strict-comparable"].value = values.strictComparable;
  els["max-token-field"].value = values.maxTokenField;
  els["auto-load-models"].value = values.autoLoadModels;
  els["extra-headers"].value = values.extraHeaders;
  els["extra-body"].value = values.extraBody;
  syncEndpointProfileFromEndpoints();
  syncPresetControl("start-tokens-preset", values.startTokens, START_TOKEN_PRESETS);
  syncPresetControl("max-tokens-preset", values.maxTokens, MAX_TOKEN_PRESETS);
  syncPresetControl("target-output-preset", values.targetOutput, TARGET_OUTPUT_PRESETS);
  syncMemorySummary();
  applyTheme(values.themeMode || defaults.themeMode);
  applyLanguage(values.languageMode || defaults.languageMode);
  renderReasoningStatus();
  // Clean up legacy plaintext apiKey if user hasn't opted in to rememberApiKey.
  if (savedSchemaVersion < SETTINGS_SCHEMA_VERSION) {
    saveSettings();
  }
}

function saveSettings() {
  const rememberApiKey = Boolean(els["remember-api-key"]?.checked);
  const payload = {
    baseUrl: els["base-url"].value.trim(),
    endpointProfile: els["endpoint-profile"].value,
    completionEndpoint: els["completion-endpoint"].value.trim(),
    modelsEndpoint: els["models-endpoint"].value.trim(),
    selectedModel: els["selected-model"].value,
    manualModel: els["manual-model"].value.trim(),
    rememberApiKey,
    apiKey: rememberApiKey ? els["api-key"].value : "",
    requestTimeout: els["request-timeout"].value,
    batchGap: els["batch-gap"].value,
    startTokens: els["start-tokens"].value,
    growthFactor: els["growth-factor"].value,
    maxTokens: els["max-tokens"].value,
    concurrencyList: els["concurrency-list"].value,
    targetOutput: els["target-output"].value,
    warmupRequests: els["warmup-requests"].value,
    repeatRounds: els["repeat-rounds"].value,
    requestsPerRound: els["requests-per-round"].value,
    requestRate: els["request-rate"].value,
    systemInfo: els["system-info"].value.trim(),
    cpuInfo: els["cpu-info"].value.trim(),
    memoryPreset: els["memory-preset"].value,
    memoryCount: els["memory-count"].value,
    memoryInfo: els["memory-info"].value.trim(),
    gpuInfo: els["gpu-info"].value.trim(),
    gpuLink: els["gpu-link"].value,
    frameworkInfo: els["framework-info"].value.trim(),
    featureSelections: getSelectedFeaturePresetValues(),
    featureCustomValues: state.featureCustomValues.slice(),
    systemPrompt: els["system-prompt"].value,
    promptPrefix: els["prompt-prefix"].value,
    promptMode: els["prompt-mode"].value,
    ignoreEosMode: els["ignore-eos-mode"].value,
    autoRetryMode: els["auto-retry-mode"].value,
    reasoningMode: els["reasoning-mode"].value,
    cacheBustMode: els["cache-bust-mode"].value,
    temperature: els["temperature"].value,
    strictComparable: els["strict-comparable"].value,
    maxTokenField: els["max-token-field"].value,
    autoLoadModels: els["auto-load-models"].value,
    themeMode: state.themeMode || "system",
    languageMode: state.languageMode || "auto",
    extraHeaders: els["extra-headers"].value,
    extraBody: els["extra-body"].value,
    settingsSchemaVersion: SETTINGS_SCHEMA_VERSION
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (error) {
    // Ignore private-browsing / quota errors cleanly without interrupting UI interactions.
  }
}

function applyPresetValue(selectId, inputId) {
  const presetValue = els[selectId].value;
  if (presetValue && presetValue !== "custom") {
    els[inputId].value = presetValue;
  }
  handleSettingsMutation();
}

function syncPresetControl(selectId, currentValue, presets) {
  if (!els[selectId]) {
    return;
  }
  const normalized = String(currentValue || "").trim();
  els[selectId].value = presets.includes(normalized) ? normalized : "custom";
}

function applyEndpointProfileSelection() {
  const profile = els["endpoint-profile"].value;
  if (profile === "openai") {
    els["completion-endpoint"].value = DEFAULT_COMPLETION_ENDPOINT;
    els["models-endpoint"].value = DEFAULT_MODELS_ENDPOINT;
  } else if (profile === "openai_responses") {
    els["completion-endpoint"].value = DEFAULT_RESPONSES_ENDPOINT;
    els["models-endpoint"].value = DEFAULT_MODELS_ENDPOINT;
  } else if (profile === "ollama_native") {
    els["completion-endpoint"].value = "/api/chat";
    els["models-endpoint"].value = "/api/tags";
  }
  handleSettingsMutation({ target: els["endpoint-profile"] });
}

function syncEndpointProfileFromEndpoints() {
  if (!els["endpoint-profile"]) {
    return;
  }
  els["endpoint-profile"].value = inferEndpointProfile(
    els["completion-endpoint"].value,
    els["models-endpoint"].value
  );
}

function getSystemLanguageMode() {
  const preferred = Array.isArray(navigator.languages) && navigator.languages.length
    ? navigator.languages[0]
    : (navigator.language || "en");
  return /^zh\b/i.test(preferred) ? "zh" : "en";
}

function applyLanguage(mode) {
  const nextMode = LANGUAGE_MODES.includes(mode) ? mode : "auto";
  const resolvedLanguage = nextMode === "auto" ? getSystemLanguageMode() : nextMode;
  state.languageMode = nextMode;
  state.resolvedLanguage = resolvedLanguage;
  setResolvedLanguage(resolvedLanguage);
  document.documentElement.lang = resolvedLanguage === "zh" ? "zh-CN" : "en";
  document.body.dataset.lang = resolvedLanguage;
  updateLanguageToggleUi(nextMode, resolvedLanguage);
  updateThemeToggleUi(state.themeMode || "system", document.body.dataset.theme || getSystemThemeMode());
  applyDeclarativeTranslations(document);
  rerenderModelSelectOptions();
  renderModelStatus();
  renderModelContextSize();
  updateFeatureSummaryUi();
  detectHardwareInfo(false);
  renderEnvironmentHint();
  renderMobileAccessBanner();
  renderCasePreview();
  renderProgress();
  renderSummary();
  renderBaselinePanel();
  renderResults();
  renderCharts();
  renderRunTiming();
  renderStatusFromState();
  refreshStartButtonState();
}

function toggleLanguage() {
  const nextLanguage = state.languageMode === "auto"
    ? "en"
    : state.languageMode === "en"
      ? "zh"
      : "auto";
  applyLanguage(nextLanguage);
  saveSettings();
}

function updateLanguageToggleUi(mode, resolvedLanguage) {
  if (!els["language-toggle"]) {
    return;
  }
  const modeLabel = mode === "auto" ? t("langAuto") : mode === "zh" ? t("langZh") : t("langEn");
  const buttonText = mode === "auto" ? "Auto" : resolvedLanguage === "zh" ? "中文" : "EN";
  els["language-toggle"].textContent = buttonText;
  els["language-toggle"].setAttribute("aria-label", t("langToggleAria", { mode: modeLabel }));
  els["language-toggle"].title = t("langToggleTitle", { mode: modeLabel });
}

// === Feature Tags ===
function getFeaturePresetCheckboxes() {
  return Array.from(document.querySelectorAll("[data-feature-option]"));
}

function resolveFeaturePresetValue(value) {
  const normalizedKey = normalizeFeatureKey(value);
  const matched = FEATURE_PRESETS.find((item) => item.value === normalizedKey || normalizeFeatureKey(item.label) === normalizedKey);
  return matched ? matched.value : "";
}

function getSelectedFeaturePresetValues() {
  const selectedKeys = new Set(
    getFeaturePresetCheckboxes()
      .filter((checkbox) => checkbox.checked)
      .map((checkbox) => checkbox.value)
  );
  return FEATURE_PRESETS
    .filter((item) => selectedKeys.has(item.value))
    .map((item) => item.value);
}

function getSelectedFeatureDisplayValues() {
  const selectedPresetValues = new Set(getSelectedFeaturePresetValues());
  const selectedPresetLabels = FEATURE_PRESETS
    .filter((item) => selectedPresetValues.has(item.value))
    .map((item) => item.label);
  return dedupeFeatureList([...selectedPresetLabels, ...state.featureCustomValues]);
}

function getAutoFeatureDisplayValues() {
  return dedupeFeatureList(state.capabilityProbe?.detectedFeatures || [])
    .filter((item) => !HIDDEN_AUTO_CAPABILITY_TAGS.has(String(item || "").trim().toLowerCase()));
}

function getCombinedFeatureDisplayValues() {
  return dedupeFeatureList([
    ...getAutoFeatureDisplayValues(),
    ...getSelectedFeatureDisplayValues()
  ]);
}

function getFeatureSummaryDisplayValue() {
  const features = getCombinedFeatureDisplayValues();
  return features.length ? features.join(" / ") : t("featureNotAnnotated");
}

function renderFeatureCustomTags() {
  const container = els["feature-custom-tags"];
  if (!container) {
    return;
  }
  container.innerHTML = "";
  state.featureCustomValues.forEach((item) => {
    const chip = document.createElement("span");
    chip.className = "feature-chip";

    const label = document.createElement("span");
    label.textContent = item;
    chip.appendChild(label);

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.textContent = "×";
    removeButton.dataset.featureRemove = item;
    removeButton.setAttribute("aria-label", t("removeFeature", { item }));
    chip.appendChild(removeButton);

    container.appendChild(chip);
  });
}

function renderFeatureSummaryValue(features) {
  const container = els["feature-summary-value"];
  if (!container) {
    return;
  }
  container.innerHTML = "";
  container.title = features.length ? features.join(" / ") : t("noneSelectedFeature");

  if (!features.length) {
    const empty = document.createElement("span");
    empty.className = "feature-selected-empty";
    empty.textContent = t("noneSelectedFeature");
    container.appendChild(empty);
    return;
  }

  features.forEach((item) => {
    const chip = document.createElement("span");
    chip.className = "feature-selected-chip";
    const label = document.createElement("span");
    label.textContent = item;
    chip.appendChild(label);
    container.appendChild(chip);
  });
}

function updateFeatureSummaryUi() {
  const manualFeatures = getSelectedFeatureDisplayValues();
  renderFeatureSummaryValue(manualFeatures);
  if (els["feature-summary-note"]) {
    els["feature-summary-note"].textContent = manualFeatures.length
      ? t("featureSelectedHint", { count: manualFeatures.length })
      : t("featureExportHint");
  }
  renderFeatureCustomTags();
  renderCapabilityPanel();
}

function applySavedFeatureSelections(presetValues, customValues) {
  const selectedPresetValues = new Set(
    parseFeatureList(presetValues)
      .map((item) => resolveFeaturePresetValue(item))
      .filter(Boolean)
  );
  getFeaturePresetCheckboxes().forEach((checkbox) => {
    checkbox.checked = selectedPresetValues.has(checkbox.value);
  });
  state.featureCustomValues = parseFeatureList(customValues)
    .filter((item) => !resolveFeaturePresetValue(item));
  updateFeatureSummaryUi();
}

function handleFeatureSelectionMutation() {
  updateFeatureSummaryUi();
  handleSettingsMutation();
}

function addCustomFeatureFromInput() {
  const raw = els["feature-custom-input"]?.value || "";
  const candidates = parseFeatureList(raw);
  els["feature-custom-input"].value = "";
  if (!candidates.length) {
    return;
  }
  let changed = false;
  const nextCustomValues = state.featureCustomValues.slice();
  candidates.forEach((item) => {
    const presetValue = resolveFeaturePresetValue(item);
    if (presetValue) {
      const checkbox = getFeaturePresetCheckboxes().find((node) => node.value === presetValue);
      if (checkbox && !checkbox.checked) {
        checkbox.checked = true;
        changed = true;
      }
      return;
    }
    const exists = nextCustomValues.some((entry) => normalizeFeatureKey(entry) === normalizeFeatureKey(item));
    if (!exists) {
      nextCustomValues.push(item);
      changed = true;
    }
  });
  if (!changed) {
    updateFeatureSummaryUi();
    return;
  }
  state.featureCustomValues = dedupeFeatureList(nextCustomValues);
  updateFeatureSummaryUi();
  handleSettingsMutation();
}

function handleFeatureCustomInputKeydown(event) {
  if (event.key !== "Enter") {
    return;
  }
  event.preventDefault();
  addCustomFeatureFromInput();
}

function handleFeatureChipRemoval(event) {
  const button = event.target.closest("[data-feature-remove]");
  if (!button) {
    return;
  }
  const targetFeature = button.dataset.featureRemove || "";
  const nextCustomValues = state.featureCustomValues.filter((item) => normalizeFeatureKey(item) !== normalizeFeatureKey(targetFeature));
  if (nextCustomValues.length === state.featureCustomValues.length) {
    return;
  }
  state.featureCustomValues = nextCustomValues;
  updateFeatureSummaryUi();
  handleSettingsMutation();
}

// === Theme ===
function applyTheme(mode) {
  const nextMode = mode === "light" || mode === "dark" ? mode : "system";
  const resolvedTheme = nextMode === "system" ? getSystemThemeMode() : nextMode;
  state.themeMode = nextMode;
  document.documentElement.dataset.theme = resolvedTheme;
  document.documentElement.style.colorScheme = resolvedTheme;
  document.body.dataset.theme = resolvedTheme;
  updateThemeToggleUi(nextMode, resolvedTheme);
  renderResults();
  renderCharts();
}

function toggleTheme() {
  const nextTheme = state.themeMode === "system" ? "dark" : state.themeMode === "dark" ? "light" : "system";
  applyTheme(nextTheme);
  saveSettings();
}

function bindThemeMedia() {
  if (!window.matchMedia) {
    return;
  }
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const handleChange = () => {
    if (state.themeMode !== "system") {
      return;
    }
    applyTheme("system");
  };
  if (typeof media.addEventListener === "function") {
    media.addEventListener("change", handleChange);
  } else if (typeof media.addListener === "function") {
    media.addListener(handleChange);
  }
}

function getSystemThemeMode() {
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function updateThemeToggleUi(mode, resolvedTheme) {
  if (!els["theme-toggle"]) {
    return;
  }
  const modeLabel = mode === "system"
    ? t("themeSystem", { resolved: resolvedTheme === "light" ? t("themeLight") : t("themeDark") })
    : resolvedTheme === "light" ? t("themeLight") : t("themeDark");
  els["theme-toggle"].dataset.themeIcon = resolvedTheme;
  els["theme-toggle"].setAttribute("aria-label", t("themeToggleAria", { mode: modeLabel }));
  els["theme-toggle"].title = t("themeToggleTitle", { mode: modeLabel });
}

// === Hardware & Framework Detection ===
async function detectHardwareInfo(forceOverwrite) {
  if (forceOverwrite) {
    await refreshServerFrameworkHintForHardwareDetect();
  }
  const detected = getDetectedHardwareInfo();
  fillHardwareField("system-info", detected.systemInfo, forceOverwrite);
  fillHardwareField("cpu-info", detected.cpuInfo, forceOverwrite);
  applyDetectedMemoryInfo(detected.memoryInfo, forceOverwrite);
  fillHardwareField("gpu-info", detected.gpuInfo, forceOverwrite);

  if (forceOverwrite) {
    fillHardwareField("framework-info", detected.frameworkInfo || state.frameworkHint || "", true);
  } else {
    applyFrameworkHintIfEmpty();
  }

  els["hardware-detect-note"].textContent = detected.note;
  renderHardwareSummary();
  renderReasoningStatus();
  saveSettings();
}

async function refreshServerFrameworkHintForHardwareDetect() {
  if (state.isRunning || !els["base-url"]?.value.trim()) {
    return;
  }
  try {
    await detectServerCapabilities(true);
  } catch (error) {
    // Capability probing owns its UI error state.
  }
}

function fillHardwareField(id, value, forceOverwrite) {
  if (!els[id] || !value) {
    return;
  }
  if (!forceOverwrite && els[id].value.trim()) {
    return;
  }
  els[id].value = value;
}

function applyDetectedMemoryInfo(value, forceOverwrite) {
  const detectedValue = String(value || "").trim();
  if (!els["memory-info"] || !detectedValue) {
    return;
  }
  const hasMemoryPreset = Boolean(els["memory-preset"]?.value);
  const hasExistingMemory = Boolean(els["memory-info"].value.trim());
  const memorySource = String(els["memory-info"].dataset.source || "").trim();

  if (hasMemoryPreset) {
    return;
  }
  if (!forceOverwrite && hasExistingMemory && memorySource !== "detected") {
    return;
  }
  els["memory-info"].dataset.detectedValue = detectedValue;
  syncMemorySummary();
}

function getDetectedHardwareInfo() {
  const osName = detectOsName();
  const browserName = detectBrowserName();
  const cpuInfo = navigator.hardwareConcurrency ? `${navigator.hardwareConcurrency} logical cores` : "";
  const memoryInfo = navigator.deviceMemory
    ? pickText(`${navigator.deviceMemory} GB（浏览器识别总量）`, `${navigator.deviceMemory} GB (browser-visible total)`)
    : "";
  const gpuInfo = detectGpuRenderer();

  return {
    systemInfo: [osName, browserName].filter(Boolean).join(" / "),
    cpuInfo,
    memoryInfo,
    gpuInfo,
    frameworkInfo: state.frameworkHint || "",
    note: pickText(
      "已自动识别当前浏览器所在机器的可见信息。若实际测试目标是远端服务端，请手动覆盖为服务端的 CPU / Memory / GPU / 推理框架 / Feature。",
      "Visible hardware information has been auto-detected from the current browser host. If testing a remote server, replace these values with the server's hardware and framework."
    )
  };
}

function detectOsName() {
  const ua = navigator.userAgent || "";
  const platform = navigator.userAgentData?.platform || navigator.platform || "";
  if (/Windows/i.test(ua) || /Win/i.test(platform)) return "Windows";
  if (/Mac OS X|Macintosh/i.test(ua) || /Mac/i.test(platform)) return "macOS";
  if (/Android/i.test(ua)) return "Android";
  if (/iPhone|iPad|iPod/i.test(ua)) return "iOS";
  if (/Linux/i.test(ua) || /Linux/i.test(platform)) return "Linux";
  return platform || "Unknown OS";
}

function detectBrowserName() {
  const ua = navigator.userAgent || "";
  if (/Edg\//.test(ua)) return extractBrowserVersion("Edge", ua.match(/Edg\/([\d.]+)/)?.[1]);
  if (/Chrome\//.test(ua) && !/Edg\//.test(ua) && !/OPR\//.test(ua)) return extractBrowserVersion("Chrome", ua.match(/Chrome\/([\d.]+)/)?.[1]);
  if (/Firefox\//.test(ua)) return extractBrowserVersion("Firefox", ua.match(/Firefox\/([\d.]+)/)?.[1]);
  if (/Safari\//.test(ua) && /Version\//.test(ua) && !/Chrome\//.test(ua)) return extractBrowserVersion("Safari", ua.match(/Version\/([\d.]+)/)?.[1]);
  return "Browser";
}

function extractBrowserVersion(name, version) {
  return version ? `${name} ${version.split(".")[0]}` : name;
}

function detectGpuRenderer() {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
    if (!gl) return "";
    const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = debugInfo
      ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER);
    return renderer || "";
  } catch (error) {
    return "";
  }
}

function detectFrameworkFromResponse(response, payload) {
  const headerCandidates = [
    response.headers.get("server"),
    response.headers.get("x-powered-by"),
    response.headers.get("via"),
    response.headers.get("x-vllm-version"),
    response.headers.get("x-sglang-version"),
    response.headers.get("x-server-version"),
    response.headers.get("x-version")
  ].filter(Boolean);
  const payloadText = trimText(JSON.stringify(payload || {}), 600);
  return guessFrameworkFromText([...headerCandidates, payloadText].join(" "));
}

function guessFrameworkFromText(text) {
  const raw = String(text || "");
  const value = raw.toLowerCase();
  if (!value) return "";

  const detectors = [
    { label: "vLLM", matcher: /vllm(?:[^0-9]{0,12}|[\/\s:-]+v?)(\d+\.\d+(?:\.\d+)?(?:[-+._a-z0-9]*)?)/i },
    { label: "SGLang", matcher: /sglang(?:[^0-9]{0,12}|[\/\s:-]+v?)(\d+\.\d+(?:\.\d+)?(?:[-+._a-z0-9]*)?)/i },
    { label: "TGI", matcher: /(?:text-generation-inference|tgi)(?:[^0-9]{0,12}|[\/\s:-]+v?)(\d+\.\d+(?:\.\d+)?(?:[-+._a-z0-9]*)?)/i },
    { label: "LMDeploy", matcher: /lmdeploy(?:[^0-9]{0,12}|[\/\s:-]+v?)(\d+\.\d+(?:\.\d+)?(?:[-+._a-z0-9]*)?)/i },
    { label: "Ollama", matcher: /ollama(?:[^0-9]{0,12}|[\/\s:-]+v?)(\d+\.\d+(?:\.\d+)?(?:[-+._a-z0-9]*)?)/i },
    { label: "TensorRT-LLM", matcher: /tensorrt(?:-llm)?(?:[^0-9]{0,12}|[\/\s:-]+v?)(\d+\.\d+(?:\.\d+)?(?:[-+._a-z0-9]*)?)/i },
    { label: "llama.cpp", matcher: /llama\.cpp(?:[^0-9]{0,12}|[\/\s:-]+v?)(\d+\.\d+(?:\.\d+)?(?:[-+._a-z0-9]*)?)/i }
  ];

  for (const detector of detectors) {
    const match = raw.match(detector.matcher);
    if (match?.[1]) return `${detector.label} ${match[1]}`;
  }

  if (value.includes("vllm")) return "vLLM";
  if (value.includes("sglang")) return "SGLang";
  if (value.includes("text-generation-inference") || value.includes("tgi")) return "TGI";
  if (value.includes("lmdeploy")) return "LMDeploy";
  if (value.includes("ollama")) return "Ollama";
  if (value.includes("tensorrt")) return "TensorRT-LLM";
  if (value.includes("llama.cpp")) return "llama.cpp";
  return "";
}

function normalizeFrameworkName(value) {
  const source = String(value || "").trim().toLowerCase();
  if (!source) return "";
  if (source.includes("vllm")) return "vLLM";
  if (source.includes("sglang")) return "SGLang";
  if (source.includes("ollama")) return "Ollama";
  if (source.includes("text-generation-inference") || source.includes("tgi")) return "TGI";
  if (source.includes("lmdeploy")) return "LMDeploy";
  if (source.includes("tensorrt")) return "TensorRT-LLM";
  if (source.includes("llama.cpp")) return "llama.cpp";
  return "";
}

function applyFrameworkHintIfEmpty() {
  if (!state.frameworkHint || !els["framework-info"]) return;
  const current = els["framework-info"].value.trim();
  const hint = state.frameworkHint.trim();
  const shouldFill = !current || (hint.toLowerCase().startsWith(current.toLowerCase()) && hint.length > current.length);
  if (shouldFill) {
    els["framework-info"].value = state.frameworkHint;
    renderHardwareSummary();
    renderReasoningStatus();
    saveSettings();
  }
}

function getFrameworkHintName() {
  return (els["framework-info"]?.value || state.frameworkHint || "").trim();
}

function isDetectedFramework(name) {
  const expected = String(name || "").toLowerCase();
  const detected = [state.capabilityProbe?.framework, getFrameworkHintName()].join(" ").toLowerCase();
  return Boolean(expected && detected.includes(expected));
}

function updateFrameworkHint(nextHint) {
  const candidate = String(nextHint || "").trim();
  if (!candidate) return;
  const previous = String(state.frameworkHint || "").trim();
  const previousFramework = normalizeFrameworkName(previous);
  const candidateFramework = normalizeFrameworkName(candidate);
  const currentFieldValue = String(els["framework-info"]?.value || "").trim();
  const currentFieldFramework = normalizeFrameworkName(currentFieldValue);
  let finalHint = previous;

  if (!previous) {
    finalHint = candidate;
  } else if (previousFramework && candidateFramework && previousFramework !== candidateFramework) {
    finalHint = candidate;
  } else if (candidate.toLowerCase().startsWith(previous.toLowerCase()) && candidate.length > previous.length) {
    finalHint = candidate;
  } else if (previous.toLowerCase().startsWith(candidate.toLowerCase()) && previous.length >= candidate.length) {
    finalHint = previous;
  }

  if (finalHint === previous) return;
  const shouldUpdateField = !currentFieldValue
    || currentFieldValue === previous
    || (previousFramework && candidateFramework && previousFramework !== candidateFramework && currentFieldFramework === previousFramework);

  state.frameworkHint = finalHint;
  if (shouldUpdateField && els["framework-info"]) {
    els["framework-info"].value = finalHint;
  } else {
    applyFrameworkHintIfEmpty();
  }
  renderHardwareSummary();
  renderReasoningStatus();
  saveSettings();
}

// === Capability Probing (with AbortController + Seq Guard) ===
function getCapabilityProbeSignature() {
  return [
    normalizeBaseUrl(els["base-url"]?.value.trim() || ""),
    normalizeEndpoint(els["completion-endpoint"]?.value.trim() || "", DEFAULT_COMPLETION_ENDPOINT),
    normalizeEndpoint(els["models-endpoint"]?.value.trim() || "", DEFAULT_MODELS_ENDPOINT),
    getEffectiveModelName(),
    els["api-key"]?.value ? "auth" : "no-auth",
    els["extra-headers"]?.value.trim() || ""
  ].join("|");
}

function maybeResetCapabilitiesForConnectionChange() {
  const previousSignature = state.capabilityProbe?.signature || "";
  if (!previousSignature) return;
  const nextSignature = getCapabilityProbeSignature();
  if (nextSignature === previousSignature) return;
  if (state.capabilityAbortController) {
    state.capabilityAbortController.abort();
    state.capabilityAbortController = null;
  }
  state.capabilityProbeSeq += 1;
  state.capabilityProbe = {
    ...createEmptyCapabilityProbe(),
    status: "idle",
    notes: [pickText("连接或模型配置已变化，请重新探测服务端能力。", "Connection or model settings changed; probe server capabilities again.")]
  };
  renderCapabilityPanel();
  renderHardwareSummary();
}

function readCapabilitySettings() {
  const connection = readConnectionSettings();
  return {
    ...connection,
    completionEndpoint: normalizeEndpoint(els["completion-endpoint"].value.trim(), DEFAULT_COMPLETION_ENDPOINT),
    model: getEffectiveModelName()
  };
}

async function runCapabilityProbeTasks(tasks) {
  const entries = await Promise.all(
    Object.entries(tasks || {}).map(async ([name, promise]) => [name, await promise])
  );
  return Object.fromEntries(entries);
}

function inferFrameworkFromCapabilityProbes(probes, settings) {
  if (isOllamaNativeChatEndpoint(settings) || normalizeEndpoint(settings?.modelsEndpoint || "", DEFAULT_MODELS_ENDPOINT) === "/api/tags") {
    return "Ollama";
  }
  const metricsInfo = probes?.metrics?.ok ? parseMetricsCapabilities(probes.metrics.text, settings.model) : null;
  if (metricsInfo?.framework) {
    return normalizeFrameworkName(metricsInfo.framework);
  }
  const responseHints = Object.values(probes || {})
    .filter((item) => item?.ok)
    .map((item) => `${JSON.stringify(item.payload || {})} ${item.text || ""} ${JSON.stringify(item.headers || {})}`)
    .join(" ");
  return normalizeFrameworkName(guessFrameworkFromText(responseHints)) || normalizeFrameworkName(getFrameworkHintName());
}

function openApiRouteSet(openapiProbe) {
  if (!openapiProbe?.ok || !openapiProbe.payload?.paths || typeof openapiProbe.payload.paths !== "object") {
    return null;
  }
  return new Set(Object.keys(openapiProbe.payload.paths));
}

function shouldProbeRoute(routes, route) {
  return !routes || routes.has(route);
}

async function detectServerCapabilities(isSilent) {
  if (state.isRunning) {
    return;
  }
  if (state.capabilityAbortController) {
    state.capabilityAbortController.abort();
  }
  const probeController = new AbortController();
  state.capabilityAbortController = probeController;
  const seq = ++state.capabilityProbeSeq;

  const probe = createEmptyCapabilityProbe();
  probe.status = "probing";
  probe.signature = getCapabilityProbeSignature();
  state.capabilityProbe = probe;
  renderCapabilityPanel();

  try {
    const settings = readCapabilitySettings();
    const model = settings.model;
    const isOllamaProfile = isOllamaNativeChatEndpoint(settings) || normalizeEndpoint(settings.modelsEndpoint || "", DEFAULT_MODELS_ENDPOINT) === "/api/tags";
    const opts = { parentSignal: probeController.signal };

    const initialTasks = {
      metrics: probeTextEndpoint(settings, "/metrics", opts)
    };
    if (isOllamaProfile) {
      initialTasks.ollamaVersion = probeJsonEndpoint(settings, "/api/version", opts);
    } else {
      initialTasks.version = probeJsonEndpoint(settings, "/version", opts);
      initialTasks.openapi = probeJsonEndpoint(settings, "/openapi.json", opts);
    }

    const probeMap = await runCapabilityProbeTasks(initialTasks);
    if (seq !== state.capabilityProbeSeq || probeController.signal.aborted) {
      return;
    }

    const framework = inferFrameworkFromCapabilityProbes(probeMap, settings);
    const routes = openApiRouteSet(probeMap.openapi);
    const followupTasks = {};

    if (framework === "SGLang" || !framework) {
      followupTasks.sglangServerInfo = probeJsonEndpoint(settings, "/get_server_info", opts);
      followupTasks.sglangModelInfo = probeJsonEndpoint(settings, "/get_model_info", opts);
      if (shouldProbeRoute(routes, "/v1/loads")) {
        followupTasks.sglangLoadsMetrics = probeTextEndpoint(settings, "/v1/loads?format=prometheus", opts);
      }
    }
    if (framework === "Ollama" || (!framework && isOllamaProfile)) {
      if (!probeMap.ollamaVersion) {
        followupTasks.ollamaVersion = probeJsonEndpoint(settings, "/api/version", opts);
      }
    }
    if (model) {
      if (framework !== "Ollama") {
        if (shouldProbeRoute(routes, "/tokenize")) {
          followupTasks.tokenize = probeJsonEndpoint(settings, "/tokenize", {
            ...opts,
            method: "POST",
            body: { model, prompt: "benchmark capability probe" }
          });
        }
        if (shouldProbeRoute(routes, "/v1/chat/completions/render")) {
          followupTasks.render = probeJsonEndpoint(settings, "/v1/chat/completions/render", {
            ...opts,
            method: "POST",
            body: {
              model,
              messages: [{ role: "user", content: "benchmark capability probe" }],
              stream: false,
              max_tokens: 1
            }
          });
        }
        if (shouldProbeRoute(routes, "/v1/messages/count_tokens")) {
          followupTasks.messagesCountTokens = probeJsonEndpoint(settings, "/v1/messages/count_tokens", {
            ...opts,
            method: "POST",
            body: {
              model,
              messages: [{ role: "user", content: "benchmark capability probe" }]
            }
          });
        }
        if (routes && routes.has("/v1/responses/input_tokens")) {
          followupTasks.responsesInputTokens = probeJsonEndpoint(settings, "/v1/responses/input_tokens", {
            ...opts,
            method: "POST",
            body: {
              model,
              input: "benchmark capability probe"
            }
          });
        }
      }
      if (framework === "Ollama" || (!framework && isOllamaProfile)) {
        followupTasks.ollamaShow = probeJsonEndpoint(settings, "/api/show", {
          ...opts,
          method: "POST",
          body: { model }
        });
      }
    }

    Object.assign(probeMap, await runCapabilityProbeTasks(followupTasks));
    if (seq !== state.capabilityProbeSeq || probeController.signal.aborted) {
      return;
    }

    const result = buildCapabilityProbeResult(settings, probeMap);
    state.capabilityProbe = result;
    updateFrameworkHint(buildCapabilityFrameworkHint(result));
    applyFrameworkHintIfEmpty();
    renderCapabilityPanel();
    renderHardwareSummary();
    renderReasoningStatus();
    renderCasePreview();
    refreshStartButtonState();
  } catch (error) {
    if (seq !== state.capabilityProbeSeq || probeController.signal.aborted) {
      return;
    }
    state.capabilityProbe = {
      ...createEmptyCapabilityProbe(),
      status: isSilent ? "warning" : "error",
      signature: getCapabilityProbeSignature(),
      errors: [localizeKnownErrorText(formatError(error))],
      notes: [pickText("服务端能力探测失败，测试仍会按 OpenAI 兼容基础路径继续。", "Capability probing failed; benchmarking can still continue through the basic OpenAI-compatible path.")]
    };
    renderCapabilityPanel();
    renderHardwareSummary();
  }
}

async function probeJsonEndpoint(settings, endpoint, options) {
  const response = await probeEndpoint(settings, endpoint, options);
  if (!response.ok) return response;
  try {
    return { ...response, payload: response.text ? JSON.parse(response.text) : {} };
  } catch (error) {
    return {
      ok: false,
      status: response.status,
      error: pickText(`JSON 解析失败：${formatError(error)}`, `JSON parse failed: ${formatError(error)}`),
      text: response.text,
      headers: response.headers
    };
  }
}

async function probeTextEndpoint(settings, endpoint, options) {
  return probeEndpoint(settings, endpoint, options);
}

async function probeEndpoint(settings, endpoint, options) {
  const config = options || {};
  const method = config.method || "GET";
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), CAPABILITY_PROBE_TIMEOUT_MS);
  const parentSignal = config.parentSignal;
  const onParentAbort = () => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort();
    } else {
      parentSignal.addEventListener("abort", onParentAbort, { once: true });
    }
  }
  const url = joinUrl(settings.baseUrl, endpoint);
  const headers = buildHeaders(settings, method === "GET");
  let body;
  if (method !== "GET") {
    headers["Content-Type"] = headers["Content-Type"] || "application/json";
    body = JSON.stringify(config.body || {});
  }

  try {
    const response = await fetch(url, {
      method,
      headers,
      ...(body ? { body } : {}),
      signal: controller.signal
    });
    const text = await response.text();
    const headerSnapshot = {};
    response.headers.forEach((value, key) => {
      headerSnapshot[key] = value;
    });
    if (!response.ok) {
      return { ok: false, status: response.status, error: `HTTP ${response.status}: ${trimText(text, 180)}`, text, headers: headerSnapshot };
    }
    return { ok: true, status: response.status, text, headers: headerSnapshot };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: controller.signal.aborted
        ? pickText(`探测超时（>${formatDurationSeconds(CAPABILITY_PROBE_TIMEOUT_MS)}）`, `Probe timeout (>${formatDurationSeconds(CAPABILITY_PROBE_TIMEOUT_MS)}).`)
        : formatError(error),
      text: "",
      headers: {}
    };
  } finally {
    window.clearTimeout(timeoutId);
    if (parentSignal) {
      parentSignal.removeEventListener("abort", onParentAbort);
    }
  }
}

function buildCapabilityProbeResult(settings, probes) {
  const result = {
    ...createEmptyCapabilityProbe(),
    status: "ok",
    signature: getCapabilityProbeSignature(),
    raw: probes
  };
  const capabilities = result.capabilities;
  const features = [];
  const notes = [];
  const warnings = [];
  const errors = [];

  const mark = (key, value) => { capabilities[key] = value; };
  const addFeature = (value) => { if (value) features.push(value); };
  const addProbeError = (label, probe, options) => {
    if (probe && !probe.ok) {
      const ignoredStatuses = new Set([404, 405, ...((options && options.ignoreStatuses) || [])]);
      if (ignoredStatuses.has(probe.status)) return;
      errors.push(`${label}: ${localizeKnownErrorText(probe.error || t("unknownError"))}`);
    }
  };

  const { version: versionProbe, openapi, sglangServerInfo: sglangInfo, sglangModelInfo, ollamaVersion, metrics, sglangLoadsMetrics, tokenize, render, messagesCountTokens, responsesInputTokens, ollamaShow } = probes;

  if (versionProbe?.ok) {
    mark("versionEndpoint", true);
    if (versionProbe.payload?.version) result.frameworkVersion = String(versionProbe.payload.version);
    const hint = guessFrameworkFromText(JSON.stringify(versionProbe.payload || {}));
    if (hint) result.framework = hint.replace(/\s+\d.*$/, "");
  } else {
    addProbeError("/version", versionProbe);
  }

  if (openapi?.ok && openapi.payload?.paths && typeof openapi.payload.paths === "object") {
    mark("openapi", true);
    addFeature("openapi routes");
    result.routes = Object.keys(openapi.payload.paths).sort();
    if (result.routes.includes("/tokenize")) mark("tokenizeRoute", true);
    if (result.routes.includes("/v1/chat/completions/render")) mark("chatRenderRoute", true);
    if (result.routes.includes("/v1/messages/count_tokens")) mark("messagesCountTokensRoute", true);
    if (result.routes.includes("/v1/responses")) {
      mark("responsesApi", true);
      addFeature("responses api");
    }
  } else {
    addProbeError("/openapi.json", openapi);
  }

  if (sglangInfo?.ok || sglangModelInfo?.ok) {
    result.framework = "SGLang";
    mark("sglangNativeApi", true);
    addFeature("SGLang native API");
    const version = sglangInfo?.payload?.version || sglangInfo?.payload?.sglang_version || "";
    if (version) result.frameworkVersion = String(version);
  } else {
    addProbeError("/get_server_info", sglangInfo, { ignoreStatuses: [400, 422] });
    addProbeError("/get_model_info", sglangModelInfo, { ignoreStatuses: [400, 422] });
  }

  if (ollamaVersion?.ok) {
    result.framework = "Ollama";
    mark("ollamaNativeApi", true);
    addFeature("Ollama native API");
    if (ollamaVersion.payload?.version) result.frameworkVersion = String(ollamaVersion.payload.version);
  } else {
    addProbeError("/api/version", ollamaVersion, { ignoreStatuses: [400, 422] });
  }

  if (metrics?.ok) {
    mark("metrics", true);
    mark("prometheusMetrics", true);
    addFeature("metrics");
    const metricsInfo = parseMetricsCapabilities(metrics.text, settings.model);
    Object.assign(capabilities, metricsInfo.capabilities);
    result.metricsSnapshot = metricsInfo.snapshot || {};
    metricsInfo.features.forEach(addFeature);
    metricsInfo.notes.forEach((item) => notes.push(item));
    if (metricsInfo.framework) result.framework = metricsInfo.framework;
  } else {
    addProbeError("/metrics", metrics, { ignoreStatuses: sglangLoadsMetrics?.ok ? [404] : [] });
  }

  if (sglangLoadsMetrics?.ok) {
    mark("metrics", true);
    mark("sglangLoadsMetrics", true);
    addFeature("SGLang load metrics");
    const metricsInfo = parseMetricsCapabilities(sglangLoadsMetrics.text, settings.model);
    Object.assign(capabilities, metricsInfo.capabilities);
    result.metricsSnapshot = { ...(result.metricsSnapshot || {}), ...(metricsInfo.snapshot || {}) };
    metricsInfo.features.forEach(addFeature);
    metricsInfo.notes.forEach((item) => notes.push(item));
    if (metricsInfo.framework) result.framework = metricsInfo.framework;
  } else {
    addProbeError("/v1/loads", sglangLoadsMetrics, { ignoreStatuses: [404, 405] });
  }

  if (tokenize?.ok && extractTokenCountFromPayload(tokenize.payload) != null) {
    mark("tokenize", true);
    addFeature("tokenize");
  } else if (tokenize) {
    addProbeError("/tokenize", tokenize, { ignoreStatuses: [400, 422] });
  }

  const renderTokenIds = render?.payload?.token_ids || render?.payload?.prompt_token_ids || render?.payload?.input_ids;
  if (render?.ok && Array.isArray(renderTokenIds)) {
    mark("chatRender", true);
    mark("chatRenderTokenIds", true);
    result.tokenCountMode = "render";
    addFeature("chat render token_ids");
    if (render.payload?.sampling_params && typeof render.payload.sampling_params === "object") {
      mark("samplingParamsEcho", true);
      result.rawSamplingParams = render.payload.sampling_params;
    }
  } else if (render) {
    addProbeError("/v1/chat/completions/render", render, { ignoreStatuses: [400, 422] });
  }

  if (messagesCountTokens?.ok && extractTokenCountFromPayload(messagesCountTokens.payload) != null) {
    mark("messagesCountTokens", true);
    addFeature("messages count_tokens");
    if (result.tokenCountMode !== "render") {
      result.tokenCountMode = "messages_count";
    }
  } else if (messagesCountTokens) {
    addProbeError("/v1/messages/count_tokens", messagesCountTokens, { ignoreStatuses: [400, 422] });
  }

  if (responsesInputTokens?.ok && extractTokenCountFromPayload(responsesInputTokens.payload) != null) {
    mark("responsesInputTokens", true);
    addFeature("responses input_tokens");
    if (isOpenAiResponsesEndpoint(settings) || result.tokenCountMode === "heuristic") {
      result.tokenCountMode = "responses_input_tokens";
    }
  } else if (responsesInputTokens) {
    addProbeError("/v1/responses/input_tokens", responsesInputTokens, { ignoreStatuses: [400, 422] });
  }

  if (result.tokenCountMode === "heuristic" && capabilities.tokenize) {
    result.tokenCountMode = "tokenize";
  }

  if (ollamaShow?.ok) {
    mark("ollamaShow", true);
    addFeature("ollama show");
    if (/context|num_ctx|parameter_size|quantization/i.test(JSON.stringify(ollamaShow.payload || {}))) {
      notes.push(pickText("Ollama /api/show 可用于补充模型参数配置。", "Ollama /api/show can enrich model parameter settings."));
    }
  } else if (ollamaShow) {
    addProbeError("/api/show", ollamaShow, { ignoreStatuses: [400, 422] });
  }

  const probedContext = [
    extractModelContextSize(sglangModelInfo?.payload),
    extractModelContextSize(ollamaShow?.payload),
    normalizeTokenCount(result.metricsSnapshot?.maxModelLen)
  ].find((value) => Number.isFinite(value));
  if (settings.model && probedContext) {
    mergeModelCatalogEntry(settings.model, { maxModelLen: probedContext, metadataSource: "capability-probe" });
    mark("modelContext", probedContext);
  }
  if (getEffectiveModelMaxLength()) {
    mark("modelContext", getEffectiveModelMaxLength());
  }
  if (settings.model) {
    notes.push(pickText(`当前模型：${settings.model}`, `Current model: ${settings.model}`));
  }

  if (result.framework === "Unknown") {
    const responseHints = Object.values(probes)
      .filter((item) => item?.ok)
      .map((item) => `${JSON.stringify(item.payload || {})} ${item.text || ""} ${JSON.stringify(item.headers || {})}`)
      .join(" ");
    const guessed = guessFrameworkFromText(responseHints);
    if (guessed) {
      result.framework = guessed.replace(/\s+\d.*$/, "");
      const version = guessed.match(/(\d+\.\d+(?:\.\d+)?(?:[-+._a-z0-9]*)?)/i)?.[1];
      if (version && !result.frameworkVersion) result.frameworkVersion = version;
    }
  }

  if (result.tokenCountMode === "heuristic") {
    warnings.push(pickText("未探测到可用的精确 token API，将回退到启发式估算并用 usage 校准。", "No exact token API was detected; falling back to heuristic estimates and usage calibration."));
  } else if (result.tokenCountMode === "messages_count") {
    notes.push(pickText("已探测到 messages count_tokens，将在计时前使用服务端计数校准输入长度。", "Messages count_tokens detected; prompt sizing will calibrate via server counts before timing."));
  } else if (result.tokenCountMode === "tokenize") {
    warnings.push(pickText("已探测到 tokenize API；将在计时前校准输入长度（chat 模板后可能有轻微偏差）。", "Tokenize API detected; prompt sizing will calibrate before timing."));
  } else if (result.tokenCountMode === "responses_input_tokens") {
    notes.push(pickText("已探测到 /v1/responses/input_tokens，将在计时前精准校准 Responses API 输入长度。", "/v1/responses/input_tokens detected; prompt sizing will calibrate exact Responses input tokens before timing."));
  } else if (result.tokenCountMode === "render") {
    notes.push(pickText("已探测到 chat render token_ids，将在计时前精准校准模板后输入长度。", "Chat render token_ids detected; prompt sizing will calibrate exact templated token counts before timing."));
  }

  result.detectedFeatures = dedupeFeatureList(features);
  result.notes = dedupeFeatureList(notes);
  result.warnings = dedupeFeatureList(warnings);
  result.errors = dedupeFeatureList(errors).slice(0, 6);
  if (!Object.values(capabilities).some(Boolean)) {
    result.status = "warning";
    result.notes.push(pickText("没有确认到增强能力，测试将使用基础 OpenAI 兼容路径。", "No enhanced capabilities confirmed; benchmarking uses the basic OpenAI-compatible path."));
  } else if (result.errors.length) {
    result.status = "partial";
  }

  return result;
}

function buildCapabilityFrameworkHint(probe) {
  const framework = probe?.framework && probe.framework !== "Unknown" ? probe.framework : "";
  if (!framework) return "";
  return probe.frameworkVersion ? `${framework} ${probe.frameworkVersion}` : framework;
}

function renderCapabilityPanel() {
  if (!els["capability-status"]) return;
  const probe = state.capabilityProbe || createEmptyCapabilityProbe();
  let statusText = {
    idle: pickText("等待探测", "Waiting for probe"),
    probing: pickText("正在探测服务端能力...", "Probing server capabilities..."),
    ok: pickText("已完成能力探测", "Capability probe complete"),
    partial: pickText("部分能力已确认", "Some capabilities confirmed"),
    warning: pickText("未确认增强能力", "No enhanced capabilities confirmed"),
    error: pickText("能力探测失败", "Capability probe failed")
  }[probe.status] || pickText("等待探测", "Waiting for probe");

  const runKind = state.statusState?.kind || "ready";
  if (["ok", "partial", "warning"].includes(probe.status)) {
    if (runKind === "completed") statusText = pickText("测试完成，显示本次区间服务端指标", "Run complete; showing run-scoped server metrics");
    else if (runKind === "stopped") statusText = pickText("测试已停止，显示最近服务端指标", "Run stopped; showing latest server metrics");
    else if (runKind === "failed") statusText = pickText("测试失败，显示最近服务端指标", "Run failed; showing latest server metrics");
    else if (runKind === "stopping") statusText = pickText("正在停止，保留最近服务端指标", "Stopping; keeping latest server metrics");
    else if (runKind === "preparing") statusText = pickText("准备执行，等待首个服务端指标样本", "Preparing; waiting for first server-metrics sample");
    else if (state.isRunning || runKind === "runningCase") statusText = pickText("运行中，服务端指标定时采样（本次区间）", "Running; periodic run-scoped server metrics");
  }

  els["capability-status"].textContent = statusText;

  const tags = [];
  getAutoFeatureDisplayValues().forEach((item) => tags.push({ label: item, tone: "ok" }));
  getSelectedFeatureDisplayValues().forEach((item) => tags.push({ label: item, tone: "manual" }));
  if (!tags.length) {
    tags.push({ label: pickText("暂无自动能力标签", "No automatic capability tags yet"), tone: "warning" });
  }
  els["capability-tags"].innerHTML = tags.map((item) => `
    <span class="capability-chip ${item.tone}">${escapeHtml(item.tone === "manual" ? pickText("手动", "manual") : pickText("自动", "auto"))} · ${escapeHtml(item.label)}</span>
  `).join("");

  if (els["capability-details"]) {
    const details = buildCapabilityDetailItems(probe);
    els["capability-details"].innerHTML = details.map((item) => {
      const titleAttr = item.title ? ` title="${escapeHtml(item.title)}"` : "";
      return `
        <div class="capability-detail"${titleAttr}>
          <small>${escapeHtml(item.label)}</small>
          <strong>${escapeHtml(item.value)}</strong>
        </div>
      `;
    }).join("");
  }

  const notes = [...(probe.notes || []), ...(probe.warnings || []), ...(probe.errors || [])].filter(Boolean);
  els["capability-notes"].textContent = notes.length
    ? notes.join(" ")
    : t("capDefaultNotes");
}

function buildCapabilityDetailItems(probe) {
  const snapshot = probe?.metricsSnapshot || {};
  const capabilities = probe?.capabilities || {};
  const scopeSuffix = (scope) => (scope === "run" ? pickText(" (本次)", " (run)") : scope === "cumulative" ? pickText(" (累计)", " (all-time)") : "");
  return [
    {
      label: pickText("Token 计数", "Token Count"),
      value: formatTokenCountModeLabel(probe?.tokenCountMode)
    },
    {
      label: pickText("运行 / 排队", "Running / Waiting"),
      value: snapshot.runningRequests == null && snapshot.waitingRequests == null
        ? "-"
        : `${formatInteger(snapshot.runningRequests || 0)} / ${formatInteger(snapshot.waitingRequests || 0)}`
    },
    {
      label: pickText("KV 使用", "KV Usage"),
      value: snapshot.kvCacheUsage == null ? "-" : formatMetricPercent(snapshot.kvCacheUsage, snapshot.kvCacheUsageIsRatio !== false)
    },
    {
      label: pickText("Prefix 命中", "Prefix Hit") + (
        snapshot.prefixCacheHitRate == null ? "" : scopeSuffix(snapshot.prefixCacheHitRateScope)
      ),
      value: snapshot.prefixCacheHitRate == null
        ? (capabilities.prefixCacheEnabled === false ? pickText("未开启", "Disabled") : "-")
        : formatMetricPercent(snapshot.prefixCacheHitRate, true),
      title: snapshot.prefixCacheHitRate == null && capabilities.prefixCacheEnabled === false
        ? pickText("服务端 enable_prefix_caching=False", "Server reports enable_prefix_caching=False")
        : snapshot.prefixCacheHitRate == null && capabilities.prefixCacheEnabled === true
          ? pickText("服务端已开启 prefix caching，暂无查询", "Server prefix caching is enabled; no queries recorded yet")
          : ""
    },
    {
      label: "Prompt tok/s",
      value: snapshot.promptTokenRate == null ? "-" : formatNumber(snapshot.promptTokenRate, 1)
    },
    {
      label: "Gen tok/s",
      value: snapshot.generationTokenRate == null ? "-" : formatNumber(snapshot.generationTokenRate, 1)
    },
    {
      label: "Server TTFT P95" + scopeSuffix(snapshot.serverTtftScope),
      value: renderDurationOrDash(snapshot.serverTtftP95Ms)
    },
    {
      label: pickText("Spec 接收率", "Spec Acceptance") + scopeSuffix(snapshot.specAcceptanceScope),
      value: snapshot.specAcceptanceRate == null
        ? (capabilities.specDecodeMetrics ? pickText("已检测", "Detected") : "-")
        : formatMetricPercent(snapshot.specAcceptanceRate, true)
    }
  ];
}

function formatTokenCountModeLabel(mode) {
  switch (mode) {
    case "responses_input_tokens": return "responses count";
    case "render": return "chat render";
    case "messages_count": return "messages count";
    case "tokenize": return "tokenize";
    case "heuristic":
    default: return pickText("启发式", "heuristic");
  }
}

function pushCompatibilityWarning(message) {
  if (!message) return;
  state.compatibilityWarnings = dedupeFeatureList([...(state.compatibilityWarnings || []), message]).slice(-8);
  if (state.capabilityProbe) {
    state.capabilityProbe.warnings = dedupeFeatureList([...(state.capabilityProbe.warnings || []), message]).slice(-8);
    renderCapabilityPanel();
  }
  renderSummary();
}

// === Models & Context Budget ===
function getEffectiveModelName() {
  return els["manual-model"].value.trim() || els["selected-model"].value || "";
}

function getEffectiveModelMaxLength() {
  const modelName = getEffectiveModelName();
  if (!modelName) return null;
  const candidate = state.modelCatalogById?.[modelName]?.maxModelLen;
  if (Number.isFinite(candidate) && candidate > 0) return candidate;
  const probedContext = state.capabilityProbe?.capabilities?.modelContext;
  return Number.isFinite(probedContext) && probedContext > 0 ? probedContext : null;
}

function setModelStatusState(kind, meta) {
  state.modelStatusState = { kind, ...(meta || {}) };
  if (!Object.keys(state.modelCatalogById || {}).length) {
    populateModelSelect([]);
  }
  renderModelStatus();
}

function renderModelStatus() {
  if (!els["model-status"]) return;
  const status = state.modelStatusState || { kind: "waiting" };
  let message = "";
  let isWarning = false;
  switch (status.kind) {
    case "needServer": message = t("modelStatusNeedServer"); isWarning = true; break;
    case "loading": message = t("modelStatusLoading"); break;
    case "empty": message = t("modelStatusEmpty"); isWarning = true; break;
    case "loaded": message = t("modelStatusLoaded", { count: status.count || 0 }); break;
    case "unavailable": message = t("modelStatusUnavailable"); isWarning = true; break;
    case "error": message = pickText("模型加载失败：", "Model loading failed: ") + localizeKnownErrorText(status.detail || t("unknownError")); isWarning = true; break;
    case "waiting":
    default: message = t("modelStatusWaiting"); break;
  }
  els["model-status"].textContent = message;
  els["model-status"].style.color = isWarning ? "#ffcc9e" : "";
  renderModelContextSize();
  refreshStartButtonState();
}

function rerenderModelSelectOptions() {
  populateModelSelect(Object.keys(state.modelCatalogById || {}));
}

function maybeAutoLoadModels(isInitial) {
  if (els["auto-load-models"].value !== "true") return;
  const baseUrl = els["base-url"].value.trim();
  if (!baseUrl) {
    setModelStatusState("waiting");
    return;
  }
  window.clearTimeout(state.autoLoadTimer);
  state.autoLoadTimer = window.setTimeout(() => {
    loadModels(isInitial);
  }, isInitial ? 80 : 650);
}

async function loadModels(isSilent) {
  if (state.modelsAbortController) {
    state.modelsAbortController.abort();
  }
  const controller = new AbortController();
  state.modelsAbortController = controller;
  const seq = ++state.modelsRequestSeq;

  try {
    const rawBaseUrl = normalizeBaseUrl(els["base-url"].value.trim());
    if (!rawBaseUrl) {
      setModelStatusState("needServer");
      return;
    }
    const settings = readConnectionSettings();
    setModelStatusState("loading");
    const headers = buildHeaders(settings, true);
    const modelsUrl = buildModelsUrl(settings);
    const response = await fetch(modelsUrl, { method: "GET", headers, signal: controller.signal });
    if (seq !== state.modelsRequestSeq) return;

    if (!response.ok) {
      const bodyText = await response.text();
      throw new Error(`HTTP ${response.status}: ${trimText(bodyText, 180)}`);
    }

    const payload = await response.json();
    if (seq !== state.modelsRequestSeq) return;

    updateFrameworkHint(detectFrameworkFromResponse(response, payload));
    if (settings.modelsEndpoint === "/api/tags") {
      updateFrameworkHint("Ollama");
    }
    const catalog = extractModelCatalog(payload);
    state.modelCatalogById = Object.fromEntries(catalog.map((item) => [item.id, item]));
    const models = catalog.map((item) => item.id);
    populateModelSelect(models);
    applyFrameworkHintIfEmpty();
    renderReasoningStatus();
    renderCasePreview();
    if (!models.length) {
      setModelStatusState("empty");
      return;
    }
    setModelStatusState("loaded", { count: models.length });
    if (els["auto-load-models"].value === "true") {
      detectServerCapabilities(true);
    }
  } catch (error) {
    if (seq !== state.modelsRequestSeq || controller.signal.aborted) {
      return;
    }
    state.modelCatalogById = {};
    populateModelSelect([]);
    renderCasePreview();
    setModelStatusState(isSilent ? "unavailable" : "error", isSilent ? {} : { detail: formatError(error) });
  }
}

function populateModelSelect(models) {
  const previous = els["selected-model"].value || els["selected-model"].dataset.savedValue || "";
  els["selected-model"].innerHTML = "";
  if (!models.length) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = ["waiting", "needServer", "loading"].includes(state.modelStatusState?.kind)
      ? t("modelOptionLoadFirst")
      : t("modelOptionEmpty");
    els["selected-model"].appendChild(option);
    renderModelContextSize();
    refreshStartButtonState();
    return;
  }

  const defaultOption = document.createElement("option");
  defaultOption.value = "";
  defaultOption.textContent = t("modelOptionSelect");
  els["selected-model"].appendChild(defaultOption);

  models.forEach((modelId) => {
    const option = document.createElement("option");
    option.value = modelId;
    option.textContent = modelId;
    els["selected-model"].appendChild(option);
  });

  if (models.includes(previous)) {
    els["selected-model"].value = previous;
  } else if (!els["manual-model"].value.trim()) {
    els["selected-model"].value = models[0];
  }
  saveSettings();
  renderModelContextSize();
  refreshStartButtonState();
}

function extractModelCatalog(payload) {
  let models = [];
  if (Array.isArray(payload?.data)) models = payload.data;
  else if (Array.isArray(payload?.models)) models = payload.models;
  else if (Array.isArray(payload)) models = payload;

  const catalog = models
    .map((item) => {
      if (typeof item === "string") return { id: item, maxModelLen: null };
      const id = item?.id || item?.name || item?.model || "";
      if (!id) return null;
      return { id, maxModelLen: extractModelContextSize(item) };
    })
    .filter(Boolean)
    .sort((left, right) => left.id.localeCompare(right.id));

  const deduped = [];
  const seen = new Set();
  catalog.forEach((item) => {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      deduped.push(item);
    }
  });
  return deduped;
}

function mergeModelCatalogEntry(modelId, patch) {
  const id = String(modelId || "").trim();
  if (!id) return;
  const previous = state.modelCatalogById?.[id] || { id, maxModelLen: null };
  state.modelCatalogById = {
    ...(state.modelCatalogById || {}),
    [id]: { ...previous, ...patch, id, maxModelLen: patch?.maxModelLen || previous.maxModelLen || null }
  };
}

function extractModelContextSize(item) {
  if (!item || typeof item !== "object") return null;
  const candidatePaths = [
    ["max_model_len"], ["maxModelLen"], ["context_length"], ["contextLength"],
    ["context_window"], ["contextWindow"], ["max_context_length"], ["maxContextLength"],
    ["max_sequence_length"], ["maxSequenceLength"], ["max_seq_len"], ["maxSeqLen"],
    ["max_position_embeddings"], ["maxPositionEmbeddings"], ["input_token_limit"], ["inputTokenLimit"],
    ["model_info", "max_model_len"], ["model_info", "context_length"], ["model_info", "context_window"],
    ["metadata", "max_model_len"], ["metadata", "context_length"], ["limits", "max_model_len"],
    ["limits", "context_length"], ["capabilities", "max_model_len"], ["architecture", "max_position_embeddings"]
  ];
  for (const path of candidatePaths) {
    const candidate = normalizeTokenCount(readValueAtPath(item, path));
    if (candidate != null) return candidate;
  }
  return extractContextFromLooseObject(item, 0);
}

function extractContextFromLooseObject(source, depth) {
  if (!source || typeof source !== "object" || depth > 5) return null;
  for (const [key, value] of Object.entries(source)) {
    const normalizedKey = String(key).toLowerCase();
    if (/(^|[._-])(max_model_len|maxmodellength|max_context_length|context_length|context_window|max_sequence_length|max_position_embeddings|num_ctx)$/.test(normalizedKey)) {
      const candidate = normalizeTokenCount(value);
      if (candidate != null) return candidate;
    }
    if (normalizedKey === "parameters" && typeof value === "string") {
      const match = value.match(/(?:^|\n)\s*num_ctx\s+(\d+)/i);
      if (match) return normalizeTokenCount(match[1]);
    }
  }
  for (const value of Object.values(source)) {
    if (value && typeof value === "object") {
      const nested = extractContextFromLooseObject(value, depth + 1);
      if (nested != null) return nested;
    }
  }
  return null;
}

function renderModelContextSize() {
  if (!els["model-context-size"]) return;
  const maxModelLen = getEffectiveModelMaxLength();
  els["model-context-size"].textContent = maxModelLen
    ? pickText(`上下文 ${formatTokenCountCompact(maxModelLen)} tok`, `Context ${formatTokenCountCompact(maxModelLen)} tok`)
    : "";
}

function evaluateContextBudget(settings, schedule) {
  const maxModelLen = getEffectiveModelMaxLength();
  if (!maxModelLen) {
    return {
      tone: "warning",
      text: pickText(
        "上下文预算预检：当前未从服务端读取到模型上下文上限，无法提前拦截超长 case。",
        "Context budget precheck: no model context limit read from server; oversized cases cannot be blocked early."
      )
    };
  }

  const safeLimit = Math.max(1, maxModelLen - CONTEXT_BUDGET_HEADROOM_TOKENS);
  let maxRequestedTokens = 0;
  let maxInputTarget = null;
  const violations = [];

  schedule.forEach((targetInput) => {
    const budget = estimatePromptBudgetTokens(targetInput, settings);
    if (budget.requestedTokens > maxRequestedTokens) {
      maxRequestedTokens = budget.requestedTokens;
      maxInputTarget = targetInput;
    }
    if (budget.requestedTokens > safeLimit) {
      violations.push({ targetInput, ...budget });
    }
  });

  if (violations.length) {
    const first = violations[0];
    return {
      tone: "error",
      text: pickText(
        `上下文预算预检：模型上限 ${maxModelLen} tok；按当前配置估算，输入档位 ${formatInteger(first.targetInput)} 已可能超过安全预算 ${safeLimit} tok（估算总请求 ${formatInteger(first.requestedTokens)} tok）。请降低最大输入长度、目标输出，或关闭前缀缓存规避。`,
        `Context budget precheck: model limit ${maxModelLen} tok. Input step ${formatInteger(first.targetInput)} may exceed safe budget ${safeLimit} tok (estimated total ${formatInteger(first.requestedTokens)} tok). Reduce max input length, target output, or disable cache-busting.`
      )
    };
  }

  return {
    tone: "ok",
    text: pickText(
      `上下文预算预检：模型上限 ${maxModelLen} tok，已预留 ${CONTEXT_BUDGET_HEADROOM_TOKENS} tok 余量；最长 case 估算总请求 ${formatInteger(maxRequestedTokens)} tok（目标输入 ${formatInteger(maxInputTarget || 0)}）。`,
      `Context budget precheck: model limit ${maxModelLen} tok (${CONTEXT_BUDGET_HEADROOM_TOKENS} tok headroom). Longest case estimated at ${formatInteger(maxRequestedTokens)} total tokens (target input ${formatInteger(maxInputTarget || 0)}).`
    )
  };
}

function renderContextBudgetStatus(status) {
  const el = els["context-budget-status"];
  if (!el) return;
  const tone = status?.tone || "warning";
  // Use textContent (not innerHTML) to prevent XSS from untrusted error/model strings.
  el.textContent = status?.text || pickText("上下文预算预检：等待模型信息。", "Context budget precheck: waiting for model metadata.");
  el.classList.remove("tone-ok", "tone-warning", "tone-error");
  el.classList.add(tone === "error" ? "tone-error" : tone === "ok" ? "tone-ok" : "tone-warning");
}

function renderHttp1ConcurrencyWarning(concurrencies) {
  const el = els["http1-concurrency-warning"];
  if (!el) return;
  const baseUrl = normalizeBaseUrl(els["base-url"]?.value.trim() || "");
  const maxConc = (concurrencies || []).length ? Math.max(...concurrencies) : 0;
  const isHttp1Risk = Boolean(maxConc > HTTP1_BROWSER_CONCURRENCY_LIMIT && (!baseUrl || baseUrl.toLowerCase().startsWith("http://")));
  el.hidden = !isHttp1Risk;
  if (isHttp1Risk) {
    el.textContent = pickText(
      `浏览器 HTTP/1.1 连接数警告：当前最高并发为 ${maxConc}，但浏览器对明文 http:// 同源最多仅允许 ${HTTP1_BROWSER_CONCURRENCY_LIMIT} 个并行 TCP 连接，超出部分会在客户端排队，导致 TTFT 虚高且真实服务端并发封顶在 ${HTTP1_BROWSER_CONCURRENCY_LIMIT}。高并发测试请通过 HTTPS (HTTP/2) 反代或使用 vLLM / SGLang CLI 工具。`,
      `Browser HTTP/1.1 connection cap warning: max concurrency is ${maxConc}, but browsers limit plain http:// origins to ${HTTP1_BROWSER_CONCURRENCY_LIMIT} concurrent TCP connections. Requests beyond ${HTTP1_BROWSER_CONCURRENCY_LIMIT} queue inside the browser, inflating TTFT. Use an HTTPS (HTTP/2) proxy or CLI benchmark for >${HTTP1_BROWSER_CONCURRENCY_LIMIT} concurrency.`
    );
  }
}

function readGrowthFactorFromForm() {
  const label = fieldLabel("growthFactor");
  const value = positiveFloat(els["growth-factor"].value, label, 1);
  const tenths = Math.round(value * 10);
  if (Math.abs((value * 10) - tenths) > 1e-8) {
    throw new Error(pickText(`${label}最小粒度为 0.1。`, `${label} must use 0.1 increments.`));
  }
  return tenths / 10;
}

function buildPreviewSettingsFromForm() {
  return {
    startTokens: positiveNumber(els["start-tokens"].value, fieldLabel("startTokens")),
    growthFactor: readGrowthFactorFromForm(),
    maxTokens: positiveNumber(els["max-tokens"].value, fieldLabel("maxTokens")),
    targetOutput: positiveNumber(els["target-output"].value, fieldLabel("targetOutput")),
    repeatRounds: positiveNumber(els["repeat-rounds"].value, fieldLabel("repeatRounds")),
    requestsPerRound: nonNegativeNumber(els["requests-per-round"].value || "0", fieldLabel("requestsPerRound")),
    systemPrompt: els["system-prompt"].value,
    promptPrefix: els["prompt-prefix"].value,
    promptMode: els["prompt-mode"].value || "realistic",
    cacheBustMode: els["cache-bust-mode"].value || "on",
    promptCalibration: BASE_PROMPT_CALIBRATION
  };
}

function renderCasePreview() {
  try {
    const growthFactor = readGrowthFactorFromForm();
    const schedule = buildLengthSchedule(Number(els["start-tokens"].value), growthFactor, Number(els["max-tokens"].value));
    const concurrencies = parseConcurrencyList(els["concurrency-list"].value);
    const warmupRequests = nonNegativeNumber(els["warmup-requests"].value, fieldLabel("warmupRequests"));
    const repeatRounds = positiveNumber(els["repeat-rounds"].value, fieldLabel("repeatRounds"));
    const requestsPerRound = nonNegativeNumber(els["requests-per-round"].value || "0", fieldLabel("requestsPerRound"));
    const previewSettings = buildPreviewSettingsFromForm();
    const singleGroupCount = concurrencies.includes(1) ? schedule.length : 0;
    const parallelCount = schedule.length * concurrencies.filter((v) => v > 1).length;
    const totalBatches = schedule.length * concurrencies.length;
    const requestsPerLength = concurrencies.reduce((acc, c) => acc + (requestsPerRound > 0 ? requestsPerRound : Math.max(1, c)), 0);
    const totalMeasuredRequests = schedule.length * requestsPerLength * repeatRounds;
    const totalWarmupRequests = totalBatches * warmupRequests;
    const totalRequests = totalMeasuredRequests + totalWarmupRequests;

    els["preview-length-count"].textContent = String(schedule.length);
    els["preview-single-count"].textContent = String(singleGroupCount);
    els["preview-parallel-count"].textContent = String(parallelCount);
    els["preview-request-count"].textContent = String(totalRequests);
    els["preview-sequence"].textContent = pickText(`长度序列预览：${schedule.join(" → ")}`, `Length schedule preview: ${schedule.join(" -> ")}`);
    els["preview-concurrency"].textContent = pickText(
      `并发计划预览：${concurrencies.join(" / ")}，共 ${totalBatches} 个 case；每 case 测量 ${repeatRounds} 轮（每轮 ${requestsPerRound > 0 ? requestsPerRound : "等于并发数"} 请求），测量总请求 ${totalMeasuredRequests}，warmup ${totalWarmupRequests}`,
      `Concurrency plan: ${concurrencies.join(" / ")}; ${totalBatches} case(s), ${repeatRounds} round(s)/case (${requestsPerRound > 0 ? `${requestsPerRound} req/round` : "auto=concurrency"}), ${totalMeasuredRequests} measured requests, ${totalWarmupRequests} warmup`
    );
    renderContextBudgetStatus(evaluateContextBudget(previewSettings, schedule));
    renderHttp1ConcurrencyWarning(concurrencies);
  } catch (error) {
    els["preview-length-count"].textContent = "0";
    els["preview-single-count"].textContent = "0";
    els["preview-parallel-count"].textContent = "0";
    els["preview-request-count"].textContent = "0";
    els["preview-sequence"].textContent = pickText(`长度序列预览：${formatError(error)}`, `Length schedule preview: ${formatError(error)}`);
    els["preview-concurrency"].textContent = pickText("并发计划预览：请修正输入。", "Concurrency plan preview: please fix the input values.");
    renderContextBudgetStatus({
      tone: "error",
      text: pickText(`上下文预算预检：${formatError(error)}`, `Context budget precheck: ${formatError(error)}`)
    });
    renderHttp1ConcurrencyWarning([]);
  }
}

function renderReasoningStatus() {
  if (!els["reasoning-detect-status"]) return;
  const mode = els["reasoning-mode"]?.value || "auto_off";
  const profile = resolveReasoningProfile(getEffectiveModelName(), getFrameworkHintName(), mode);
  const modeLabel = mode === "auto_off" ? pickText("自动关闭", "Auto-disable") : pickText("不干预", "Keep default");
  els["reasoning-detect-status"].textContent = pickText(
    `思考控制状态：${modeLabel}；模型族=${profile.family}；${profile.status} ${profile.metricsNote}`,
    `Reasoning control: ${modeLabel}; family=${profile.family}; ${profile.status} ${profile.metricsNote}`
  );
  renderCacheBustStatus();
}

function renderCacheBustStatus() {
  if (!els["cache-bust-status"]) return;
  const cacheBustMode = els["cache-bust-mode"]?.value || "on";
  const warmupRequests = Math.max(0, Math.round(Number(els["warmup-requests"]?.value || 0)));
  const frameworkName = getFrameworkHintName().toLowerCase();
  const messages = [];

  if (cacheBustMode === "on") {
    messages.push(pickText(
      "前缀缓存规避：会在首个 message 开头注入唯一随机前缀；识别到 vLLM 时额外尝试请求级 cache_salt。",
      "Prefix cache mitigation enabled: injects a unique random prefix per request (plus cache_salt on vLLM)."
    ));
  } else {
    messages.push(pickText(
      "前缀缓存规避：已关闭。若服务端开启 prefix cache，重复样本可能显著抬高 Prefill 吞吐。",
      "Prefix cache mitigation is disabled; server prefix caching may skew prefill results."
    ));
  }
  if (warmupRequests > 0) {
    messages.push(pickText(`当前 Warmup=${warmupRequests}。`, `Warmup=${warmupRequests}.`));
  }
  if (frameworkName.includes("vllm")) {
    if (state.capabilityProbe?.capabilities?.prefixCacheEnabled === false) {
      messages.push(pickText(
        "已检测到 vLLM 服务端关闭 prefix caching（<code>enable_prefix_caching=False</code>）。",
        "Detected vLLM prefix caching is disabled on the server (<code>enable_prefix_caching=False</code>)."
      ));
    } else {
      messages.push(pickText("vLLM 建议服务端加 <code>--no-enable-prefix-caching</code>。", "For vLLM, consider <code>--no-enable-prefix-caching</code>."));
    }
  } else if (frameworkName.includes("sglang")) {
    messages.push(pickText("SGLang 建议服务端加 <code>--disable-radix-cache</code> 或压测前 <code>/flush_cache</code>。", "For SGLang, consider <code>--disable-radix-cache</code> or <code>/flush_cache</code>."));
  }
  els["cache-bust-status"].innerHTML = messages.join(" ");
}

function refreshStartButtonState() {
  if (!els["start-benchmark"]) return;
  const validationError = getStartValidationError();
  els["start-benchmark"].disabled = state.isRunning || Boolean(validationError);
  els["start-benchmark"].title = validationError || "";
}

function getStartValidationError() {
  if (!getEffectiveModelName()) {
    return pickText("请先选择模型或手动填写模型名。", "Select a model first, or enter a manual model name.");
  }
  try {
    const settings = readSettings();
    buildCompletionUrl(settings);
    buildHeaders(settings, false);
    buildRequestBody(settings, { systemPrompt: "", userPrompt: "benchmark validation", estimatedInputTokens: 1 }, getRequestBodyContext());
    const lengths = buildLengthSchedule(settings.startTokens, settings.growthFactor, settings.maxTokens);
    const contextBudgetStatus = evaluateContextBudget({ ...settings, promptCalibration: BASE_PROMPT_CALIBRATION }, lengths);
    if (contextBudgetStatus.tone === "error") {
      return contextBudgetStatus.text.replace(/^(上下文预算预检：|Context budget precheck:\s*)/, "").trim();
    }
  } catch (error) {
    return localizeKnownErrorText(formatError(error));
  }
  return "";
}

function getRequestBodyContext() {
  return {
    selectedModel: els["selected-model"]?.value || "",
    frameworkName: getFrameworkHintName(),
    isVllm: isDetectedFramework("vllm"),
    isSglang: isDetectedFramework("sglang"),
    maxModelLen: getEffectiveModelMaxLength()
  };
}

// === Settings Readers ===
function readSettings() {
  const baseUrl = normalizeBaseUrl(els["base-url"].value.trim());
  if (!baseUrl) {
    throw new Error(pickText("服务器地址不能为空。", "Server address is required."));
  }
  const strictComparable = (els["strict-comparable"].value || "on") === "on";
  const temperature = boundedFloat(els["temperature"].value, fieldLabel("temperature"), 0, 2);
  const settings = {
    baseUrl,
    completionEndpoint: normalizeEndpoint(els["completion-endpoint"].value.trim(), DEFAULT_COMPLETION_ENDPOINT),
    modelsEndpoint: normalizeEndpoint(els["models-endpoint"].value.trim(), DEFAULT_MODELS_ENDPOINT),
    manualModel: els["manual-model"].value.trim(),
    apiKey: els["api-key"].value.trim(),
    requestTimeout: secondsToMs(positiveFloat(els["request-timeout"].value, fieldLabel("requestTimeout"), 0)),
    batchGap: secondsToMs(nonNegativeFloat(els["batch-gap"].value, fieldLabel("batchGap"))),
    startTokens: positiveNumber(els["start-tokens"].value, fieldLabel("startTokens")),
    growthFactor: readGrowthFactorFromForm(),
    maxTokens: positiveNumber(els["max-tokens"].value, fieldLabel("maxTokens")),
    concurrencyListText: els["concurrency-list"].value.trim(),
    targetOutput: positiveNumber(els["target-output"].value, fieldLabel("targetOutput")),
    warmupRequests: nonNegativeNumber(els["warmup-requests"].value, fieldLabel("warmupRequests")),
    repeatRounds: positiveNumber(els["repeat-rounds"].value, fieldLabel("repeatRounds")),
    requestsPerRound: nonNegativeNumber(els["requests-per-round"].value || "0", fieldLabel("requestsPerRound")),
    requestRate: nonNegativeFloat(els["request-rate"].value, fieldLabel("requestRate")),
    systemPrompt: els["system-prompt"].value,
    promptPrefix: els["prompt-prefix"].value,
    promptMode: els["prompt-mode"].value || "realistic",
    ignoreEosMode: els["ignore-eos-mode"].value || "auto",
    autoRetryMode: els["auto-retry-mode"].value || "off",
    reasoningMode: els["reasoning-mode"].value || "auto_off",
    cacheBustMode: els["cache-bust-mode"].value || "on",
    temperature,
    strictComparable,
    maxTokenField: els["max-token-field"].value || "max_tokens",
    extraHeadersText: els["extra-headers"].value.trim(),
    extraBodyText: els["extra-body"].value.trim()
  };

  if (strictComparable && settings.temperature !== 0) {
    throw new Error(pickText("严格可比模式要求 Temperature = 0。", "Strict comparability requires Temperature = 0."));
  }
  if (strictComparable && settings.reasoningMode !== "auto_off") {
    throw new Error(pickText("严格可比模式要求关闭 reasoning，避免引入不可比的思考输出。", "Strict comparability requires reasoning to be disabled to avoid non-comparable thinking output."));
  }
  return settings;
}

function readConnectionSettings() {
  const baseUrl = normalizeBaseUrl(els["base-url"].value.trim());
  if (!baseUrl) {
    throw new Error(pickText("服务器地址不能为空。", "Server address is required."));
  }
  return {
    baseUrl,
    modelsEndpoint: normalizeEndpoint(els["models-endpoint"].value.trim(), DEFAULT_MODELS_ENDPOINT),
    apiKey: els["api-key"].value.trim(),
    extraHeadersText: els["extra-headers"].value.trim()
  };
}

function buildHeaders(settings, isGetRequest) {
  const extraHeaders = parseOptionalJson(settings.extraHeadersText || "{}");
  const accept = isGetRequest
    ? "application/json"
    : isOllamaNativeChatEndpoint(settings)
      ? "application/x-ndjson, application/json"
      : "text/event-stream, application/json";
  const headers = {
    Accept: accept,
    ...(isGetRequest ? {} : { "Content-Type": "application/json" }),
    ...extraHeaders
  };
  const hasAuthorizationHeader = Object.keys(headers).some((key) => key.toLowerCase() === "authorization");
  if (settings.apiKey && !hasAuthorizationHeader) {
    headers.Authorization = `Bearer ${settings.apiKey}`;
  }
  return headers;
}

function buildCompletionUrl(settings) {
  return joinUrl(settings.baseUrl, settings.completionEndpoint);
}

function buildModelsUrl(settings) {
  return joinUrl(settings.baseUrl, settings.modelsEndpoint);
}

// === Benchmark Plan & Execution ===
function buildPlan(settings) {
  const lengths = buildLengthSchedule(settings.startTokens, settings.growthFactor, settings.maxTokens);
  const concurrencies = parseConcurrencyList(settings.concurrencyListText);
  const plan = [];
  concurrencies.forEach((concurrency) => {
    const requestCount = settings.requestsPerRound > 0 ? settings.requestsPerRound : Math.max(1, concurrency);
    lengths.forEach((targetInput) => {
      plan.push({
        batchId: state.nextBatchId++,
        mode: concurrency === 1 ? "single" : "parallel",
        concurrency,
        targetInput,
        targetOutput: settings.targetOutput,
        requestCount,
        warmupRequests: settings.warmupRequests,
        repeatRounds: settings.repeatRounds,
        requestRate: settings.requestRate
      });
    });
  });
  return plan;
}

function setStatusState(kind, meta) {
  state.statusState = { kind, ...(meta || {}) };
  renderStatusFromState();
  renderCapabilityPanel();
}

function renderStatus(title, message, tone) {
  els["status-title"].textContent = title;
  els["status-message"].textContent = message;
  els["run-state-pill"].textContent = tone === "running"
    ? t("runPillRunning")
    : tone === "success" ? t("runPillSuccess") : tone === "error" ? t("runPillError") : t("runPillReady");
  els["run-state-pill"].className = `status-pill ${tone}`;
}

function renderStatusFromState() {
  const status = state.statusState || { kind: "ready" };
  switch (status.kind) {
    case "preparing": {
      const plan = Array.isArray(status.plan) ? status.plan : state.plan;
      const measuredTotal = sum(plan.map((item) => item.requestCount * (item.repeatRounds || 1)));
      renderStatus(
        pickText("准备执行", "Preparing Run"),
        pickText(`共 ${plan.length} 个 case，测量请求总数 ${measuredTotal}。`, `${plan.length} case(s) total, ${measuredTotal} measured requests.`),
        "running"
      );
      return;
    }
    case "runningCase": {
      const batch = status.batch || state.activeBatch;
      const index = Number.isFinite(status.index) ? status.index : state.activeBatchIndex;
      const total = Number.isFinite(status.total) ? status.total : state.plan.length;
      const phaseNote = status.phase === "preparingPrompts"
        ? pickText("（正在预生成/校准 Prompt）", " (pre-building/calibrating prompts)")
        : status.phase === "warmup"
          ? pickText("（正在执行 Warmup）", " (running warmup)")
          : "";
      if (!batch) {
        renderStatus(pickText("准备执行", "Preparing Run"), pickText("等待首个 case 开始。", "Waiting for first case."), "running");
        return;
      }
      renderStatus(
        pickText(`执行 Case ${index + 1} / ${total}`, `Running Case ${index + 1} / ${total}`),
        pickText(
          `${describeBatch(batch)}${phaseNote}，测量 ${batch.repeatRounds || 1} 轮，每轮 ${batch.requestCount} 请求，并发 ${batch.concurrency}${batch.requestRate > 0 ? `，速率 ${formatNumber(batch.requestRate, 1)} req/s` : ""}`,
          `${describeBatch(batch)}${phaseNote}, ${batch.repeatRounds || 1} round(s), ${batch.requestCount} req/round, concurrency ${batch.concurrency}${batch.requestRate > 0 ? `, rate ${formatNumber(batch.requestRate, 1)} req/s` : ""}`
        ),
        "running"
      );
      return;
    }
    case "stopping":
      renderStatus(pickText("正在停止", "Stopping"), pickText("已发送中断信号，立即中止等待中的请求。", "Abort signal sent; cancelling in-flight requests."), "running");
      return;
    case "stopped":
      renderStatus(pickText("已停止", "Stopped"), pickText("测试已被手动终止，已保留当前结果。", "Benchmark stopped manually. Completed results preserved."), "error");
      return;
    case "completed":
      renderStatus(pickText("执行完成", "Run Complete"), pickText(`全部 ${status.total || state.plan.length} 个 case 已执行完成。`, `All ${status.total || state.plan.length} case(s) completed.`), "success");
      return;
    case "failed":
      renderStatus(pickText("执行失败", "Run Failed"), localizeKnownErrorText(status.message || t("unknownError")), "error");
      return;
    case "cleared":
      renderStatus(t("statusReadyTitle"), pickText("结果已清空。", "Results cleared."), "ready");
      return;
    case "summaryCopied":
      renderStatus(pickText("摘要已复制", "Summary Copied"), pickText("已复制到剪贴板。", "Copied to clipboard."), "success");
      return;
    case "summaryCopyFailed":
      renderStatus(pickText("复制失败", "Copy Failed"), pickText("浏览器未授予剪贴板权限。", "Clipboard permission unavailable."), "error");
      return;
    case "snapshotExporting":
      renderStatus(pickText("正在导出截图", "Exporting Snapshot"), pickText("正在渲染 PNG...", "Rendering PNG snapshot..."), "running");
      return;
    case "snapshotExported":
      renderStatus(
        pickText("截图已导出", "Snapshot Exported"),
        status.copied ? pickText("PNG 已下载并复制到剪贴板。", "PNG downloaded and copied to clipboard.") : pickText("PNG 已下载。", "PNG downloaded."),
        "success"
      );
      return;
    case "snapshotExportFailed":
      renderStatus(pickText("截图导出失败", "Snapshot Export Failed"), localizeKnownErrorText(status.message || t("unknownError")), "error");
      return;
    case "baselineLoaded":
      renderStatus(pickText("已加载对比基线", "Baseline Loaded"), pickText(`基线：${status.label}`, `Baseline: ${status.label}`), "success");
      return;
    case "baselineFailed":
      renderStatus(pickText("基线导入失败", "Baseline Import Failed"), localizeKnownErrorText(status.message || t("unknownError")), "error");
      return;
    case "ready":
    default:
      renderStatus(t("statusReadyTitle"), t("statusReadyMsg"), "ready");
  }
}

async function startBenchmark() {
  if (state.isRunning) return;

  try {
    const validationError = getStartValidationError();
    if (validationError) throw new Error(validationError);

    const settings = readSettings();
    const lengths = buildLengthSchedule(settings.startTokens, settings.growthFactor, settings.maxTokens);
    const contextBudgetStatus = evaluateContextBudget({ ...settings, promptCalibration: BASE_PROMPT_CALIBRATION }, lengths);
    if (contextBudgetStatus.tone === "error") {
      throw new Error(contextBudgetStatus.text.replace(/^(上下文预算预检：|Context budget precheck:\s*)/, "").trim());
    }

    state.nextBatchId = 1;
    state.promptCalibration = BASE_PROMPT_CALIBRATION;
    state.benchmarkRunId = createRunId();
    state.requestDetails = [];
    state.compatibilityWarnings = [];
    state.runMetricsBaselineSnapshot = null;
    state.runStartedAt = Date.now();
    state.runFinishedAt = null;
    state.runAbortController = new AbortController();
    startRunTimingTicker();
    renderRunTiming();

    const plan = buildPlan(settings);
    state.results = [];
    state.plan = plan;
    state.isRunning = true;
    state.stopRequested = false;
    state.activeBatch = null;
    state.activeBatchIndex = -1;

    // Sample initial server metrics baseline BEFORE cases begin so capability metrics reflect THIS run.
    state.runMetricsBaselineSnapshot = await sampleServerMetrics(settings, true);
    startServerMetricsTicker(settings);

    renderResults();
    renderSummary();
    renderBaselinePanel();
    renderCharts();
    refreshStartButtonState();
    els["stop-benchmark"].disabled = false;
    els["clear-results"].disabled = true;
    refreshResultActionButtons();
    setStatusState("preparing", { plan });
    renderProgress();

    for (let index = 0; index < plan.length; index += 1) {
      if (state.stopRequested) break;
      const batch = plan[index];
      state.activeBatch = batch;
      state.activeBatchIndex = index;
      renderProgress(batch, index, plan.length);
      setStatusState("runningCase", { batch, index, total: plan.length, phase: "preparingPrompts" });

      const result = await runBatch(batch, settings, index, plan.length);
      state.results.push(result);
      renderResults();
      renderSummary();
      renderBaselinePanel();
      renderCharts();
      renderProgress(batch, index + 1, plan.length);

      if (state.stopRequested) break;
      if (settings.batchGap > 0 && index < plan.length - 1) {
        await sleep(settings.batchGap, state.runAbortController.signal);
      }
    }

    state.activeBatch = null;
    state.activeBatchIndex = -1;
    setStatusState(state.stopRequested ? "stopped" : "completed", { total: plan.length });
  } catch (error) {
    setStatusState("failed", { message: formatError(error) });
  } finally {
    if (state.runStartedAt && !state.runFinishedAt) {
      state.runFinishedAt = Date.now();
    }
    stopRunTimingTicker();
    stopServerMetricsTicker();
    renderRunTiming();
    state.isRunning = false;
    state.stopRequested = false;
    state.activeBatch = null;
    state.activeBatchIndex = -1;
    if (state.runAbortController) {
      state.runAbortController.abort();
      state.runAbortController = null;
    }
    state.controllers.forEach((controller) => controller.abort());
    state.controllers.clear();

    refreshStartButtonState();
    els["stop-benchmark"].disabled = true;
    els["clear-results"].disabled = false;
    refreshResultActionButtons();
    renderProgress();
  }
}

function stopBenchmark() {
  state.stopRequested = true;
  if (state.runAbortController) {
    state.runAbortController.abort();
  }
  state.controllers.forEach((controller) => controller.abort());
  setStatusState("stopping");
}

function clearResults() {
  if (state.isRunning) return;
  state.results = [];
  state.requestDetails = [];
  state.plan = [];
  state.compatibilityWarnings = [];
  state.runMetricsBaselineSnapshot = null;
  state.nextBatchId = 1;
  state.promptCalibration = BASE_PROMPT_CALIBRATION;
  state.runStartedAt = null;
  state.runFinishedAt = null;
  stopRunTimingTicker();
  stopServerMetricsTicker();
  renderResults();
  renderSummary();
  renderBaselinePanel();
  renderCharts();
  renderProgress();
  renderRunTiming();
  setStatusState("cleared");
  refreshResultActionButtons();
  refreshStartButtonState();
}

async function runBatch(batch, settings, batchIndex, totalBatches) {
  const tokenMode = state.capabilityProbe?.tokenCountMode || "heuristic";
  const settingsWithCalibration = { ...settings, promptCalibration: state.promptCalibration };
  const countTokensFn = (s, p, mode) => countPromptTokensWithServer(s, p, mode, state.runAbortController?.signal);

  let warmupWarning = "";
  if (batch.warmupRequests > 0 && !state.stopRequested) {
    setStatusState("runningCase", { batch, index: batchIndex, total: totalBatches, phase: "warmup" });
    const warmupPrompts = await prepareCasePrompts({
      batch,
      settings: settingsWithCalibration,
      requestTotal: batch.warmupRequests,
      roundIndex: 0,
      benchmarkRunId: `${state.benchmarkRunId}-w`,
      tokenMode,
      countTokensFn
    });
    const warmup = await executeCaseRequests(batch, settings, warmupPrompts, false, 0);
    if (warmup.failed.length) {
      warmupWarning = trimText(warmup.failed[0].error || t("unknownError"), 120);
    }
  }

  const serverMetricsBefore = await sampleServerMetrics(settings, false);
  const roundResults = [];
  const repeatRounds = Math.max(1, batch.repeatRounds || 1);

  for (let roundIndex = 1; roundIndex <= repeatRounds; roundIndex += 1) {
    if (state.stopRequested) break;

    // Pre-build & calibrate ALL prompts for this round BEFORE caseStartedAt ticks!
    setStatusState("runningCase", { batch, index: batchIndex, total: totalBatches, phase: "preparingPrompts" });
    const roundPrompts = await prepareCasePrompts({
      batch,
      settings: { ...settings, promptCalibration: state.promptCalibration },
      requestTotal: batch.requestCount,
      roundIndex,
      benchmarkRunId: state.benchmarkRunId,
      tokenMode,
      countTokensFn
    });

    if (state.stopRequested) break;
    setStatusState("runningCase", { batch, index: batchIndex, total: totalBatches, phase: "measuring" });
    const measured = await executeCaseRequests(batch, settings, roundPrompts, true, roundIndex);
    const roundBatch = { ...batch, roundIndex };
    roundResults.push(aggregateBatch(roundBatch, measured.successful, measured.failed, measured.wallClockMs));
  }

  const aggregated = aggregateBatchRounds(batch, roundResults);
  if (warmupWarning) {
    aggregated.warmupWarning = warmupWarning;
  }
  aggregated.serverMetricsDelta = buildServerMetricsDelta(serverMetricsBefore, await sampleServerMetrics(settings, false));
  updatePromptCalibration(aggregated);
  return aggregated;
}

async function sampleServerMetrics(settings, isRunBaseline) {
  const capabilities = state.capabilityProbe?.capabilities || {};
  if (!capabilities.metrics && !capabilities.sglangLoadsMetrics) return null;
  const endpoint = capabilities.prometheusMetrics
    ? "/metrics"
    : capabilities.sglangLoadsMetrics ? "/v1/loads?format=prometheus" : "/metrics";
  const probe = await probeTextEndpoint(settings, endpoint, { parentSignal: state.runAbortController?.signal });
  if (!probe.ok) return null;
  const metricsInfo = parseMetricsCapabilities(probe.text, getEffectiveModelName());
  const snapshot = metricsInfo.snapshot || null;
  if (snapshot && Object.keys(snapshot).length) {
    if (!isRunBaseline) {
      annotateMetricsSnapshotRates(snapshot, state.capabilityProbe?.metricsSnapshot, state.runMetricsBaselineSnapshot);
    } else {
      snapshot.sampledAtMs = performance.now();
    }
    const prevCapabilities = (state.capabilityProbe && state.capabilityProbe.capabilities) || {};
    const nextCapabilities = {
      ...prevCapabilities,
      ...(metricsInfo.capabilities || {})
    };
    const prevFeatures = Array.isArray(state.capabilityProbe?.detectedFeatures)
      ? state.capabilityProbe.detectedFeatures
      : [];
    const nextFeatures = nextCapabilities.prefixCacheEnabled === false
      ? prevFeatures.filter((item) => String(item || "").trim().toLowerCase() !== "prefix cache")
      : nextCapabilities.prefixCacheEnabled === true
        ? dedupeFeatureList([...prevFeatures, "prefix cache"])
        : prevFeatures;
    state.capabilityProbe = {
      ...(state.capabilityProbe || createEmptyCapabilityProbe()),
      metricsSnapshot: snapshot,
      capabilities: nextCapabilities,
      detectedFeatures: nextFeatures
    };
    renderCapabilityPanel();
    if (prevCapabilities.prefixCacheEnabled !== nextCapabilities.prefixCacheEnabled) {
      renderCacheBustStatus();
    }
  }
  return snapshot;
}

async function executeCaseRequests(batch, settings, preparedPrompts, recordDetails, roundIndex) {
  const requestTotal = preparedPrompts.length;
  if (!requestTotal) {
    return { successful: [], failed: [], wallClockMs: 0 };
  }

  const settled = [];
  const pending = new Set();
  let launched = 0;
  const caseStartedAt = performance.now();

  const launchOne = (requestIndex, sharedPrompt) => {
    const requestBatch = roundIndex ? { ...batch, roundIndex } : batch;
    const promise = runSingleRequestWithRetry(requestBatch, settings, requestIndex, sharedPrompt)
      .then((data) => {
        const settledItem = { ok: true, data };
        settled.push(settledItem);
        if (recordDetails) {
          state.requestDetails.push(buildRequestDetail(requestBatch, settledItem, roundIndex || 1));
        }
        return settledItem;
      })
      .catch((error) => {
        const settledItem = {
          ok: false,
          requestIndex,
          attemptCount: error.attemptCount || 1,
          error: formatError(error)
        };
        settled.push(settledItem);
        if (recordDetails) {
          state.requestDetails.push(buildRequestDetail(requestBatch, settledItem, roundIndex || 1));
        }
        return settledItem;
      });
    pending.add(promise);
    promise.finally(() => pending.delete(promise));
  };

  while (!state.stopRequested && launched < requestTotal) {
    while (!state.stopRequested && launched < requestTotal && pending.size < batch.concurrency) {
      if (batch.requestRate > 0) {
        const plannedStartAt = caseStartedAt + ((launched / batch.requestRate) * 1000);
        const waitMs = plannedStartAt - performance.now();
        if (waitMs > 1) {
          await sleep(waitMs, state.runAbortController?.signal);
        }
        if (state.stopRequested) break;
        if (pending.size >= batch.concurrency) break;
      }
      const prompt = preparedPrompts[launched];
      launched += 1;
      launchOne(launched, prompt);
    }

    if (!pending.size) break;
    await Promise.race(Array.from(pending));
  }

  if (pending.size) {
    await Promise.all(Array.from(pending));
  }

  const caseEndedAt = performance.now();
  return {
    successful: settled.filter((item) => item.ok).map((item) => item.data),
    failed: settled.filter((item) => !item.ok),
    wallClockMs: Math.max(caseEndedAt - caseStartedAt, 0)
  };
}

async function runSingleRequest(batch, settings, requestIndex, sharedPrompt) {
  const controller = new AbortController();
  state.controllers.add(controller);
  const timeoutId = window.setTimeout(() => controller.abort(), settings.requestTimeout);
  // Inter-chunk stall timeout only starts AFTER the first token arrives, so long prefill/queueing honors requestTimeout.
  const interChunkStallMs = Math.min(settings.requestTimeout, Math.max(30000, Math.min(90000, Math.round(settings.requestTimeout * 0.5))));
  let streamStallTimerId = null;
  let abortReason = "";

  const requestUrl = buildCompletionUrl(settings);
  const requestHeaders = buildHeaders(settings, false);
  const requestBody = buildRequestBody(settings, sharedPrompt, getRequestBodyContext());
  const requestStartedAt = performance.now();

  const clearStreamStallTimer = () => {
    if (streamStallTimerId !== null) {
      window.clearTimeout(streamStallTimerId);
      streamStallTimerId = null;
    }
  };

  const onStreamProgress = (hasFirstToken) => {
    clearStreamStallTimer();
    if (!hasFirstToken) {
      return;
    }
    streamStallTimerId = window.setTimeout(() => {
      abortReason = "stream-stall";
      controller.abort();
    }, interChunkStallMs);
  };

  try {
    const response = await fetch(requestUrl, {
      method: "POST",
      headers: requestHeaders,
      body: JSON.stringify(requestBody),
      signal: controller.signal
    });
    updateFrameworkHint(detectFrameworkFromResponse(response));

    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`HTTP ${response.status}: ${trimText(errorBody, 220)}`);
    }

    if (isOllamaNativeChatEndpoint(settings)) {
      return await readOllamaChatResponse({
        response,
        requestStartedAt,
        requestIndex,
        sharedPrompt,
        settings,
        onStreamProgress,
        clearStreamStallTimer
      });
    }

    const isResponsesApi = isOpenAiResponsesEndpoint(settings);
    const isSse = Boolean(response.body && (contentType.includes("text/event-stream") || contentType.includes("text/plain")));
    if (!isSse) {
      if (settings.strictComparable) {
        throw new Error(pickText("严格可比模式要求服务端返回流式 token。", "Strict comparability requires the server to return streamed tokens."));
      }
      const payload = await response.json();
      const apiError = extractApiError(payload);
      if (apiError) throw new Error(apiError);

      const endedAt = performance.now();
      const usage = normalizeUsage(payload.usage);
      const extracted = isResponsesApi
        ? extractResponsesOutputParts(payload)
        : { contentText: extractMessageText(payload), reasoningText: "" };
      const combinedLen = extracted.contentText.length + extracted.reasoningText.length;
      const inputTokens = usage.promptTokens ?? sharedPrompt.actualInputTokens ?? sharedPrompt.estimatedInputTokens;
      const outputTokens = usage.completionTokens ?? Math.max(1, Math.round(combinedLen / 4));
      const totalMs = endedAt - requestStartedAt;
      const exactUsage = usage.promptTokens != null && usage.completionTokens != null;
      return {
        requestIndex,
        attemptCount: 1,
        requestStartedAtMs: requestStartedAt,
        firstTokenAtMs: endedAt,
        firstAnswerTokenAtMs: endedAt,
        requestEndedAtMs: endedAt,
        estimatedInputTokens: sharedPrompt.estimatedInputTokens,
        inputTokens,
        outputTokens,
        ttftMs: totalMs,
        answerTtftMs: totalMs,
        tpotMs: outputTokens > 1 ? totalMs / Math.max(outputTokens - 1, 1) : null,
        e2eMs: totalMs,
        totalMs,
        exactUsage,
        hasReasoningOutput: Boolean(extracted.reasoningText || Number(usage.reasoningTokens) > 0),
        tokenCountMode: sharedPrompt.tokenCountMode || "heuristic",
        comparable: false
      };
    }

    if (isResponsesApi) {
      return await readOpenAiResponsesResponse({
        response,
        requestStartedAt,
        requestIndex,
        sharedPrompt,
        settings,
        onStreamProgress,
        clearStreamStallTimer
      });
    }

    return await readOpenAiSseResponse({
      response,
      requestStartedAt,
      requestIndex,
      sharedPrompt,
      settings,
      onStreamProgress,
      clearStreamStallTimer
    });
  } catch (error) {
    if (controller.signal.aborted && state.stopRequested) {
      throw new Error(pickText("手动停止", "Stopped manually"));
    }
    if (controller.signal.aborted && abortReason === "stream-stall") {
      throw new Error(pickText(`流式空闲超时（>${formatDurationSeconds(interChunkStallMs)}，无响应增量）`, `Stream stall timeout (>${formatDurationSeconds(interChunkStallMs)} with no incremental response).`));
    }
    if (controller.signal.aborted) {
      throw new Error(pickText(`请求超时（>${formatDurationSeconds(settings.requestTimeout)}）`, `Request timeout (>${formatDurationSeconds(settings.requestTimeout)}).`));
    }
    throw error;
  } finally {
    window.clearTimeout(timeoutId);
    clearStreamStallTimer();
    state.controllers.delete(controller);
  }
}

async function runSingleRequestWithRetry(batch, settings, requestIndex, sharedPrompt) {
  let attempt = 0;
  let compatFallbacksUsed = 0;
  let lastError = null;
  const maxRetries = settings.autoRetryMode === "on" ? REQUEST_RETRY_LIMIT : 0;

  while (!state.stopRequested) {
    attempt += 1;
    try {
      const data = await runSingleRequest(batch, settings, requestIndex, sharedPrompt);
      return { ...data, attemptCount: attempt - compatFallbacksUsed };
    } catch (error) {
      lastError = error;
      if (compatFallbacksUsed < 6 && applyRequestCompatibilityFallback(error, settings)) {
        compatFallbacksUsed += 1;
        continue;
      }
      const realRetryAttempts = attempt - compatFallbacksUsed;
      if (state.stopRequested || realRetryAttempts > maxRetries || !isRetryableRequestError(error)) {
        if (realRetryAttempts > 1 && isRetryableRequestError(error)) {
          const wrapped = new Error(pickText(`重试 ${realRetryAttempts - 1} 次后仍失败：${formatError(error)}`, `Still failed after ${realRetryAttempts - 1} retr${realRetryAttempts - 1 === 1 ? "y" : "ies"}: ${formatError(error)}`));
          wrapped.attemptCount = realRetryAttempts;
          throw wrapped;
        }
        error.attemptCount = realRetryAttempts;
        throw error;
      }
      await sleep(buildRetryDelay(realRetryAttempts), state.runAbortController?.signal);
    }
  }

  const finalError = new Error(pickText("手动停止", "Stopped manually"));
  finalError.attemptCount = Math.max(attempt - compatFallbacksUsed, 1);
  throw finalError;
}

function applyRequestCompatibilityFallback(error, settings) {
  const message = formatError(error).toLowerCase();
  settings.compatFallbacks = settings.compatFallbacks || {};
  const switchMaxField = (nextField) => {
    if (settings.maxTokenField === nextField) return false;
    settings.maxTokenField = nextField;
    if (els["max-token-field"]) {
      els["max-token-field"].value = nextField;
      saveSettings();
    }
    pushCompatibilityWarning(pickText(`服务端拒绝当前输出上限字段，已自动切换为 ${nextField} 后重试。`, `Server rejected output-limit field; switched to ${nextField}.`));
    return true;
  };

  if (/max_completion_tokens/.test(message) && /(unknown|unsupported|extra|forbidden|not permitted|unexpected|invalid)/.test(message) && !settings.compatFallbacks.maxCompletionToMaxTokens) {
    settings.compatFallbacks.maxCompletionToMaxTokens = true;
    return switchMaxField("max_tokens");
  }
  if (/\bmax_tokens\b/.test(message) && /(unknown|unsupported|extra|forbidden|not permitted|unexpected|use max_completion_tokens|invalid)/.test(message) && !settings.compatFallbacks.maxTokensToMaxCompletion) {
    settings.compatFallbacks.maxTokensToMaxCompletion = true;
    return switchMaxField("max_completion_tokens");
  }
  if (/ignore_eos/.test(message) && !settings.disableIgnoreEos) {
    settings.disableIgnoreEos = true;
    pushCompatibilityWarning(pickText("服务端拒绝 ignore_eos，已自动移除后重试。", "Server rejected ignore_eos; removed and retried."));
    return true;
  }
  if (/stream_options|include_usage/.test(message) && !settings.disableStreamOptionsIncludeUsage) {
    settings.disableStreamOptionsIncludeUsage = true;
    pushCompatibilityWarning(pickText("服务端拒绝 stream_options.include_usage，已自动移除后重试。", "Server rejected stream_options.include_usage; removed and retried."));
    return true;
  }
  if (/chat_template_kwargs|enable_thinking|reasoning_effort|\breasoning\b|thinking/.test(message) && !settings.disableReasoningPatch) {
    settings.disableReasoningPatch = true;
    pushCompatibilityWarning(pickText("服务端拒绝自动思考控制参数，已移除该补丁后重试。", "Server rejected reasoning-control patch; removed and retried."));
    return true;
  }
  if (/\bstore\b/.test(message) && isOpenAiResponsesEndpoint(settings) && !settings.disableResponsesStore) {
    settings.disableResponsesStore = true;
    pushCompatibilityWarning(pickText("服务端拒绝 Responses API 的 store 参数，已移除后重试。", "Server rejected Responses API store parameter; removed and retried."));
    return true;
  }
  if (/\bthink\b/.test(message) && isOllamaNativeChatEndpoint(settings) && !settings.disableOllamaThink) {
    settings.disableOllamaThink = true;
    pushCompatibilityWarning(pickText("Ollama 服务端拒绝 think 参数，已移除后重试。", "Ollama rejected think parameter; removed and retried."));
    return true;
  }
  if (/\btop_p\b/.test(message) && !settings.disableStrictTopP) {
    settings.disableStrictTopP = true;
    pushCompatibilityWarning(pickText("服务端拒绝 top_p，已移除 top_p=1 后重试。", "Server rejected top_p; removed and retried."));
    return true;
  }
  if (/cache_salt/.test(message) && !settings.disableCacheSalt) {
    settings.disableCacheSalt = true;
    pushCompatibilityWarning(pickText("服务端拒绝 cache_salt，已回退到仅文本防缓存。", "Server rejected cache_salt; fell back to text prefix only."));
    return true;
  }
  return false;
}

// === Server-Side Token Counting ===
async function countPromptTokensWithServer(settings, sharedPrompt, preferredMode, parentSignal) {
  if (parentSignal?.aborted) return null;
  if ((preferredMode === "responses_input_tokens" || isOpenAiResponsesEndpoint(settings)) && state.capabilityProbe?.capabilities?.responsesInputTokens && !isOllamaNativeChatEndpoint(settings)) {
    const counted = await countResponsesInputTokens(settings, sharedPrompt, parentSignal);
    if (counted != null) return counted;
  }
  if (preferredMode === "render" && state.capabilityProbe?.capabilities?.chatRenderTokenIds && !isOllamaNativeChatEndpoint(settings)) {
    const rendered = await countRenderedChatTokens(settings, sharedPrompt, parentSignal);
    if (rendered != null) return rendered;
  }
  if ((preferredMode === "messages_count" || state.capabilityProbe?.capabilities?.messagesCountTokens) && !isOllamaNativeChatEndpoint(settings)) {
    const counted = await countMessagesTokens(settings, sharedPrompt, parentSignal);
    if (counted != null) return counted;
  }
  if (state.capabilityProbe?.capabilities?.tokenize) {
    return countRawPromptTokens(settings, sharedPrompt, parentSignal);
  }
  return null;
}

async function countResponsesInputTokens(settings, sharedPrompt, parentSignal) {
  try {
    const body = {
      model: settings.manualModel || els["selected-model"].value,
      input: sharedPrompt.userPrompt
    };
    if (sharedPrompt.systemPrompt) body.instructions = sharedPrompt.systemPrompt;
    const response = await postCapabilityJson(settings, "/v1/responses/input_tokens", body, parentSignal);
    return extractTokenCountFromPayload(response);
  } catch (error) {
    return null;
  }
}

async function countMessagesTokens(settings, sharedPrompt, parentSignal) {
  try {
    const body = {
      model: settings.manualModel || els["selected-model"].value,
      messages: [{ role: "user", content: sharedPrompt.userPrompt }]
    };
    if (sharedPrompt.systemPrompt) body.system = sharedPrompt.systemPrompt;
    const response = await postCapabilityJson(settings, "/v1/messages/count_tokens", body, parentSignal);
    return extractTokenCountFromPayload(response);
  } catch (error) {
    return null;
  }
}

async function countRenderedChatTokens(settings, sharedPrompt, parentSignal) {
  try {
    const renderSettings = isOpenAiResponsesEndpoint(settings)
      ? { ...settings, completionEndpoint: DEFAULT_COMPLETION_ENDPOINT }
      : settings;
    const body = buildRequestBody(renderSettings, sharedPrompt, getRequestBodyContext());
    body.stream = false;
    delete body.stream_options;
    const response = await postCapabilityJson(settings, "/v1/chat/completions/render", body, parentSignal);
    const tokenIds = response?.token_ids || response?.prompt_token_ids || response?.input_ids;
    return Array.isArray(tokenIds) ? tokenIds.length : null;
  } catch (error) {
    return null;
  }
}

async function countRawPromptTokens(settings, sharedPrompt, parentSignal) {
  try {
    const source = [sharedPrompt.systemPrompt, sharedPrompt.userPrompt].filter(Boolean).join("\n");
    const response = await postCapabilityJson(settings, "/tokenize", {
      model: settings.manualModel || els["selected-model"].value,
      prompt: source
    }, parentSignal);
    return extractTokenCountFromPayload(response);
  } catch (error) {
    return null;
  }
}

function extractTokenCountFromPayload(payload) {
  if (!payload || typeof payload !== "object") return null;
  const directCandidate = payload.count ?? payload.token_count ?? payload.num_tokens ?? payload.input_tokens ?? payload.prompt_tokens;
  if (directCandidate != null && directCandidate !== "") {
    const directCount = Number(directCandidate);
    if (Number.isFinite(directCount)) return Math.max(0, directCount);
  }
  for (const tokens of [payload.tokens, payload.token_ids, payload.input_ids, payload.ids]) {
    if (Array.isArray(tokens)) return tokens.length;
  }
  return null;
}

async function postCapabilityJson(settings, endpoint, body, parentSignal) {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), CAPABILITY_PROBE_TIMEOUT_MS);
  const onParentAbort = () => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) controller.abort();
    else parentSignal.addEventListener("abort", onParentAbort, { once: true });
  }
  try {
    const response = await fetch(joinUrl(settings.baseUrl, endpoint), {
      method: "POST",
      headers: buildHeaders(settings, false),
      body: JSON.stringify(body || {}),
      signal: controller.signal
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${trimText(text, 180)}`);
    return text ? JSON.parse(text) : {};
  } finally {
    window.clearTimeout(timeoutId);
    if (parentSignal) parentSignal.removeEventListener("abort", onParentAbort);
  }
}

function updatePromptCalibration(result) {
  if (!result || result.status === "error" || !result.estimatedInput || !result.inputTokens) return;
  const ratio = result.inputTokens / result.estimatedInput;
  if (!Number.isFinite(ratio) || ratio < 0.25 || ratio > 8) return;
  state.promptCalibration = state.promptCalibration
    ? (state.promptCalibration * 0.6) + (ratio * 0.4)
    : ratio;
}

// === Progress & Timers ===
function renderProgress(activeBatch, completedCount, totalCount) {
  const total = totalCount ?? state.plan.length ?? 0;
  const completed = completedCount ?? state.results.length;
  const safeMax = Math.max(total, 1);
  const safeValue = Math.min(completed, total);
  const percent = total > 0 ? `${(safeValue / safeMax) * 100}%` : "0%";
  els["progress-wrap"]?.classList.toggle("is-running", Boolean(state.isRunning && total > 0));
  els["progress-numbers"].textContent = `${completed} / ${total}`;
  if (els["progress-bar"]) {
    els["progress-bar"].setAttribute("aria-valuemax", String(safeMax));
    els["progress-bar"].setAttribute("aria-valuenow", String(safeValue));
  }
  if (els["progress-bar-fill"]) {
    els["progress-bar-fill"].style.setProperty("--progress-percent", percent);
    els["progress-bar-fill"].classList.toggle("is-empty", !(total > 0 && safeValue > 0));
  }
  if (!total) {
    els["progress-label"].textContent = t("progressNone");
    els["current-batch-hint"].textContent = t("currentCaseIdle");
    return;
  }
  els["progress-label"].textContent = state.isRunning ? t("progressDone", { count: completed }) : t("progressAccumulated", { count: completed });
  els["current-batch-hint"].textContent = activeBatch
    ? t("currentCaseActive", { value: describeBatch(activeBatch) })
    : completed === total ? t("currentCaseDone") : t("currentCaseWaiting");
}

function renderRunTiming() {
  els["run-start-time"].textContent = state.runStartedAt ? formatDateTime(state.runStartedAt) : "-";
  if (!state.runStartedAt) {
    els["run-elapsed-time"].textContent = "-";
    return;
  }
  const endTime = state.isRunning ? Date.now() : (state.runFinishedAt || Date.now());
  els["run-elapsed-time"].textContent = formatElapsedClock(Math.max(0, endTime - state.runStartedAt));
}

function startRunTimingTicker() {
  stopRunTimingTicker();
  state.runTimerId = window.setInterval(() => {
    if (state.isRunning) renderRunTiming();
  }, 1000);
}

function stopRunTimingTicker() {
  if (state.runTimerId != null) {
    window.clearInterval(state.runTimerId);
    state.runTimerId = null;
  }
}

function startServerMetricsTicker(settings) {
  stopServerMetricsTicker();
  if (!state.capabilityProbe?.capabilities?.metrics) return;
  const tick = async () => {
    if (!state.isRunning || state.metricsSamplingInFlight) return;
    state.metricsSamplingInFlight = true;
    try {
      await sampleServerMetrics(settings, false);
    } finally {
      state.metricsSamplingInFlight = false;
    }
  };
  state.metricsTimerId = window.setInterval(tick, 1500);
}

function stopServerMetricsTicker() {
  if (state.metricsTimerId != null) {
    window.clearInterval(state.metricsTimerId);
    state.metricsTimerId = null;
  }
  state.metricsSamplingInFlight = false;
}

function describeBatch(batch) {
  const modeText = batch.mode === "single" ? t("concurrencySingle") : pickText("并发", "Concurrent");
  return pickText(
    `${modeText} / 输入 ${batch.targetInput} / 并发 ${batch.concurrency}`,
    `${modeText} / Input ${batch.targetInput} / Concurrency ${batch.concurrency}`
  );
}

// === Summary, Baseline Panel, Hardware & Results Table ===
function renderSummary() {
  const summary = computeRunSummaryMetrics(state.results, state.requestDetails);
  const totalBatches = state.plan.length;
  const strictComparable = (els["strict-comparable"]?.value || "on") === "on";
  const compatibilityNote = state.compatibilityWarnings?.length
    ? pickText(` 参数已自动降级 ${state.compatibilityWarnings.length} 项。`, ` ${state.compatibilityWarnings.length} parameter fallback(s) applied.`)
    : "";

  els["summary-batches"].textContent = `${summary.completedBatches} / ${totalBatches}`;
  els["summary-batches-note"].textContent = totalBatches
    ? pickText(
      `已执行 ${summary.completedBatches} 个 case，剩余 ${Math.max(totalBatches - summary.completedBatches, 0)} 个。${strictComparable ? "严格可比已开启。" : "允许近似统计。"}${compatibilityNote}`,
      `${summary.completedBatches} completed, ${Math.max(totalBatches - summary.completedBatches, 0)} remaining.${strictComparable ? " Strict comparability on." : " Approximate stats allowed."}${compatibilityNote}`
    )
    : t("summaryNone");

  els["summary-success-rate"].textContent = `${formatNumber(summary.successRate, 1)}%`;
  els["summary-success-note"].textContent = pickText(
    `${summary.successRequests} / ${summary.totalRequests} 成功；严格可比 ${summary.comparableCount} / ${summary.successRequests}。`,
    `${summary.successRequests} / ${summary.totalRequests} succeeded; strictly comparable ${summary.comparableCount} / ${summary.successRequests}.`
  );

  els["summary-peak-prefill"].textContent = summary.peakPrefill
    ? `${formatNumber(summary.peakPrefill.value, 1)} tok/s`
    : "-";
  els["summary-peak-prefill-note"].textContent = summary.peakPrefill
    ? pickText(
      `峰值出现在 并发 ${summary.peakPrefill.row.concurrency} @ ${formatTokenCountCompact(summary.peakPrefill.row.targetInput)} 输入。`,
      `Peak at C${summary.peakPrefill.row.concurrency} @ ${formatTokenCountCompact(summary.peakPrefill.row.targetInput)} input.`
    )
    : pickText("所有成功 case 中的最高并发 Prefill 吞吐。", "Highest observed concurrent prefill throughput across completed cases.");

  els["summary-peak-decode"].textContent = summary.peakDecode
    ? `${formatNumber(summary.peakDecode.value, 1)} tok/s`
    : "-";
  els["summary-peak-decode-note"].textContent = summary.peakDecode
    ? (summary.bestSingleDecode
      ? pickText(
        `峰值 并发 ${summary.peakDecode.row.concurrency} @ ${formatTokenCountCompact(summary.peakDecode.row.targetInput)} · 单并发最优 ${formatNumber(summary.bestSingleDecode.value, 1)} tok/s`,
        `Peak C${summary.peakDecode.row.concurrency} @ ${formatTokenCountCompact(summary.peakDecode.row.targetInput)} · Best C1 ${formatNumber(summary.bestSingleDecode.value, 1)} tok/s`
      )
      : pickText(
        `峰值出现在 并发 ${summary.peakDecode.row.concurrency} @ ${formatTokenCountCompact(summary.peakDecode.row.targetInput)} 输入。`,
        `Peak at C${summary.peakDecode.row.concurrency} @ ${formatTokenCountCompact(summary.peakDecode.row.targetInput)} input.`
      ))
    : pickText("最高并发 Decode 吞吐，并附带单并发最优 Decode。", "Highest concurrent decode throughput plus best single-thread decode.");

  els["summary-single-ttft"].textContent = summary.ttftP50Ms == null ? "-" : formatDurationSeconds(summary.ttftP50Ms);
  els["summary-single-note"].textContent = summary.comparableCount
    ? `TTFT P95 ${renderDurationOrDash(summary.ttftP95Ms)} · TPOT P50 ${renderTpotOrDash(summary.tpotP50Ms)} (n=${summary.comparableCount})`
    : pickText("需要成功的流式 token 与准确 usage 才能计算 TTFT / TPOT。", "Requires streamed tokens and exact usage for TTFT / TPOT.");

  els["summary-parallel-throughput"].textContent = summary.outputThroughput == null
    ? "-"
    : `${formatNumber(summary.outputThroughput, 1)} tok/s`;
  els["summary-parallel-note"].textContent = summary.successRequests
    ? `Req/s ${renderNumberOrDash(summary.requestThroughput, 2)} · Total tok/s ${renderNumberOrDash(summary.totalTokenThroughput, 1)} · E2EL P50 ${renderDurationOrDash(summary.e2elP50Ms)}`
    : pickText("基于全部已完成 case 的 output tokens / 纯执行耗时。", "Computed from completed cases' output tokens divided by wall-clock time.");
}

function renderBaselinePanel() {
  const panel = els["baseline-panel"];
  const clearBtn = els["clear-baseline"];
  if (!panel) return;
  const baseline = state.baselineReport;
  if (!baseline) {
    panel.hidden = true;
    if (clearBtn) clearBtn.hidden = true;
    return;
  }

  panel.hidden = false;
  if (clearBtn) clearBtn.hidden = false;
  const comparison = computeBaselineComparison(state.results, baseline);
  els["baseline-title"].textContent = pickText(`A/B 基线对比：${baseline.label}`, `A/B Baseline Comparison: ${baseline.label}`);
  els["baseline-meta"].textContent = comparison && comparison.matchedCount > 0
    ? pickText(
      `已匹配 ${comparison.matchedCount} 个相同（并发 × 输入长度）case；图表虚线为基线曲线，正/负百分比表示当前相对基线的变化。`,
      `Matched ${comparison.matchedCount} (concurrency × input length) case(s). Dashed chart lines show the baseline; percentages show current vs baseline delta.`
    )
    : pickText(
      `已加载基线（共 ${baseline.results.length} 个 case），图表已以虚线叠加；跑完相同并发与输入档位后将自动计算 A/B 差异百分比。`,
      `Baseline loaded (${baseline.results.length} cases) and overlaid as dashed curves. Complete matching cases to view A/B percentage deltas.`
    );

  const formatDelta = (pct, higherIsBetter) => {
    if (pct == null || !Number.isFinite(pct)) return { text: "-", cls: "" };
    const sign = pct > 0 ? "+" : "";
    const isGood = higherIsBetter ? pct > 0.5 : pct < -0.5;
    const isBad = higherIsBetter ? pct < -0.5 : pct > 0.5;
    return {
      text: `${sign}${formatNumber(pct, 1)}%`,
      cls: isGood ? "delta-good" : isBad ? "delta-bad" : ""
    };
  };

  const cards = [
    { label: "Prefill tok/s", ...formatDelta(comparison?.prefillDeltaPct, true), hint: pickText("越高越好", "Higher is better") },
    { label: "Decode tok/s", ...formatDelta(comparison?.decodeDeltaPct, true), hint: pickText("越高越好", "Higher is better") },
    { label: "TTFT P50", ...formatDelta(comparison?.ttftP50DeltaPct, false), hint: pickText("越低越好", "Lower is better") },
    { label: "E2EL P50", ...formatDelta(comparison?.e2elP50DeltaPct, false), hint: pickText("越低越好", "Lower is better") }
  ];

  els["baseline-delta-grid"].innerHTML = cards.map((card) => `
    <div class="baseline-delta-card">
      <small>${escapeHtml(card.label)}</small>
      <strong class="${card.cls}">${escapeHtml(card.text)}</strong>
      <span>${escapeHtml(card.hint)}</span>
    </div>
  `).join("");
}

function renderHardwareSummary() {
  els["hardware-summary-system"].textContent = els["system-info"]?.value.trim() || t("unitNotSet");
  els["hardware-summary-cpu"].textContent = els["cpu-info"]?.value.trim() || t("unitNotSet");
  els["hardware-summary-memory"].textContent = resolveMemorySummary() || t("unitNotSet");
  els["hardware-summary-gpu"].textContent = resolveGpuSummary() || t("unitNotSet");
  els["hardware-summary-framework"].textContent = mergeFrameworkDisplayValue(els["framework-info"]?.value.trim(), state.frameworkHint) || t("unitNotSet");
  els["hardware-summary-features"].textContent = getFeatureSummaryDisplayValue();
}

function resolveGpuSummary() {
  const gpuName = String(els["gpu-info"]?.value || "").trim();
  const gpuLink = String(els["gpu-link"]?.value || "").trim();
  if (!gpuName) return "";
  return gpuLink ? `${gpuName} · ${gpuLink}` : gpuName;
}

function syncMemorySummary() {
  if (!els["memory-info"]) return "";
  const computed = resolveStructuredMemorySummary();
  if (computed) {
    els["memory-info"].value = computed;
    els["memory-info"].dataset.source = "computed";
    return computed;
  }
  const detectedValue = String(els["memory-info"].dataset.detectedValue || "").trim();
  if (detectedValue) {
    els["memory-info"].value = detectedValue;
    els["memory-info"].dataset.source = "detected";
    return detectedValue;
  }
  if (els["memory-info"].dataset.source === "computed") {
    els["memory-info"].value = "";
    els["memory-info"].dataset.source = "";
  }
  return els["memory-info"].value.trim();
}

function resolveMemorySummary() {
  return resolveStructuredMemorySummary()
    || String(els["memory-info"]?.dataset.detectedValue || "").trim()
    || els["memory-info"]?.value.trim()
    || "";
}

function resolveStructuredMemorySummary() {
  const normalized = String(els["memory-preset"]?.value || "").trim();
  if (!normalized || !normalized.includes("|")) return "";
  const [unitText, spec] = normalized.split("|");
  const unitGb = Number(unitText);
  const count = Number(els["memory-count"]?.value);
  if (!Number.isFinite(unitGb) || unitGb <= 0 || !spec || !Number.isFinite(count) || count <= 0) return "";
  const roundedCount = Math.round(count);
  return `${formatInteger(roundedCount)} x ${formatInteger(unitGb)} GB ${spec} = ${formatInteger(unitGb * roundedCount)} GB`;
}

function mergeFrameworkDisplayValue(inputValue, hintValue) {
  const manual = String(inputValue || "").trim();
  const hint = String(hintValue || "").trim();
  if (!manual) return hint;
  if (!hint) return manual;
  if (manual.toLowerCase() === hint.toLowerCase()) return manual;
  if (hint.toLowerCase().startsWith(manual.toLowerCase()) && hint.length > manual.length) return hint;
  return manual;
}

function refreshResultActionButtons() {
  const hasResults = state.results.length > 0;
  const hasRequestDetails = state.requestDetails.length > 0;
  const blocked = state.isRunning;
  els["export-csv"].disabled = blocked || !hasResults;
  els["export-json"].disabled = blocked || !hasResults;
  els["export-details"].disabled = blocked || !hasRequestDetails;
  els["copy-summary"].disabled = blocked || !hasResults;
  els["share-snapshot"].disabled = blocked || !hasResults;
}

function getAllActiveConcurrencies() {
  return [
    ...state.results.map((item) => item.concurrency),
    ...((state.baselineReport?.results || []).map((item) => item.concurrency))
  ];
}

function renderResults() {
  const rows = state.results;
  if (!rows.length) {
    els["results-body"].innerHTML = `<tr><td colspan="16" class="chart-empty">${escapeHtml(t("chartNoResults"))}</td></tr>`;
    refreshResultActionButtons();
    return;
  }

  const allConcurrencies = getAllActiveConcurrencies();
  const isLightTheme = document.body.dataset.theme === "light";

  els["results-body"].innerHTML = rows.map((row) => {
    const errorText = summarizeRowIssue(row);
    const color = resolveConcurrencyColor(row.concurrency, allConcurrencies);
    const tone = buildConcurrencyToneFromColor(color, isLightTheme);
    const concLabel = formatConcurrencyLabel(row.concurrency, { compact: state.resolvedLanguage === "en" });
    return `
      <tr>
        <td>#${row.batchId}</td>
        <td>${renderRoundSummary(row)}</td>
        <td><span class="mode-chip" style="background:${tone.fill};color:${tone.text};border-color:${tone.stroke};box-shadow: inset 0 1px 0 rgba(255,255,255,0.04), 0 8px 18px ${tone.shadow};"><i class="chip-dot" style="background:${tone.dot};"></i>${escapeHtml(concLabel)}</span></td>
        <td>${formatInteger(row.targetInput)}</td>
        <td>${renderNumberOrDash(row.inputTokens, 1)}</td>
        <td>${renderNumberOrDash(row.outputTokens, 1)}</td>
        <td>${renderNumberOrDash(row.observedPrefillThroughput, 1)}</td>
        <td>${renderNumberOrDash(row.requestThroughput, 2)}</td>
        <td>${renderNumberOrDash(row.observedDecodeThroughput, 1)}</td>
        <td>${renderNumberOrDash(row.totalTokenThroughput, 1)}</td>
        <td>${renderDurationOrDash(row.ttftP50Ms)}</td>
        <td>${renderDurationOrDash(row.ttftP95Ms)}</td>
        <td>${renderTpotOrDash(row.tpotP50Ms)}</td>
        <td>${renderDurationOrDash(row.e2elP50Ms)}</td>
        <td>${renderStatusChip(row)}</td>
        <td class="mono">${escapeHtml(errorText)}</td>
      </tr>
    `;
  }).join("");
  refreshResultActionButtons();
}

function renderRoundSummary(row) {
  const roundCount = row.roundCount || 1;
  const requestedRoundCount = Math.max(roundCount, row.requestedRoundCount || roundCount);
  const countText = requestedRoundCount > roundCount ? `${roundCount}/${requestedRoundCount}` : String(roundCount);
  if (roundCount <= 1 && requestedRoundCount <= 1) return countText;
  const cvText = row.throughputCv == null ? "" : ` · CV ${formatNumber(row.throughputCv * 100, 1)}%`;
  return `<span class="mono">${countText}${cvText}</span>`;
}

function renderStatusChip(row) {
  const label = row.status === "success"
    ? t("resultSuccess", { success: row.successCount, total: row.requestCount })
    : row.status === "partial"
      ? t("resultPartial", { success: row.successCount, total: row.requestCount })
      : t("resultFailed");
  const diagnostics = buildResultDiagnostics(row).join(" | ") || "-";
  const title = pickText(`状态：${label}\n诊断：${diagnostics}`, `Status: ${label}\nDiagnostics: ${diagnostics}`);
  return `<span class="result-chip ${row.status}" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}" tabindex="0">${escapeHtml(label)}</span>`;
}

function formatConcurrencyLabel(concurrency, options) {
  const compact = Boolean(options?.compact);
  const numeric = formatInteger(concurrency);
  if (state.resolvedLanguage === "en" && compact) return numeric;
  return Number(concurrency) === 1 ? t("concurrencySingle") : t("concurrencyParallel", { count: numeric });
}

function summarizeRowIssue(row) {
  if (row.errors?.length) {
    return trimText(row.errors.map((item) => localizeKnownErrorText(item)).join(" | "), 180);
  }
  if (row.warmupWarning) {
    return trimText(pickText(`Warmup 警告：${row.warmupWarning}`, `Warmup warning: ${row.warmupWarning}`), 180);
  }
  const diag = buildResultDiagnostics(row).filter((item) => item !== pickText("正常", "ok") && !item.startsWith("小样本") && !item.startsWith("small sample"));
  if (diag.length) {
    return trimText(diag.join(" | "), 180);
  }
  return "-";
}

// === Charts ===
function renderCharts() {
  const allConcurrencies = getAllActiveConcurrencies();
  const baselineResults = state.baselineReport?.results || [];
  const baselineLabel = state.baselineReport?.shortTag || pickText("基线", "Base");
  const configs = [
    {
      chartId: "prefill-throughput-chart",
      legendId: "prefill-throughput-legend",
      metricGetter: (item) => item.observedPrefillThroughput,
      yLabel: "Prefill tok/s",
      emptyText: pickText("执行后显示不同并发下的 prefill 吞吐量。", "Run the benchmark to populate prefill throughput."),
      startAtZero: true
    },
    {
      chartId: "decode-throughput-chart",
      legendId: "decode-throughput-legend",
      metricGetter: (item) => item.observedDecodeThroughput,
      yLabel: "Decode tok/s",
      emptyText: pickText("执行后显示不同并发下的 decode 吞吐量。", "Run the benchmark to populate decode throughput."),
      startAtZero: true
    },
    {
      chartId: "prefill-latency-chart",
      legendId: "prefill-latency-legend",
      metricGetter: (item) => item.ttftP95Ms == null ? null : item.ttftP95Ms / 1000,
      yLabel: "TTFT P95 s",
      emptyText: pickText("执行后显示不同并发下的 TTFT P95。", "Run the benchmark to populate TTFT P95."),
      startAtZero: false
    },
    {
      chartId: "first-token-latency-chart",
      legendId: "first-token-latency-legend",
      metricGetter: (item) => item.e2elP95Ms == null ? null : item.e2elP95Ms / 1000,
      yLabel: "E2EL P95 s",
      emptyText: pickText("执行后显示不同并发下的 E2EL P95。", "Run the benchmark to populate E2EL P95."),
      startAtZero: false
    }
  ];

  configs.forEach((cfg) => {
    const { categories, series } = buildChartSeriesData({
      currentResults: state.results,
      baselineResults,
      baselineLabel,
      metricGetter: cfg.metricGetter,
      allConcurrencies
    });
    renderChartLegend(cfg.legendId, series);
    if (!series.length) {
      els[cfg.chartId].innerHTML = `<div class="chart-empty">${escapeHtml(cfg.emptyText)}</div>`;
      return;
    }
    els[cfg.chartId].innerHTML = buildLineChartSvg(series, t("chartXLabel"), cfg.yLabel, categories, {
      startAtZero: cfg.startAtZero
    });
  });
}

function renderChartLegend(legendId, series) {
  if (!els[legendId]) return;
  if (!series.length) {
    els[legendId].innerHTML = "";
    return;
  }
  els[legendId].innerHTML = series.map((item) => {
    const cls = item.isBaseline ? ' class="is-dashed"' : "";
    const style = item.isBaseline ? `color:${item.color};` : `background:${item.color};`;
    return `<span data-baseline="${item.isBaseline ? "1" : "0"}"><i${cls} style="${style}"></i>${escapeHtml(item.name)}</span>`;
  }).join("");
}

// === Exports & Baseline Import ===
function buildCurrentRunMetadata() {
  return {
    model: getEffectiveModelName(),
    framework: els["hardware-summary-framework"]?.textContent || "",
    gpu: els["hardware-summary-gpu"]?.textContent || "",
    features: els["hardware-summary-features"]?.textContent || "",
    promptMode: els["prompt-mode"]?.value || "realistic",
    targetOutput: Number(els["target-output"]?.value) || null
  };
}

function exportCsv() {
  if (state.isRunning || !state.results.length) return;
  const csv = buildCaseResultsCsv(state.results, buildCurrentRunMetadata());
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  downloadBlob(blob, `llm-api-benchmark-${timestamp}.csv`);
}

function exportRequestDetails() {
  if (state.isRunning || !state.requestDetails.length) return;
  const csv = buildRequestDetailsCsv(state.requestDetails, buildCurrentRunMetadata());
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  downloadBlob(blob, `llm-api-benchmark-request-details-${timestamp}.csv`);
}

function exportJsonReport() {
  if (state.isRunning || !state.results.length) return;
  const payload = buildJsonReportPayload({
    runConfig: {
      model: getEffectiveModelName(),
      endpointProfile: els["endpoint-profile"]?.value || "openai",
      completionEndpoint: els["completion-endpoint"]?.value.trim() || DEFAULT_COMPLETION_ENDPOINT,
      startTokens: Number(els["start-tokens"]?.value) || null,
      growthFactor: Number(els["growth-factor"]?.value) || null,
      maxTokens: Number(els["max-tokens"]?.value) || null,
      targetOutput: Number(els["target-output"]?.value) || null,
      concurrencyList: els["concurrency-list"]?.value.trim() || "",
      repeatRounds: Number(els["repeat-rounds"]?.value) || 1,
      requestsPerRound: Number(els["requests-per-round"]?.value) || 0,
      warmupRequests: Number(els["warmup-requests"]?.value) || 0,
      requestRate: Number(els["request-rate"]?.value) || 0,
      promptMode: els["prompt-mode"]?.value || "realistic",
      ignoreEosMode: els["ignore-eos-mode"]?.value || "auto",
      cacheBustMode: els["cache-bust-mode"]?.value || "on",
      strictComparable: (els["strict-comparable"]?.value || "on") === "on"
    },
    hardware: {
      system: els["hardware-summary-system"]?.textContent || "",
      cpu: els["hardware-summary-cpu"]?.textContent || "",
      memory: els["hardware-summary-memory"]?.textContent || "",
      gpu: els["hardware-summary-gpu"]?.textContent || "",
      framework: els["hardware-summary-framework"]?.textContent || "",
      features: getCombinedFeatureDisplayValues()
    },
    capabilitySummary: {
      framework: state.capabilityProbe?.framework || "Unknown",
      frameworkVersion: state.capabilityProbe?.frameworkVersion || "",
      tokenCountMode: state.capabilityProbe?.tokenCountMode || "heuristic"
    },
    results: state.results,
    requestDetails: state.requestDetails,
    runStartedAt: state.runStartedAt,
    runFinishedAt: state.runFinishedAt
  });
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  downloadBlob(blob, `llm-api-benchmark-report-${timestamp}.json`);
}

async function handleBaselineFileImport(event) {
  const file = event?.target?.files?.[0];
  if (event?.target) {
    event.target.value = "";
  }
  if (!file) return;
  try {
    const text = await file.text();
    const report = parseBaselineReportJson(text, file.name);
    state.baselineReport = report;
    renderBaselinePanel();
    renderResults();
    renderCharts();
    setStatusState("baselineLoaded", { label: report.label });
  } catch (error) {
    setStatusState("baselineFailed", { message: formatError(error) });
  }
}

function clearBaselineReport() {
  state.baselineReport = null;
  renderBaselinePanel();
  renderResults();
  renderCharts();
}

async function copySummary() {
  if (state.isRunning || !state.results.length) return;
  const s = computeRunSummaryMetrics(state.results, state.requestDetails);
  const totalBatches = state.plan.length || s.completedBatches;
  const diagnostics = dedupeFeatureList(state.results.flatMap((item) => buildResultDiagnostics(item)))
    .filter((item) => item !== pickText("正常", "ok"))
    .slice(0, 5);
  const summary = [
    pickText(`模型: ${getEffectiveModelName() || "-"}`, `Model: ${getEffectiveModelName() || "-"}`),
    pickText(`Case 进度: ${s.completedBatches}/${totalBatches}`, `Case Progress: ${s.completedBatches}/${totalBatches}`),
    pickText(`请求成功: ${s.successRequests}/${s.totalRequests}`, `Successful Requests: ${s.successRequests}/${s.totalRequests}`),
    pickText(`严格可比请求: ${s.comparableCount}/${s.successRequests || 0}`, `Strictly Comparable: ${s.comparableCount}/${s.successRequests || 0}`),
    `Peak Prefill tok/s: ${s.peakPrefill ? `${formatNumber(s.peakPrefill.value, 1)} tok/s (C${s.peakPrefill.row.concurrency}@${formatTokenCountCompact(s.peakPrefill.row.targetInput)})` : "-"}`,
    `Peak Decode tok/s: ${s.peakDecode ? `${formatNumber(s.peakDecode.value, 1)} tok/s (C${s.peakDecode.row.concurrency}@${formatTokenCountCompact(s.peakDecode.row.targetInput)})` : "-"}`,
    `Best C1 Decode tok/s: ${s.bestSingleDecode ? `${formatNumber(s.bestSingleDecode.value, 1)} tok/s` : "-"}`,
    `TTFT P50 / P95: ${renderDurationOrDash(s.ttftP50Ms)} / ${renderDurationOrDash(s.ttftP95Ms)}`,
    `TPOT P50: ${renderTpotOrDash(s.tpotP50Ms)}`,
    `E2EL P50: ${renderDurationOrDash(s.e2elP50Ms)}`,
    `Req/s: ${renderNumberOrDash(s.requestThroughput, 2)} · Total output tok/s: ${renderNumberOrDash(s.outputThroughput, 1)}`,
    pickText(`推理框架: ${els["hardware-summary-framework"].textContent || "未设置"}`, `Framework: ${els["hardware-summary-framework"].textContent || "Not set"}`),
    `GPU: ${els["hardware-summary-gpu"].textContent || t("unitNotSet")}`,
    `Feature: ${els["hardware-summary-features"].textContent || t("featureNotAnnotated")}`,
    pickText(`诊断: ${diagnostics.length ? diagnostics.join(" | ") : "正常"}`, `Diagnostics: ${diagnostics.length ? diagnostics.join(" | ") : "ok"}`)
  ].join("\n");

  try {
    await navigator.clipboard.writeText(summary);
    setStatusState("summaryCopied");
  } catch (error) {
    setStatusState("summaryCopyFailed");
  }
}

// === Snapshot Export ===
function getLegendItemsFromDom(legendId) {
  const root = els[legendId];
  if (!root) return [];
  return Array.from(root.querySelectorAll("span")).map((item) => {
    const bar = item.querySelector("i");
    const isBaseline = item.dataset.baseline === "1";
    return {
      label: (item.textContent || "").trim(),
      color: (isBaseline ? bar?.style?.color : (bar?.style?.background || bar?.style?.backgroundColor)) || "#59d4ff",
      isBaseline
    };
  });
}

function embedChartSvg(chartId, x, y, width, height) {
  const node = els[chartId]?.querySelector("svg");
  if (!node) {
    return `<text x="${x + width / 2}" y="${y + height / 2}" fill="#8aa1bf" font-size="14" text-anchor="middle">${escapeHtml(pickText("暂无图表", "No chart yet"))}</text>`;
  }
  const raw = new XMLSerializer().serializeToString(node);
  return raw.replace(/<svg\b([^>]*)>/, (match, attrs) => {
    const cleaned = attrs.replace(/\swidth="[^"]*"/, "").replace(/\sheight="[^"]*"/, "");
    return `<svg${cleaned} x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid meet">`;
  });
}

async function shareSnapshot() {
  if (state.isRunning || !state.results.length) return;
  const button = els["share-snapshot"];
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = pickText("导出中...", "Exporting...");
  setStatusState("snapshotExporting");

  try {
    const width = 880;
    const maxInput = formatTokenCountCompact(Number(els["max-tokens"].value) || 0) || (els["max-tokens"].value.trim() || "-");
    const targetOutput = els["target-output"].value.trim() || "-";
    const testConfigNote = pickText(
      `并发 ${els["concurrency-list"].value.trim() || "-"} · 轮数 ${els["repeat-rounds"].value || "1"} · 模式 ${els["prompt-mode"].value || "realistic"}`,
      `Conc ${els["concurrency-list"].value.trim() || "-"} · Rounds ${els["repeat-rounds"].value || "1"} · Mode ${els["prompt-mode"].value || "realistic"}`
    );

    const chartDefs = [
      { title: "Prefill Throughput", note: pickText("活跃 prefill 区间并发吞吐 (tok/s)", "Active-window concurrent prefill throughput (tok/s)"), chartId: "prefill-throughput-chart", legendId: "prefill-throughput-legend" },
      { title: "Decode Throughput", note: pickText("活跃 decode 区间并发吞吐 (tok/s)", "Active-window concurrent decode throughput (tok/s)"), chartId: "decode-throughput-chart", legendId: "decode-throughput-legend" },
      { title: "TTFT P95", note: pickText("首字等待时间 P95 (s)", "Time to first token P95 (s)"), chartId: "prefill-latency-chart", legendId: "prefill-latency-legend" },
      { title: "E2EL P95", note: pickText("端到端总等待时间 P95 (s)", "End-to-end latency P95 (s)"), chartId: "first-token-latency-chart", legendId: "first-token-latency-legend" }
    ].map((c) => ({
      ...c,
      legendItems: getLegendItemsFromDom(c.legendId),
      embedSvg: (x, y, w, h) => embedChartSvg(c.chartId, x, y, w, h)
    }));

    const snapshot = buildShareSnapshotSvgDocument({
      width,
      isLightTheme: document.body.dataset.theme === "light",
      results: state.results,
      requestDetails: state.requestDetails,
      planLength: state.plan.length,
      modelName: getEffectiveModelName(),
      modelContext: getEffectiveModelMaxLength(),
      testConfigValue: `${maxInput} / ${targetOutput} out`,
      testConfigNote,
      strictComparable: (els["strict-comparable"]?.value || "on") === "on",
      hardware: {
        system: els["hardware-summary-system"].textContent,
        cpu: els["hardware-summary-cpu"].textContent,
        memory: els["hardware-summary-memory"].textContent,
        gpu: els["hardware-summary-gpu"].textContent,
        framework: els["hardware-summary-framework"].textContent
      },
      features: getCombinedFeatureDisplayValues(),
      baselineLabel: state.baselineReport?.label || "",
      charts: chartDefs
    });

    const { blob, fileName } = await rasterizeShareSvg(snapshot.svg, width, snapshot.height);
    downloadBlob(blob, fileName);
    const copied = await tryCopyImageToClipboard(blob);
    setStatusState("snapshotExported", { copied });
  } catch (error) {
    setStatusState("snapshotExportFailed", { message: formatError(error) });
  } finally {
    button.textContent = originalText;
    button.disabled = state.isRunning || !state.results.length;
  }
}

async function rasterizeShareSvg(svgMarkup, width, height) {
  const baseScale = Math.min(window.devicePixelRatio || 1.5, 2);
  const pixelBudget = 24000000;
  const safeScale = Math.min(baseScale, Math.sqrt(pixelBudget / Math.max(width * height, 1)));
  const scale = Math.max(1, safeScale);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error(pickText("浏览器无法创建 Canvas 上下文。", "Browser could not create Canvas context."));
  }
  context.scale(scale, scale);
  const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const image = await loadImage(url);
    context.drawImage(image, 0, 0, width, height);
  } finally {
    URL.revokeObjectURL(url);
  }
  const pngBlob = await canvasToBlob(canvas, "image/png");
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  return { blob: pngBlob, fileName: `llm-api-benchmark-snapshot-${timestamp}.png` };
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(pickText("截图渲染失败，请重试。", "Snapshot rendering failed.")));
    image.src = url;
  });
}

function canvasToBlob(canvas, type) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) reject(new Error(pickText("浏览器未能导出 PNG。", "Browser failed to export PNG.")));
      else resolve(blob);
    }, type);
  });
}

async function tryCopyImageToClipboard(blob) {
  if (!window.ClipboardItem || !navigator.clipboard?.write || !isSecureContext) return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
    return true;
  } catch (error) {
    return false;
  }
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// === Environment & Mobile Hints ===
function renderEnvironmentHint() {
  const baseUrl = els["base-url"].value.trim();
  if (!baseUrl) {
    els["environment-hint"].textContent = pickText(
      "若浏览器报跨域或混合内容错误，请确认 API 已放开 CORS，或把本页与 API 放在同源静态服务下访问。",
      "If the browser reports CORS or mixed-content errors, allow CORS on the API or serve this page from the same origin."
    );
    return;
  }
  const normalizedBaseUrl = normalizeBaseUrl(baseUrl);
  const tips = [];
  if (location.protocol === "file:") {
    tips.push(pickText("当前页面以 file:// 打开，目标 API 需要允许 null 源或显式放开 CORS。", "Opened via file://; target API must permit null origin or CORS."));
  }
  if (location.protocol === "https:" && normalizedBaseUrl.startsWith("http://")) {
    tips.push(pickText("当前页面是 https，而 API 是 http，浏览器可能拦截混合内容。", "HTTPS page targeting HTTP API may trigger mixed-content blocking."));
  }
  if (isPotentialPrivateNetworkAccessRisk(normalizedBaseUrl)) {
    tips.push(pickText(
      "当前 API 是私网地址，若从 localhost 或 https 打开，Chrome 可能因 Private Network Access 拦截，需服务端返回 Access-Control-Allow-Private-Network: true。",
      "Private-network API accessed from localhost/HTTPS may trigger Chrome Private Network Access checks."
    ));
  }
  try {
    const concurrencies = parseConcurrencyList(els["concurrency-list"].value);
    if (normalizedBaseUrl.startsWith("http://") && Math.max(...concurrencies) > HTTP1_BROWSER_CONCURRENCY_LIMIT) {
      tips.push(pickText(
        `浏览器对 http:// 同源限制最多 ${HTTP1_BROWSER_CONCURRENCY_LIMIT} 个并发连接，超限并发将在浏览器侧排队。`,
        `Browsers cap plain http:// connections at ${HTTP1_BROWSER_CONCURRENCY_LIMIT} per origin; higher concurrency will queue client-side.`
      ));
    }
  } catch (error) {
    // Ignore invalid concurrency input while editing.
  }
  if (!tips.length) {
    tips.push(pickText("若模型接口正常但测试接口失败，请检查鉴权 header、自定义 endpoint 与附加请求 JSON。", "If models load but completions fail, check auth headers, endpoints, and extra JSON."));
  }
  els["environment-hint"].textContent = tips.join(" ");
}

function isPotentialPrivateNetworkAccessRisk(baseUrl) {
  try {
    const apiUrl = new URL(baseUrl);
    const apiHost = String(apiUrl.hostname || "").trim().toLowerCase();
    const pageHost = String(location.hostname || "").trim().toLowerCase();
    if (!apiHost || !isPrivateIpv4Host(apiHost)) return false;
    if (location.protocol === "file:" || pageHost === apiHost) return false;
    return location.protocol === "https:" || isLocalhostLikeHost(pageHost);
  } catch (error) {
    return false;
  }
}

function isMobileClient() {
  const userAgent = navigator.userAgent || "";
  const platform = navigator.userAgentData?.platform || navigator.platform || "";
  const userAgentMobile = navigator.userAgentData?.mobile === true;
  const matchesMobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(userAgent);
  const coarseCompactViewport = Boolean(
    window.matchMedia && window.matchMedia("(pointer: coarse)").matches && window.matchMedia("(max-width: 900px)").matches
  );
  const hasDesktopPrecisionPointer = Boolean(
    window.matchMedia && window.matchMedia("(hover: hover)").matches && window.matchMedia("(pointer: fine)").matches
  );
  const appleTouchTablet = /Mac/i.test(platform) && navigator.maxTouchPoints > 1;
  return Boolean(userAgentMobile || matchesMobileUa || appleTouchTablet || (coarseCompactViewport && !hasDesktopPrecisionPointer));
}

function renderMobileAccessBanner() {
  const banner = els["mobile-access-banner"];
  if (!banner) return;
  const shouldShow = isMobileClient();
  banner.hidden = !shouldShow;
  if (!shouldShow) {
    banner.innerHTML = "";
    return;
  }
  banner.innerHTML = `
    <strong>${escapeHtml(pickText("移动端访问提示", "Mobile Access Notice"))}</strong>
    <p>${pickText(
      `请在电脑端浏览器访问 <a href="https://llm-test.ifaii.com" target="_blank" rel="noopener noreferrer">https://llm-test.ifaii.com</a> 使用，当前工具未对移动端做兼容。`,
      `Please use this tool in a desktop browser at <a href="https://llm-test.ifaii.com" target="_blank" rel="noopener noreferrer">https://llm-test.ifaii.com</a>. Not optimized for mobile.`
    )}</p>
  `;
}
