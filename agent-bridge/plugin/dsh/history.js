export const importedMessageId = (delivery) => `codex-dsh-bridge-${delivery.id}`;

// DSH 的 surface 事件类型；导入历史必须由 system/message 作为受保护的首个 surface 节点。
const SURFACE_TYPES = new Set([
  'system/message',
  'developer/message',
  'user/message',
  'assistant/message',
  'tool/result',
]);

// 标题写入 DSH 自己的会话事件，已有标题时保留原值。
export function appendImportedTitle(events, appended, sourceTitle) {
  if (!sourceTitle || events.some((event) => event.type === 'session/title')) return;
  const normalized = sourceTitle
    .replace(/[\p{Cf}\p{Cc}]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  let title = '';
  let size = 0;
  for (const character of normalized) {
    size += Buffer.byteLength(character);
    if (size > 120) break;
    title += character;
  }
  if (!title) return;
  appended.push({
    seq: events.length + appended.length,
    time: Math.max(Date.now(), (appended.at(-1) ?? events.at(-1))?.time ?? 0),
    type: 'session/title',
    data: { title: title.trimEnd(), messageSeqs: [], source: { kind: 'user' } },
  });
}

export function exportMessages(events) {
  const messages = [];
  for (const event of events) {
    const message =
      event.type === 'user/message' ? event.data : event.type === 'assistant/message' ? event.data?.message : undefined;
    if (!message?.id || message.id.startsWith('codex-dsh-bridge-')) continue;
    const text = message.content
      .filter((part) => part.type === 'text')
      .map((part) => part.text)
      .join('\n');
    if (text) messages.push({ id: message.id, role: message.role, text });
  }
  return messages;
}

// 使用 DSH 自带导入器的回合结构，保留角色、顺序与可恢复的回合边界。
export function buildHistory(events, deliveries, now = Date.now()) {
  const imported = new Set();
  let turn = 0;
  let openTurn = false;
  for (const event of events) {
    if (event.type === 'turn/start') {
      turn = event.data.turn;
      openTurn = true;
    } else if (event.type === 'turn/end') {
      openTurn = false;
    }
    const id = event.type === 'user/message' ? event.data.id : event.data?.message?.id;
    if (typeof id === 'string' && id.startsWith('codex-dsh-bridge-')) imported.add(id);
  }
  const missing = deliveries.filter((delivery) => !imported.has(importedMessageId(delivery)));
  if (!missing.length) return [];
  if (openTurn) throw new Error('目标 DSH 会话最后一轮尚未关闭，请先重新打开并关闭该会话');

  const batch = [];
  const time = Math.max(now, events.at(-1)?.time ?? 0);
  const add = (type, data, surface = false) => {
    const event = { type, data, time, seq: events.length + batch.length };
    if (surface) event.surfaceOp = 'append';
    batch.push(event);
  };
  let step = 0;
  // 导入的历史没有 DSH 自己的系统提示。空内容的 system/message 仅作首个
  // surface 节点占位（不会投影为模型消息），避免 DSH 下一轮追加系统消息时
  // 触发 “system/message requires a protected first surface head”。
  let needsSystemHead = !events.some((event) => SURFACE_TYPES.has(event.type));
  for (const delivery of missing) {
    const { role, text } = delivery.message;
    if (role !== 'user' && role !== 'assistant') throw new Error('不支持的交接消息角色');
    if (step === 0 || role === 'user') {
      if (step > 0) add('turn/end', { turn, reason: { kind: 'completed' } });
      turn++;
      step = 1;
      add('turn/start', { turn });
    } else {
      step++;
    }
    add('step/start', { turn, step });
    if (needsSystemHead) {
      add(
        'system/message',
        {
          turn,
          step,
          message: {
            id: 'codex-dsh-bridge-system-head',
            role: 'system',
            content: [],
            source: { kind: 'system-prompt' },
          },
        },
        true,
      );
      needsSystemHead = false;
    }
    const message = { id: importedMessageId(delivery), role, content: [{ type: 'text', text }] };
    if (role === 'user') {
      add('user/message', { ...message, source: { kind: 'user' } }, true);
    } else {
      const source = { kind: 'model', provider: 'codex', model: 'codex' };
      add('assistant/message', { turn, step, stream: [], message: { ...message, source } }, true);
    }
    add('step/end', { turn, step });
  }
  add('turn/end', { turn, reason: { kind: 'completed' } });
  return batch;
}
