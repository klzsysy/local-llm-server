import { APP_VERSION, POWERED_BY_MODEL, SHARE_QR_MATRIX } from "./constants.mjs";
import { getResolvedLanguage, pickText, t } from "./i18n.mjs";
import { buildConcurrencyToneFromColor, resolveConcurrencyColor } from "./charts.mjs";
import { computeRunSummaryMetrics } from "./metrics.mjs";
import {
  escapeHtml,
  estimateTextWidth,
  formatInteger,
  formatNumber,
  formatTokenCountCompact,
  renderDurationOrDash,
  renderNumberOrDash,
  renderTpotOrDash,
  sum,
  trimText
} from "./utils.mjs";

export function getSharePalette(isLightTheme) {
  const isLight = isLightTheme != null
    ? Boolean(isLightTheme)
    : (typeof document !== "undefined" && document.body?.dataset?.theme === "light");
  if (isLight) {
    return {
      mode: "light",
      bgTop: "#f5f9ff",
      bgBottom: "#edf4fb",
      grad1: "rgba(88, 175, 255, 0.18)",
      grad2: "rgba(255, 197, 117, 0.16)",
      text: "#10233e",
      muted: "#5d6f86",
      kicker: "#0a63d8",
      panel: "rgba(255,255,255,0.94)",
      shadow: "rgba(36,66,110,0.12)",
      border: "rgba(103,138,178,0.18)",
      subpanel: "rgba(255,255,255,0.88)",
      subpanelBorder: "rgba(103,138,178,0.14)",
      chartBg: "rgba(245,250,255,0.96)",
      chartBorder: "rgba(103,138,178,0.12)",
      tableHead: "rgba(244,248,253,0.98)",
      tableHeadText: "#4a617d",
      tableBorder: "rgba(103,138,178,0.16)",
      rowBorder: "rgba(103,138,178,0.1)",
      rowAlt: "rgba(13,53,95,0.025)"
    };
  }

  return {
    mode: "dark",
    bgTop: "#0d1728",
    bgBottom: "#08111e",
    grad1: "rgba(89, 212, 255, 0.16)",
    grad2: "rgba(255, 178, 89, 0.16)",
    text: "#e6f2ff",
    muted: "#93abc8",
    kicker: "#7fe4ff",
    panel: "rgba(10,20,35,0.94)",
    shadow: "rgba(4,10,18,0.42)",
    border: "rgba(122,170,220,0.12)",
    subpanel: "rgba(15,28,46,0.86)",
    subpanelBorder: "rgba(122,170,220,0.1)",
    chartBg: "rgba(6,12,23,0.72)",
    chartBorder: "rgba(120,168,214,0.08)",
    tableHead: "rgba(11,21,35,0.98)",
    tableHeadText: "#d7ebff",
    tableBorder: "rgba(124,170,214,0.18)",
    rowBorder: "rgba(124,170,214,0.08)",
    rowAlt: "rgba(255,255,255,0.015)"
  };
}

export function drawSvgPanel(x, y, width, height, fill, stroke, radius) {
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${fill}" stroke="${stroke}"></rect>`;
}

export function estimatePillWidth(text) {
  return Math.max(52, estimateTextWidth(text, 11.5, 0.62) + 22);
}

export function drawSharePill(x, y, width, height, text, tone, fontSize) {
  const safeWidth = Math.max(42, width);
  const safeFontSize = fontSize || 11.5;
  const textX = x + (safeWidth / 2);
  return `
    <rect x="${x}" y="${y}" width="${safeWidth}" height="${height}" rx="${height / 2}" fill="${tone.fill}" stroke="${tone.stroke}"></rect>
    <text x="${textX}" y="${y + Math.round((height / 2) + (safeFontSize * 0.38))}" fill="${tone.text}" font-size="${safeFontSize}" font-weight="700" text-anchor="middle">${escapeHtml(text)}</text>
  `;
}

