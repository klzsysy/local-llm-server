let currentResolvedLanguage = "zh";

export function getResolvedLanguage() {
  return currentResolvedLanguage;
}

export function setResolvedLanguage(lang) {
  currentResolvedLanguage = lang === "en" ? "en" : "zh";
}

export const I18N = {
  zh: {
    appTitle: "LLM API 性能测试台",
    langAuto: "自动",
    langZh: "中文",
    langEn: "English",
    langToggleTitle: "语言：{mode}。点击依次切换为 English、中文、自动。",
    langToggleAria: "语言：{mode}",
    themeSystem: "跟随系统（当前{resolved}）",
    themeLight: "明亮",
    themeDark: "暗黑",
    themeToggleTitle: "外观模式：{mode}。点击依次切换为暗黑、明亮、跟随系统。",
    themeToggleAria: "外观模式：{mode}",
    runPillReady: "Ready",
    runPillRunning: "Running",
    runPillSuccess: "Completed",
    runPillError: "Attention",
    statusReadyTitle: "待开始",
    statusReadyMsg: "填写参数后可直接开始测试。",
    modelStatusWaiting: "等待输入服务器地址。",
    modelStatusNeedServer: "请先输入服务器地址。",
    modelStatusLoading: "正在拉取模型列表...",
    modelStatusEmpty: "接口已响应，但未解析到模型列表，可手动填写模型名。",
    modelStatusLoaded: "已加载 {count} 个模型。",
    modelStatusUnavailable: "模型接口暂不可用，可手动填写模型名继续测试。",
    modelOptionEmpty: "模型列表为空",
    modelOptionSelect: "请选择模型",
    modelOptionLoadFirst: "请先加载模型列表",
    unitNotSet: "未设置",
    featureNotAnnotated: "未标注",
    noneSelectedFeature: "不选，当前不标注服务端 feature",
    featureExportHint: "可多选或不选；会进入截图导出。",
    featureSelectedHint: "已选 {count} 项；截图导出会附带这些标注。",
    removeFeature: "移除 {item}",
    summaryNone: "还没有结果。",
    progressNone: "尚未执行任何 case",
    currentCaseIdle: "当前 case：-",
    currentCaseDone: "当前 case：全部完成",
    currentCaseWaiting: "当前 case：等待开始",
    currentCaseActive: "当前 case：{value}",
    progressDone: "已完成 {count} 个 case",
    progressAccumulated: "累计完成 {count} 个 case",
    concurrencySingle: "单线程",
    concurrencyParallel: "并发 {count}",
    resultSuccess: "成功 {success}/{total}",
    resultPartial: "部分成功 {success}/{total}",
    resultFailed: "失败",
    chartNoData: "暂无数据。",
    chartNoResults: "还没有结果。",
    chartXLabel: "输入上下文长度",
    tooltipActualInput: "实际平均输入: {value}",
    tooltipContextLength: "输入上下文长度: {value}",
    unknownError: "未知错误",
    // Declarative static UI keys
    heroTitle: "通用大模型 API 性能测试台",
    heroSubtitle: "面向 OpenAI Chat Completions / Responses API 与 Ollama Native 的单页基准工具。直接在常见浏览器打开即可使用，支持自动列模型、输入长度阶梯测试（最高支持 1M）、多并发 serving case、流式 TTFT 计时、JSON 报告 A/B 对比、CSV 导出与截图导出。",
    badgeSingleFile: "单文件 HTML",
    badgeStreamingTtft: "流式 TTFT 计时",
    badgeServingCase: "Serving Case 聚合",
    badgeBaselineCompare: "JSON A/B 对比",
    badgeSnapshot: "截图导出",
    badgeCsv: "CSV 导出",
    metricDefTitle: "计量口径",
    metricDefDesc: "以 vLLM / SGLang 的 <code>bench_serving</code> 风格为目标：按 case 汇总 request throughput、output throughput、total token throughput、TTFT、TPOT 和端到端时延，强调客户端可感知性能与严谨可比性。",
    stripLen: "默认长度: 256 → 16K",
    stripConc: "默认并发: 1 / 2 / 4",
    stripRounds: "默认轮数: 1",
    setupTitle: "测试配置",
    setupDesc: "连接信息、长度计划、并发计划和高级请求参数都在这一页内完成。",
    tagOpenaiDefault: "OpenAI 兼容支持 <code>/v1/chat/completions</code> 与 <code>/v1/responses</code>",
    tagModelsDefault: "模型列表默认 <code>/v1/models</code>，Ollama 预设为 <code>/api/tags</code>",
    connTitle: "连接与模型",
    connDesc: "输入服务器地址后可自动拉取模型列表。若模型接口不可用，仍可手动填写模型名继续测试。",
    labelBaseUrl: "服务器地址",
    hintBaseUrl: "支持裸地址和反向代理路径前缀，未写协议时自动补 <code>http://</code>。",
    labelEndpointProfile: "接口预设",
    optOpenai: "OpenAI Chat (/v1/chat/completions)",
    optOpenaiResponses: "OpenAI Responses (/v1/responses)",
    optOllama: "Ollama Native (/api/chat)",
    optCustom: "自定义",
    hintEndpointProfile: "vLLM / SGLang / OpenAI 可按需选择 Chat Completions 或 Responses API；Ollama Native 会切到 <code>/api/chat</code> 与 <code>/api/tags</code>。",
    labelCompletionEndpoint: "生成接口",
    hintCompletionEndpoint: "支持 <code>/v1/chat/completions</code>、<code>/v1/responses</code>（自动切换 Responses 请求体与 SSE 事件解析）以及 Ollama <code>/api/chat</code>。",
    labelModelsEndpoint: "Models 接口",
    btnRefreshModels: "刷新模型",
    hintModelsEndpoint: "大多数兼容服务可直接使用 <code>/v1/models</code>。",
    labelSelectedModel: "模型下拉",
    labelManualModel: "手动模型名",
    phManualModel: "模型接口不可用时可手动填写",
    hintManualModel: "若此处填写，测试时优先使用该模型名。",
    labelRememberApiKey: "在本地浏览器记住 API Key（默认仅存本次会话内存，公网页面建议关闭）",
    hintApiKey: "默认以 <code>Authorization: Bearer ...</code> 发送。",
    labelRequestTimeout: "请求超时（秒）",
    hintRequestTimeout: "包含长输入和大并发，默认给 300 秒。",
    labelBatchGap: "批次间隔（秒）",
    hintBatchGap: "用于缓和服务器抖动，默认 0.3 秒。",
    planTitle: "测试计划",
    planDesc: "每个输入长度 × 并发组合都会先预生成 Prompt，再执行可选 warmup 和可配置重复轮数；<code>Request Rate=0</code> 时按并发压满，>0 时按固定到达速率发起。",
    labelStartTokens: "起始输入长度",
    labelGrowthFactor: "增长倍率",
    labelMaxTokens: "最大输入长度",
    hintPresetInput: "左侧快速选择常用档位，右侧可继续手动修改为任意整数。",
    labelConcurrencyList: "并发数量列表",
    hintConcurrencyList: "逗号分隔，自动去重并升序处理。<code>1</code> 表示单线程，<code>2,4</code> 表示只跑 2 和 4 并发。",
    labelRepeatRounds: "重复轮数",
    hintRepeatRounds: "同一输入长度 × 并发 case 重复测量的轮数；主表聚合展示，明细 CSV 保留每轮数据。",
    labelTargetOutput: "目标输出长度",
    previewLengths: "长度档位",
    previewSingle: "单线程 Case",
    previewParallel: "并发 Case",
    previewRequests: "预计总请求数",
    advSummaryTitle: "提示词与高级选项",
    advSummaryHint: "默认折叠；包含负载模式、ignore_eos、每轮请求数、思考控制、防缓存、warmup、请求速率与附加参数",
    advTitle: "提示词与高级选项",
    advDesc: "默认使用低重复自然英文词表以真实评估 MTP / 投机解码性能，并按框架自动处理 <code>ignore_eos</code> 与 Ollama <code>num_ctx</code>。也可按需调整每轮请求数、到达速率或自定义请求体。",
    labelSystemPrompt: "系统提示",
    phOptional: "可留空。",
    labelPromptPrefix: "用户提示前缀",
    phPromptPrefix: "可留空，默认使用 benchmark 说明。",
    labelPromptMode: "Prompt 负载模式",
    optPromptRealistic: "低重复自然文本（推荐，适合 MTP/投机解码）",
    optPromptFixed: "固定重复词（兼容旧版）",
    labelIgnoreEos: "忽略 EOS（ignore_eos）",
    optIgnoreEosAuto: "自动（vLLM / SGLang 开启）",
    optOn: "开启",
    optOff: "关闭",
    optOnRecommended: "开启（推荐）",
    hintIgnoreEos: "强制生成至目标输出长度，避免模型提前 EOS 导致输出偏差；服务端不支持时自动回退。",
    labelRequestsPerRound: "每轮请求数（0 = 自动）",
    hintRequestsPerRound: "<code>0</code> 表示等于并发数；设大于并发数（如 <code>16</code>/<code>32</code>）可进入 continuous batching 稳态并提升 P95 置信度。",
    labelReasoningMode: "思考控制",
    optAutoOff: "自动关闭（推荐）",
    optInherit: "不干预服务端默认",
    labelCacheBustMode: "前缀缓存规避",
    labelStrictComparable: "严格可比模式",
    labelMaxTokenField: "输出上限字段",
    labelAutoLoadModels: "模型自动刷新",
    labelWarmupRequests: "Warmup 请求数",
    hintWarmupRequests: "预热请求不计入结果，但会更新服务端缓存与调度状态。默认 <code>0</code>，更适合无缓存基线测试。",
    labelRequestRate: "Request Rate（req/s）",
    hintRequestRate: "<code>0</code> 表示尽快打满并发；大于 0 时按固定到达速率发起请求。",
    labelAutoRetry: "瞬时错误自动重试",
    optRetryOff: "关闭（推荐，避免退避污染吞吐）",
    optRetryOn: "开启（仅对 429/5xx/超时重试）",
    labelExtraHeaders: "附加请求 Header（JSON）",
    labelExtraBody: "附加请求 JSON",
    strictComparableNote: "严格可比模式要求：<code>Temperature=0</code>、思考控制=自动关闭、服务端返回流式 token，并提供准确输入/输出 token usage。",
    advancedBodyNote: "核心字段 <code>model</code>、<code>messages</code>、<code>stream</code> 和输出 token 上限会由工具最终覆盖，避免附加 JSON 误把测试逻辑改坏。",
    hwTitle: "硬件与运行环境",
    hwDesc: "自动识别当前浏览器所在机器可见的 CPU / 内存总量 / GPU / 系统信息；内存代际与频率、GPU 互联属性、推理框架与服务端关键特性可手动补充或修正。",
    btnDetectHardware: "自动识别",
    capTitle: "服务端能力",
    btnDetectCapabilities: "探测服务端",
    capDefaultNotes: "探测失败不会阻塞测试；无法确认的能力会降级为未知，并保留手动 Feature 标注。",
    labelSystemInfo: "系统 / 浏览器",
    phSystemInfo: "例如 macOS / Chrome 135",
    phCpuInfo: "例如 16 logical cores",
    labelFrameworkInfo: "推理框架",
    phFrameworkInfo: "例如 vLLM / SGLang / TGI",
    labelFeatures: "服务端 Feature",
    phFeatureCustom: "输入自定义 feature，回车或点添加",
    btnAdd: "添加",
    optSelectDimm: "选择单条内存规格",
    phCount: "数量",
    phMemoryInfo: "自动汇总总容量与规格",
    hintMemory: "按 <code>单条规格 × 数量</code> 自动汇总，例如 <code>8 x 64 GB DDR5-5600 = 512 GB</code>。若只识别到总量，会显示浏览器可见总内存。",
    phGpuInfo: "例如 NVIDIA RTX 4090",
    labelGpuLink: "GPU Link",
    optNotSet: "未设置",
    execTitle: "执行控制",
    execDesc: "测试按并发数量列表顺序执行；每个 case 会先预构造 Prompt，再执行可选 warmup 与重复测量，并按活跃时间窗口与 serving benchmark 口径聚合。",
    btnStart: "开始测试",
    btnStop: "停止",
    btnClear: "清空结果",
    btnSnapshot: "截图导出",
    btnExportJson: "导出 JSON",
    btnImportBaseline: "导入基线对比",
    btnClearBaseline: "清除基线",
    btnExportCsv: "导出 CSV",
    btnExportDetails: "导出请求明细",
    btnCopySummary: "复制摘要",
    runStartLabel: "开始时间：",
    runElapsedLabel: "耗时：",
    summaryTitle: "摘要面板",
    summaryDesc: "突出峰值 Prefill / Decode 吞吐、单并发最优 Decode、以及整体进度与延迟表现；支持导入历史 JSON 做 A/B 对比。",
    cardCaseProgress: "Case 进度",
    cardSuccessRate: "请求成功率",
    cardPeakPrefill: "Peak Prefill tok/s",
    cardPeakDecode: "Peak Decode tok/s",
    resultsTitle: "Case 结果",
    resultsDesc: "每行表示一个 serving benchmark case；TTFT / TPOT / E2EL 使用每请求明细计算 percentiles。表格里的 <code>Prefill tok/s</code> 与 <code>Decode tok/s</code> 按活跃时间并集聚合并发总吞吐。",
    thRounds: "轮次",
    thConcurrency: "并发",
    thTargetInput: "目标输入档位",
    thAvgInput: "平均输入",
    thAvgOutput: "平均输出",
    thStatus: "状态",
    thError: "错误",
    foot1: "1. <strong>Request throughput</strong>：按 case 成功请求数除以 case 纯执行耗时计算（不含预生成 Prompt / 服务端 tokenize 耗时）。",
    foot2: "2. <strong>Prefill / Decode 吞吐</strong>：按各请求活跃 prefill / decode 时间区间的并集时长聚合，避免 <code>Request Rate &gt; 0</code>、多波次或重试退避间隔污染吞吐。",
    foot3: "3. <strong>TTFT &amp; TPOT（含 Reasoning 兼容）</strong>：硬件 TTFT 以首个任意输出 token（reasoning 或正文）计时，与包含思考 token 的 <code>completion_tokens</code> 口径一致；若有思考输出，会在诊断与明细中单独记录正文 TTFT。",
    foot4: "4. <strong>TPOT</strong>：按 <code>(请求总耗时 - TTFT) / max(output_tokens - 1, 1)</code> 计算每输出 token 平均生成时间。",
    foot5: "5. <strong>E2EL</strong>：单请求端到端总耗时。",
    foot6: "6. <strong>严格可比模式</strong>：要求接口返回流式 token 和准确输入/输出 token usage；Chat Completions 为 <code>usage.prompt_tokens</code> / <code>completion_tokens</code>，Responses API 为 <code>usage.input_tokens</code> / <code>output_tokens</code>，Ollama Native 为 <code>prompt_eval_count</code> / <code>eval_count</code>。",
    foot7: "7. <strong>目标输入与输出校准</strong>：输入档位在计时前通过服务端 token API 或校准因子逼近；诊断会同时检查输入偏差（&gt;8%）与输出偏差（&gt;15%，如早停 EOS）。",
    foot8: "8. <strong>前缀缓存规避与负载真实性</strong>：默认使用低重复自然英文词表并在首条消息注入唯一前缀（vLLM 尝试 <code>cache_salt</code>），避免重复词让投机解码 / MTP 接受率虚高。",
    foot9: "9. <strong>轮次与小样本提示</strong>：多轮展示吞吐变异系数 <code>CV</code>；若需统计可靠的 P95 或进入 continuous batching 稳态，建议在高级选项中将「每轮请求数」设为大于并发数（如 16~32）。",
    foot10: "10. <strong>浏览器并发上限</strong>：浏览器对明文 <code>http://</code> 同源存在最多 6 个并发连接限制；测 &gt;6 并发请通过 HTTPS (HTTP/2) 反代或使用服务端 CLI 基准工具。",
    vizTitle: "可视化",
    vizDesc: "按输入上下文长度观察不同并发下的 prefill / decode 吞吐、TTFT P95 和 E2EL P95 变化；导入基线 JSON 后将以虚线叠加对比。",
    chartNotePrefill: "横轴为输入上下文长度，纵轴为 tok/s。按活跃 prefill 时间并集聚合 <code>sum(input_tokens) / active_prefill_window</code>。",
    chartNoteDecode: "横轴为输入上下文长度，纵轴为 tok/s。按活跃 decode 时间并集聚合 <code>sum(output_tokens - 1) / active_decode_window</code>。",
    chartNoteTtft: "展示较慢那部分请求的首字等待表现，比平均值更容易暴露排队卡顿和抖动（悬停可查看样本数 n）。",
    chartNoteE2el: "展示较慢那部分请求的完整等待时间，更接近用户对整条回复完成耗时的真实感受（悬停可查看样本数 n）。"
  },
  en: {
    appTitle: "LLM API Benchmark Workbench",
    langAuto: "Auto",
    langZh: "中文",
    langEn: "English",
    langToggleTitle: "Language: {mode}. Click to cycle through English, Chinese, and Auto.",
    langToggleAria: "Language: {mode}",
    themeSystem: "System ({resolved})",
    themeLight: "Light",
    themeDark: "Dark",
    themeToggleTitle: "Appearance: {mode}. Click to cycle through Dark, Light, and System.",
    themeToggleAria: "Appearance: {mode}",
    runPillReady: "Ready",
    runPillRunning: "Running",
    runPillSuccess: "Completed",
    runPillError: "Attention",
    statusReadyTitle: "Ready to Start",
    statusReadyMsg: "Fill in the parameters, then start the benchmark.",
    modelStatusWaiting: "Waiting for a server address.",
    modelStatusNeedServer: "Enter the server address first.",
    modelStatusLoading: "Loading model list...",
    modelStatusEmpty: "The endpoint responded, but no model list could be parsed. You can enter a model name manually.",
    modelStatusLoaded: "{count} model(s) loaded.",
    modelStatusUnavailable: "The models endpoint is currently unavailable. You can continue by entering a model name manually.",
    modelOptionEmpty: "Model list is empty",
    modelOptionSelect: "Select a model",
    modelOptionLoadFirst: "Load the model list first",
    unitNotSet: "Not set",
    featureNotAnnotated: "Not annotated",
    noneSelectedFeature: "No server-side feature annotation",
    featureExportHint: "Optional; selected items will be included in snapshot export.",
    featureSelectedHint: "{count} selected; these annotations will be included in snapshot export.",
    removeFeature: "Remove {item}",
    summaryNone: "No results yet.",
    progressNone: "No cases have been executed yet",
    currentCaseIdle: "Current case: -",
    currentCaseDone: "Current case: all completed",
    currentCaseWaiting: "Current case: waiting to start",
    currentCaseActive: "Current case: {value}",
    progressDone: "{count} case(s) completed",
    progressAccumulated: "{count} case(s) completed in total",
    concurrencySingle: "Single-thread",
    concurrencyParallel: "Concurrency {count}",
    resultSuccess: "Success {success}/{total}",
    resultPartial: "Partial {success}/{total}",
    resultFailed: "Failed",
    chartNoData: "No data yet.",
    chartNoResults: "Run the benchmark to populate this chart.",
    chartXLabel: "Input Context Length",
    tooltipActualInput: "Actual avg input: {value}",
    tooltipContextLength: "Input context length: {value}",
    unknownError: "Unknown error",
    // Declarative static UI keys
    heroTitle: "General LLM API Benchmark Workbench",
    heroSubtitle: "A single-page benchmark workbench for OpenAI Chat Completions, Responses API (/v1/responses), and Ollama Native. Open directly in a browser for model discovery, input-length sweeps up to 1M, multi-concurrency serving cases, streaming TTFT timing, JSON A/B comparison, CSV export, and snapshot export.",
    badgeSingleFile: "Single-file HTML",
    badgeStreamingTtft: "Streaming TTFT Timing",
    badgeServingCase: "Serving Case Aggregation",
    badgeBaselineCompare: "JSON A/B Compare",
    badgeSnapshot: "Snapshot Export",
    badgeCsv: "CSV Export",
    metricDefTitle: "Metric Definitions",
    metricDefDesc: "Modeled after the <code>bench_serving</code> style used by vLLM and SGLang: aggregate request throughput, output throughput, total token throughput, TTFT, TPOT, and end-to-end latency at the case level with strict comparability.",
    stripLen: "Len: 256 -> 16K",
    stripConc: "Conc: 1 / 2 / 4",
    stripRounds: "Rounds: 1",
    setupTitle: "Benchmark Setup",
    setupDesc: "Configure connection settings, length plans, concurrency plans, and advanced request parameters on this page.",
    tagOpenaiDefault: "OpenAI-compatible: <code>/v1/chat/completions</code> &amp; <code>/v1/responses</code>",
    tagModelsDefault: "Model listing defaults to <code>/v1/models</code>; Ollama preset uses <code>/api/tags</code>",
    connTitle: "Connection & Model",
    connDesc: "Enter the server address to auto-fetch the model list. If the models endpoint is unavailable, you can still type the model name manually and continue.",
    labelBaseUrl: "Server Address",
    hintBaseUrl: "Bare host:port and reverse-proxy path prefixes are supported. <code>http://</code> is added automatically if omitted.",
    labelEndpointProfile: "Endpoint Profile",
    optOpenai: "OpenAI Chat (/v1/chat/completions)",
    optOpenaiResponses: "OpenAI Responses (/v1/responses)",
    optOllama: "Ollama Native (/api/chat)",
    optCustom: "Custom",
    hintEndpointProfile: "Choose Chat Completions or Responses API for vLLM / SGLang / OpenAI; Ollama Native switches to <code>/api/chat</code> and <code>/api/tags</code>.",
    labelCompletionEndpoint: "Generation Endpoint",
    hintCompletionEndpoint: "Supports <code>/v1/chat/completions</code>, <code>/v1/responses</code> (auto-switches to Responses payload &amp; SSE events), and Ollama <code>/api/chat</code>.",
    labelModelsEndpoint: "Models Endpoint",
    btnRefreshModels: "Refresh Models",
    hintModelsEndpoint: "Most compatible services work with <code>/v1/models</code> directly.",
    labelSelectedModel: "Model Dropdown",
    labelManualModel: "Manual Model Name",
    phManualModel: "Enter a model name manually if the models endpoint is unavailable",
    hintManualModel: "If provided, this model name takes precedence during benchmarking.",
    labelRememberApiKey: "Remember API key in localStorage (session-only memory by default; keep off on shared/public hosts)",
    hintApiKey: "Sent as <code>Authorization: Bearer ...</code> by default.",
    labelRequestTimeout: "Request Timeout (s)",
    hintRequestTimeout: "Includes long inputs and high concurrency. The default is 300 seconds.",
    labelBatchGap: "Inter-batch Gap (s)",
    hintBatchGap: "Used to smooth out server jitter. The default is 0.3 seconds.",
    planTitle: "Benchmark Plan",
    planDesc: "Each input-length × concurrency case pre-builds prompts before timing, runs optional warmup and repeat rounds; <code>Request Rate=0</code> drives max concurrency, >0 uses fixed arrival spacing.",
    labelStartTokens: "Starting Input Length",
    labelGrowthFactor: "Growth Factor",
    labelMaxTokens: "Max Input Length",
    hintPresetInput: "Use the left preset selector for common sizes, then fine-tune the numeric field on the right if needed.",
    labelConcurrencyList: "Concurrency List",
    hintConcurrencyList: "Comma-separated, automatically deduplicated, and sorted ascending. <code>1</code> means single-thread; <code>2,4</code> runs 2 and 4 concurrency.",
    labelRepeatRounds: "Repeat Rounds",
    hintRepeatRounds: "Number of measured rounds per case. The main table aggregates rounds; the detail CSV keeps every round.",
    labelTargetOutput: "Target Output Length",
    previewLengths: "Length Steps",
    previewSingle: "Single-thread Cases",
    previewParallel: "Concurrent Cases",
    previewRequests: "Estimated Total Requests",
    advSummaryTitle: "Prompting & Advanced Options",
    advSummaryHint: "Collapsed by default; workload mode, ignore_eos, requests/round, reasoning control, cache mitigation, warmup, request rate, and extra JSON",
    advTitle: "Prompting & Advanced Options",
    advDesc: "Uses a low-repetition natural vocabulary by default for realistic MTP / speculative decoding results, and automatically manages <code>ignore_eos</code> and Ollama <code>num_ctx</code>.",
    labelSystemPrompt: "System Prompt",
    phOptional: "Optional.",
    labelPromptPrefix: "User Prompt Prefix",
    phPromptPrefix: "Optional. Uses the built-in benchmark prompt if left empty.",
    labelPromptMode: "Prompt Workload Mode",
    optPromptRealistic: "Low-repetition natural text (Recommended for MTP/Spec Decode)",
    optPromptFixed: "Fixed repeated word (Legacy compatible)",
    labelIgnoreEos: "Ignore EOS (ignore_eos)",
    optIgnoreEosAuto: "Auto (enabled on vLLM / SGLang)",
    optOn: "On",
    optOff: "Off",
    optOnRecommended: "On (Recommended)",
    hintIgnoreEos: "Forces generation to target output length to prevent early EOS skew; falls back automatically if rejected.",
    labelRequestsPerRound: "Requests per Round (0 = Auto)",
    hintRequestsPerRound: "<code>0</code> equals concurrency. Set higher than concurrency (e.g. <code>16</code>/<code>32</code>) for steady-state continuous batching and reliable P95.",
    labelReasoningMode: "Reasoning Control",
    optAutoOff: "Auto-disable (Recommended)",
    optInherit: "Keep server default",
    labelCacheBustMode: "Prefix Cache Mitigation",
    labelStrictComparable: "Strict Comparability",
    labelMaxTokenField: "Output Limit Field",
    labelAutoLoadModels: "Auto-refresh Models",
    labelWarmupRequests: "Warmup Requests",
    hintWarmupRequests: "Warmup requests are excluded from results but update server cache/scheduler state. Default <code>0</code> for no-cache baselines.",
    labelRequestRate: "Request Rate (req/s)",
    hintRequestRate: "<code>0</code> drives concurrency as hard as possible; values above 0 use a fixed arrival rate.",
    labelAutoRetry: "Auto-retry Transient Errors",
    optRetryOff: "Off (Recommended; avoids backoff skew)",
    optRetryOn: "On (retry 429/5xx/timeouts only)",
    labelExtraHeaders: "Extra Request Headers (JSON)",
    labelExtraBody: "Extra Request JSON",
    strictComparableNote: "Strict comparability requires <code>Temperature=0</code>, reasoning control set to auto-disable, streamed tokens, and accurate input/output token usage.",
    advancedBodyNote: "Core fields such as <code>model</code>, <code>messages</code>, <code>stream</code>, and the output-token limit are overwritten by the tool so extra JSON cannot break benchmark logic.",
    hwTitle: "Hardware & Runtime",
    hwDesc: "Auto-detect browser-visible CPU, total memory, GPU, and system information from the current machine. Memory spec, GPU interconnect, inference framework, and serving features can be edited manually.",
    btnDetectHardware: "Auto-detect",
    capTitle: "Server Capabilities",
    btnDetectCapabilities: "Probe Server",
    capDefaultNotes: "Probe failures do not block benchmarking; unknown capabilities are downgraded gracefully, and manual feature annotations are preserved.",
    labelSystemInfo: "System / Browser",
    phSystemInfo: "e.g. macOS / Chrome 135",
    phCpuInfo: "e.g. 16 logical cores",
    labelFrameworkInfo: "Inference Framework",
    phFrameworkInfo: "e.g. vLLM / SGLang / TGI",
    labelFeatures: "Serving Features",
    phFeatureCustom: "Add a custom serving feature, then press Enter or click Add",
    btnAdd: "Add",
    optSelectDimm: "Select a DIMM spec",
    phCount: "Count",
    phMemoryInfo: "Auto-summarized total memory capacity and spec",
    hintMemory: "Auto-summarized as <code>DIMM spec × count</code>, for example <code>8 x 64 GB DDR5-5600 = 512 GB</code>. Otherwise shows browser-visible total memory.",
    phGpuInfo: "e.g. NVIDIA RTX 4090",
    labelGpuLink: "GPU Link",
    optNotSet: "Not set",
    execTitle: "Execution Control",
    execDesc: "Cases run in concurrency order; each case pre-builds prompts before timing, runs optional warmup & repeat rounds, and aggregates using active interval unions.",
    btnStart: "Start Benchmark",
    btnStop: "Stop",
    btnClear: "Clear Results",
    btnSnapshot: "Export Snapshot",
    btnExportJson: "Export JSON",
    btnImportBaseline: "Import Baseline",
    btnClearBaseline: "Clear Baseline",
    btnExportCsv: "Export CSV",
    btnExportDetails: "Export Request Details",
    btnCopySummary: "Copy Summary",
    runStartLabel: "Start time: ",
    runElapsedLabel: "Elapsed: ",
    summaryTitle: "Summary",
    summaryDesc: "Highlights Peak Prefill / Decode throughput, best single-thread Decode, progress, and latency. Supports importing a JSON report for A/B comparison.",
    cardCaseProgress: "Case Progress",
    cardSuccessRate: "Request Success Rate",
    cardPeakPrefill: "Peak Prefill tok/s",
    cardPeakDecode: "Peak Decode tok/s",
    resultsTitle: "Case Results",
    resultsDesc: "Each row is one serving benchmark case. TTFT / TPOT / E2EL percentiles use per-request details. <code>Prefill tok/s</code> and <code>Decode tok/s</code> aggregate active-window concurrent throughput.",
    thRounds: "Rounds",
    thConcurrency: "Concurrency",
    thTargetInput: "Target Input Step",
    thAvgInput: "Avg Input",
    thAvgOutput: "Avg Output",
    thStatus: "Status",
    thError: "Error",
    foot1: "1. <strong>Request throughput</strong>: successful requests per case divided by pure execution wall-clock (prompt generation &amp; server tokenization excluded).",
    foot2: "2. <strong>Prefill / Decode throughput</strong>: aggregated over the union of active prefill/decode intervals, avoiding distortion from <code>Request Rate &gt; 0</code>, multi-wave runs, or retry backoffs.",
    foot3: "3. <strong>TTFT &amp; TPOT (Reasoning-aware)</strong>: hardware TTFT measures time to the first output token (reasoning or final answer) to stay aligned with total <code>completion_tokens</code>; final-answer TTFT is tracked separately in details/diagnostics.",
    foot4: "4. <strong>TPOT</strong>: computed as <code>(total request time - TTFT) / max(output_tokens - 1, 1)</code>.",
    foot5: "5. <strong>E2EL</strong>: end-to-end latency for a single request.",
    foot6: "6. <strong>Strict comparability</strong>: requires streamed tokens and accurate input/output token usage (Chat Completions <code>prompt_tokens</code>/<code>completion_tokens</code>, Responses API <code>input_tokens</code>/<code>output_tokens</code>, or Ollama <code>prompt_eval_count</code>/<code>eval_count</code>).",
    foot7: "7. <strong>Input &amp; Output Calibration</strong>: prompts are sized prior to timing via server token APIs or calibration; diagnostics flag both input drift (&gt;8%) and output drift (&gt;15%, e.g. early EOS).",
    foot8: "8. <strong>Cache Mitigation &amp; Realistic Workload</strong>: defaults to low-repetition vocabulary + unique prefix (plus vLLM <code>cache_salt</code>) to avoid artificial 100% speculative-decoding/MTP acceptance.",
    foot9: "9. <strong>Rounds &amp; Small-sample Note</strong>: multi-round cases report throughput <code>CV</code>. For steady-state continuous batching and statistically robust P95, set Requests per Round &gt; concurrency (e.g. 16–32).",
    foot10: "10. <strong>Browser Concurrency Limit</strong>: browsers enforce a 6-connection cap per plain <code>http://</code> origin; for &gt;6 concurrency use an HTTPS (HTTP/2) proxy or a server-side CLI benchmark.",
    vizTitle: "Visualization",
    vizDesc: "Track prefill/decode throughput, TTFT P95, and E2EL P95 across input context lengths and concurrency levels. Imported baseline JSON renders as dashed overlay curves.",
    chartNotePrefill: "X-axis: input context length; Y-axis: tok/s. Aggregates <code>sum(input_tokens) / active_prefill_window</code>.",
    chartNoteDecode: "X-axis: input context length; Y-axis: tok/s. Aggregates <code>sum(output_tokens - 1) / active_decode_window</code>.",
    chartNoteTtft: "Focuses on tail first-token latency to expose queueing stalls and jitter (hover points to inspect sample count n).",
    chartNoteE2el: "Tracks tail end-to-end latency, reflecting how long slow full responses take (hover points to inspect sample count n)."
  }
};

