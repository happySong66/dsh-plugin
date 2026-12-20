#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const indexPath = path.join(root, 'index.json');
const repository = 'https://github.com/happySong66/dsh-plugin';
const directories = process.argv.slice(2);

if (directories.length === 0) {
  console.error('用法: node scripts/sync-index.mjs <插件目录> [<插件目录> ...]');
  process.exit(2);
}

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

if (git('status', '--porcelain') !== '') {
  console.error('请先提交工作区改动，再运行 sync-index，这样索引记录的 commit 才与版本号一致。');
  process.exit(1);
}

const commit = git('rev-parse', 'HEAD');
const publishTimestamp = Number(git('show', '-s', '--format=%ct', 'HEAD'));
const index = JSON.parse(readFileSync(indexPath, 'utf8'));

for (const input of directories) {
  const directory = path.relative(root, path.resolve(root, input)).split(path.sep).join('/');
  if (directory === '' || directory.startsWith('..')) {
    console.error(`插件目录必须位于仓库内: ${input}`);
    process.exit(1);
  }
  const manifest = JSON.parse(readFileSync(path.join(root, directory, 'package.json'), 'utf8'));
  const entry = index.plugins.find((plugin) => plugin.name === manifest.name);
  if (!entry) {
    console.error(`index.json 中没有 ${manifest.name}，请先添加它的插件条目。`);
    process.exit(1);
  }
  if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(manifest.version)) {
    console.error(`${manifest.name} 的 package.json version 不是 SemVer: ${manifest.version}`);
    process.exit(1);
  }

  const version = {
    version: manifest.version,
    publishTimestamp,
    source: { type: 'git', url: repository, commit, path: directory },
  };
  const previous = entry.versions.find((item) => item.version === manifest.version);
  if (previous) {
    if (previous.source.commit === commit) {
      console.log(`${manifest.name} ${manifest.version} 已指向 ${commit.slice(0, 12)}，无需更新。`);
      continue;
    }
    console.error(
      `索引里已经存在 ${manifest.name} ${manifest.version}，但指向 ${previous.source.commit.slice(0, 12)}。` +
        '请先提升 package.json 的 version，再运行 sync-index；同一版本不允许换 commit。',
    );
    process.exit(1);
  }
  entry.versions.unshift(version);
  console.log(`${manifest.name} ${manifest.version} -> ${commit.slice(0, 12)} (${directory})`);
}

writeFileSync(indexPath, `${JSON.stringify(index, null, 2)}\n`);
