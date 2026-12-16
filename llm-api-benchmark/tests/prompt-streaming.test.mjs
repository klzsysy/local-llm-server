import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPrompt,
  buildRequestBody,
  calibratePromptWordCount,
  estimatePromptBudgetTokens,
  estimateTokens,
  prepareCasePrompts,
  resolveReasoningProfile
} from "../src/js/prompt.mjs";
import {
  createThinkTagSplitter,
  extractResponsesOutputParts,
  extractTextParts,
  readOllamaChatResponse,
  readOpenAiResponsesResponse,
  readOpenAiSseResponse
} from "../src/js/streaming.mjs";

function makeReadableStream(chunks) {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    }
  });
}

test("buildPrompt respects explicit fillerAdjustment without resetting it", () => {
  const settings = { targetOutput: 256, promptPrefix: "", systemPrompt: "", promptMode: "realistic", cacheBustMode: "off" };
  const base = buildPrompt(1000, settings, "", 0);
  const shorter = buildPrompt(1000, settings, "", -300);
  const longer = buildPrompt(1000, settings, "", 300);

  assert.ok(shorter.fillerWordCount < base.fillerWordCount - 200, "Negative fillerAdjustment must reduce filler word count");
  assert.ok(longer.fillerWordCount > base.fillerWordCount + 200, "Positive fillerAdjustment must increase filler word count");
});

test("calibratePromptWordCount converges against mock tokenizer with overhead and non-1:1 ratio", async () => {
  const settings = { targetOutput: 256, promptPrefix: "", systemPrompt: "", promptMode: "realistic", cacheBustMode: "on" };
  let calls = 0;
  // Simulate BPE tokenizer: 1.65 tokens per filler word + 180 token chat/cache-bust overhead.
  const mockCountTokens = async (_settings, prompt) => {
    calls += 1;
    return Math.round(prompt.fillerWordCount * 1.65 + 180);
  };

  const result = await calibratePromptWordCount({
    targetInputTokens: 2048,
    settings,
    sampleMarker: "bench-run-b1-r1-w1",
    tokenMode: "render",
    countTokensFn: mockCountTokens
  });

  assert.equal(result.tokenCountMode, "render");
  assert.ok(Math.abs(result.actualInputTokens - 2048) <= 4, `Expected within ±4 of 2048, got ${result.actualInputTokens}`);
  assert.ok(calls <= 5, `Should converge within 5 calls, took ${calls}`);
});

test("prepareCasePrompts calibrates once and produces unique cache-bust prompts for all requests", async () => {
  const settings = { targetOutput: 128, promptPrefix: "", systemPrompt: "", promptMode: "realistic", cacheBustMode: "on" };
  let countCalls = 0;
  const mockCount = async (_s, prompt) => {
    countCalls += 1;
    return prompt.fillerWordCount + 120;
  };
  const prompts = await prepareCasePrompts({
    batch: { batchId: 1, concurrency: 4, targetInput: 512 },
    settings,
    requestTotal: 8,
    roundIndex: 1,
    benchmarkRunId: "r1",
    tokenMode: "tokenize",
    countTokensFn: mockCount
  });

  assert.equal(prompts.length, 8);
  assert.ok(countCalls <= 5, `Calibrate once per case (<=5 calls), not per request; got ${countCalls}`);
  const uniquePrefixes = new Set(prompts.map((p) => p.userPrompt.slice(0, 80)));
  assert.equal(uniquePrefixes.size, 8, "Every request prompt should have a unique cache-bust prefix");
});

test("estimatePromptBudgetTokens runs in O(1) even for 262144 tokens", () => {
  const start = performance.now();
  const budget = estimatePromptBudgetTokens(262144, {
    targetOutput: 4096,
    promptPrefix: "",
    systemPrompt: "",
    cacheBustMode: "on",
    promptMode: "realistic"
  });
  const elapsed = performance.now() - start;
  assert.ok(budget.requestedTokens > 266000);
  assert.ok(elapsed < 50, `Expected fast O(1) budget estimate, took ${elapsed}ms`);
});