export function wrapTextToFit(text, maxWidth, fontSize, ratio, maxLines) {
  const source = String(text || "").trim();
  if (!source) {
    return [];
  }

  const lines = [];
  let current = "";

  const flushCurrent = () => {
    if (current) {
      lines.push(current.trim());
      current = "";
    }
  };

  for (const char of source) {
    const next = current + char;
    if (!current || estimateTextWidth(next, fontSize, ratio) <= maxWidth) {
      current = next;
      continue;
    }

    const breakIndex = Math.max(current.lastIndexOf(" "), current.lastIndexOf("/"), current.lastIndexOf("-"));
    if (breakIndex > 0 && breakIndex < current.length - 1) {
      const head = current.slice(0, breakIndex).trim();
      const tail = current.slice(breakIndex + 1).trim();
      lines.push(head);
      current = `${tail}${char}`;
    } else {
      flushCurrent();
      current = char;
    }

    if (maxLines && lines.length >= maxLines) {
      break;
    }
  }

  if (!maxLines || lines.length < maxLines) {
    flushCurrent();
  }

  if (maxLines && lines.length > maxLines) {
    lines.length = maxLines;
  }

  if (maxLines && current && lines.length === maxLines) {
    const lastIndex = lines.length - 1;
    const base = lines[lastIndex].replace(/\.\.\.$/, "");
    let next = `${base}...`;
    while (estimateTextWidth(next, fontSize, ratio) > maxWidth && next.length > 3) {
      next = `${next.slice(0, -4)}...`;
    }
    if (estimateTextWidth(next, fontSize, ratio) > maxWidth) {
      next = base.slice(0, 1) || source.slice(0, 1) || "";
    }
    lines[lastIndex] = next;
  }

  return lines;
}

export function renderSvgTextLines(x, y, lines, options) {
  const {
    fontSize = 14,
    lineHeight = 18,
    fill = "#000000",
    fontWeight = 400,
    textAnchor = "start"
  } = options || {};

  if (!lines || !lines.length) {
    return "";
  }

  return `
    <text x="${x}" y="${y}" fill="${fill}" font-size="${fontSize}" font-weight="${fontWeight}" text-anchor="${textAnchor}">
      ${lines.map((line, index) => `<tspan x="${x}" dy="${index === 0 ? 0 : lineHeight}">${escapeHtml(line)}</tspan>`).join("")}
    </text>
  `;
}

function drawQrMatrixSvg(x, y, matrix, options) {
  const rows = Array.isArray(matrix) ? matrix : [];
  const moduleSize = Math.max(1, Number(options?.moduleSize) || 3);
  const quietZone = Math.max(0, Number(options?.quietZone) || 0);
  const darkFill = options?.darkFill || "#000000";
  const lightFill = options?.lightFill || "#ffffff";
  const radius = Number(options?.borderRadius) || 0;
  const count = rows.length;
  const size = (count + (quietZone * 2)) * moduleSize;
  let path = "";

  rows.forEach((row, rowIndex) => {
    const line = String(row || "");
    for (let columnIndex = 0; columnIndex < line.length; columnIndex += 1) {
      if (line[columnIndex] !== "1") {
        continue;
      }
      const cellX = x + ((columnIndex + quietZone) * moduleSize);
      const cellY = y + ((rowIndex + quietZone) * moduleSize);
      path += `M${cellX} ${cellY}h${moduleSize}v${moduleSize}h-${moduleSize}Z`;
    }
  });

  return {
    size,
    svg: `
      <rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${radius}" fill="${lightFill}"></rect>
      <path d="${path}" fill="${darkFill}"></path>
    `
  };
}

