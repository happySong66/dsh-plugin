import { validate } from './engine.js';
import { confirmationPolicy, unattendedPolicy, LEGACY_CONFIRMATION, UNATTENDED_DEFAULTS } from './config.js';
import { policy } from './recovery.js';

function initialTaskState(task, done, input, now) {
  if (done.has(task.id)) return { ...task, state: 'done', generation: 1 };
  const active = input.tasks?.[input.cursor]?.id === task.id;
  return {
    ...task,
    state: active && input.phase && !['done'].includes(input.phase) ? 'deferred' : 'pending',
    generation: 0,
  };
}

// Convert 0.2.x workspace queues in place. The caller writes the backup before saving.
export function migrateLegacy(input, now = Date.now()) {
  if (!input || typeof input !== 'object' || (!input.workflow && !input.submit)) return null;
  let plan;
  try {
    plan = validate({ tasks: input.tasks, rules: input.rules || '' });
  } catch {
    return null;
  }
  const tasks = plan.tasks;
  const validIds = new Set(tasks.map((task) => task.id));
  const done = new Set();
  const history = [];
  if (Array.isArray(input.history)) {
    for (const item of input.history) {
      if (!item || typeof item.id !== 'string' || !validIds.has(item.id) || done.has(item.id)) continue;
      const entry = { id: item.id };
      if (typeof item.session === 'string') entry.session = item.session;
      if (typeof item.finished === 'number') entry.finished = item.finished;
      if (Array.isArray(item.log)) entry.log = item.log;
      history.push(entry);
      done.add(item.id);
    }
  }
  const inputCursor = Number.isInteger(input.cursor) && input.cursor >= 0 ? Math.min(input.cursor, tasks.length) : 0;
  // Older records could only finish the prefix before the cursor.
  for (let i = 0; i < inputCursor; i++) {
    if (!done.has(tasks[i].id)) {
      history.push({ id: tasks[i].id, finished: null });
      done.add(tasks[i].id);
    }
  }
  const allDone = done.size === tasks.length;
  let cursor;
  if (allDone) cursor = tasks.length;
  else if (inputCursor < tasks.length && !done.has(tasks[inputCursor].id)) cursor = inputCursor;
  else cursor = tasks.findIndex((task) => !done.has(task.id));

  let phase;
  let error;
  if (allDone) {
    phase = 'done';
  } else if (input.phase === 'blocked') {
    phase = 'blocked';
    if (typeof input.error === 'string') error = input.error;
  } else if (input.phase === 'ready' && !input.enabled) {
    phase = 'ready';
  } else {
    // An old scheduler may have had an in-flight prompt. Pause instead of risking a duplicate dispatch.
    phase = 'blocked';
    const note = '插件升级时旧版队列正在执行或派发，已安全暂停。请核对当前任务后重试或使用新会话接管。';
    error = typeof input.error === 'string' && input.error ? input.error + '\n' + note : note;
  }

  const out = {
    formatVersion: 2,
    tasks: tasks.map((task) => {
      if (done.has(task.id)) return { ...task, state: 'done', generation: 1 };
      if (phase === 'blocked' && task.id === tasks[cursor]?.id)
        return {
          ...task,
          state: 'deferred',
          generation: 0,
          suspend: { reason: 'legacy_blocked', message: error || '', at: now },
        };
      return { ...task, state: 'pending', generation: 0 };
    }),
    rules: plan.rules,
    cursor,
    enabled: false,
    phase,
    history,
    retry: policy(),
    confirmation: { ...LEGACY_CONFIRMATION },
    unattended: unattendedPolicy(),
  };
  if (typeof input.root === 'string' && input.root) out.root = input.root;
  if (
    input.modelSelection &&
    typeof input.modelSelection === 'object' &&
    typeof input.modelSelection.provider === 'string' &&
    input.modelSelection.provider &&
    typeof input.modelSelection.model === 'string' &&
    input.modelSelection.model
  ) {
    out.modelSelection = { provider: input.modelSelection.provider, model: input.modelSelection.model };
    if (typeof input.modelSelection.reasoningEffort === 'string' && input.modelSelection.reasoningEffort)
      out.modelSelection.reasoningEffort = input.modelSelection.reasoningEffort;
  }
  if (phase !== 'done') {
    if (typeof input.session === 'string' && input.session) out.session = input.session;
    if (Object.hasOwn(input, 'before')) out.before = input.before;
  }
  if (phase === 'blocked' && error) {
    out.error = error;
  }
  if (phase === 'retry_wait') out.enabled = false;
  out.migratedFrom = {
    workflow: typeof input.workflow === 'string' ? input.workflow : null,
    at: now,
    completed: done.size,
    total: tasks.length,
  };
  return out;
}

