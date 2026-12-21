import { validate } from './engine.js';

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

  const out = { tasks, rules: plan.rules, cursor, enabled: false, phase, history };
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
  if (phase === 'blocked' && error) out.error = error;
  out.migratedFrom = {
    workflow: typeof input.workflow === 'string' ? input.workflow : null,
    at: now,
    completed: done.size,
    total: tasks.length,
  };
  return out;
}
