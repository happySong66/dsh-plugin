#!/usr/bin/env node

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const problems = [];

function fail(message) {
  problems.push(message);
}

function readJson(rel) {
  try {
    return JSON.parse(readFileSync(path.join(root, rel), 'utf8'));
  } catch (error) {
    fail(`${rel}: invalid JSON (${error.message})`);
    return null;
  }
}

function checkBundle(rel) {
  const pkg = readJson(rel);
  if (!pkg || !pkg.dsh?.bundle) return;
  const dir = path.dirname(rel);
  const patchRel = path.join(dir, pkg.dsh.bundle.patch ?? '');
  if (!pkg.dsh.bundle.patch || !existsSync(path.join(root, patchRel))) {
    fail(`${rel}: dsh.bundle.patch is missing or does not point to an existing file`);
  } else {
    const patch = readFileSync(path.join(root, patchRel), 'utf8');
    const ids = [...patch.matchAll(/\bid:\s*['"]?([^\s'"]+)['"]?/g)].map((m) => m[1]);
    const names = [...patch.matchAll(/\bname:\s*['"]?([^\s'"]+)['"]?/g)].map((m) => m[1]);
    if (!ids.includes(pkg.name) || !names.includes(pkg.name)) {
      fail(`${patchRel}: insert entry id/name must match package name "${pkg.name}"`);
    }
  }
  if (pkg.dsh.client) {
    if (pkg.dsh.client.platform !== 'web') {
      fail(`${rel}: dsh.client.platform must be "web" for browser UI`);
    }
    const client = pkg.exports?.['./client'];
    if (!client || !existsSync(path.join(root, dir, client))) {
      fail(`${rel}: dsh.client is declared but exports["./client"] is missing`);
    }
  }
  if (pkg.engines?.dsh !== '>=0.2.3') {
    fail(`${rel}: engines.dsh must be ">=0.2.3" for HTTP route admission`);
  }
}

function checkRouteAdmission(rel, text) {
  let count = 0;
  for (const match of text.matchAll(/webServer\.register\(\{/g)) {
    count += 1;
    const tail = text.slice(match.index, text.indexOf('});', match.index) + 3);
    if (!/auth:\s*['"]required['"]/.test(tail)) {
      const line = text.slice(0, match.index).split('\n').length;
      fail(`${rel}:${line}: webServer.register must declare auth: 'required'`);
    }
  }
  if (count === 0) fail(`${rel}: no webServer.register route found`);
}

const manifests = ['dsh-flow-queue/package.json', 'agent-bridge/plugin/dsh/package.json'];

for (const rel of manifests) {
  if (!existsSync(path.join(root, rel))) {
    fail(`${rel}: plugin manifest missing`);
    continue;
  }
  checkBundle(rel);
}

checkRouteAdmission(
  'dsh-flow-queue/src/index.js',
  readFileSync(path.join(root, 'dsh-flow-queue/src/index.js'), 'utf8'),
);
checkRouteAdmission(
  'agent-bridge/plugin/dsh/switch-routes.js',
  readFileSync(path.join(root, 'agent-bridge/plugin/dsh/switch-routes.js'), 'utf8'),
);

const pluginDir = 'dsh-flow-queue';
const shotsRel = path.join(pluginDir, 'screenshots.json');
const shots = readJson(shotsRel);
const imageExt = /\.(png|jpe?g|webp)$/i;
if (Array.isArray(shots)) {
  if (shots.length < 1 || shots.length > 8) {
    fail(`${shotsRel}: must declare 1-8 screenshots`);
  }
  for (const shot of shots) {
    if (typeof shot !== 'string' || !shot.trim()) {
      fail(`${shotsRel}: every screenshot must be a non-empty string`);
      continue;
    }
    if (shot.startsWith('/') || shot.split('/').includes('..')) {
      fail(`${shotsRel}: relative path must stay inside ${pluginDir}: ${shot}`);
      continue;
    }
    if (!imageExt.test(shot)) {
      fail(`${shotsRel}: expected png/jpg/jpeg/webp image: ${shot}`);
      continue;
    }
    if (!existsSync(path.join(root, pluginDir, shot))) {
      fail(`${shotsRel}: image does not exist: ${shot}`);
    }
  }
} else {
  fail(`${shotsRel}: must be an array of relative image paths`);
}

const iconRel = path.join(pluginDir, 'icon-180.png');
if (!existsSync(path.join(root, iconRel))) {
  fail(`${iconRel}: raster storefront icon missing`);
} else {
  const buf = readFileSync(path.join(root, iconRel));
  const isPng = buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (!isPng) {
    fail(`${iconRel}: not a valid PNG`);
  } else {
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    if (width !== 180 || height !== 180) {
      fail(`${iconRel}: expected 180x180, got ${width}x${height}`);
    }
  }
}

const entryRel = 'submission/data/plugins/happySong66__dsh-plugin--dsh-flow-queue.yml';
if (!existsSync(path.join(root, entryRel))) {
  fail(`${entryRel}: awesome-dsh-plugin entry missing`);
} else {
  const text = readFileSync(path.join(root, entryRel), 'utf8');
  const fields = Object.fromEntries(
    text
      .split('\n')
      .filter((line) => /^[a-z_]+:/.test(line))
      .map((line) => [line.split(':')[0], line.slice(line.indexOf(':') + 1).trim()]),
  );
  const expectedUrl = 'https://github.com/happySong66/dsh-plugin/tree/main/dsh-flow-queue';
  if (fields.url !== expectedUrl) fail(`${entryRel}: url must be ${expectedUrl}`);
  if (fields.name !== 'happySong66/dsh-plugin#dsh-flow-queue') {
    fail(`${entryRel}: name must be happySong66/dsh-plugin#dsh-flow-queue`);
  }
  if (fields.category !== 'workflow') fail(`${entryRel}: category must be workflow`);
  if (!/^\s+en:\s*['"]?.+\.['"]?$/m.test(text)) {
    fail(`${entryRel}: description.en must be one line ending with a period`);
  }
  if (!/^\s+zh:\s*['"]?.+。['"]?$/m.test(text)) {
    fail(`${entryRel}: description.zh must be one line ending with a period`);
  }
  if (fields.icon !== 'https://raw.githubusercontent.com/happySong66/dsh-plugin/main/dsh-flow-queue/icon-180.png') {
    fail(`${entryRel}: icon must point to the GitHub-hosted icon-180.png`);
  }
  if (/^\s*#/m.test(text)) fail(`${entryRel}: YAML entry must not contain comments`);
  if (/^\s*npm:/m.test(text)) fail(`${entryRel}: npm field is not allowed`);
}

if (problems.length) {
  for (const problem of problems) console.error(`FAIL ${problem}`);
  process.exit(1);
}
console.log('plugin manifest, screenshots, icon and submission entry: OK');