// Upgrade a 0.3.3 queue to the v2 state protocol in place. The caller backs up the original first.
// Old queues keep strict marker matching and no automatic confirmation/unattended/cloud authorization.
export function upgradeQueue(input, now = Date.now()) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  if (input.formatVersion >= 2) return null;
  if (input.workflow || input.submit) return null; // handled by migrateLegacy
  if (!Array.isArray(input.tasks) || !input.tasks.length) return null;
  let plan;
  try {
    plan = validate({ tasks: input.tasks, rules: typeof input.rules === 'string' ? input.rules : '' });
  } catch {
    return null;
  }
  const tasks = plan.tasks;
  const valid = new Set(tasks.map((task) => task.id));
  const history = [];
  const done = new Set();
  for (const item of Array.isArray(input.history) ? input.history : []) {
    if (!item || typeof item.id !== 'string' || !valid.has(item.id) || done.has(item.id)) continue;
    const entry = { id: item.id };
    if (typeof item.session === 'string') entry.session = item.session;
    if (typeof item.finished === 'number') entry.finished = item.finished;
    if (Array.isArray(item.log)) entry.log = item.log;
    if (Number.isInteger(item.generation)) entry.generation = item.generation;
    if (item.model && typeof item.model === 'object') entry.model = item.model;
    if (typeof item.remote === 'boolean') entry.remote = item.remote;
    history.push(entry);
    done.add(item.id);
  }
  const cursor = Number.isInteger(input.cursor) && input.cursor >= 0 ? Math.min(input.cursor, tasks.length) : 0;
  if (!history.length) {
    // 0.3.3 stored completion only in the cursor prefix when history was empty.
    for (let i = 0; i < cursor && i < tasks.length; i++) {
      done.add(tasks[i].id);
      history.push({ id: tasks[i].id, finished: null });
    }
  }
  const allDone = done.size === tasks.length;
  const currentId = tasks[cursor]?.id;
  const oldPhase = typeof input.phase === 'string' ? input.phase : 'ready';
  const inFlight = ['creating', 'replacing', 'recovering', 'running'].includes(oldPhase);
  const pendingDispatch = Boolean(input.dispatch?.pending);
  let phase = oldPhase;
  let enabled = Boolean(input.enabled);
  let note = null;
  if (allDone) {
    phase = 'done';
    enabled = false;
  } else if (oldPhase === 'blocked') {
    phase = 'blocked';
    enabled = false;
  } else if (oldPhase === 'retry_wait') {
    // Never auto-send on upgrade. The recovery schedule and counters stay; resuming needs a user action.
    phase = 'retry_wait';
    enabled = false;
  } else if (inFlight) {
    if (oldPhase === 'running' && input.session && input.sent !== false) {
      // Keep observing the in-flight turn. No new dispatch happens because enabled is cleared.
      phase = 'running';
      enabled = false;
    } else {
      phase = 'blocked';
      enabled = false;
      const baseNote = '插件升级时旧版队列正在派发或恢复，已安全暂停。请核对当前任务后重试或使用新会话接管。';
      note = typeof input.error === 'string' && input.error ? input.error + '\n' + baseNote : baseNote;
    }
  } else {
    // ready (including enabled queues waiting to dispatch): stay stopped to avoid unexpected sends.
    phase = 'ready';
    enabled = false;
  }

  const out = {
    formatVersion: 2,
    tasks: tasks.map((task) => {
      if (done.has(task.id)) return { ...task, state: 'done', generation: 1 };
      if (task.id === currentId && (phase === 'running' || phase === 'blocked' || phase === 'retry_wait')) {
        const state = phase === 'running' ? 'running' : phase === 'retry_wait' ? 'recovering' : 'deferred';
        const extra = {
          ...task,
          state,
          generation: Number.isInteger(input.recovery?.attempts) ? input.recovery.attempts : 0,
        };
        if (phase === 'blocked') {
          extra.suspend = {
            reason: pendingDispatch || inFlight ? 'upgrade_inflight' : 'legacy_blocked',
            message: note || (typeof input.error === 'string' ? input.error : ''),
            at: now,
            session: typeof input.session === 'string' ? input.session : undefined,
          };
        }
        return extra;
      }
      return { ...task, state: 'pending', generation: 0 };
    }),
    rules: plan.rules,
    cursor: allDone ? tasks.length : cursor,
    enabled,
    phase,
    history,
    retry: input.retry ? policy(input.retry) : policy(),
    confirmation: { ...LEGACY_CONFIRMATION },
    unattended: unattendedPolicy(),
  };
  if (typeof input.root === 'string' && input.root) out.root = input.root;
  if (input.modelSelection) {
    try {
      out.modelSelection = {
        provider: input.modelSelection.provider,
        model: input.modelSelection.model,
        ...(input.modelSelection.reasoningEffort ? { reasoningEffort: input.modelSelection.reasoningEffort } : {}),
      };
    } catch {}
  }
  for (const key of [
    'session',
    'request',
    'before',
    'dispatch',
    'sent',
    'settings',
    'previousSession',
    'context',
    'recovery',
    'error',
    'confirm',
    'confirmUsed',
  ]) {
    if (input[key] !== undefined) out[key] = input[key];
  }
  if (phase !== 'done') {
    if (out.request === undefined && typeof input.request === 'string') out.request = input.request;
  }
  if (input.migratedFrom) out.migratedFrom = input.migratedFrom;
  out.upgradedFrom = {
    at: now,
    version: '0.3.3',
    phase: oldPhase,
    completed: done.size,
    total: tasks.length,
  };
  if (phase === 'blocked') {
    const message = note || (typeof input.error === 'string' ? input.error : '插件升级时队列已安全暂停。');
    out.error = message;
  }
  if (phase === 'retry_wait') out.pausedBy = 'user';
  return out;
}