function drawShareQrBadgeSvg(x, y, width, palette) {
  const padding = 8;
  const qrModuleSize = 2.12;
  const qr = drawQrMatrixSvg(x + ((width - ((SHARE_QR_MATRIX.length + 4) * qrModuleSize)) / 2), y + padding, SHARE_QR_MATRIX, {
    moduleSize: qrModuleSize,
    quietZone: 2,
    lightFill: "#ffffff",
    darkFill: "#0b1422",
    borderRadius: 10
  });
  const label = pickText("获取测试工具", "Get the tool");
  const labelLines = wrapTextToFit(label, width - 14, 9.2, 0.54, 2);
  const labelY = y + padding + qr.size + 12;

  return {
    width,
    height: 82,
    svg: `
      <rect x="${x + 4}" y="${y + 6}" width="${width}" height="82" rx="15" fill="${palette.shadow || "rgba(0,0,0,0.16)"}" opacity="0.62"></rect>
      ${drawSvgPanel(x, y, width, 82, palette.subpanel, palette.subpanelBorder, 15)}
      ${qr.svg}
      ${renderSvgTextLines(x + (width / 2), labelY, labelLines, {
        fontSize: 9.2,
        lineHeight: 11,
        fill: palette.text,
        fontWeight: 700,
        textAnchor: "middle"
      })}
    `
  };
}

function drawShareMetricCard(x, y, width, height, label, value, note, palette, compactValue, dense, options) {
  const config = options || {};
  const valueFontSize = compactValue ? (dense ? 13 : 16) : (dense ? 21 : 24);
  const valueLineHeight = compactValue ? (dense ? 17 : 20) : (dense ? 23 : 28);
  const contentWidth = width - (compactValue ? 24 : 32);
  const labelY = y + (dense ? 18 : 22);
  const valueY = y + (compactValue ? (dense ? 34 : 48) : (dense ? 42 : 54));
  const widthRatio = compactValue ? 0.52 : 0.56;
  const valueLines = wrapTextToFit(value || "-", contentWidth, valueFontSize, widthRatio, config.maxValueLines || 2);
  const noteLines = note
    ? wrapTextToFit(note || "", contentWidth, 10.5, 0.55, config.maxNoteLines || 1)
    : [];
  const noteY = valueY + (valueLines.length * valueLineHeight) + (noteLines.length ? 4 : 0);

  return `
    ${drawSvgPanel(x, y, width, height, palette.subpanel, palette.subpanelBorder, 18)}
    <text x="${x + (compactValue ? 12 : 16)}" y="${labelY}" fill="${palette.muted}" font-size="10.5" font-weight="700" letter-spacing="0.5">${escapeHtml(label)}</text>
    ${renderSvgTextLines(x + (compactValue ? 12 : 16), valueY, valueLines, {
      fontSize: valueFontSize,
      lineHeight: valueLineHeight,
      fill: palette.text,
      fontWeight: 800
    })}
    ${renderSvgTextLines(x + (compactValue ? 12 : 16), noteY, noteLines, {
      fontSize: 10.5,
      lineHeight: 14,
      fill: palette.muted
    })}
  `;
}

function drawShareFeatureChipSvg(x, y, width, height, text, fontSize) {
  const safeFontSize = fontSize || 12;
  const maxWidth = Math.max(24, width - 16);
  const wrapped = wrapTextToFit(text, maxWidth, safeFontSize, 0.62, 1);
  const safeText = wrapped[0] || text;
  return `
    <rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${height / 2}" fill="url(#share-feature-chip)"></rect>
    <text x="${x + (width / 2)}" y="${y + Math.round((height / 2) + (safeFontSize * 0.38))}" fill="#07111f" font-size="${safeFontSize}" font-weight="700" text-anchor="middle">${escapeHtml(safeText)}</text>
  `;
}

function layoutShareFeatureChips(x, y, maxWidth, features, options) {
  if (!features.length) {
    return { svg: "", height: 0 };
  }

  const config = options || {};
  const gap = config.gap ?? 8;
  const chipHeight = config.chipHeight ?? 26;
  const rowGap = config.rowGap ?? 8;
  const fontSize = config.fontSize ?? 12;
  const horizontalPadding = config.horizontalPadding ?? 24;
  const minWidth = config.minWidth ?? 56;
  const maxX = x + maxWidth;
  let cursorX = x;
  let cursorY = y;
  let rowCount = 1;
  let svg = "";

  features.forEach((item) => {
    const label = String(item || "").trim();
    if (!label) {
      return;
    }
    const textWidth = estimateTextWidth(label, fontSize, 0.62);
    const chipWidth = Math.min(maxWidth, Math.max(minWidth, textWidth + horizontalPadding));

    if (cursorX !== x && (cursorX + chipWidth) > maxX) {
      cursorX = x;
      cursorY += chipHeight + rowGap;
      rowCount += 1;
    }

    svg += drawShareFeatureChipSvg(cursorX, cursorY, chipWidth, chipHeight, label, fontSize);
    cursorX += chipWidth + gap;
  });

  return {
    svg,
    height: (rowCount * chipHeight) + ((rowCount - 1) * rowGap)
  };
}

