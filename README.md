# Bazel & Buck2 Build Viewer for VS Code

Inspect `BUILD`, `BUILD.bazel`, `BUCK`, `WORKSPACE`, `MODULE.bazel`, and `.bazelrc` files in VS Code without running `bazel`, `buck2`, or making any network requests. Large build files often hide wide `//visibility:public` scopes, `http_archive` rules missing `sha256` or `integrity` hashes, unpinned `git_repository` branches, non-hermetic `genrule` shell commands, or `.bazelrc` flags that disable sandboxing. This extension parses Bazel and Buck2 files statically in plain JavaScript with zero cloud calls.

![Bazel & Buck2 Build Viewer showing target dependency graph edges, rule types, visibility scopes, external modules and static findings](images/screenshot.png)

## What it opens

- `BUILD`, `BUILD.bazel`, `BUCK`, `BUCK.v2`: build targets, rule types (`cc_library`, `go_binary`, `py_test`, `rust_library`, `ts_project`, `genrule`, `filegroup`, `alias`), `deps`, `srcs`, `visibility`, `tags`, and `load(...)` statements.
- `MODULE.bazel`: `module(...)`, `bazel_dep(...)` versions, `use_extension(...)`, and `single_version_override(...)` pins.
- `WORKSPACE` and `WORKSPACE.bazel`: `http_archive`, `git_repository`, and external repo URLs and integrity checks.
- `.bazelrc`, `*.bazelrc`, and `.buckconfig`: build/test/common flags, config presets (`build:ci`), and `try-import` directives.
- Nothing to install, no Bazel or Buck2 daemon invoked, no cloud or network calls.

## The free part

- Build summary bar: shows file format (`Bazel BUILD`, `Buck2 BUCK`, `Bzlmod MODULE.bazel`, `Bazel WORKSPACE`, or `Bazel RC Flags`), line count, target count, dependency edge count, external module count, flag count, and static findings.
- Targets & Visibility view: lists every target with rule type, dependency count, visibility scope, and tags.
- Dependency Graph view: shows local and external (`@repo//pkg:target`) dependency edges between targets.
- Modules & Flags view: lists external `bazel_dep` versions, archive integrity hashes, and `.bazelrc` / `.buckconfig` flags.
- Static Findings view: flags missing `sha256`/`integrity`, insecure `http://` archive URLs, unpinned git branches, disabled sandboxing flags, `//visibility:public` sprawl, wildcard `glob(["**"])`, and non-hermetic `genrule` calls.

## The Pro tools, with 1 free try

Pro adds the audit, diff and export steps: generate a Markdown target, visibility, module and flag audit for one Bazel or Buck2 file or a folder, compare two `BUILD`, `MODULE.bazel`, `WORKSPACE` or `.bazelrc` files in Markdown, or export Markdown and CSV target dependency graphs and module inventories locally. Your first try of each Pro tool is free. Zovo Pro is USD 19 once, and the team licence is USD 59.

## Why not plain text

Reading a long `BUILD.bazel`, `MODULE.bazel`, or `.bazelrc` in plain text makes it easy to miss an unhashed `http_archive`, a `--spawn_strategy=local` flag disabling sandboxing, or an unintended dependency edge into an internal package. A local visual inspector puts targets, dependency edges, external modules, build flags, and findings on one screen.

## More tools by Zovo

See full docs and install options at [vscode.zovo.one/extensions/zovo-bazel-buck-build-viewer/](https://vscode.zovo.one/extensions/zovo-bazel-buck-build-viewer/), browse all Zovo VS Code extensions at [vscode.zovo.one](https://vscode.zovo.one/), or explore [Zovo Pro](https://vscode.zovo.one/pro/).