test("buildRequestBody supports realistic mode, ignore_eos, Ollama num_ctx & think=false, and reasoning profiles", () => {
  const realisticPrompt = buildPrompt(256, { targetOutput: 256, promptMode: "realistic", cacheBustMode: "on" }, "m1");
  assert.ok(!realisticPrompt.userPrompt.includes("each word benchmark"), "Realistic mode must not repeat 'benchmark'");

  // vLLM OpenAI request
  const vllmBody = buildRequestBody(
    {
      completionEndpoint: "/v1/chat/completions",
      manualModel: "Qwen/Qwen3-32B",
      targetOutput: 512,
      temperature: 0,
      strictComparable: true,
      reasoningMode: "auto_off",
      cacheBustMode: "on",
      ignoreEosMode: "auto",
      maxTokenField: "max_tokens",
      extraBodyText: ""
    },
    realisticPrompt,
    { frameworkName: "vLLM 0.8", isVllm: true }
  );
  assert.equal(vllmBody.ignore_eos, true);
  assert.equal(vllmBody.cache_salt, "m1");
  assert.equal(vllmBody.chat_template_kwargs?.enable_thinking, false);
  assert.equal(vllmBody.max_tokens, 512);

  // Ollama Native request
  const ollamaBody = buildRequestBody(
    {
      completionEndpoint: "/api/chat",
      manualModel: "qwen3:32b",
      targetOutput: 1024,
      maxTokens: 16384,
      temperature: 0,
      strictComparable: true,
      reasoningMode: "auto_off",
      extraBodyText: ""
    },
    { systemPrompt: "", userPrompt: "hi", estimatedInputTokens: 16384 },
    { maxModelLen: 32768 }
  );
  assert.equal(ollamaBody.think, false);
  assert.equal(ollamaBody.options.num_predict, 1024);
  assert.ok(ollamaBody.options.num_ctx >= 16384 + 1024 + 512, `Expected num_ctx >= 17920, got ${ollamaBody.options.num_ctx}`);
  assert.ok(ollamaBody.options.num_ctx <= 32768);

  // DeepSeek V3.1 on vLLM & gpt-oss & Qwen4
  assert.equal(resolveReasoningProfile("DeepSeek-V3.1", "vLLM", "auto_off").requestPatch.chat_template_kwargs?.thinking, false);
  assert.equal(resolveReasoningProfile("gpt-oss-120b", "vLLM", "auto_off").requestPatch.reasoning_effort, "low");

  const qwen4Profile = resolveReasoningProfile("Qwen4-35B-A3B", "vLLM", "auto_off");
  assert.equal(qwen4Profile.family, "Qwen4");
  assert.equal(qwen4Profile.canDisable, true);
  assert.equal(qwen4Profile.requestPatch.chat_template_kwargs?.enable_thinking, false);

  const qwen4ResponsesBody = buildRequestBody(
    {
      endpointProfile: "openai_responses",
      completionEndpoint: "/v1/responses",
      manualModel: "Qwen4-35B-A3B",
      targetOutput: 2048,
      temperature: 0,
      strictComparable: true,
      reasoningMode: "auto_off",
      cacheBustMode: "on",
      ignoreEosMode: "auto",
      extraBodyText: ""
    },
    realisticPrompt,
    { frameworkName: "vLLM 0.33.0.dev0", isVllm: true }
  );
  assert.equal(qwen4ResponsesBody.chat_template_kwargs?.enable_thinking, false);
  assert.equal(qwen4ResponsesBody.ignore_eos, true);
  assert.equal(qwen4ResponsesBody.max_output_tokens, 2048);
});

test("extractTextParts parses reasoning_content even when content is empty string", () => {
  const parts = extractTextParts({ content: "", reasoning_content: "Thinking step 1" });
  assert.equal(parts.contentText, "");
  assert.equal(parts.reasoningText, "Thinking step 1");

  const both = extractTextParts({ content: "Final answer", reasoning_content: "Chain of thought" });
  assert.equal(both.contentText, "Final answer");
  assert.equal(both.reasoningText, "Chain of thought");
});

test("createThinkTagSplitter splits inline <think>...</think> across chunk boundaries", () => {
  const splitter = createThinkTagSplitter();
  const chunks = ["<th", "ink>step ", "one</thi", "nk>Hello ", "world"];
  let content = "";
  let reasoning = "";
  for (const c of chunks) {
    const res = splitter.push(c);
    content += res.contentText;
    reasoning += res.reasoningText;
  }
  const rem = splitter.flush();
  content += rem.contentText;
  reasoning += rem.reasoningText;

  assert.equal(reasoning, "step one");
  assert.equal(content, "Hello world");
});