function drawShareFrameworkFeatureCard(x, y, width, frameworkValue, featureValues, palette) {
  const safeFramework = frameworkValue || t("unitNotSet");
  const safeFeatures = Array.isArray(featureValues) ? featureValues.filter(Boolean) : [];
  const contentX = x + 16;
  const contentWidth = width - 32;
  const frameworkText = trimText(safeFramework, 30);
  const frameworkY = y + 50;
  const frameworkWidth = estimateTextWidth(frameworkText, 14, 0.56);
  const inlineChipWidth = contentWidth - frameworkWidth - 14;
  const chipLayout = layoutShareFeatureChips(
    inlineChipWidth >= 120 ? contentX + frameworkWidth + 14 : contentX,
    inlineChipWidth >= 120 ? y + 34 : y + 62,
    inlineChipWidth >= 120 ? inlineChipWidth : contentWidth,
    safeFeatures,
    {
      chipHeight: 20,
      fontSize: 10,
      gap: 6,
      rowGap: 6,
      horizontalPadding: 20,
      minWidth: 44
    }
  );
  const height = Math.max(74, safeFeatures.length
    ? (inlineChipWidth >= 120 ? chipLayout.height + 52 : chipLayout.height + 78)
    : 74);

  return {
    y,
    height,
    svg: `
      ${drawSvgPanel(x, y, width, height, palette.subpanel, palette.subpanelBorder, 18)}
      <text x="${contentX}" y="${y + 24}" fill="${palette.muted}" font-size="10.5" font-weight="700" letter-spacing="0.5">${escapeHtml(pickText("推理框架 / Feature", "Inference Framework / Features"))}</text>
      ${renderSvgTextLines(contentX, frameworkY, [frameworkText], {
        fontSize: 14,
        lineHeight: 18,
        fill: palette.text,
        fontWeight: 800
      })}
      ${chipLayout.svg}
    `
  };
}

function drawShareLegend(items, x, y, maxWidth, palette) {
  if (!items.length) {
    return { svg: "", height: 0 };
  }

  const gap = 20;
  const rowGap = 14;
  const lineWidth = 14;
  const labelGap = 8;
  let cursorX = x;
  let cursorY = y;
  let rowCount = 1;

  const svg = items.map((item) => {
    const textWidth = estimateTextWidth(item.label, 12, 0.56);
    const blockWidth = lineWidth + labelGap + textWidth;
    if (cursorX > x && (cursorX - x + blockWidth) > maxWidth) {
      cursorX = x;
      cursorY += rowGap;
      rowCount += 1;
    }
    const dashAttr = item.isBaseline ? ' stroke-dasharray="4 3"' : "";
    const block = `
      <line x1="${cursorX}" y1="${cursorY}" x2="${cursorX + lineWidth}" y2="${cursorY}" stroke="${item.color}" stroke-width="3"${dashAttr} stroke-linecap="round"></line>
      <text x="${cursorX + lineWidth + labelGap}" y="${cursorY + 4}" fill="${palette.muted}" font-size="12">${escapeHtml(item.label)}</text>
    `;
    cursorX += blockWidth + gap;
    return block;
  }).join("");

  return {
    svg,
    height: 4 + ((rowCount - 1) * rowGap)
  };
}

