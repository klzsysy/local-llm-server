import { CONCURRENCY_COLORS } from "./constants.mjs";
import { getResolvedLanguage, pickText, t } from "./i18n.mjs";
import {
  average,
  escapeHtml,
  formatInteger,
  formatNumber,
  formatTokenCountCompact,
  hexToRgba
} from "./utils.mjs";

export function formatSeriesLegendLabel(concurrency, suffix = "") {
  const numeric = formatInteger(concurrency);
  const base = getResolvedLanguage() === "zh" ? `并发 ${numeric}` : `C${numeric}`;
  return suffix ? `${base} (${suffix})` : base;
}

export function resolveConcurrencyColor(concurrency, allConcurrencies) {
  const num = Number(concurrency);
  if (num === 1) {
    return CONCURRENCY_COLORS[0];
  }
  const distinct = Array.from(new Set(
    (allConcurrencies || [])
      .map((item) => Number(item))
      .filter((value) => Number.isFinite(value) && value > 1)
  )).sort((left, right) => left - right);
  const index = Math.max(0, distinct.indexOf(num));
  return CONCURRENCY_COLORS[(index + 1) % CONCURRENCY_COLORS.length];
}

export function buildConcurrencyToneFromColor(color, isLightTheme) {
  return {
    fill: isLightTheme ? hexToRgba(color, 0.18) : hexToRgba(color, 0.24),
    text: isLightTheme ? "#17324d" : "#f4f9ff",
    stroke: isLightTheme ? hexToRgba(color, 0.42) : hexToRgba(color, 0.58),
    dot: color,
    shadow: isLightTheme ? hexToRgba(color, 0.12) : hexToRgba(color, 0.2)
  };
}

export function buildNiceYAxis(values, preferredTickCount, startAtZero) {
  const filtered = (values || []).filter((value) => Number.isFinite(value));
  if (!filtered.length) {
    return {
      min: 0,
      max: 1,
      step: 0.2,
      ticks: [0, 0.2, 0.4, 0.6, 0.8, 1]
    };
  }

  const zeroBaseline = startAtZero !== false;
  const minRaw = Math.min(...filtered);
  const maxRaw = Math.max(...filtered);
  if (!Number.isFinite(maxRaw) || maxRaw <= 0) {
    return {
      min: 0,
      max: 1,
      step: 0.2,
      ticks: [0, 0.2, 0.4, 0.6, 0.8, 1]
    };
  }

  const targetTicks = Math.max(5, preferredTickCount || 6);
  let lowerBound = zeroBaseline ? 0 : minRaw;
  let upperBound = maxRaw;
  let span = upperBound - lowerBound;

  if (!zeroBaseline) {
    const padding = span > 0
      ? span * 0.12
      : Math.max(Math.abs(maxRaw) * 0.18, 0.0005);
    lowerBound = Math.max(0, minRaw - padding);
    upperBound = maxRaw + padding;
    span = upperBound - lowerBound;
  } else if (span <= 0) {
    upperBound = maxRaw * 1.1;
    span = upperBound - lowerBound;
  }

  const step = chooseNiceStep(span || upperBound || 1, targetTicks);
  const min = zeroBaseline ? 0 : Math.max(0, Math.floor(lowerBound / step) * step);
  const max = Math.ceil(upperBound / step) * step;
  const ticks = [];
  const tickCount = Math.max(1, Math.round((max - min) / step));

  for (let index = 0; index <= tickCount; index += 1) {
    ticks.push(Number((min + (index * step)).toFixed(10)));
  }

  return { min, max, step, ticks };
}

export function niceStep(value) {
  if (!Number.isFinite(value) || value <= 0) {
    return 1;
  }
  const exponent = Math.floor(Math.log10(value));
  const base = 10 ** exponent;
  const candidates = [1, 2, 2.5, 5, 10].map((fraction) => fraction * base);
  let best = candidates[0];
  let bestDistance = Math.abs(candidates[0] - value);

  candidates.forEach((candidate) => {
    const distance = Math.abs(candidate - value);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  });

  return best;
}

export function chooseNiceStep(maxRaw, targetTicks) {
  const roughStep = maxRaw / Math.max(targetTicks - 1, 1);
  const baseExponent = Math.floor(Math.log10(roughStep || 1));
  const fractions = [1, 2, 2.5, 5, 10];
  let bestCandidate = null;

  for (let exponent = baseExponent - 1; exponent <= baseExponent + 1; exponent += 1) {
    const scale = 10 ** exponent;
    fractions.forEach((fraction) => {
      const step = fraction * scale;
      if (!Number.isFinite(step) || step <= 0) {
        return;
      }
      const max = Math.ceil(maxRaw / step) * step;
      const tickCount = Math.round(max / step) + 1;
      const score = Math.abs(tickCount - targetTicks) * 100 + Math.abs(step - roughStep) / Math.max(roughStep, 1e-9);
      if (!bestCandidate || score < bestCandidate.score || (score === bestCandidate.score && step < bestCandidate.step)) {
        bestCandidate = { step, score };
      }
    });
  }

  return bestCandidate ? bestCandidate.step : niceStep(roughStep);
}

