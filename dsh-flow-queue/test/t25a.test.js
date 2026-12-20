import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { allowed, board, buildTasks, choose, prompt, record, stageOrder, valid } from '../src/t25a.js';

function auditBoard(pending = 0) {
  return Array.from({ length: 34 }, (_, index) => {
    const id = 'A' + String(index + 1).padStart(2, '0');
    return `- [${index < pending ? 'x' : ' '}] [${id}](T25A/${id}.md) · 任务 ${id}`;
  }).join('\n');
}

test('T25A 队列从剩余的审计项接到 T26–T39 阶段', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-fq-t25a-'));
  try {
    fs.mkdirSync(path.join(root, 'tasks'));
    fs.writeFileSync(path.join(root, 'tasks/T25A.md'), auditBoard(19) + '\n');
    const plan = buildTasks(root);
    assert.equal(plan.tasks.length, 15 + stageOrder.length);
    assert.equal(plan.tasks[0].id, 'A20');
    assert.equal(plan.tasks[0].evidence, record('A20'));
    assert.equal(plan.tasks[15].id, 'T25A-accept');
    assert.match(plan.tasks[0].prompt, /个人工作流迁移 A20。/);
    assert.match(plan.tasks[0].prompt, /下一步 A21 仅作指针/);
    assert.match(plan.tasks.find((item) => item.id === 'T26-http').prompt, /下一步 T26-ssh 仅作指针/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('T25A 审计板和路径边界', () => {
  const old = auditBoard(0);
  const next = auditBoard(1);
  assert.equal(board(old).length, 34);
  assert.equal(choose(board(old), []), 'A01');
  assert.equal(valid(old, next, 'A01'), true);
  assert.equal(valid(old, old.replace('[A02]', '[A02]').replace('任务 A02', '任务 A02 '), 'A01'), false);
  assert.equal(allowed('crates/pf-app/tests/resume.rs', 'A34'), true);
  assert.equal(allowed('tasks/status-history/T25A-A34.md', 'A34'), true);
  assert.equal(allowed('tasks/status-history/123-T25A-A34.md', 'A34'), true);
  assert.equal(allowed('../outside', 'A34'), false);
  assert.equal(allowed('docs/whatever.md', 'A34'), false);
  assert.equal(allowed('crates/pf-app/src/assistant.rs', 'A34'), false);
  assert.match(prompt('A34', board(auditBoard(18))), /下一步 A19 仅作指针/);
});
