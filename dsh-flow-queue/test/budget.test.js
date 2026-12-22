import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CloudBudget, localDayKey } from '../src/budget.js';

test('云端日预算按工作区本地自然日持久计数，跨重启/归档不重置，跨午夜恢复', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-budget-'));
  const file = path.join(dir, 'ws.budget.json');
  {
    let now = new Date(2026, 11, 22, 23, 50, 12).getTime();
    const budget = new CloudBudget(file, () => now);
    assert.equal(localDayKey(now), '2026-12-22');
    assert.deepEqual(budget.status(1), { day: '2026-12-22', used: 0, limit: 1, allowed: true });
    const first = budget.reserve({ limit: 1, reservationId: 'A:g1:s0', taskId: 'A', generation: 1, stageIndex: 0 });
    assert.equal(first.ok, true);
    assert.equal(first.day, '2026-12-22');
    assert.deepEqual(budget.status(1), { day: '2026-12-22', used: 1, limit: 1, allowed: false });
    // Second task same day is blocked.
    const second = budget.reserve({ limit: 1, reservationId: 'B:g1:s0', taskId: 'B', generation: 1, stageIndex: 0 });
    assert.equal(second.ok, false);
    assert.equal(second.reason, 'limit');
    // Duplicate callback/replay returns the existing decision without a new charge.
    const dup = new CloudBudget(file, () => now).reserve({ limit: 1, reservationId: 'A:g1:s0' });
    assert.equal(dup.ok, true);
    assert.equal(dup.duplicate, true);
    assert.equal(budget.status(1).used, 1);
    // Charge once; repeated charge/release never refunds or double counts.
    assert.equal(budget.charge('A:g1:s0'), true);
    assert.equal(budget.charge('A:g1:s0'), false);
    assert.equal(budget.release('A:g1:s0'), false, '已提交的远程派发不能自动释放');
    assert.equal(budget.status(1).used, 1);
    // Unknown result (reserved kept) survives restart as occupied.
    const unknown = budget.reserve({ limit: 2, reservationId: 'A:g2:s0' });
    assert.equal(unknown.ok, true);
    assert.equal(budget.status(2).used, 2);
    const reopened = new CloudBudget(file, () => now);
    assert.equal(reopened.status(2).used, 2);
    assert.equal(reopened.reserve({ limit: 2, reservationId: 'A:g2:s0' }).duplicate, true);
    assert.equal(reopened.status(2).used, 2, '重启后不重复扣');
    // Explicit not-committed release frees the slot exactly once.
    assert.equal(reopened.release('A:g2:s0'), true);
    assert.equal(reopened.release('A:g2:s0'), false);
    assert.equal(reopened.status(2).used, 1);
    // Limit 0 disables remote stages regardless of history.
    assert.equal(reopened.status(0).allowed, false);
    assert.equal(reopened.reserve({ limit: 0, reservationId: 'C:g1:s0' }).ok, false);
    // Cross midnight: new local day starts at zero and can reserve again.
    now = new Date(2026, 11, 23, 0, 5, 0).getTime();
    assert.equal(localDayKey(now), '2026-12-23');
    assert.deepEqual(reopened.status(1), { day: '2026-12-23', used: 0, limit: 1, allowed: true });
    const nextDay = reopened.reserve({ limit: 1, reservationId: 'B:g1:s0', taskId: 'B', generation: 1, stageIndex: 0 });
    assert.equal(nextDay.ok, true);
    assert.equal(nextDay.day, '2026-12-23');
    assert.equal(reopened.status(1).used, 1);
    // Previous day's count is still recorded separately.
    const data = reopened.read();
    assert.equal(data.days['2026-12-22'].count, 1);
    assert.equal(data.days['2026-12-23'].count, 1);
    // File is private.
    if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o077, 0);
  }
  // Corrupted budget file behaves as empty, not crash.
  fs.writeFileSync(file, 'not json');
  const recovered = new CloudBudget(file, () => new Date(2026, 11, 23, 9, 0).getTime());
  assert.equal(recovered.status(1).used, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});