test("readOpenAiSseResponse aligns TTFT/TPOT with total completion_tokens when reasoning_content is emitted", async () => {
  const sseChunks = [
    'data: {"choices":[{"delta":{"content":"","reasoning_content":"think1"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"","reasoning_content":" think2"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"Answer token 1"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":" token 2"}}]}\n\n',
    'data: {"choices":[],"usage":{"prompt_tokens":1000,"completion_tokens":500}}\n\n',
    'data: [DONE]\n\n'
  ];

  // Deterministic timestamps: start=0, chunk0(reason)=1000ms, chunk1(reason)=3000ms, chunk2(answer)=5000ms, chunk3=6000ms, usage=6000ms, end=6000ms
  const times = [1000, 3000, 5000, 6000, 6000, 6000];
  let idx = 0;
  const nowFn = () => times[Math.min(idx++, times.length - 1)];

  const response = { body: makeReadableStream(sseChunks) };
  const result = await readOpenAiSseResponse({
    response,
    requestStartedAt: 0,
    requestIndex: 1,
    sharedPrompt: { estimatedInputTokens: 1000, tokenCountMode: "render" },
    settings: { strictComparable: true },
    nowFn
  });

  assert.equal(result.hasReasoningOutput, true);
  assert.equal(result.ttftMs, 1000, "Hardware TTFT should mark first emitted token (reasoning)");
  assert.equal(result.answerTtftMs, 5000, "Answer TTFT should mark first final-answer token");
  // TPOT = (6000 - 1000) / (500 - 1) ≈ 10.02 ms/tok (consistent with 500 total tokens over 5s, NOT (6000-5000)/499 = 2ms!)
  assert.ok(result.tpotMs > 9.9 && result.tpotMs < 10.2, `Expected TPOT ~10.02ms, got ${result.tpotMs}`);
  assert.equal(result.outputText, undefined, "Should not retain verbose outputText in memory");
});

test("readOllamaChatResponse parses message.thinking and NDJSON usage", async () => {
  const ndjson = [
    '{"message":{"role":"assistant","thinking":"hmm...","content":""},"done":false}\n',
    '{"message":{"role":"assistant","content":"Final text"},"done":false}\n',
    '{"message":{"role":"assistant","content":""},"done":true,"prompt_eval_count":512,"eval_count":100}\n'
  ];
  const times = [200, 500, 1200, 1200];
  let i = 0;
  const result = await readOllamaChatResponse({
    response: { body: makeReadableStream(ndjson) },
    requestStartedAt: 0,
    requestIndex: 1,
    sharedPrompt: { estimatedInputTokens: 512, tokenCountMode: "heuristic" },
    settings: { strictComparable: true },
    nowFn: () => times[Math.min(i++, times.length - 1)]
  });

  assert.equal(result.hasReasoningOutput, true);
  assert.equal(result.inputTokens, 512);
  assert.equal(result.outputTokens, 100);
  assert.equal(result.ttftMs, 200);
  assert.equal(result.answerTtftMs, 500);
  assert.equal(result.comparable, true);
});

test("buildPrompt handles 1M (1048576) tokens cleanly and estimateTokens matches single-pass expectations", () => {
  assert.equal(estimateTokens("hello world 123, 测试!"), Math.round(2 + 0.4 + 2.4 + 0.3));
  assert.equal(estimateTokens("   "), 0);

  const start = performance.now();
  const hugePrompt = buildPrompt(1048576, {
    targetOutput: 512,
    promptMode: "realistic",
    cacheBustMode: "on",
    systemPrompt: "",
    promptPrefix: ""
  }, "m-1m");
  const elapsed = performance.now() - start;

  assert.ok(Math.abs(hugePrompt.estimatedInputTokens - 1048576) <= 10, `Expected ~1M tokens, got ${hugePrompt.estimatedInputTokens}`);
  assert.ok(elapsed < 1500, `1M prompt generation should complete swiftly, took ${elapsed}ms`);
});