export function t(key, vars) {
  const lang = currentResolvedLanguage || "zh";
  const template = I18N[lang]?.[key] ?? I18N.zh[key] ?? key;
  if (!vars) {
    return template;
  }
  return String(template).replace(/\{(\w+)\}/g, (match, name) => {
    const value = vars[name];
    return value == null ? match : String(value);
  });
}

export function pickText(zh, en) {
  return currentResolvedLanguage === "zh" ? zh : en;
}

export function fieldLabel(name) {
  const labels = {
    serverAddress: ["服务器地址", "Server Address"],
    requestTimeout: ["请求超时", "Request Timeout"],
    batchGap: ["批次间隔", "Inter-batch Gap"],
    startTokens: ["起始输入长度", "Starting Input Length"],
    growthFactor: ["增长倍率", "Growth Factor"],
    maxTokens: ["最大输入长度", "Max Input Length"],
    concurrencyList: ["并发数量列表", "Concurrency List"],
    targetOutput: ["目标输出长度", "Target Output Length"],
    warmupRequests: ["Warmup 请求数", "Warmup Requests"],
    repeatRounds: ["重复轮数", "Repeat Rounds"],
    requestsPerRound: ["每轮请求数", "Requests per Round"],
    requestRate: ["Request Rate", "Request Rate"],
    temperature: ["Temperature", "Temperature"]
  };
  const matched = labels[name];
  return matched ? pickText(matched[0], matched[1]) : name;
}

