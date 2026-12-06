'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const store = require(path.join(ROOT, 'src', 'main', 'store.js'));
const backendHelpers = require(path.join(ROOT, 'src', 'main', 'backend-helpers.js'));

test('v1.1.1 Parity 1: package.json version 1.1.1, DEFAULT_HOTKEYS includes toggleDraw, and settings defaults include silenceThresholdSec & welcomeDismissed', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.version, '1.1.1');

  assert.equal(store.DEFAULT_HOTKEYS.toggleDraw, 'CommandOrControl+Shift+D');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-v111-'));
  const ls = new store.LocalStore(tmpDir);
  const def = ls.getSettings();
  assert.equal(def.hotkeys.toggleDraw, 'CommandOrControl+Shift+D');
  assert.equal(def.silenceThresholdSec, 1.5);
  assert.equal(def.welcomeDismissed, false);

  const registered = [];
  const res = backendHelpers.registerHotkeysWithRegistry(
    def.hotkeys,
    {
      unregisterAll: () => {},
      register: (acc, fn) => {
        registered.push(acc);
        return true;
      }
    },
    () => {}
  );
  assert.equal(res.ok, true);
  assert.ok(registered.includes('CommandOrControl+Shift+D'), 'toggleDraw hotkey must be registered');
});

test('v1.1.1 Parity 2: Compact controlbar & dedicated annotator.html bottom toolbar with 4 color swatches', () => {
  const cbHtml = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'controlbar.html'), 'utf8');
  assert.match(cbHtml, /id="drawBtn"/);
  assert.doesNotMatch(cbHtml, /id="drawToolsGroup"/, 'Inline drawToolsGroup should be removed from controlbar.html');

  const annHtml = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'annotator.html'), 'utf8');
  assert.match(annHtml, /class="annotator-toolbar"/);
  assert.match(annHtml, /data-annotator-color="--color-accent"/);
  assert.match(annHtml, /data-annotator-color="--color-bad"/);
  assert.match(annHtml, /data-annotator-color="--color-cool"/);
  assert.match(annHtml, /data-annotator-color="--color-ink"/);
  assert.match(annHtml, /id="doneDrawBtn"/);
});

test('v1.1.1 Parity 3: Home welcome banner, live filename preview, Editor Set In/Out & Copy path, Library Sync & Refresh, Settings extras', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8');
  const requiredIds = [
    'welcomeBanner',
    'welcomeFolderPath',
    'dismissWelcomeBtn',
    'filenamePreview',
    'syncLibraryBtn',
    'edCopyPathBtn',
    'setCutStartBtn',
    'setCutEndBtn',
    'setDefaultFpsSelect',
    'setSilenceThresholdInput',
    'hkDrawBtn',
    'setShowWelcomeBtn',
    'settingsVersionLabel'
  ];
  for (const id of requiredIds) {
    assert.match(indexHtml, new RegExp(`id="${id}"`), `index.html must contain #${id}`);
  }
  assert.match(indexHtml, /QuickCast v1\.1\.1/);
});
