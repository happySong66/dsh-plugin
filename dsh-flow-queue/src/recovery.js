export const defaults = {
  enabled: true,
  maxAttempts: 5,
  delaysSeconds: [10, 30, 60, 180, 300],
  maxSameSessionFailures: 2,
  maxSessionReplacements: 2,
  autoReplaceSession: true,
  idleTimeoutMinutes: 15,
};

export function policy(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('retry 必须是对象');
  for (const key of Object.keys(input)) if (!Object.hasOwn(defaults, key)) throw Error('未知 retry 参数：' + key);
  const p = { ...defaults, ...input };
  for (const key of ['enabled', 'autoReplaceSession'])
    if (typeof p[key] !== 'boolean') throw Error('retry.' + key + ' 必须是布尔值');
  for (const [key, min, max] of [
    ['maxAttempts', 0, 50],
    ['maxSameSessionFailures', 0, 50],
    ['maxSessionReplacements', 0, 50],
    ['idleTimeoutMinutes', 1, 1440],
  ])
    if (!Number.isInteger(p[key]) || p[key] < min || p[key] > max)
      throw Error('retry.' + key + ' 范围为 ' + min + '–' + max);
  if (
    !Array.isArray(p.delaysSeconds) ||
    !p.delaysSeconds.length ||
    p.delaysSeconds.length > 50 ||
    p.delaysSeconds.some((n) => !Number.isInteger(n) || n < 1 || n > 86400)
  )
    throw Error('retry.delaysSeconds 需要 1–50 个 1–86400 之间的整数');
  return p;
}

export function sanitize(text) {
  return String(text)
    .replace(/Bearer\s+\S+/gi, 'Bearer ***')
    .replace(/((?:api[_-]?key|password|secret|token)["']?\s*[:=]\s*["']?)[^"'\s,]+/gi, '$1***')
    .replace(/sk-[\w-]{12,}/g, '***');
}

export function record(q, action, now = Date.now()) {
  const r = (q.recovery ??= { attempts: 0, failures: 0, replacements: 0, log: [] });
  r.log.push({ time: now, session: q.session, action });
  r.log = r.log.slice(-50);
  return r;
}

export function block(q, reason) {
  q.phase = 'blocked';
  q.enabled = false;
  const text = sanitize(reason);
  q.error = text.length <= 2000 ? text : text.slice(0, 600) + '\n…\n' + text.slice(-1200);
}

// A pending prompt may already be executing. Only inspect it until admission is known.
export function recover(q, error, now = Date.now()) {
  const p = policy(q.retry);
  const enabled = q.enabled;
  const checking = q.phase === 'running' || q.dispatch?.pending;
  const failedResume = q.phase === 'recovering';
  block(q, error);
  const r = record(q, q.error.slice(-350), now);
  r.lastError = q.error;
  delete r.at;
  const code = String(error?.code || '');
  if (error?.unloaded) r.unloaded = (r.unloaded || 0) + 1;
  else delete r.unloaded;
  const missing =
    r.unloaded >= 3 ||
    /session\/(not-found|deleted|invalid-id)|session (?:not found|does not exist)|会话不存在|会话已失效/i.test(
      code + ' ' + q.error,
    );
  const terminal =
    error?.terminal ||
    /permission.denied|access.denied|policy.violation|content.filter|safety.refusal|权限拒绝|验收文件越过工作区边界/i.test(
      code + ' ' + q.error,
    );
  if (checking && !missing && !error?.ended) r.strategy = 'inspect';
  else if (q.session) {
    if (failedResume || error?.ended || q.dispatch?.rejected) r.failures++;
    const replace =
      missing ||
      /context_length_exceeded|context window exceeded|上下文超限/i.test(code + ' ' + q.error) ||
      r.failures > (r.replacements ? Math.min(1, p.maxSameSessionFailures) : p.maxSameSessionFailures);
    r.strategy = replace && p.autoReplaceSession && r.replacements < p.maxSessionReplacements ? 'replace' : 'resume';
    if (missing && r.strategy !== 'replace') return;
  } else r.strategy = 'create';
  if (!enabled || !p.enabled || terminal) return;
  if (r.attempts >= p.maxAttempts) {
    q.error += '\n自动恢复次数已用尽（' + r.attempts + ' 次），请核实后手动重试。';
    return;
  }
  r.at = now + 1000 * p.delaysSeconds[Math.min(r.attempts, p.delaysSeconds.length - 1)];
  r.attempts++;
  q.enabled = true;
  q.phase = 'retry_wait';
}

export function dueAutoRecovery(q, now = Date.now()) {
  if (!q.enabled || q.phase !== 'retry_wait' || !(q.recovery?.at <= now)) return false;
  delete q.recovery.at;
  q.phase = q.recovery.strategy === 'inspect' ? 'running' : 'ready';
  return true;
}

export function control(q, verb, arg = '') {
  if (verb === 'pause') {
    q.enabled = false;
    return;
  }
  if (q.workflow || q.submit) throw Error('旧版队列格式不完整，无法自动迁移，仅可归档');
  if (verb === 'start') {
    if (!['ready', 'running', 'retry_wait'].includes(q.phase)) throw Error('请先核对当前状态');
  } else if (['retry', 'replace'].includes(verb)) {
    if (!['blocked', 'retry_wait'].includes(q.phase) || arg !== q.tasks[q.cursor]?.id)
      throw Error('仅可重试等待恢复或被阻塞的当前编号');
    if (verb === 'replace' && !q.session) throw Error('没有可接管的会话');
    const waiting = q.phase === 'retry_wait';
    const r = record(q, verb === 'replace' ? '手动接管' : '手动重试');
    if (!waiting) {
      r.attempts = 0;
      r.failures = 0;
      r.replacements = 0;
    }
    r.lastError = q.error || r.lastError;
    delete r.at;
    if (verb === 'replace') r.strategy = 'replace';
    else if (!waiting) r.strategy = q.dispatch?.pending ? 'inspect' : q.session ? 'resume' : 'create';
    delete r.waitSince;
    q.phase = r.strategy === 'inspect' ? 'running' : 'ready';
    delete q.error;
  } else throw Error('未知控制命令');
  q.enabled = true;
}
