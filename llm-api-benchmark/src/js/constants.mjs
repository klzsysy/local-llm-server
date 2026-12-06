export const STORAGE_KEY = "llm-api-benchmark-settings-v1";
export const SETTINGS_SCHEMA_VERSION = 7;
export const REPORT_SCHEMA_VERSION = 1;
export const DEFAULT_COMPLETION_ENDPOINT = "/v1/chat/completions";
export const DEFAULT_RESPONSES_ENDPOINT = "/v1/responses";
export const DEFAULT_MODELS_ENDPOINT = "/v1/models";
export const REQUEST_RETRY_LIMIT = 2;
export const REQUEST_RETRY_BASE_DELAY_MS = 900;
export const CAPABILITY_PROBE_TIMEOUT_MS = 4500;
export const CACHE_BUST_TOKEN_COUNT = 48;
export const BASE_PROMPT_CALIBRATION = 1;
export const CONTEXT_BUDGET_HEADROOM_TOKENS = 256;
export const HTTP1_BROWSER_CONCURRENCY_LIMIT = 6;
export const APP_VERSION = "v0.3.1";
export const POWERED_BY_MODEL = "Antigravity";
export const SHARE_QR_URL = "https://llm-test.ifaii.com";
export const SHARE_QR_MATRIX = [
  "1111111010001010001111111",
  "1000001011000110001000001",
  "1011101011010110001011101",
  "1011101000011101101011101",
  "1011101010011010001011101",
  "1000001001111110101000001",
  "1111111010101010101111111",
  "0000000001010110100000000",
  "1001111110010011010010111",
  "1101100111010011000111110",
  "1011011101111011100011001",
  "1111110110100011111111111",
  "0100011000101001001100001",
  "1111100111001011100010010",
  "1100011010000101010011111",
  "1001100010100000011101101",
  "1010011010001101111110110",
  "0000000010000100100010110",
  "1111111010110110101010001",
  "1000001011010101100010000",
  "1011101011111001111110000",
  "1011101010010110101000011",
  "1011101001010100010011111",
  "1000001000101001000110111",
  "1111111010011000101001001"
];
export const START_TOKEN_PRESETS = ["256", "512", "1024", "2048", "4096", "8192", "16384", "32768", "65536"];
export const MAX_TOKEN_PRESETS = ["4096", "8192", "16384", "32768", "65536", "131072", "262144", "524288", "1048576"];
export const TARGET_OUTPUT_PRESETS = ["512", "1024", "2048", "4096", "8192"];
export const FEATURE_PRESETS = [
  { value: "mtp", label: "mtp" },
  { value: "dflash", label: "dflash" },
  { value: "prefix cache", label: "prefix cache" },
  { value: "chunked prefill", label: "chunked prefill" },
  { value: "tensor parallelism", label: "Tensor Parallelism" },
  { value: "pd disaggregation", label: "pd disaggregation" }
];
export const HIDDEN_AUTO_CAPABILITY_TAGS = new Set([
  "openapi routes",
  "sglang native api",
  "ollama native api",
  "sglang load metrics",
  "ollama show",
  "metrics",
  "prefill/decode metrics",
  "queue metrics",
  "kv cache metrics",
  "tokenize",
  "chat render token_ids",
  "messages count_tokens",
  "responses input_tokens"
]);
export const CONCURRENCY_COLORS = ["#59d4ff", "#ffb259", "#59e3a8", "#ff7f7f", "#78a8ff", "#ffd76a", "#ff9ed6"];
export const LEGACY_WORD_POOL = [
  "the", "data", "token", "model", "server", "batch", "prompt", "stream",
  "cache", "queue", "node", "graph", "value", "state", "input", "output",
  "trace", "frame", "block", "table", "timer", "delta", "ready", "scale"
];
// Expanded low-repetition technical vocabulary for realistic prompt filling (avoids degenerate cyclic patterns).
export const REALISTIC_WORD_POOL = [
  "distributed", "inference", "scheduler", "memory", "bandwidth", "kernel", "matrix", "attention",
  "pipeline", "parallel", "cluster", "latency", "throughput", "context", "window", "sequence",
  "embedding", "decoder", "encoder", "residual", "layer", "tensor", "shard", "replica",
  "storage", "network", "socket", "buffer", "channel", "worker", "thread", "process",
  "compile", "runtime", "profile", "metric", "sample", "window", "bucket", "quantile",
  "median", "variance", "baseline", "compare", "request", "response", "header", "payload",
  "gateway", "router", "proxy", "endpoint", "service", "health", "version", "schema",
  "record", "stream", "packet", "segment", "chunk", "offset", "cursor", "index",
  "vector", "scalar", "stride", "aligned", "paged", "block", "radix", "prefix",
  "evict", "prefetch", "preload", "warmup", "steady", "burst", "arrival", "dispatch",
  "pending", "running", "finished", "aborted", "timeout", "retry", "backoff", "jitter",
  "hardware", "thermal", "voltage", "clock", "cooling", "chassis", "fabric", "interconnect",
  "compute", "register", "shared", "global", "local", "atomic", "barrier", "warp",
  "occupancy", "coalesced", "pinned", "mapped", "virtual", "physical", "numa", "affinity",
  "quantize", "weight", "activation", "precision", "scaling", "calibration", "outlier", "group",
  "routing", "expert", "sparse", "dense", "draft", "verify", "accept", "reject",
  "sampling", "greedy", "nucleus", "logit", "softmax", "entropy", "perplexity", "gradient",
  "checkpoint", "artifact", "snapshot", "archive", "export", "import", "summary", "detail",
  "monitor", "telemetry", "counter", "gauge", "histogram", "label", "scrape", "interval",
  "client", "browser", "session", "origin", "policy", "token", "string", "parser",
  "syntax", "format", "compact", "verbose", "strict", "relaxed", "fallback", "override",
  "dynamic", "static", "adaptive", "balanced", "isolated", "modular", "portable", "reliable",
  "observe", "measure", "analyze", "inspect", "validate", "confirm", "diagnose", "resolve",
  "capture", "render", "canvas", "vector", "margin", "padding", "layout", "palette",
  "primary", "secondary", "accent", "neutral", "surface", "border", "shadow", "contrast"
];
export const REALISTIC_OUTPUT_TOPICS = [
  "distributed GPU cluster networking, KV cache paging, and continuous batching trade-offs",
  "modern Linux kernel scheduling, memory allocator fragmentation, and NUMA-aware tuning",
  "database storage engines, write-ahead logging, B-tree vs LSM-tree compaction strategies",
  "compiler optimization passes, instruction pipelining, and cache hierarchy behavior",
  "observability pipelines, high-cardinality telemetry aggregation, and tail-latency analysis",
  "container runtime isolation, overlay filesystems, and zero-downtime service rollouts"
];
export const LANGUAGE_MODES = ["auto", "zh", "en"];
export const CAPABILITY_SIGNATURE_FIELD_IDS = new Set([
  "base-url",
  "completion-endpoint",
  "models-endpoint",
  "api-key",
  "extra-headers",
  "manual-model",
  "endpoint-profile"
]);
export const MODEL_AUTO_LOAD_FIELD_IDS = new Set([
  "base-url",
  "models-endpoint",
  "api-key",
  "extra-headers",
  "auto-load-models",
  "endpoint-profile"
]);
