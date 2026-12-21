#!/usr/bin/env node
// Repair DSH imported sessions created before the protected system head was added.
//
// DSH v4 requires the first surface event to be a system/message. Older bridge
// imports started with a user/message, so DSH failed to reload the session after
// its next normal turn appended a system/message. This script inserts an empty
// system/message head (the same placeholder new imports use) and shifts every
// sequence reference by one.

import { copyFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib';

const SURFACE_TYPES = new Set([
  'system/message',
  'developer/message',
  'user/message',
  'assistant/message',
  'tool/result',
]);
const REFERENCE_KEYS = new Set(['sourceEventSeqs', 'messageSeqs', 'throughSeq', 'startSeq', 'endSeq']);

function bumpReferences(value, boundary) {
  if (Array.isArray(value)) {
    for (const item of value) bumpReferences(item, boundary);
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (REFERENCE_KEYS.has(key)) {
      if (Array.isArray(child)) {
        for (let index = 0; index < child.length; index++) {
          if (typeof child[index] === 'number' && child[index] >= boundary) child[index] += 1;
        }
      } else if (typeof child === 'number' && child >= boundary) {
        value[key] = child + 1;
      }
      continue;
    }
    bumpReferences(child, boundary);
  }
}

export function repairSessionLog(raw) {
  const lines = raw.split('\n');
  if (lines.length && lines.at(-1) === '') lines.pop();
  const header = JSON.parse(lines[0]);
  if (header.type !== 'session' || header.version !== 4) throw new Error('不是 DSH v4 会话日志');
  const events = lines.slice(1).map((line) => JSON.parse(line));
  for (let index = 0; index < events.length; index++) {
    if (events[index].seq !== index) throw new Error(`日志序号不连续：事件 ${index} 的 seq 是 ${events[index].seq}`);
  }
  const firstSurface = events.findIndex((event) => SURFACE_TYPES.has(event.type));
  if (firstSurface < 0 || events[firstSurface].type === 'system/message') return raw;

  let step = null;
  for (let index = 0; index < firstSurface; index++) {
    const event = events[index];
    if (event.type === 'step/start') step = { turn: event.data.turn, step: event.data.step };
    if (event.type === 'step/end' || event.type === 'turn/end') step = null;
  }
  if (!step) throw new Error('找不到首个 surface 节点所在的开放 step');

  const boundary = firstSurface;
  for (let index = boundary; index < events.length; index++) events[index].seq += 1;
  for (const event of events) bumpReferences(event, boundary);
  events.splice(boundary, 0, {
    type: 'system/message',
    seq: boundary,
    time: events[boundary]?.time ?? Date.now(),
    surfaceOp: 'append',
    data: {
      ...step,
      message: {
        id: 'codex-dsh-bridge-system-head',
        role: 'system',
        content: [],
        source: { kind: 'system-prompt' },
      },
    },
  });
  for (let index = 0; index < events.length; index++) {
    if (events[index].seq !== index) throw new Error(`修复后序号不连续：事件 ${index}`);
  }
  return [lines[0], ...events.map((event) => JSON.stringify(event))].join('\n') + '\n';
}

function encodeLog(raw) {
  const newline = raw.indexOf('\n');
  if (newline < 0) throw new Error('日志缺少换行');
  const header = Buffer.from(raw.slice(0, newline + 1));
  const events = Buffer.from(raw.slice(newline + 1));
  return Buffer.concat([zstdCompressSync(header), zstdCompressSync(events)]);
}

function findBridgeLogs(root) {
  const found = [];
  const stack = [root];
  while (stack.length) {
    const directory = stack.pop();
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) stack.push(path);
      else if (entry.name === 'session.v4.jsonl.zstd' && path.includes('session-bridge-')) {
        found.push(path);
      }
    }
  }
  return found;
}

function main(argv) {
  let apply = false;
  let root = join(homedir(), '.dsh', 'sessions');
  const files = [];
  for (let index = 0; index < argv.length; index++) {
    if (argv[index] === '--apply') apply = true;
    else if (argv[index] === '--root') root = resolve(argv[++index]);
    else files.push(argv[index]);
  }
  const targets = files.length ? files.map((file) => resolve(file)) : findBridgeLogs(root);
  let repaired = 0;
  for (const file of targets) {
    const original = readFileSync(file);
    const raw = zstdDecompressSync(original).toString('utf8');
    const fixed = repairSessionLog(raw);
    if (fixed === raw) {
      console.log('跳过（无需修复）:', file);
      continue;
    }
    repaired++;
    console.log(apply ? '修复:' : '可修复:', file);
    if (apply) {
      copyFileSync(file, `${file}.before-repair`);
      writeFileSync(file, encodeLog(fixed));
    }
  }
  console.log(`${apply ? '已修复' : '发现可修复'} ${repaired} 个会话。`);
  if (!apply && repaired) console.log('确认后加 --apply 写入（会先保存 .before-repair 备份）。');
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  main(process.argv.slice(2));
}
