// Strict configuration contracts shared by the engine, HTTP API and UI.
// Invalid enums, wrong primitive types and duplicate/invalid model routes are rejected.

const CONFIRMATION_KEYS = ['enabled', 'formatTolerance', 'timeoutSeconds', 'maxAttempts'];
const UNATTENDED_KEYS = [
  'enabled',
  'onFailure',
  'sessionMinutes',
  'taskMinutes',
  'inputMinutes',
  'sameErrorLimit',
  'primary',
  'fallbacks',
  'allowCloud',
  'dailyCloudLimit',
  'consecutiveFailures',
];
const PRIMARY_KEYS = ['attempts', 'minutes'];
const FALLBACK_KEYS = ['modelSelection', 'remote', 'attempts', 'minutes'];
export const ON_FAILURE = ['stop', 'defer', 'fallback_then_defer'];

export const CONFIRMATION_DEFAULTS = Object.freeze({
  enabled: true,
  formatTolerance: true,
  timeoutSeconds: 0,
  maxAttempts: 1,
});

// 0.3.3 queues keep their original strict behaviour; automatic sends stay off until the user enables them.
export const LEGACY_CONFIRMATION = Object.freeze({
  enabled: false,
  formatTolerance: false,
  timeoutSeconds: 0,
  maxAttempts: 1,
});

export const UNATTENDED_DEFAULTS = Object.freeze({
  enabled: false,
  onFailure: 'fallback_then_defer',
  sessionMinutes: 0,
  taskMinutes: 0,
  inputMinutes: 0,
  sameErrorLimit: 3,
  primary: Object.freeze({ attempts: 2, minutes: 0 }),
  fallbacks: Object.freeze([]),
  allowCloud: false,
  dailyCloudLimit: 10,
  consecutiveFailures: 5,
});

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function rejectUnknown(input, allowed, scope) {
  for (const key of Object.keys(input)) if (!allowed.includes(key)) throw Error('未知 ' + scope + ' 参数：' + key);
}

function positiveInt(value, label, min, max) {
  if (!Number.isInteger(value) || value < min || value > max)
    throw Error(label + ' 范围为 ' + min + '–' + max + ' 的整数');
  return value;
}

// 0 表示不限制；超时只在用户显式设置正整数时生效。
function nonNegativeInt(value, label, max) {
  if (!Number.isInteger(value) || value < 0 || value > max)
    throw Error(label + ' 范围为 0–' + max + ' 的整数（0 表示不限制）');
  return value;
}

function boolean(value, label) {
  if (typeof value !== 'boolean') throw Error(label + ' 必须是布尔值');
  return value;
}

export function normalizeModelSelection(input, label = '模型选择无效') {
  if (!isPlainObject(input)) throw Error(label);
  rejectUnknown(input, ['provider', 'model', 'reasoningEffort'], '模型选择');
  const { provider, model, reasoningEffort } = input;
  if (
    typeof provider !== 'string' ||
    !provider.trim() ||
    provider.length > 200 ||
    typeof model !== 'string' ||
    !model.trim() ||
    model.length > 200
  )
    throw Error(label);
  if (
    reasoningEffort !== undefined &&
    (typeof reasoningEffort !== 'string' || !reasoningEffort.trim() || reasoningEffort.length > 100)
  )
    throw Error(label);
  return {
    provider: provider.trim(),
    model: model.trim(),
    ...(reasoningEffort ? { reasoningEffort: reasoningEffort.trim() } : {}),
  };
}

export function confirmationPolicy(input) {
  if (input === undefined) return { ...CONFIRMATION_DEFAULTS };
  if (!isPlainObject(input)) throw Error('confirmation 必须是对象');
  rejectUnknown(input, CONFIRMATION_KEYS, 'confirmation');
  const out = { ...CONFIRMATION_DEFAULTS, ...input };
  boolean(out.enabled, 'confirmation.enabled');
  boolean(out.formatTolerance, 'confirmation.formatTolerance');
  nonNegativeInt(out.timeoutSeconds, 'confirmation.timeoutSeconds', 3600);
  // At most one confirmation per formal development attempt.
  if (!Number.isInteger(out.maxAttempts) || out.maxAttempts < 0 || out.maxAttempts > 1)
    throw Error('confirmation.maxAttempts 只能为 0 或 1（每次开发尝试最多补询一次）');
  return out;
}