function drawShareResultsTable(x, y, width, palette, results, allConcurrencies) {
  const headerHeight = 36;
  const rowHeight = 36;
  const safeResults = (results || []).slice();
  const baseWidths = [52, 86, 78, 82, 82, 96, 76, 98, 98, 82, 82, 82, 86];
  const scale = width / sum(baseWidths);
  const widths = baseWidths.map((item, index) => index === baseWidths.length - 1
    ? width - sum(baseWidths.slice(0, -1).map((value) => value * scale))
    : item * scale);
  const isZh = getResolvedLanguage() === "zh";
  const headers = isZh
    ? ["Case", "并发", "目标输入", "平均输入", "平均输出", "Prefill", "Req/s", "Decode", "Total", "TTFT P50", "TTFT P95", "TPOT P50", "E2EL P50"]
    : ["Case", "Conc", "Target In", "Avg In", "Avg Out", "Prefill", "Req/s", "Decode", "Total", "TTFT P50", "TTFT P95", "TPOT P50", "E2EL P50"];
  const tableHeight = headerHeight + (safeResults.length * rowHeight);
  const tableBottom = y + tableHeight;
  let svg = `
    ${drawSvgPanel(x, y, width, tableHeight, palette.subpanel, palette.subpanelBorder, 18)}
    <rect x="${x}" y="${y}" width="${width}" height="${headerHeight}" rx="18" fill="${palette.tableHead}"></rect>
  `;

  let cursorX = x;
  headers.forEach((header, index) => {
    const cellWidth = widths[index];
    svg += `<text x="${cursorX + 5}" y="${y + 22}" fill="${palette.tableHeadText}" font-size="9.5" font-weight="700">${escapeHtml(header)}</text>`;
    if (index > 0) {
      svg += `<line x1="${cursorX}" y1="${y}" x2="${cursorX}" y2="${tableBottom}" stroke="${palette.tableBorder}" opacity="0.45"></line>`;
    }
    cursorX += cellWidth;
  });

  safeResults.forEach((row, rowIndex) => {
    const rowY = y + headerHeight + (rowIndex * rowHeight);
    if (rowIndex % 2 === 1) {
      svg += `<rect x="${x + 1}" y="${rowY}" width="${width - 2}" height="${rowHeight}" fill="${palette.rowAlt}"></rect>`;
    }
    svg += `<line x1="${x}" y1="${rowY}" x2="${x + width}" y2="${rowY}" stroke="${palette.rowBorder}"></line>`;

    const concLabel = Number(row.concurrency) === 1
      ? (isZh ? t("concurrencySingle") : "1")
      : (isZh ? t("concurrencyParallel", { count: formatInteger(row.concurrency) }) : formatInteger(row.concurrency));
    const values = [
      `#${row.batchId}`,
      concLabel,
      formatTokenCountCompact(row.targetInput),
      renderNumberOrDash(row.inputTokens, 0),
      renderNumberOrDash(row.outputTokens, 0),
      renderNumberOrDash(row.observedPrefillThroughput, 1),
      renderNumberOrDash(row.requestThroughput, 2),
      renderNumberOrDash(row.observedDecodeThroughput, 1),
      renderNumberOrDash(row.totalTokenThroughput, 1),
      renderDurationOrDash(row.ttftP50Ms),
      renderDurationOrDash(row.ttftP95Ms),
      renderTpotOrDash(row.tpotP50Ms),
      renderDurationOrDash(row.e2elP50Ms)
    ];

    let cellX = x;
    values.forEach((value, index) => {
      const cellWidth = widths[index];
      if (index === 1) {
        const color = resolveConcurrencyColor(row.concurrency, allConcurrencies);
        const tone = buildConcurrencyToneFromColor(color, palette.mode === "light");
        svg += drawSharePill(cellX + 5, rowY + 7, Math.min(cellWidth - 10, estimatePillWidth(value)), 22, value, tone, 10);
      } else {
        const fontSize = 10;
        const wrapped = wrapTextToFit(String(value || "-"), Math.max(20, cellWidth - 8), fontSize, 0.58, 1);
        svg += `<text x="${cellX + 5}" y="${rowY + 22}" fill="${palette.text}" font-size="${fontSize}">${escapeHtml(wrapped[0] || "-")}</text>`;
      }
      cellX += cellWidth;
    });
  });

  svg += `<line x1="${x}" y1="${tableBottom}" x2="${x + width}" y2="${tableBottom}" stroke="${palette.rowBorder}"></line>`;
  return { svg, height: tableHeight };
}

