import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const SRC_DIR = path.join(ROOT, "src");
const JS_DIR = path.join(SRC_DIR, "js");
const OUT_FILE = path.join(ROOT, "llm-api-benchmark.html");

const MODULE_ORDER = [
  "constants.mjs",
  "utils.mjs",
  "i18n.mjs",
  "prometheus.mjs",
  "prompt.mjs",
  "streaming.mjs",
  "metrics.mjs",
  "charts.mjs",
  "compare.mjs",
  "export.mjs",
  "snapshot.mjs",
  "app.mjs"
];

function stripModuleSyntax(source, fileName) {
  let code = source.replace(/\r\n/g, "\n");
  // Remove single-line and multi-line relative ESM imports.
  code = code.replace(/^import\s+[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "");
  code = code.replace(/^import\s+["'][^"']+["'];?\s*$/gm, "");
  // Remove export default / export { ... } blocks if any.
  code = code.replace(/^export\s*\{[\s\S]*?\};?\s*$/gm, "");
  // Strip `export ` prefix on declarations.
  code = code.replace(/^export\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b)/gm, "");
  return `// === Module: ${fileName} ===\n${code.trim()}\n`;
}

function build() {
  const template = fs.readFileSync(path.join(SRC_DIR, "template.html"), "utf8");
  const css = fs.readFileSync(path.join(SRC_DIR, "styles.css"), "utf8").trim();

  const jsParts = MODULE_ORDER.map((fileName) => {
    const filePath = path.join(JS_DIR, fileName);
    const source = fs.readFileSync(filePath, "utf8");
    return stripModuleSyntax(source, fileName);
  });

  const bundledJs = `(() => {\n  "use strict";\n\n${jsParts.join("\n")}\n})();`;

  // Validate bundled JS syntax before writing output.
  try {
    new vm.Script(bundledJs, { filename: "llm-api-benchmark.bundle.js" });
  } catch (error) {
    console.error("Syntax error in bundled JS:", error);
    process.exit(1);
  }

  if (!template.includes("/*__INLINE_CSS__*/") || !template.includes("/*__INLINE_JS__*/")) {
    throw new Error("Template is missing /*__INLINE_CSS__*/ or /*__INLINE_JS__*/ placeholders.");
  }

  const indentedCss = css
    .split("\n")
    .map((line) => (line ? `    ${line}` : ""))
    .join("\n");

  const output = template
    .replace("/*__INLINE_CSS__*/", () => indentedCss)
    .replace("/*__INLINE_JS__*/", () => bundledJs);

  fs.writeFileSync(OUT_FILE, output, "utf8");
  const bytes = Buffer.byteLength(output, "utf8");
  const lines = output.split("\n").length;
  console.log(`Built ${path.relative(ROOT, OUT_FILE)} (${lines} lines, ${(bytes / 1024).toFixed(1)} KB)`);
}

build();