function validateFallback(entry, index, seen) {
  const label = 'unattended.fallbacks[' + index + ']';
  if (!isPlainObject(entry)) throw Error(label + ' 必须是对象');
  rejectUnknown(entry, FALLBACK_KEYS, label);
  const selection = normalizeModelSelection(entry.modelSelection, label + '.modelSelection 模型选择无效');
  const remote = entry.remote === undefined ? true : boolean(entry.remote, label + '.remote');
  const attempts = positiveInt(entry.attempts, label + '.attempts', 1, 50);
  const minutes = nonNegativeInt(entry.minutes, label + '.minutes', 10080);
  const route = selection.provider + '\u0000' + selection.model;
  if (seen.has(route))
    throw Error('unattended.fallbacks 存在重复的模型配置：' + selection.provider + ' / ' + selection.model);
  seen.add(route);
  return { modelSelection: selection, remote, attempts, minutes };
}

export function unattendedPolicy(input) {
  if (input === undefined) return structuredClone(UNATTENDED_DEFAULTS);
  if (!isPlainObject(input)) throw Error('unattended 必须是对象');
  rejectUnknown(input, UNATTENDED_KEYS, 'unattended');
  const raw = { ...UNATTENDED_DEFAULTS, ...input };
  boolean(raw.enabled, 'unattended.enabled');
  if (!ON_FAILURE.includes(raw.onFailure)) throw Error('unattended.onFailure 只能是 ' + ON_FAILURE.join(' / '));
  nonNegativeInt(raw.sessionMinutes, 'unattended.sessionMinutes', 10080);
  nonNegativeInt(raw.taskMinutes, 'unattended.taskMinutes', 10080);
  nonNegativeInt(raw.inputMinutes, 'unattended.inputMinutes', 10080);
  positiveInt(raw.sameErrorLimit, 'unattended.sameErrorLimit', 1, 50);
  positiveInt(raw.dailyCloudLimit, 'unattended.dailyCloudLimit', 0, 100000);
  positiveInt(raw.consecutiveFailures, 'unattended.consecutiveFailures', 1, 100);
  boolean(raw.allowCloud, 'unattended.allowCloud');
  if (!isPlainObject(raw.primary)) throw Error('unattended.primary 必须是对象');
  rejectUnknown(raw.primary, PRIMARY_KEYS, 'unattended.primary');
  const primary = {
    attempts: positiveInt(raw.primary.attempts, 'unattended.primary.attempts', 1, 50),
    minutes: nonNegativeInt(raw.primary.minutes, 'unattended.primary.minutes', 10080),
  };
  if (!Array.isArray(raw.fallbacks)) throw Error('unattended.fallbacks 必须是数组');
  if (raw.fallbacks.length > 10) throw Error('unattended.fallbacks 最多 10 项');
  const seen = new Set();
  const fallbacks = raw.fallbacks.map((entry, index) => validateFallback(entry, index, seen));
  return {
    enabled: raw.enabled,
    onFailure: raw.onFailure,
    sessionMinutes: raw.sessionMinutes,
    taskMinutes: raw.taskMinutes,
    inputMinutes: raw.inputMinutes,
    sameErrorLimit: raw.sameErrorLimit,
    primary,
    fallbacks,
    allowCloud: raw.allowCloud,
    dailyCloudLimit: raw.dailyCloudLimit,
    consecutiveFailures: raw.consecutiveFailures,
  };
}

// A model whose source is unknown is treated as remote for budget/authorization purposes.
// A fallback entry marked remote:false is the only way to declare a route local.
export function modelIsRemote(selection, unattended) {
  if (!selection) return false;
  for (const entry of unattended?.fallbacks ?? []) {
    if (entry.modelSelection.provider === selection.provider && entry.modelSelection.model === selection.model)
      return entry.remote !== false;
  }
  return true;
}

export function taskModelConflict(task, unattended, queueModel) {
  if (!task || task.allowCloud !== false || !task.modelSelection) return null;
  const configured = unattendedPolicy(unattended ?? {});
  if (!modelIsRemote(task.modelSelection, configured)) return null;
  const routed = configured.fallbacks.some(
    (entry) =>
      entry.remote === false &&
      entry.modelSelection.provider === task.modelSelection.provider &&
      entry.modelSelection.model === task.modelSelection.model,
  );
  if (routed) return null;
  return (
    '任务 ' +
    task.id +
    ' 禁止使用云端，但显式指定了来源不明或远程的模型 ' +
    task.modelSelection.provider +
    ' / ' +
    task.modelSelection.model +
    '。请允许云端、清除任务模型或改用备用列表中标记为本地（remote: false）的模型。'
  );
}