export function buildShareSnapshotSvgDocument({
  width = 880,
  isLightTheme,
  results,
  requestDetails,
  planLength,
  modelName,
  modelContext,
  testConfigValue,
  testConfigNote,
  strictComparable,
  hardware,
  features,
  baselineLabel,
  charts
}) {
  const palette = getSharePalette(isLightTheme);
  const outerPadding = 18;
  const gap = 16;
  const contentWidth = width - (outerPadding * 2);
  let cursorY = outerPadding;

  // Hero section
  const heroHeight = 64;
  const heroSvg = `
    ${drawSvgPanel(outerPadding, cursorY, contentWidth, heroHeight, palette.panel, palette.border, 24)}
    <text x="${outerPadding + 24}" y="${cursorY + 40}" fill="${palette.kicker}" font-size="24" font-weight="800" letter-spacing="0.6">LLM API Benchmark Snapshot</text>
  `;
  cursorY += heroHeight + gap;

  // Summary section
  const summaryMetrics = computeRunSummaryMetrics(results, requestDetails);
  const totalBatches = planLength || summaryMetrics.completedBatches;
  const innerX = outerPadding + 20;
  const innerWidth = contentWidth - 40;
  const cardGap = 10;
  const rowGap = 10;
  const cardWidth = (innerWidth - (cardGap * 2)) / 3;
  const cardHeight = 76;

  const summaryCards = [
    {
      label: pickText("Case 进度", "Case Progress"),
      value: `${summaryMetrics.completedBatches} / ${totalBatches}`,
      note: `${formatNumber(summaryMetrics.successRate, 1)}% ${pickText("成功", "OK")} · ${strictComparable ? pickText("严格可比", "Strict") : pickText("宽松", "Relaxed")}`
    },
    {
      label: "Peak Prefill tok/s",
      value: summaryMetrics.peakPrefill ? `${formatNumber(summaryMetrics.peakPrefill.value, 1)} tok/s` : "-",
      note: summaryMetrics.peakPrefill
        ? `C${summaryMetrics.peakPrefill.row.concurrency} @ ${formatTokenCountCompact(summaryMetrics.peakPrefill.row.targetInput)}`
        : "-"
    },
    {
      label: "Peak Decode tok/s",
      value: summaryMetrics.peakDecode ? `${formatNumber(summaryMetrics.peakDecode.value, 1)} tok/s` : "-",
      note: summaryMetrics.bestSingleDecode
        ? `${pickText("单并发", "C1")} ${formatNumber(summaryMetrics.bestSingleDecode.value, 1)} tok/s`
        : (summaryMetrics.peakDecode ? `C${summaryMetrics.peakDecode.row.concurrency} @ ${formatTokenCountCompact(summaryMetrics.peakDecode.row.targetInput)}` : "-")
    },
    {
      label: "TTFT P50",
      value: renderDurationOrDash(summaryMetrics.ttftP50Ms),
      note: `P95 ${renderDurationOrDash(summaryMetrics.ttftP95Ms)} · TPOT ${renderTpotOrDash(summaryMetrics.tpotP50Ms)}`
    },
    {
      label: pickText("模型", "Model"),
      value: modelName || pickText("未选择模型", "No model selected"),
      note: modelContext ? `Context ${formatTokenCountCompact(modelContext)} tok` : (baselineLabel ? `vs ${baselineLabel}` : "")
    },
    {
      label: pickText("测试配置", "Benchmark Setup"),
      value: testConfigValue || "-",
      note: testConfigNote || ""
    },
    {
      label: pickText("系统 / 浏览器", "System / Browser"),
      value: hardware?.system || t("unitNotSet"),
      note: ""
    },
    {
      label: "CPU / Memory",
      value: hardware?.cpu || t("unitNotSet"),
      note: hardware?.memory || t("unitNotSet")
    },
    {
      label: "GPU",
      value: hardware?.gpu || t("unitNotSet"),
      note: ""
    }
  ];

  const cardsRows = Math.ceil(summaryCards.length / 3);
  const cardsBottomY = cursorY + 70 + (cardsRows * cardHeight) + ((cardsRows - 1) * rowGap);
  const frameworkSection = drawShareFrameworkFeatureCard(
    innerX,
    cardsBottomY + 12,
    innerWidth,
    hardware?.framework || t("unitNotSet"),
    features || [],
    palette
  );
  const summaryHeight = (frameworkSection.y + frameworkSection.height) - cursorY + 18;
  let summarySvg = `
    ${drawSvgPanel(outerPadding, cursorY, contentWidth, summaryHeight, palette.panel, palette.border, 24)}
    <text x="${innerX}" y="${cursorY + 34}" fill="${palette.text}" font-size="24" font-weight="800">${escapeHtml(pickText("摘要面板", "Summary"))}</text>
    ${renderSvgTextLines(innerX, cursorY + 52, [pickText("峰值吞吐、延迟、模型、测试配置与硬件摘要。", "Peak throughput, latency, model, setup, and hardware summary.")], {
      fontSize: 13,
      lineHeight: 18,
      fill: palette.muted
    })}
  `;
  summaryCards.forEach((card, index) => {
    const column = index % 3;
    const row = Math.floor(index / 3);
    const cardX = innerX + (cardWidth + cardGap) * column;
    const cardY = cursorY + 70 + (cardHeight + rowGap) * row;
    summarySvg += drawShareMetricCard(cardX, cardY, cardWidth, cardHeight, card.label, card.value, card.note, palette, true, true, {
      maxValueLines: 2,
      maxNoteLines: 1
    });
  });
  summarySvg += frameworkSection.svg;
  cursorY += summaryHeight + gap;

  // Charts section
  const chartCardHeight = 358;
  const chartRowGap = 12;
  const safeCharts = charts || [];
  const chartsHeight = 76 + (safeCharts.length * chartCardHeight) + (Math.max(0, safeCharts.length - 1) * chartRowGap) + 20;
  let chartsSvg = `
    ${drawSvgPanel(outerPadding, cursorY, contentWidth, chartsHeight, palette.panel, palette.border, 24)}
    <text x="${innerX}" y="${cursorY + 34}" fill="${palette.text}" font-size="24" font-weight="800">${escapeHtml(pickText("可视化", "Visualization"))}</text>
    ${renderSvgTextLines(innerX, cursorY + 58, [pickText("不同并发下的 prefill / decode 吞吐与时延曲线。", "Prefill / decode throughput and latency curves across concurrency levels.")], {
      fontSize: 13,
      lineHeight: 18,
      fill: palette.muted
    })}
  `;
  safeCharts.forEach((chart, index) => {
    const cardY = cursorY + 76 + index * (chartCardHeight + chartRowGap);
    const noteLines = wrapTextToFit(chart.note || "", innerWidth - 36, 12, 0.56, 2);
    const hasLegend = (chart.legendItems || []).length > 1;
    const noteHeight = noteLines.length ? 16 + ((noteLines.length - 1) * 16) : 0;
    const legendY = cardY + 46 + noteHeight + 10;
    const legendLayout = hasLegend
      ? drawShareLegend(chart.legendItems, innerX + 18, legendY, innerWidth - 36, palette)
      : { svg: "", height: 0 };
    const boxY = hasLegend ? legendY + legendLayout.height + 10 : cardY + 46 + noteHeight + 12;
    const boxHeight = chartCardHeight - (boxY - cardY) - 8;
    const boxX = innerX + 4;
    const boxWidth = innerWidth - 8;
    const embeddedSvg = chart.embedSvg
      ? chart.embedSvg(boxX + 6, boxY + 6, boxWidth - 12, boxHeight - 12)
      : `<text x="${boxX + boxWidth / 2}" y="${boxY + boxHeight / 2}" fill="#8aa1bf" font-size="14" text-anchor="middle">${escapeHtml(pickText("暂无图表", "No chart yet"))}</text>`;

    chartsSvg += `
      ${drawSvgPanel(innerX, cardY, innerWidth, chartCardHeight, palette.subpanel, palette.subpanelBorder, 20)}
      <text x="${innerX + 18}" y="${cardY + 28}" fill="${palette.text}" font-size="19" font-weight="700">${escapeHtml(chart.title)}</text>
      ${renderSvgTextLines(innerX + 18, cardY + 46, noteLines, { fontSize: 12, lineHeight: 16, fill: palette.muted })}
      ${legendLayout.svg}
      ${drawSvgPanel(boxX, boxY, boxWidth, boxHeight, palette.chartBg, palette.chartBorder, 16)}
      ${embeddedSvg}
    `;
  });
  cursorY += chartsHeight + gap;

  // Results table section
  const allConcurrencies = (results || []).map((item) => item.concurrency);
  const table = drawShareResultsTable(innerX, cursorY + 76, innerWidth, palette, results, allConcurrencies);
  const resultsHeight = 76 + table.height + 20;
  const resultsSvg = `
    ${drawSvgPanel(outerPadding, cursorY, contentWidth, resultsHeight, palette.panel, palette.border, 24)}
    <text x="${innerX}" y="${cursorY + 34}" fill="${palette.text}" font-size="24" font-weight="800">${escapeHtml(pickText("Case 结果", "Case Results"))}</text>
    ${renderSvgTextLines(innerX, cursorY + 58, [pickText("完整 case 结果表，含平均输入/输出与核心吞吐/延迟指标。", "Full case results with avg input/output and key serving metrics.")], {
      fontSize: 13,
      lineHeight: 18,
      fill: palette.muted
    })}
    ${table.svg}
  `;
  cursorY += resultsHeight + 20;

  const floatingQrWidth = 104;
  const floatingQr = drawShareQrBadgeSvg(width - outerPadding - floatingQrWidth, outerPadding - 10, floatingQrWidth, palette);

  const footerY = cursorY;
  const footerHeight = 28;
  const totalHeight = footerY + footerHeight + outerPadding;
  const footerLabel = `SyiY | ${APP_VERSION} | Powered by ${POWERED_BY_MODEL}`;
  const footerTextWidth = estimateTextWidth(footerLabel, 14, 0.56);
  const footerGroupWidth = 22 + 10 + footerTextWidth;
  const footerStartX = (width / 2) - (footerGroupWidth / 2);

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${totalHeight}" viewBox="0 0 ${width} ${totalHeight}">
      <defs>
        <linearGradient id="share-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${palette.bgTop}"></stop>
          <stop offset="100%" stop-color="${palette.bgBottom}"></stop>
        </linearGradient>
        <linearGradient id="share-feature-chip" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#7fe4ff"></stop>
          <stop offset="100%" stop-color="#24c0ff"></stop>
        </linearGradient>
        <linearGradient id="share-zhihu-badge" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#1185fe"></stop>
          <stop offset="100%" stop-color="#0a63d8"></stop>
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="${width}" height="${totalHeight}" fill="url(#share-bg)"></rect>
      <circle cx="120" cy="84" r="240" fill="${palette.grad1}"></circle>
      <circle cx="${width - 120}" cy="102" r="220" fill="${palette.grad2}"></circle>
      ${heroSvg}
      ${summarySvg}
      ${chartsSvg}
      ${resultsSvg}
      ${floatingQr.svg}
      <circle cx="${footerStartX + 10}" cy="${footerY + 11}" r="10" fill="#1185fe"></circle>
      <circle cx="${footerStartX + 10}" cy="${footerY + 11}" r="10" fill="url(#share-zhihu-badge)" opacity="0.95"></circle>
      <text x="${footerStartX + 10}" y="${footerY + 15}" fill="#ffffff" font-size="11" font-weight="800" text-anchor="middle">知</text>
      <text x="${footerStartX + 28}" y="${footerY + 16}" fill="${palette.muted}" font-size="14" font-weight="600">${escapeHtml(footerLabel)}</text>
    </svg>
  `;

  return { svg, height: totalHeight };
}
