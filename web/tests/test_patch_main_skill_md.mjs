// test_patch_main_skill_md.mjs — node harness for the skill.md attachment
// fix (upstream #25) in web/patch_main.py.
//
// The attachment validator's text-file detector accepts a file as text
// only when its MIME type is in the text list or its extension is in the
// extension map. Android's file/media picker supplies no usable MIME type
// for .md files (its MimeTypeMap has no "md" entry), so a picked skill.md
// arrived with an empty or application/octet-stream type and fell through
// every branch to "Unsupported file format".
//
// 2.35.2 renamed the tables (uNa -> vPa, vNa -> DPa, rNa -> sPa) and
// upstream fixed #25 itself: vPa already maps md/markdown. The patcher
// is now a no-op guard on the new bundle (legacy uNa path kept for old
// bundles). This harness extracts the real sPa / vPa / DPa definitions
// from a (patched) main.js bundle and evaluates the detector against the
// exact File name/type pairs Android produces, plus regression cases.
//
// Run: node web/tests/test_patch_main_skill_md.mjs [path/to/main.js]
//   default path is the repo's web/generated/main.js.
// (also driven by web/tests/test_patch_main_skill_md.py)
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const bundlePath = process.argv[2] ?? new URL('../generated/main.js', import.meta.url);
const src = readFileSync(bundlePath, 'utf8');

// The bundle must carry the md/markdown extension entries (in vPa on
// 2.35.2; in the patched uNa on older bundles).
assert.ok(
  src.includes('md:"text/markdown",markdown:"text/markdown"'),
  'md/markdown -> text/markdown entries not found in bundle',
);

// Extract the detector and its tables verbatim from the bundle.
const vPaSrc = src.match(/vPa=\{[^}]*\}/)?.[0];
const sPaSrc = src.match(/sPa="[^"]*"\.split\(" "\)/)?.[0];
const DPaSrc = src.match(/function DPa\(a,b\)\{[^}]*\}/)?.[0];
assert.ok(vPaSrc, 'vPa definition not found in bundle');
assert.ok(sPaSrc, 'sPa definition not found in bundle');
assert.ok(DPaSrc, 'DPa definition not found in bundle');

const ctx = { sPa: undefined, vPa: undefined, DPa: undefined };
vm.createContext(ctx);
vm.runInContext(`var ${vPaSrc}; var ${sPaSrc}; ${DPaSrc}`, ctx);
const DPa = ctx.DPa;

// The bug: Android picker gives skill.md no usable MIME type.
assert.equal(DPa('skill.md', ''), 'text/markdown', 'skill.md with empty MIME');
assert.equal(
  DPa('skill.md', 'application/octet-stream'),
  'text/markdown',
  'skill.md with octet-stream MIME',
);
assert.equal(DPa('notes.markdown', ''), 'text/markdown', '.markdown extension, empty MIME');
assert.equal(DPa('SKILL.MD', ''), 'text/markdown', 'uppercase .MD extension');

// Already worked before the patch (MIME in sPa) — must keep working.
assert.equal(DPa('skill.md', 'text/markdown'), 'text/markdown', 'skill.md with text/markdown MIME');
assert.equal(DPa('skill.md', 'text/markdown; charset=utf-8'), 'text/markdown', 'MIME with parameters');

// No regressions: existing text extensions still resolve, non-text
// files are still not detected as text.
assert.equal(DPa('app.ts', ''), 'text/x-typescript', 'existing .ts entry untouched');
assert.equal(DPa('main.py', ''), 'text/x-python', 'existing .py entry untouched');
assert.equal(DPa('notes.txt', 'text/plain'), 'text/plain', 'MIME-based text still works');
assert.equal(DPa('photo.png', 'image/png'), undefined, 'image still not text');
assert.equal(
  DPa('doc.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
  undefined,
  'document still not text (handled by the doc branch, not DPa)',
);
assert.equal(DPa('archive.zip', 'application/zip'), undefined, 'zip still not text');

console.log('test_patch_main_skill_md.mjs: OK (DPa accepts .md/.markdown without a MIME type)');
