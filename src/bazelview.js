'use strict';
// Offline static parser for Bazel & Buck2 BUILD, BUILD.bazel, BUCK, WORKSPACE, MODULE.bazel and .bazelrc.
// Zero network calls, zero bazel/buck2 invocation, plain JavaScript.

function unquote(v) {
  const s = String(v == null ? '' : v).trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function detectFormat(text, fileName = '') {
  const base = String(fileName || '').split(/[\\/]/).pop() || '';
  const lower = base.toLowerCase();
  if (lower.endsWith('bazelrc') || lower === '.buckconfig') return 'Bazel RC Flags';
  if (base === 'MODULE.bazel' || /^\s*bazel_dep\s*\(/m.test(text)) return 'Bzlmod MODULE.bazel';
  if (base === 'WORKSPACE' || base === 'WORKSPACE.bazel' || /^\s*workspace\s*\(/m.test(text)) return 'Bazel WORKSPACE';
  if (base === 'BUCK' || base === 'BUCK.v2') return 'Buck2 BUCK';
  return 'Bazel BUILD';
}

function addFinding(findings, f) {
  findings.push({
    severity: f.severity || 'warning',
    category: f.category || 'Build Hygiene',
    rule: f.rule,
    line: f.line || 1,
    target: f.target || '',
    message: f.message,
  });
}

function extractBalancedCalls(text) {
  const calls = [];
  const lines = text.split(/\r?\n/);
  const lineOffsets = [];
  let off = 0;
  for (let i = 0; i < lines.length; i += 1) {
    lineOffsets.push(off);
    off += lines[i].length + 1;
  }
  const lineOf = (pos) => {
    let lo = 0;
    let hi = lineOffsets.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lineOffsets[mid] <= pos) lo = mid + 1;
      else hi = mid - 1;
    }
    return Math.max(1, hi + 1);
  };

  const re = /(?:^|\n)([A-Za-z_][A-Za-z0-9_.]*)\s*\(/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const fnName = m[1];
    const startIdx = m.index + (text[m.index] === '\n' ? 1 : 0);
    let i = re.lastIndex;
    let depth = 1;
    let inStr = null;
    while (i < text.length && depth > 0) {
      const ch = text[i];
      if (inStr) {
        if (ch === '\\') { i += 2; continue; }
        if (ch === inStr) inStr = null;
      } else if (ch === '"' || ch === "'") {
        inStr = ch;
      } else if (ch === '#') {
        while (i < text.length && text[i] !== '\n') i += 1;
      } else if (ch === '(') {
        depth += 1;
      } else if (ch === ')') {
        depth -= 1;
      }
      i += 1;
    }
    if (depth === 0) {
      const raw = text.slice(startIdx, i);
      const body = text.slice(re.lastIndex, i - 1);
      calls.push({ fnName, line: lineOf(startIdx), raw, body });
      re.lastIndex = i;
    }
  }
  return calls;
}

function extractStringArg(body, key) {
  const re = new RegExp(`(?:^|[,\\s])${key}\\s*=\\s*(['"])([^'"]*)\\1`);
  const m = body.match(re);
  return m ? m[2] : '';
}

function extractListArg(body, key) {
  const re = new RegExp(`(?:^|[,\\s])${key}\\s*=\\s*\\[([\\s\\S]*?)\\]`);
  const m = body.match(re);
  if (!m) return [];
  const items = [];
  const itemRe = /(['"])([^'"]+)\1/g;
  let im;
  while ((im = itemRe.exec(m[1])) !== null) {
    items.push(im[2]);
  }
  return items;
}

function parseRcFile(lines, findings) {
  const targets = [];
  const edges = [];
  const modules = [];
  const flags = [];
  const rows = [];
  let section = 'bazelrc';

  for (let i = 0; i < lines.length; i += 1) {
    const lineNo = i + 1;
    const raw = lines[i];
    const trimmed = raw.replace(/\s+#.*$/, '').trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const secM = trimmed.match(/^\[([^\]]+)\]$/);
    if (secM) {
      section = secM[1].trim();
      continue;
    }

    // .buckconfig key = value
    if (section !== 'bazelrc' && trimmed.includes('=') && !trimmed.startsWith('build') && !trimmed.startsWith('test') && !trimmed.startsWith('common')) {
      const eq = trimmed.indexOf('=');
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim();
      flags.push({ line: lineNo, scope: section, flag: k, value: v, risk: 'ok' });
      rows.push({
        index: rows.length + 1,
        line: lineNo,
        name: k,
        section,
        kind: 'flag',
        target: section,
        detail: v,
        badge: 'BUCKCONFIG',
        risk: 'ok',
        errorCount: 0,
        warningCount: 0,
        raw,
        findings: [],
        attrs: [
          { key: 'Section', value: section },
          { key: 'Key', value: k },
          { key: 'Value', value: v },
        ],
      });
      continue;
    }

    const parts = trimmed.split(/\s+/);
    const scope = parts[0];
    const rest = parts.slice(1).join(' ');
    const flagName = parts[1] || '';
    const itemFindings = [];

    if (/--(?:spawn_strategy|strategy=[^=\s]+)=local\b/i.test(rest) || /--nocheck_visibility\b/i.test(rest) || /--incompatible_disallow_empty_glob=false\b/i.test(rest)) {
      const f = {
        severity: 'error',
        category: 'Hermeticity',
        rule: 'disabled-sandbox-flag',
        line: lineNo,
        target: `${scope} ${flagName}`,
        message: `Flag "${rest}" disables Bazel sandboxing or visibility checks, risking non-hermetic builds.`,
      };
      addFinding(findings, f);
      itemFindings.push(f);
    }

    flags.push({
      line: lineNo,
      scope,
      flag: flagName,
      value: rest,
      risk: itemFindings.length ? 'review' : 'ok',
    });
    rows.push({
      index: rows.length + 1,
      line: lineNo,
      name: flagName || scope,
      section: scope,
      kind: 'flag',
      target: scope,
      detail: rest,
      badge: scope === 'try-import' || scope === 'import' ? 'IMPORT' : 'BAZELRC FLAG',
      risk: itemFindings.length ? 'error' : 'ok',
      errorCount: itemFindings.length,
      warningCount: 0,
      raw,
      findings: itemFindings,
      attrs: [
        { key: 'Command / Scope', value: scope },
        { key: 'Flag', value: rest },
      ],
    });
  }

  return { targets, edges, modules, flags, rows };
}

function parseStarlarkBuild(text, format, findings) {
  const targets = [];
  const edges = [];
  const modules = [];
  const flags = [];
  const rows = [];
  const calls = extractBalancedCalls(text);

  if (format === 'Bazel WORKSPACE') {
    addFinding(findings, {
      severity: 'warning',
      category: 'Migration',
      rule: 'legacy-workspace-file',
      line: 1,
      target: 'WORKSPACE',
      message: 'Legacy WORKSPACE file detected; consider migrating external dependencies to Bzlmod MODULE.bazel.',
    });
  }

  for (const c of calls) {
    const fn = c.fnName;

    if (fn === 'load') {
      const strs = [];
      const re = /(['"])([^'"]+)\1/g;
      let m;
      while ((m = re.exec(c.body)) !== null) strs.push(m[2]);
      const bzl = strs[0] || '';
      const syms = strs.slice(1);
      modules.push({
        line: c.line,
        name: bzl,
        kind: 'load',
        version: `${syms.length} symbols`,
        integrity: syms.slice(0, 4).join(', '),
        risk: 'ok',
      });
      continue;
    }

    if (fn === 'bazel_dep' || fn === 'module' || fn === 'single_version_override' || fn === 'git_override' || fn === 'http_archive' || fn === 'git_repository' || fn === 'new_git_repository') {
      const name = extractStringArg(c.body, 'name') || extractStringArg(c.body, 'module_name') || fn;
      const version = extractStringArg(c.body, 'version') || extractStringArg(c.body, 'commit') || extractStringArg(c.body, 'tag') || extractStringArg(c.body, 'branch') || '(unversioned)';
      const sha = extractStringArg(c.body, 'sha256') || extractStringArg(c.body, 'integrity');
      const url = extractStringArg(c.body, 'url') || extractStringArg(c.body, 'remote') || (extractListArg(c.body, 'urls')[0] || '');
      const branch = extractStringArg(c.body, 'branch');
      const itemFindings = [];

      if ((fn === 'http_archive' || fn === 'git_repository' || fn === 'new_git_repository') && !sha && fn === 'http_archive') {
        const f = {
          severity: 'error',
          category: 'Supply Chain',
          rule: 'missing-integrity-hash',
          line: c.line,
          target: name,
          message: `${fn}("${name}") has no sha256 or integrity hash; archive contents are not verified.`,
        };
        addFinding(findings, f);
        itemFindings.push(f);
      }
      if (url && /^http:\/\//i.test(url)) {
        const f = {
          severity: 'error',
          category: 'Supply Chain',
          rule: 'insecure-http-archive',
          line: c.line,
          target: name,
          message: `${fn}("${name}") fetches over plaintext HTTP (${url}).`,
        };
        addFinding(findings, f);
        itemFindings.push(f);
      }
      if ((fn === 'git_repository' || fn === 'new_git_repository') && branch) {
        const f = {
          severity: 'error',
          category: 'Supply Chain',
          rule: 'unpinned-git-branch',
          line: c.line,
          target: name,
          message: `${fn}("${name}") tracks mutable branch "${branch}" instead of a pinned commit SHA.`,
        };
        addFinding(findings, f);
        itemFindings.push(f);
      }

      modules.push({
        line: c.line,
        name,
        kind: fn,
        version,
        integrity: sha ? `${sha.slice(0, 16)}...` : (url || '(registry)'),
        risk: itemFindings.length ? 'review' : 'ok',
      });
      rows.push({
        index: rows.length + 1,
        line: c.line,
        name,
        section: fn,
        kind: 'module',
        target: version,
        detail: sha ? `hash:${sha.slice(0, 12)}` : (url || 'Bzlmod registry'),
        badge: fn.toUpperCase(),
        risk: itemFindings.some((x) => x.severity === 'error') ? 'error' : (itemFindings.length ? 'warning' : 'ok'),
        errorCount: itemFindings.filter((x) => x.severity === 'error').length,
        warningCount: itemFindings.filter((x) => x.severity === 'warning').length,
        raw: c.raw,
        findings: itemFindings,
        attrs: [
          { key: 'Rule', value: fn },
          { key: 'Module / Repo', value: name },
          { key: 'Version / Ref', value: version },
          { key: 'URL', value: url || '(registry)' },
          { key: 'Integrity / SHA256', value: sha || '(none)' },
        ],
      });
      continue;
    }

    if (fn === 'package' || fn === 'exports_files' || fn === 'workspace') {
      continue;
    }

    // Build target rule
    const name = extractStringArg(c.body, 'name');
    if (!name) continue;
    const deps = [
      ...extractListArg(c.body, 'deps'),
      ...extractListArg(c.body, 'runtime_deps'),
      ...extractListArg(c.body, 'data'),
    ];
    const srcs = extractListArg(c.body, 'srcs');
    const vis = extractListArg(c.body, 'visibility');
    const tags = extractListArg(c.body, 'tags');
    const visStr = vis.length ? vis.join(', ') : '//visibility:private (default)';
    const itemFindings = [];

    if (vis.includes('//visibility:public')) {
      const f = {
        severity: 'warning',
        category: 'Visibility',
        rule: 'public-visibility',
        line: c.line,
        target: `:${name}`,
        message: `Target ":${name}" (${fn}) uses //visibility:public; restrict to package groups where possible.`,
      };
      addFinding(findings, f);
      itemFindings.push(f);
    }

    if (/glob\s*\(\s*\[\s*['"]\*\*(\/\*)?['"]\s*\]\s*\)/.test(c.body)) {
      const f = {
        severity: 'warning',
        category: 'Build Hygiene',
        rule: 'wildcard-glob',
        line: c.line,
        target: `:${name}`,
        message: `Target ":${name}" uses recursive wildcard glob(["**"]) without exclusions.`,
      };
      addFinding(findings, f);
      itemFindings.push(f);
    }

    if (fn === 'genrule' && /\b(curl|wget|git\s+clone|npm\s+install|pip\s+install)\b/i.test(c.body)) {
      const f = {
        severity: 'warning',
        category: 'Hermeticity',
        rule: 'genrule-shell-risk',
        line: c.line,
        target: `:${name}`,
        message: `genrule ":${name}" invokes network/package commands in cmd, breaking hermetic caching.`,
      };
      addFinding(findings, f);
      itemFindings.push(f);
    }

    for (const d of deps) {
      edges.push({
        line: c.line,
        from: `:${name}`,
        rule: fn,
        to: d,
        scope: d.startsWith('@') ? 'External' : (d.startsWith('//') ? 'Cross-Package' : 'Local'),
      });
    }

    targets.push({
      line: c.line,
      name: `:${name}`,
      rule: fn,
      depCount: deps.length,
      srcCount: srcs.length,
      visibility: visStr,
      tags: tags.join(', ') || '-',
      risk: itemFindings.length ? 'review' : 'ok',
    });

    rows.push({
      index: rows.length + 1,
      line: c.line,
      name: `:${name}`,
      section: fn,
      kind: 'target',
      target: visStr,
      detail: `${deps.length} deps · ${srcs.length} srcs${tags.length ? ` · tags: ${tags.join(',')}` : ''}`,
      badge: fn,
      risk: itemFindings.some((x) => x.severity === 'error') ? 'error' : (itemFindings.length ? 'warning' : 'ok'),
      errorCount: itemFindings.filter((x) => x.severity === 'error').length,
      warningCount: itemFindings.filter((x) => x.severity === 'warning').length,
      raw: c.raw,
      findings: itemFindings,
      attrs: [
        { key: 'Target', value: `:${name}` },
        { key: 'Rule Type', value: fn },
        { key: 'Visibility', value: visStr },
        { key: 'Dependencies', value: deps.length ? deps.join(', ') : '(none)' },
        { key: 'Sources', value: srcs.length ? srcs.join(', ') : '(none)' },
        { key: 'Tags', value: tags.length ? tags.join(', ') : '(none)' },
      ],
    });
  }

  return { targets, edges, modules, flags, rows };
}

function parseBazelBuck(bufOrStr, fileName = 'BUILD.bazel') {
  const text = Buffer.isBuffer(bufOrStr) ? bufOrStr.toString('utf8') : String(bufOrStr || '');
  const lines = text.split(/\r?\n/);
  const format = detectFormat(text, fileName);
  const findings = [];

  const parsed = format === 'Bazel RC Flags'
    ? parseRcFile(lines, findings)
    : parseStarlarkBuild(text, format, findings);

  const findingErrors = findings.filter((f) => f.severity === 'error').length;
  const findingWarnings = findings.filter((f) => f.severity === 'warning').length;

  return {
    meta: { format },
    totalLines: lines.length,
    targets: parsed.targets,
    edges: parsed.edges,
    modules: parsed.modules,
    flags: parsed.flags,
    rows: parsed.rows,
    findings,
    stats: {
      rowCount: parsed.rows.length,
      targetCount: parsed.targets.length,
      edgeCount: parsed.edges.length,
      moduleCount: parsed.modules.length,
      flagCount: parsed.flags.length,
      findingErrors,
      findingWarnings,
    },
  };
}

function buildAuditMarkdown(entries) {
  const out = ['# Bazel & Buck2 Build Graph & Flag Audit', ''];
  let totalErrors = 0;
  let totalWarnings = 0;
  for (const e of entries) {
    totalErrors += e.parsed.stats.findingErrors;
    totalWarnings += e.parsed.stats.findingWarnings;
  }
  out.push(`- **Files scanned:** ${entries.length}`);
  out.push(`- **Errors:** ${totalErrors}`);
  out.push(`- **Warnings:** ${totalWarnings}`);
  out.push('');

  for (const e of entries) {
    const p = e.parsed;
    out.push(`## ${e.fileName} (${p.meta.format})`);
    out.push(`- Targets: ${p.stats.targetCount} | Dep Edges: ${p.stats.edgeCount} | External Modules: ${p.stats.moduleCount} | Build Flags: ${p.stats.flagCount}`);
    out.push('');
    if (p.findings.length) {
      out.push('| Severity | Category | Rule | Line | Target | Finding |');
      out.push('| --- | --- | --- | ---: | --- | --- |');
      for (const f of p.findings) {
        out.push(`| ${f.severity.toUpperCase()} | ${f.category} | \`${f.rule}\` | ${f.line} | \`${f.target}\` | ${f.message} |`);
      }
    } else {
      out.push('_No build hygiene or supply-chain findings._');
    }
    out.push('');
  }
  return out.join('\n');
}

function buildDiffMarkdown(leftName, left, rightName, right) {
  const out = [
    '# Bazel & Buck2 Config Diff',
    '',
    `- **Baseline:** \`${leftName}\` (${left.meta.format})`,
    `- **Target:** \`${rightName}\` (${right.meta.format})`,
    '',
    '| Metric | Baseline | Target | Delta |',
    '| --- | ---: | ---: | ---: |',
    `| Targets | ${left.stats.targetCount} | ${right.stats.targetCount} | ${right.stats.targetCount - left.stats.targetCount} |`,
    `| Dep Edges | ${left.stats.edgeCount} | ${right.stats.edgeCount} | ${right.stats.edgeCount - left.stats.edgeCount} |`,
    `| External Modules | ${left.stats.moduleCount} | ${right.stats.moduleCount} | ${right.stats.moduleCount - left.stats.moduleCount} |`,
    `| Build Flags | ${left.stats.flagCount} | ${right.stats.flagCount} | ${right.stats.flagCount - left.stats.flagCount} |`,
    `| Errors | ${left.stats.findingErrors} | ${right.stats.findingErrors} | ${right.stats.findingErrors - left.stats.findingErrors} |`,
    `| Warnings | ${left.stats.findingWarnings} | ${right.stats.findingWarnings} | ${right.stats.findingWarnings - left.stats.findingWarnings} |`,
    '',
  ];

  const keyOf = (r) => `${r.kind}:${r.section}:${r.name}`;
  const lMap = new Map(left.rows.map((r) => [keyOf(r), r]));
  const rMap = new Map(right.rows.map((r) => [keyOf(r), r]));
  const added = [];
  const removed = [];
  const changed = [];

  for (const [k, rv] of rMap.entries()) {
    if (!lMap.has(k)) added.push(rv);
    else {
      const lv = lMap.get(k);
      if (lv.target !== rv.target || lv.detail !== rv.detail) changed.push({ left: lv, right: rv });
    }
  }
  for (const [k, lv] of lMap.entries()) {
    if (!rMap.has(k)) removed.push(lv);
  }

  out.push(`## Added (${added.length})`);
  for (const a of added) out.push(`- \`[${a.kind}]\` **${a.name}** (${a.section}) -> ${a.detail}`);
  out.push('');
  out.push(`## Removed (${removed.length})`);
  for (const r of removed) out.push(`- \`[${r.kind}]\` **${r.name}** (${r.section}) -> ${r.detail}`);
  out.push('');
  out.push(`## Changed (${changed.length})`);
  for (const c of changed) out.push(`- \`[${c.right.kind}]\` **${c.right.name}**: \`${c.left.detail}\` -> \`${c.right.detail}\``);
  out.push('');
  return out.join('\n');
}

function csvCell(v) {
  const s = String(v == null ? '' : v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildGraphCsv(parsed) {
  const lines = ['line,kind,section,name,target,detail,risk'];
  for (const r of parsed.rows) {
    lines.push([r.line, r.kind, r.section, r.name, r.target, r.detail, r.risk].map(csvCell).join(','));
  }
  return `${lines.join('\n')}\n`;
}

function buildGraphMarkdown(parsed, fileName) {
  const out = [
    `# Bazel & Buck2 Target Graph Inventory: ${fileName}`,
    '',
    `- **Format:** ${parsed.meta.format}`,
    `- **Targets:** ${parsed.stats.targetCount}`,
    `- **Dependency Edges:** ${parsed.stats.edgeCount}`,
    `- **External Modules:** ${parsed.stats.moduleCount}`,
    `- **Build Flags:** ${parsed.stats.flagCount}`,
    '',
    '| Line | Kind | Rule / Scope | Name | Visibility / Ref | Detail | Risk |',
    '| ---: | --- | --- | --- | --- | --- | --- |',
  ];
  for (const r of parsed.rows) {
    out.push(`| ${r.line} | ${r.kind} | \`${r.section}\` | \`${r.name}\` | \`${r.target}\` | ${r.detail} | ${r.risk} |`);
  }
  out.push('');
  return out.join('\n');
}

module.exports = {
  parseBazelBuck,
  detectFormat,
  buildAuditMarkdown,
  buildDiffMarkdown,
  buildGraphCsv,
  buildGraphMarkdown,
};