export function decimalPlacesForStep(step) {
  if (!Number.isFinite(step) || step <= 0) {
    return 1;
  }
  for (let decimals = 0; decimals <= 6; decimals += 1) {
    const scaled = step * (10 ** decimals);
    if (Math.abs(scaled - Math.round(scaled)) < 1e-8) {
      return Math.max(decimals, step < 1 ? 1 : 0);
    }
  }
  return 6;
}

export function formatAxisTick(value, step, axisMax) {
  if (step >= 1) {
    if (axisMax >= 100000) {
      if (value === 0) return "0";
      return `${formatNumber(value / 1000, Number.isInteger(value / 1000) ? 0 : 1)}k`;
    }
    return formatNumber(value, 0);
  }
  const decimals = decimalPlacesForStep(step);
  return formatNumber(value, decimals);
}

export function buildPointTooltip(seriesName, point, yLabel) {
  const lowerLabel = String(yLabel || "").toLowerCase();
  const valueText = lowerLabel.includes("tok/s")
    ? `${formatNumber(point.y, 1)} tok/s`
    : lowerLabel.includes("req/s")
      ? `${formatNumber(point.y, 2)} req/s`
      : `${formatNumber(point.y, point.y >= 10 ? 2 : 3)} s`;

  const actualInput = point.xLabel != null ? `\n${t("tooltipActualInput", { value: formatInteger(point.xLabel) })}` : "";
  const pointRoundText = point.requestedRoundCount && point.requestedRoundCount > point.roundCount
    ? `${point.roundCount}/${point.requestedRoundCount}`
    : `${point.roundCount || 1}`;
  const roundInfo = point.roundCount && (point.roundCount > 1 || point.requestedRoundCount > point.roundCount)
    ? `\n${pickText("重复轮数", "Rounds")}: ${pointRoundText}${point.throughputCv == null ? "" : ` · CV ${formatNumber(point.throughputCv * 100, 1)}%`}`
    : "";
  const sampleInfo = point.sampleCount ? `\n${pickText("样本数", "Samples")}: n=${point.sampleCount}` : "";
  return `${seriesName}\n${t("tooltipContextLength", { value: formatInteger(point.x) })}${actualInput}${roundInfo}${sampleInfo}\n${yLabel}: ${valueText}`;
}

export function groupSeriesPoints(results, metricGetter) {
  const usableResults = (results || []).filter((item) => item.status !== "error" && item.inputTokens != null);
  const grouped = new Map();

  usableResults.forEach((item) => {
    const metricValue = metricGetter(item);
    if (metricValue == null || Number.isNaN(metricValue)) {
      return;
    }
    const groupKey = `${item.concurrency}:${item.targetInput}`;
    if (!grouped.has(groupKey)) {
      grouped.set(groupKey, {
        concurrency: item.concurrency,
        targetInput: item.targetInput,
        actualInputs: [],
        metrics: [],
        roundCounts: [],
        requestedRoundCounts: [],
        sampleCounts: [],
        cvs: []
      });
    }
    const group = grouped.get(groupKey);
    group.actualInputs.push(item.inputTokens);
    group.metrics.push(metricValue);
    group.roundCounts.push(item.roundCount || 1);
    group.requestedRoundCounts.push(item.requestedRoundCount || item.roundCount || 1);
    group.sampleCounts.push(item.successCount || 0);
    if (item.throughputCv != null) {
      group.cvs.push(item.throughputCv);
    }
  });

  return Array.from(grouped.values()).map((group) => ({
    concurrency: group.concurrency,
    targetInput: group.targetInput,
    x: group.targetInput,
    xLabel: average(group.actualInputs),
    y: average(group.metrics),
    roundCount: Math.max(...group.roundCounts),
    requestedRoundCount: Math.max(...group.requestedRoundCounts),
    sampleCount: group.sampleCounts.reduce((acc, v) => acc + v, 0),
    throughputCv: average(group.cvs)
  }));
}

