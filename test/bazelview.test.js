'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const {
  parseBazelBuck,
  detectFormat,
  buildAuditMarkdown,
  buildDiffMarkdown,
  buildGraphCsv,
  buildGraphMarkdown,
} = require('../src/bazelview');
const { BazelViewModel } = require('../src/view');
const { editorHtml } = require('../src/html');

const samplesDir = path.join(__dirname, '..', 'samples');

test('detects BUILD.bazel, BUCK, MODULE.bazel, WORKSPACE and .bazelrc formats', () => {
  assert.equal(detectFormat('go_library(name = "a")\n', 'BUILD.bazel'), 'Bazel BUILD');
  assert.equal(detectFormat('rust_library(name = "a")\n', 'BUCK'), 'Buck2 BUCK');
  assert.equal(detectFormat('bazel_dep(name = "rules_go", version = "0.50.1")\n', 'MODULE.bazel'), 'Bzlmod MODULE.bazel');
  assert.equal(detectFormat('workspace(name = "demo")\n', 'WORKSPACE'), 'Bazel WORKSPACE');
  assert.equal(detectFormat('build --enable_bzlmod\n', '.bazelrc'), 'Bazel RC Flags');
});

test('parses sample BUILD.bazel targets, edges, public visibility, wildcard glob and genrule shell risk', () => {
  const buf = fs.readFileSync(path.join(samplesDir, 'BUILD.bazel'));
  const parsed = parseBazelBuck(buf, 'BUILD.bazel');
  assert.equal(parsed.meta.format, 'Bazel BUILD');
  assert.equal(parsed.targets.length, 4);
  assert.equal(parsed.edges.length, 5);
  assert.ok(parsed.findings.some((f) => f.rule === 'public-visibility'));
  assert.ok(parsed.findings.some((f) => f.rule === 'wildcard-glob'));
  assert.ok(parsed.findings.some((f) => f.rule === 'genrule-shell-risk'));
});

test('parses sample MODULE.bazel and flags missing integrity hash, http archive and unpinned git branch', () => {
  const buf = fs.readFileSync(path.join(samplesDir, 'MODULE.bazel'));
  const parsed = parseBazelBuck(buf, 'MODULE.bazel');
  assert.equal(parsed.meta.format, 'Bzlmod MODULE.bazel');
  assert.ok(parsed.modules.length >= 5);
  assert.ok(parsed.findings.some((f) => f.rule === 'missing-integrity-hash'));
  assert.ok(parsed.findings.some((f) => f.rule === 'insecure-http-archive'));
  assert.ok(parsed.findings.some((f) => f.rule === 'unpinned-git-branch'));
});

test('parses sample .bazelrc and flags disabled sandbox and visibility checks', () => {
  const buf = fs.readFileSync(path.join(samplesDir, '.bazelrc'));
  const parsed = parseBazelBuck(buf, '.bazelrc');
  assert.equal(parsed.meta.format, 'Bazel RC Flags');
  assert.ok(parsed.flags.length >= 5);
  assert.equal(parsed.findings.filter((f) => f.rule === 'disabled-sandbox-flag').length, 2);
});

test('BazelViewModel filters and paginates entries and builds audit, diff and graph exports', () => {
  const bld = parseBazelBuck(fs.readFileSync(path.join(samplesDir, 'BUILD.bazel')), 'BUILD.bazel');
  const mod = parseBazelBuck(fs.readFileSync(path.join(samplesDir, 'MODULE.bazel')), 'MODULE.bazel');
  const vm = new BazelViewModel(bld, 'BUILD.bazel', 1024);
  assert.equal(vm.summary().name, 'BUILD.bazel');
  assert.ok(vm.setFilter({ kind: 'findings' }) > 0);
  assert.ok(vm.setFilter({ text: 'ledger' }) > 0);
  assert.ok(vm.detail(1));

  const audit = buildAuditMarkdown([{ fileName: 'BUILD.bazel', parsed: bld }, { fileName: 'MODULE.bazel', parsed: mod }]);
  assert.match(audit, /Bazel & Buck2 Build Graph & Flag Audit/);
  const diff = buildDiffMarkdown('BUILD.bazel', bld, 'MODULE.bazel', mod);
  assert.match(diff, /Bazel & Buck2 Config Diff/);
  const csv = buildGraphCsv(bld);
  assert.match(csv, /^line,kind,section,name,target,detail,risk/m);
  const md = buildGraphMarkdown(bld, 'BUILD.bazel');
  assert.match(md, /Bazel & Buck2 Target Graph Inventory/);
});

test('editorHtml enforces strict CSP with nonce', () => {
  const html = editorHtml({ cspSource: 'vscode-webview://x', script: 'viewer.js', styleUri: 'viewer.css', title: 'BUILD.bazel', nonce: 'abc123' });
  assert.match(html, /default-src 'none'/);
  assert.match(html, /script-src 'nonce-abc123'/);
});