test("buildRequestBody builds canonical OpenAI Responses API (/v1/responses) payloads", () => {
  const prompt = buildPrompt(512, { targetOutput: 256, promptMode: "realistic", cacheBustMode: "on", systemPrompt: "You are concise." }, "rm1");
  const o3Body = buildRequestBody(
    {
      completionEndpoint: "/v1/responses",
      manualModel: "o3-mini",
      targetOutput: 256,
      temperature: 0,
      strictComparable: true,
      reasoningMode: "auto_off",
      cacheBustMode: "on",
      ignoreEosMode: "auto",
      extraBodyText: '{"max_tokens":999}'
    },
    prompt,
    { frameworkName: "OpenAI", isVllm: false }
  );
  assert.equal(o3Body.model, "o3-mini");
  assert.equal(typeof o3Body.input, "string");
  assert.ok(o3Body.instructions.includes("You are concise."));
  assert.equal(o3Body.max_output_tokens, 256);
  assert.equal(o3Body.store, false);
  assert.equal(o3Body.stream, true);
  assert.deepEqual(o3Body.reasoning, { effort: "low" });
  assert.equal(o3Body.messages, undefined);
  assert.equal(o3Body.max_tokens, undefined);
  assert.equal(o3Body.stream_options, undefined);

  const vllmRespBody = buildRequestBody(
    {
      completionEndpoint: "/v1/responses",
      manualModel: "Qwen/Qwen3-32B",
      targetOutput: 256,
      temperature: 0,
      strictComparable: true,
      reasoningMode: "auto_off",
      cacheBustMode: "on",
      ignoreEosMode: "auto",
      extraBodyText: ""
    },
    prompt,
    { frameworkName: "vLLM 0.9", isVllm: true }
  );
  assert.equal(vllmRespBody.ignore_eos, true);
  assert.equal(vllmRespBody.cache_salt, "rm1");
  assert.equal(vllmRespBody.chat_template_kwargs?.enable_thinking, false);
});

test("readOpenAiResponsesResponse parses SSE reasoning/output_text deltas, usage, and response.failed", async () => {
  const sseChunks = [
    'event: response.created\ndata: {"type":"response.created","response":{"id":"resp_1"}}\n\n',
    'event: response.reasoning_summary_text.delta\ndata: {"type":"response.reasoning_summary_text.delta","delta":"Step 1: analyze."}\n\n',
    'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"Final "}\n\n',
    'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"answer."}\n\n',
    'event: response.completed\ndata: {"type":"response.completed","response":{"id":"resp_1","usage":{"input_tokens":1024,"output_tokens":200,"total_tokens":1224,"output_tokens_details":{"reasoning_tokens":50}}}}\n\n'
  ];
  const times = [50, 300, 900, 1200, 2300, 2300];
  let idx = 0;
  const result = await readOpenAiResponsesResponse({
    response: { body: makeReadableStream(sseChunks) },
    requestStartedAt: 0,
    requestIndex: 1,
    sharedPrompt: { estimatedInputTokens: 1024, tokenCountMode: "responses_input_tokens" },
    settings: { strictComparable: true },
    nowFn: () => times[Math.min(idx++, times.length - 1)]
  });

  assert.equal(result.comparable, true);
  assert.equal(result.exactUsage, true);
  assert.equal(result.hasReasoningOutput, true);
  assert.equal(result.inputTokens, 1024);
  assert.equal(result.outputTokens, 200);
  assert.equal(result.ttftMs, 300);
  assert.equal(result.answerTtftMs, 900);
  // TPOT = (2300 - 300) / 199 ≈ 10.05 ms/tok
  assert.ok(result.tpotMs > 10.0 && result.tpotMs < 10.1, `Expected TPOT ~10.05ms, got ${result.tpotMs}`);

  // Error handling on response.failed
  const failedChunks = [
    'event: response.failed\ndata: {"type":"response.failed","response":{"error":{"code":"server_error","message":"Backend overloaded"}}}\n\n'
  ];
  await assert.rejects(
    () => readOpenAiResponsesResponse({
      response: { body: makeReadableStream(failedChunks) },
      requestStartedAt: 0,
      requestIndex: 2,
      sharedPrompt: { estimatedInputTokens: 100 },
      settings: { strictComparable: true }
    }),
    /Backend overloaded/
  );

  // Non-streaming extractResponsesOutputParts
  const extracted = extractResponsesOutputParts({
    output: [
      { type: "reasoning", summary: [{ type: "summary_text", text: "Plan" }] },
      { type: "message", content: [{ type: "output_text", text: "Result body" }] }
    ]
  });
  assert.equal(extracted.reasoningText, "Plan");
  assert.equal(extracted.contentText, "Result body");
});