export function buildChartSeriesData({ currentResults, baselineResults, baselineLabel, metricGetter, allConcurrencies }) {
  const currentPoints = groupSeriesPoints(currentResults, metricGetter);
  const baselinePoints = groupSeriesPoints(baselineResults, metricGetter);
  const categories = Array.from(new Set(
    [...currentPoints, ...baselinePoints]
      .map((item) => item.x)
      .filter((value) => value != null)
  )).sort((left, right) => left - right);

  const combinedConcurrencies = allConcurrencies && allConcurrencies.length
    ? allConcurrencies
    : [
      ...(currentResults || []).map((item) => item.concurrency),
      ...(baselineResults || []).map((item) => item.concurrency)
    ];

  const mapByConc = (points) => {
    const map = new Map();
    points.forEach((point) => {
      if (!map.has(point.concurrency)) {
        map.set(point.concurrency, []);
      }
      map.get(point.concurrency).push(point);
    });
    return map;
  };

  const currentSeries = Array.from(mapByConc(currentPoints).entries())
    .sort((left, right) => left[0] - right[0])
    .map(([concurrency, points]) => ({
      concurrency,
      name: formatSeriesLegendLabel(concurrency),
      color: resolveConcurrencyColor(concurrency, combinedConcurrencies),
      isBaseline: false,
      points: points.sort((left, right) => left.x - right.x)
    }))
    .filter((item) => item.points.length);

  const baselineTag = baselineLabel || pickText("基线", "Base");
  const baselineSeries = Array.from(mapByConc(baselinePoints).entries())
    .sort((left, right) => left[0] - right[0])
    .map(([concurrency, points]) => ({
      concurrency,
      name: formatSeriesLegendLabel(concurrency, baselineTag),
      color: resolveConcurrencyColor(concurrency, combinedConcurrencies),
      isBaseline: true,
      points: points.sort((left, right) => left.x - right.x)
    }))
    .filter((item) => item.points.length);

  return {
    categories,
    series: [...currentSeries, ...baselineSeries]
  };
}

export function selectDisplayedXTicks(categories, maxLabels = 9) {
  if (!categories.length || categories.length <= maxLabels) {
    return new Set(categories);
  }
  const stride = Math.ceil((categories.length - 1) / (maxLabels - 1));
  const selected = new Set();
  for (let i = 0; i < categories.length; i += stride) {
    selected.add(categories[i]);
  }
  selected.add(categories[categories.length - 1]);
  return selected;
}

