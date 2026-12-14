// Lint-only shim: resolve `typescript` to the TS 6 copy installed as the
// `typescript-6` alias.
//
// Why: the project builds on TypeScript 7 (the native "tsgo" port, adopted
// 2026-09-11), but typescript-eslint hard-throws on any TS >= 7 at import
// time — `typescript-eslint@8.70.0` (latest) declares peer
// `typescript: ">=4.8.4 <6.1.0"`, and upstream issue #10940 tracks support
// only for TS >= 7.1, so there is no released version that accepts TS 7.0.
// Microsoft's TS 7 announcement documents exactly this side-by-side setup.
//
// This affects the lint process ONLY (preloaded via `node --require` in the
// `lint` script). `next build` and `tsc --noEmit` still use real TS 7, so we
// are not type-checking against a different compiler than we ship.
//
// Remove this shim, the `typescript-6` devDependency and the --require flag
// once typescript-eslint supports TS 7 natively.
const Module = require('module');
const original = Module._resolveFilename;

Module._resolveFilename = function (request, ...rest) {
  if (request === 'typescript' || request.startsWith('typescript/')) {
    return original.call(this, 'typescript-6' + request.slice('typescript'.length), ...rest);
  }
  return original.call(this, request, ...rest);
};
