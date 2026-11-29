// test_patch_main_skill_md.mjs — node harness for the skill.md attachment
// fix (upstream #25) in web/patch_main.py.
//
// The attachment validator's text-file detector (vNa) accepts a file as
// text only when its MIME type is in rNa (which does include
// text/markdown) or its extension is in the uNa map ({ts, tsx, py}).
// Android's file/media picker supplies no usable MIME type for .md files
// (its MimeTypeMap has no "md" entry), so a picked skill.md arrived with
// an empty or application/octet-stream type, vNa returned undefined, and
// the file fell through every branch to "Unsupported file format".
// The patch adds md/markdown to uNa so extension-based detection accepts
// Markdown files even when the picker supplies no MIME type.
//
// This harness extracts the real rNa / uNa / vNa definitions from a
// (patched) main.js bundle and evaluates the detector against the exact
// File name/type pairs Android produces, plus regression cases.
//
// Run: node web/tests/test_patch_main_skill_md.mjs [path/to/main.js]
//   default path is the repo's web/generated/main.js.
// (also driven by web/tests/test_patch_main_skill_md.py)
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const bundlePath = process.argv[2] ?? new URL('../generated/main.js', import.meta.url);
const src = readFileSync(bundlePath, 'utf8');

// The patched bundle must carry the md/markdown extension entries.
assert.ok(
  src.includes('md:"text/markdown",markdown:"text/markdown"'),
  'patched uNa (md/markdown -> text/markdown) not found in bundle',
);
assert.ok(
  !src.includes('uNa={ts:"text/x-typescript",tsx:"text/x-typescript",py:"text/x-python"}'),
  'unpatched uNa literal still present in bundle',
);

// Extract the detector and its tables verbatim from the bundle.
const uNaSrc = src.match(/uNa=\{[^}]*\}/)?.[0];
const rNaSrc = src.match(/rNa="[^"]*"\.split\(" "\)/)?.[0];
const vNaSrc = src.match(/function vNa\(a,b\)\{[^}]*\}/)?.[0];
assert.ok(uNaSrc, 'uNa definition not found in bundle');
assert.ok(rNaSrc, 'rNa definition not found in bundle');
assert.ok(vNaSrc, 'vNa definition not found in bundle');

const ctx = { rNa: undefined, uNa: undefined, vNa: undefined };
vm.createContext(ctx);
vm.runInContext(`var ${uNaSrc}; var ${rNaSrc}; ${vNaSrc}`, ctx);
const vNa = ctx.vNa;

// The bug: Android picker gives skill.md no usable MIME type.
assert.equal(vNa('skill.md', ''), 'text/markdown', 'skill.md with empty MIME');
assert.equal(
  vNa('skill.md', 'application/octet-stream'),
  'text/markdown',
  'skill.md with octet-stream MIME',
);
assert.equal(vNa('notes.markdown', ''), 'text/markdown', '.markdown extension, empty MIME');
assert.equal(vNa('SKILL.MD', ''), 'text/markdown', 'uppercase .MD extension');

// Already worked before the patch (MIME in rNa) — must keep working.
assert.equal(vNa('skill.md', 'text/markdown'), 'text/markdown', 'skill.md with text/markdown MIME');
assert.equal(vNa('skill.md', 'text/markdown; charset=utf-8'), 'text/markdown', 'MIME with parameters');

// No regressions: existing text extensions still resolve, non-text
// files are still not detected as text.
assert.equal(vNa('app.ts', ''), 'text/x-typescript', 'existing .ts entry untouched');
assert.equal(vNa('main.py', ''), 'text/x-python', 'existing .py entry untouched');
assert.equal(vNa('notes.txt', 'text/plain'), 'text/plain', 'MIME-based text still works');
assert.equal(vNa('photo.png', 'image/png'), undefined, 'image still not text');
assert.equal(
  vNa('doc.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
  undefined,
  'document still not text (handled by the doc branch, not vNa)',
);
assert.equal(vNa('archive.zip', 'application/zip'), undefined, 'zip still not text');

console.log('test_patch_main_skill_md.mjs: OK (vNa accepts .md/.markdown without a MIME type)');
