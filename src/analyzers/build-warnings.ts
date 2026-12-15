export interface BuildLogWarning {
  id: string;
  title: string;
  evidence: string;
  fix: string;
  confidence: "measured";
}

/**
 * Extract actionable warnings from a production build log.
 */
export function extractBuildLogWarnings(output: string): BuildLogWarning[] {
  const warnings: BuildLogWarning[] = [];
  const lines = output.split(/\r?\n/);

  if (/browserslist|caniuse-lite/i.test(output) && /outdated|update/i.test(output)) {
    warnings.push({
      id: "outdated-browserslist",
      title: "Outdated browserslist / caniuse-lite data",
      evidence: firstMatchingLine(lines, /browserslist|caniuse-lite/i) ?? "browserslist outdated",
      fix: "npx update-browserslist-db@latest",
      confidence: "measured",
    });
  }

  if (/baseline-browser-mapping/i.test(output) && /outdated|update/i.test(output)) {
    warnings.push({
      id: "outdated-baseline-browser-mapping",
      title: "Outdated baseline-browser-mapping",
      evidence: firstMatchingLine(lines, /baseline-browser-mapping/i) ?? "baseline-browser-mapping",
      fix: "npm update baseline-browser-mapping",
      confidence: "measured",
    });
  }

  if (
    /middleware/i.test(output) &&
    /deprecated/i.test(output) &&
    (/proxy/i.test(output) ||
      /middleware\.(ts|js)/i.test(output) ||
      /file convention/i.test(output))
  ) {
    warnings.push({
      id: "next-middleware-to-proxy",
      title: "Deprecated Next.js middleware convention",
      evidence: firstMatchingLine(lines, /middleware/i) ?? "middleware deprecation",
      fix: "Migrate middleware to the proxy convention per current Next.js docs.",
      confidence: "measured",
    });
  }

  const deprecations = lines.filter((l) => /deprecat/i.test(l));
  if (deprecations.length > 0 && deprecations.length <= 5) {
    for (const line of deprecations.slice(0, 3)) {
      warnings.push({
        id: `deprecation-${hashShort(line)}`,
        title: "Deprecation warning in build log",
        evidence: line.trim().slice(0, 160),
        fix: "Resolve the deprecated API before it becomes a hard error.",
        confidence: "measured",
      });
    }
  }

  // Repeated identical warnings (>5)
  const counts = new Map<string, number>();
  for (const line of lines) {
    const t = line.trim();
    if (t.length < 12) {
      continue;
    }
    if (!/warn|warning|deprecated/i.test(t)) {
      continue;
    }
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  for (const [line, count] of counts) {
    if (count > 5) {
      warnings.push({
        id: `repeated-${hashShort(line)}`,
        title: `Repeated warning ×${String(count)}`,
        evidence: `${line.slice(0, 120)} (×${String(count)})`,
        fix: "Fix the root cause so the warning stops flooding the log.",
        confidence: "measured",
      });
    }
  }

  return dedupeById(warnings).slice(0, 8);
}

function firstMatchingLine(lines: string[], re: RegExp): string | undefined {
  return lines
    .find((l) => re.test(l))
    ?.trim()
    .slice(0, 160);
}

function hashShort(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i += 1) {
    h = (h * 31 + s.charCodeAt(i)) >>> 0;
  }
  return h.toString(36).slice(0, 6);
}

function dedupeById(items: BuildLogWarning[]): BuildLogWarning[] {
  const seen = new Set<string>();
  return items.filter((i) => {
    if (seen.has(i.id)) {
      return false;
    }
    seen.add(i.id);
    return true;
  });
}