export function buildLineChartSvg(seriesCollection, xLabel, yLabel, categories, options = {}) {
  const points = (seriesCollection || []).flatMap((series) => series.points);
  if (!points.length) {
    return `<div class="chart-empty">${t("chartNoData")}</div>`;
  }

  const isLightTheme = options.isLightTheme != null
    ? Boolean(options.isLightTheme)
    : (typeof document !== "undefined" && document.body?.dataset?.theme === "light");
  const chartRectFill = isLightTheme ? "rgba(255,255,255,0.72)" : "rgba(6,12,23,0.25)";
  const gridStroke = isLightTheme ? "rgba(71,102,139,0.14)" : "rgba(145,171,201,0.12)";
  const axisStroke = isLightTheme ? "rgba(71,102,139,0.2)" : "rgba(145,171,201,0.18)";
  const axisText = isLightTheme ? "#58708c" : "#8aa1bf";
  const labelText = isLightTheme ? "#405976" : "#b3c9e4";
  const pointStroke = isLightTheme ? "rgba(255,255,255,0.92)" : "rgba(8,17,31,0.88)";

  const width = 720;
  const height = 246;
  // Generous right padding (66px) prevents 5-6 digit right Y-axis labels from clipping.
  const padding = { top: 14, right: 66, bottom: 52, left: 66 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  const allY = points.map((point) => point.y);
  const xCategories = (categories && categories.length)
    ? categories.slice()
    : Array.from(new Set(points.map((point) => point.x))).sort((left, right) => left - right);
  const yAxis = buildNiceYAxis(allY, 7, options.startAtZero !== false);
  const minY = yAxis.min;
  const maxY = yAxis.max;

  const xIndexMap = new Map(xCategories.map((value, index) => [value, index]));
  const toX = (value) => {
    const index = xIndexMap.get(value) ?? 0;
    if (xCategories.length === 1) {
      return padding.left + innerWidth / 2;
    }
    return padding.left + (index / (xCategories.length - 1)) * innerWidth;
  };
  const ySpan = Math.max(maxY - minY, 1e-9);
  const toY = (value) => padding.top + innerHeight - ((value - minY) / ySpan) * innerHeight;

  const yGuides = yAxis.ticks.map((yValue) => ({
    yValue,
    yPos: toY(yValue)
  }));

  const visibleXTicks = selectDisplayedXTicks(xCategories, 9);

  const seriesLayers = seriesCollection.map((series) => {
    const linePath = series.points.map((point, index) => `${index === 0 ? "M" : "L"} ${toX(point.x)} ${toY(point.y)}`).join(" ");
    if (series.isBaseline) {
      return `
        <path d="${linePath}" fill="none" stroke="${series.color}" stroke-width="2" stroke-dasharray="6 4" opacity="0.72" stroke-linejoin="round" stroke-linecap="round" pointer-events="none"></path>
      `;
    }
    const areaPath = `${linePath} L ${toX(series.points[series.points.length - 1].x)} ${padding.top + innerHeight} L ${toX(series.points[0].x)} ${padding.top + innerHeight} Z`;
    return `
      <path d="${areaPath}" fill="${series.color}" opacity="0.08" pointer-events="none"></path>
      <path d="${linePath}" fill="none" stroke="${series.color}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" pointer-events="none"></path>
    `;
  }).join("");

  const pointLayers = seriesCollection.map((series) => series.points.map((point) => {
    const cx = toX(point.x);
    const cy = toY(point.y);
    const dotFill = series.isBaseline ? (isLightTheme ? "#ffffff" : "#08111f") : series.color;
    const dotStroke = series.isBaseline ? series.color : pointStroke;
    const dotRadius = series.isBaseline ? 3.8 : 4.2;
    return `
      <g class="chart-point">
        <circle class="chart-point-ring" cx="${cx}" cy="${cy}" r="8.6" fill="none" stroke="${series.color}" stroke-width="2" opacity="0"></circle>
        <circle class="chart-point-dot" cx="${cx}" cy="${cy}" r="${dotRadius}" fill="${dotFill}" stroke="${dotStroke}" stroke-width="2"></circle>
        <circle class="chart-point-hit" cx="${cx}" cy="${cy}" r="11" fill="transparent" pointer-events="all">
          <title>${escapeHtml(buildPointTooltip(series.name, point, yLabel))}</title>
        </circle>
      </g>
    `;
  }).join("")).join("");

  return `
    <svg viewBox="0 0 ${width} ${height}" width="100%" height="100%" role="img" aria-label="${escapeHtml(xLabel)} ${escapeHtml(yLabel)} ${escapeHtml(pickText("图表", "chart"))}">
      <rect x="0" y="0" width="${width}" height="${height}" rx="16" fill="${chartRectFill}"></rect>
      ${yGuides.map((guide) => `
        <g>
          <line x1="${padding.left}" y1="${guide.yPos}" x2="${width - padding.right}" y2="${guide.yPos}" stroke="${gridStroke}" stroke-dasharray="4 6"></line>
          <text x="${padding.left - 10}" y="${guide.yPos + 4}" fill="${axisText}" font-size="11" text-anchor="end">${formatAxisTick(guide.yValue, yAxis.step, maxY)}</text>
          <text x="${width - padding.right + 10}" y="${guide.yPos + 4}" fill="${axisText}" font-size="11" text-anchor="start">${formatAxisTick(guide.yValue, yAxis.step, maxY)}</text>
        </g>
      `).join("")}
      <line x1="${padding.left}" y1="${padding.top}" x2="${padding.left}" y2="${padding.top + innerHeight}" stroke="${axisStroke}"></line>
      <line x1="${width - padding.right}" y1="${padding.top}" x2="${width - padding.right}" y2="${padding.top + innerHeight}" stroke="${axisStroke}" opacity="0.65"></line>
      <line x1="${padding.left}" y1="${padding.top + innerHeight}" x2="${width - padding.right}" y2="${padding.top + innerHeight}" stroke="${axisStroke}"></line>
      ${xCategories.map((tick) => {
        const xPos = toX(tick);
        const showLabel = visibleXTicks.has(tick);
        return `
          <g>
            <line x1="${xPos}" y1="${padding.top + innerHeight}" x2="${xPos}" y2="${padding.top + innerHeight + (showLabel ? 6 : 3)}" stroke="${axisStroke}"></line>
            ${showLabel ? `<text x="${xPos}" y="${height - 24}" fill="${axisText}" font-size="11" text-anchor="middle">${escapeHtml(formatTokenCountCompact(tick))}</text>` : ""}
          </g>
        `;
      }).join("")}
      ${seriesLayers}
      ${pointLayers}
      <text x="${width / 2}" y="${height - 6}" fill="${labelText}" font-size="12" text-anchor="middle">${escapeHtml(xLabel)}</text>
      <text x="18" y="${height / 2}" fill="${labelText}" font-size="12" text-anchor="middle" transform="rotate(-90 18 ${height / 2})">${escapeHtml(yLabel)}</text>
    </svg>
  `;
}