export function applyDeclarativeTranslations(root) {
  const doc = root || (typeof document !== "undefined" ? document : null);
  if (!doc) {
    return;
  }
  if (typeof document !== "undefined" && doc === document) {
    document.title = t("appTitle");
  }
  doc.querySelectorAll("[data-i18n]").forEach((node) => {
    const key = node.getAttribute("data-i18n");
    if (key) {
      node.textContent = t(key);
    }
  });
  doc.querySelectorAll("[data-i18n-html]").forEach((node) => {
    const key = node.getAttribute("data-i18n-html");
    if (key) {
      node.innerHTML = t(key);
    }
  });
  doc.querySelectorAll("[data-i18n-placeholder]").forEach((node) => {
    const key = node.getAttribute("data-i18n-placeholder");
    if (key) {
      node.setAttribute("placeholder", t(key));
    }
  });
}

export function localizeKnownErrorText(text) {
  const source = String(text || "").trim();
  if (!source) {
    return "";
  }

  const localizeFieldLabelText = (labelText) => {
    const pairs = [
      ["服务器地址", "Server Address"],
      ["请求超时", "Request Timeout"],
      ["批次间隔", "Inter-batch Gap"],
      ["起始输入长度", "Starting Input Length"],
      ["增长倍率", "Growth Factor"],
      ["最大输入长度", "Max Input Length"],
      ["并发数量列表", "Concurrency List"],
      ["目标输出长度", "Target Output Length"],
      ["Warmup 请求数", "Warmup Requests"],
      ["重复轮数", "Repeat Rounds"],
      ["每轮请求数", "Requests per Round"],
      ["Request Rate", "Request Rate"],
      ["Temperature", "Temperature"]
    ];
    for (const [zh, en] of pairs) {
      if (labelText === zh || labelText === en) {
        return pickText(zh, en);
      }
    }
    return labelText;
  };

  const patterns = [
    [/^(.+?)不能为空。$/, (m) => pickText(`${localizeFieldLabelText(m[1])}不能为空。`, `${localizeFieldLabelText(m[1])} is required.`)],
    [/^(.+?) is required\.$/i, (m) => pickText(`${localizeFieldLabelText(m[1])}不能为空。`, `${localizeFieldLabelText(m[1])} is required.`)],
    [/^(.+?)必须大于\s+([0-9.]+)。$/, (m) => pickText(`${localizeFieldLabelText(m[1])}必须大于 ${m[2]}。`, `${localizeFieldLabelText(m[1])} must be greater than ${m[2]}.`)],
    [/^(.+?) must be greater than\s+([0-9.]+)\.$/i, (m) => pickText(`${localizeFieldLabelText(m[1])}必须大于 ${m[2]}。`, `${localizeFieldLabelText(m[1])} must be greater than ${m[2]}.`)],
    [/^(.+?)必须是正整数。$/, (m) => pickText(`${localizeFieldLabelText(m[1])}必须是正整数。`, `${localizeFieldLabelText(m[1])} must be a positive integer.`)],
    [/^(.+?) must be a positive integer\.$/i, (m) => pickText(`${localizeFieldLabelText(m[1])}必须是正整数。`, `${localizeFieldLabelText(m[1])} must be a positive integer.`)],
    [/^(.+?)不能小于 0。$/, (m) => pickText(`${localizeFieldLabelText(m[1])}不能小于 0。`, `${localizeFieldLabelText(m[1])} cannot be negative.`)],
    [/^(.+?) cannot be negative\.$/i, (m) => pickText(`${localizeFieldLabelText(m[1])}不能小于 0。`, `${localizeFieldLabelText(m[1])} cannot be negative.`)],
    [/^(.+?)必须是非负整数。$/, (m) => pickText(`${localizeFieldLabelText(m[1])}必须是非负整数。`, `${localizeFieldLabelText(m[1])} must be a non-negative integer.`)],
    [/^(.+?) must be a non-negative integer\.$/i, (m) => pickText(`${localizeFieldLabelText(m[1])}必须是非负整数。`, `${localizeFieldLabelText(m[1])} must be a non-negative integer.`)],
    [/^(.+?)必须在\s+([0-9.]+)\s+到\s+([0-9.]+)\s+之间。$/, (m) => pickText(`${localizeFieldLabelText(m[1])}必须在 ${m[2]} 到 ${m[3]} 之间。`, `${localizeFieldLabelText(m[1])} must be between ${m[2]} and ${m[3]}.`)],
    [/^(.+?) must be between\s+([0-9.]+)\s+and\s+([0-9.]+)\.$/i, (m) => pickText(`${localizeFieldLabelText(m[1])}必须在 ${m[2]} 到 ${m[3]} 之间。`, `${localizeFieldLabelText(m[1])} must be between ${m[2]} and ${m[3]}.`)],
    [/^重试\s+(\d+)\s+次后仍失败：\s*(.+)$/, (m) => {
      const detail = localizeKnownErrorText(m[2]);
      return pickText(`重试 ${m[1]} 次后仍失败：${detail}`, `Still failed after ${m[1]} retr${Number(m[1]) === 1 ? "y" : "ies"}: ${detail}`);
    }],
    [/^Still failed after\s+(\d+)\s+retr(?:y|ies):\s*(.+)$/i, (m) => {
      const detail = localizeKnownErrorText(m[2]);
      return pickText(`重试 ${m[1]} 次后仍失败：${detail}`, `Still failed after ${m[1]} retr${Number(m[1]) === 1 ? "y" : "ies"}: ${detail}`);
    }],
    [/^请求超时（>(.+)）$/, (m) => pickText(source, `Request timeout (>${m[1]}).`)],
    [/^Request timeout \(>(.+)\)\.?$/i, (m) => pickText(`请求超时（>${m[1]}）`, `Request timeout (>${m[1]}).`)],
    [/^流式空闲超时（>(.+)，无响应增量）$/, (m) => pickText(source, `Stream stall timeout (>${m[1]} with no incremental response).`)],
    [/^Stream stall timeout \(>(.+) with no incremental response\)\.?$/i, (m) => pickText(`流式空闲超时（>${m[1]}，无响应增量）`, `Stream stall timeout (>${m[1]} with no incremental response).`)]
  ];

  for (const [regex, handler] of patterns) {
    const match = source.match(regex);
    if (match) {
      return handler(match);
    }
  }

  const directPairs = [
    ["手动停止", "Stopped manually"],
    ["严格可比模式要求服务端返回 SSE 流式正文 token。", "Strict comparability requires the server to return SSE-streamed final-answer tokens."],
    ["严格可比模式要求服务端返回流式 token。", "Strict comparability requires the server to return streamed tokens."],
    ["严格可比模式要求接口返回准确输入/输出 token usage。", "Strict comparability requires accurate input/output token usage in the response."],
    ["严格可比模式要求流式输出 token，以便计算 TTFT。", "Strict comparability requires streamed tokens so TTFT can be measured."],
    ["严格可比模式要求 Temperature = 0。", "Strict comparability requires Temperature = 0."],
    ["严格可比模式要求关闭 reasoning，避免引入不可比的思考输出。", "Strict comparability requires reasoning to be disabled to avoid non-comparable thinking output."],
    ["服务器地址不能为空。", "Server address is required."],
    ["请先选择模型或手动填写模型名。", "Select a model first, or enter a manual model name."],
    ["最大输入长度必须大于等于起始输入长度。", "Max input length must be greater than or equal to the starting input length."],
    ["并发数量列表至少需要一个正整数。", "Concurrency list requires at least one positive integer."],
    ["并发数量列表只接受逗号分隔的正整数，例如 1,2,4。", "Concurrency list only accepts comma-separated positive integers such as 1,2,4."],
    ["必须是 JSON 对象。", "A JSON object is required."]
  ];

  for (const [zh, en] of directPairs) {
    if (source === zh || source === en) {
      return pickText(zh, en);
    }
  }

  return source;
}
