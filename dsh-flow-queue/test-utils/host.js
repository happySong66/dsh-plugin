// Shared simulated host for engine/scheduler tests. Controllable clock, sessions, prompts and outcomes.
export function createHost(options = {}) {
  let now = options.start ?? Date.parse('2026-12-22T10:00:00');
  const sessions = new Map();
  let nextSession = 1;
  const prompts = [];
  const cancels = [];
  const restricted = [];
  const maskReleases = [];
  const reserves = [];
  const charges = [];
  const reservationReleases = [];
  let evidenceValue = options.evidence ?? null;
  let snapshotValue = options.snapshot ?? {};
  let busyFlag = false;
  let cancelBehavior = options.cancelBehavior ?? 'ok';
  let pendingInput = [];
  let stateMode = options.stateMode ?? 'normal';
  let readThrows = options.readThrows ?? null;
  let modelAvailableFlag = options.modelAvailable ?? true;
  let healthResult = options.health ?? { ok: true };
  let responder = options.reply ?? null;
  const defaultModel = options.defaultModel ?? { provider: 'local', model: 'L' };
  const cloudState = options.cloudState ?? {
    limit: 10,
    used: 0,
    day: '2026-12-22',
    reservations: new Map(),
  };

  function sessionOf(id) {
    const s = sessions.get(id);
    if (!s) throw Error('unknown session ' + id);
    return s;
  }
  function pushEvent(s, event) {
    const full = { ...event, seq: s.events.length };
    if (full.time === undefined) full.time = now;
    s.events.push(full);
    return full;
  }
  function openTurn(s) {
    const open = s.events.findLast?.((e) => e.type === 'turn/start');
    const end = s.events.findLast?.((e) => e.type === 'turn/end');
    if (open && (!end || s.events.lastIndexOf(end) < s.events.lastIndexOf(open)) && s.turns === open.data.turn)
      return open.data.turn;
    s.turns += 1;
    pushEvent(s, { type: 'turn/start', data: { turn: s.turns } });
    s.active = true;
    return s.turns;
  }
  function completeTurn(s, text, reason = { kind: 'completed' }, extra = {}) {
    const turn = openTurn(s);
    if (text !== null && text !== undefined) {
      const content = Array.isArray(text) ? text : [{ type: 'text', text: String(text) }];
      pushEvent(s, { type: 'assistant/message', data: { turn, message: { content } } });
    }
    if (extra.tools) {
      for (const tool of extra.tools) {
        pushEvent(s, {
          type: 'tool/call',
          data: {
            turn,
            step: 1,
            callId: tool.callId || 'call-' + s.events.length,
            name: tool.name,
            arguments: tool.arguments || '{}',
          },
        });
        if (tool.result !== undefined)
          pushEvent(s, {
            type: 'tool/result',
            data: {
              turn,
              step: 1,
              message: {
                role: 'tool',
                toolCallId: tool.callId,
                content: [{ type: 'text', text: String(tool.result) }],
              },
            },
          });
      }
    }
    if (extra.events)
      for (const event of extra.events) pushEvent(s, { ...event, data: { turn, ...(event.data || {}) } });
    pushEvent(s, { type: 'turn/end', data: { turn, reason } });
    s.active = false;
    return turn;
  }
  function handleReply(info, s) {
    if (typeof responder !== 'function') return false;
    const reply = responder(info, host);
    if (reply === undefined || reply === null || reply === false) return false;
    if (typeof reply === 'string') {
      completeTurn(s, reply);
      return true;
    }
    if (reply.keepOpen) return true;
    if (reply.startOnly) return true;
    completeTurn(s, reply.text ?? null, reply.reason || { kind: 'completed' }, {
      tools: reply.tools,
      events: reply.events,
    });
    return true;
  }

  const host = {
    now: () => now,
    busy: async () => (typeof busyFlag === 'function' ? busyFlag() : busyFlag),
    evidence: () => evidenceValue,
    create: async () => {
      const id = 's' + nextSession++;
      sessions.set(id, {
        events: [],
        active: false,
        turns: 0,
        prompts: [],
        requestIds: new Set(),
        model: null,
      });
      return id;
    },
    offset: async (sid) => sessionOf(sid).events.length,
    send: async (sid, reqId, task, prompt, checkpoint) => {
      await checkpoint?.();
      const s = sessionOf(sid);
      s.prompts.push(prompt);
      prompts.push({ sessionId: sid, requestId: reqId, taskId: task.id, prompt, kind: 'send' });
      const stage = task.plan?.stages?.[task.stageIndex ?? 0];
      s.model = stage?.modelSelection || task.modelSelection || defaultModel;
      openTurn(s);
      handleReply({ sessionId: sid, taskId: task.id, prompt, kind: 'send', requestId: reqId }, s);
    },
    resume: async (sid, reqId, task, prompt, checkpoint) => {
      await checkpoint?.();
      const s = sessionOf(sid);
      if (s.requestIds.has(reqId)) {
        prompts.push({ sessionId: sid, requestId: reqId, taskId: task.id, prompt, kind: 'duplicate' });
        return;
      }
      s.requestIds.add(reqId);
      s.prompts.push(prompt);
      prompts.push({ sessionId: sid, requestId: reqId, taskId: task.id, prompt, kind: 'resume' });
      openTurn(s);
      handleReply({ sessionId: sid, taskId: task.id, prompt, kind: 'resume', requestId: reqId }, s);
    },
    read: async (sid, from = 0) => {
      if (readThrows) throw readThrows;
      const s = sessionOf(sid);
      return { events: s.events.filter((e) => e.seq >= from), seq: s.events.length, active: Boolean(s.active) };
    },
    state: async (sid) => {
      if (stateMode === 'throw') throw Error('state unavailable');
      if (stateMode === 'null') return null;
      const s = sessionOf(sid);
      return { active: true, running: Boolean(s.active), queue: [], pendingInput: [...pendingInput] };
    },
    cancel: async (sid) => {
      cancels.push(sid);
      if (cancelBehavior === 'throw') throw Error('cancel failed');
      if (cancelBehavior === 'missing')
        throw Object.assign(Error('宿主不支持停止当前会话'), { code: 'cancel/unavailable' });
      if (cancelBehavior === 'stay') return { accepted: true };
      const s = sessionOf(sid);
      if (s.active) {
        completeTurn(s, null, { kind: 'aborted', reason: { kind: 'user' } });
      }
      return { accepted: true };
    },
    restrictTools: (sid) => {
      restricted.push(sid);
      const mode = options.toolsMode ?? 'enforced';
      if (mode === 'prompt-only') return { mode: 'prompt-only', release() {} };
      if (mode === 'throw') throw Error('restrict unavailable');
      return {
        mode: 'enforced',
        release() {
          maskReleases.push(sid);
        },
      };
    },
    actualModel: (sid) => sessions.get(sid)?.model || null,
    snapshot: () => snapshotValue,
    defaultModel: () => defaultModel,
    modelAvailable: async (selection) =>
      typeof modelAvailableFlag === 'function' ? modelAvailableFlag(selection) : modelAvailableFlag,
    cloud: {
      status: (limit) => ({
        day: cloudState.day,
        used: cloudState.used,
        limit,
        allowed: limit > 0 && cloudState.used < limit,
      }),
      reserve: (args) => {
        reserves.push(args);
        if (cloudState.reservations.has(args.id)) {
          const state = cloudState.reservations.get(args.id);
          return {
            ok: state !== 'released',
            duplicate: true,
            day: cloudState.day,
            reservation: { id: args.id, state },
          };
        }
        if (!Number.isInteger(args.limit) || args.limit <= 0 || cloudState.used >= args.limit)
          return { ok: false, reason: 'limit', day: cloudState.day };
        cloudState.used += 1;
        cloudState.reservations.set(args.id, 'reserved');
        return { ok: true, day: cloudState.day, reserved: { id: args.id, state: 'reserved' } };
      },
      charge: (id) => {
        charges.push(id);
        if (cloudState.reservations.get(id) === 'reserved') cloudState.reservations.set(id, 'charged');
      },
      release: (id) => {
        reservationReleases.push(id);
        if (cloudState.reservations.get(id) === 'reserved') {
          cloudState.reservations.set(id, 'released');
          cloudState.used = Math.max(0, cloudState.used - 1);
          return true;
        }
        return false;
      },
    },
    health: async () => (typeof healthResult === 'function' ? healthResult() : healthResult),
  };

  const helpers = {
    sessions,
    prompts,
    cancels,
    restricted,
    maskReleases,
    reserves,
    charges,
    reservationReleases,
    cloudState,
    get now() {
      return now;
    },
    advance(ms) {
      now += ms;
    },
    setNow(value) {
      now = value;
    },
    setEvidence(value) {
      evidenceValue = value;
    },
    setSnapshot(value) {
      snapshotValue = value;
    },
    setBusy(value) {
      busyFlag = value;
    },
    setCancelBehavior(value) {
      cancelBehavior = value;
    },
    setPendingInput(value) {
      pendingInput = value;
    },
    setStateMode(value) {
      stateMode = value;
    },
    setReadThrows(value) {
      readThrows = value;
    },
    setModelAvailable(value) {
      modelAvailableFlag = value;
    },
    setHealth(value) {
      healthResult = value;
    },
    setReply(fn) {
      responder = fn;
    },
    setCloud(update) {
      Object.assign(cloudState, update);
    },
    session(sid) {
      return sessionOf(sid);
    },
    pushEvent(sid, event) {
      return pushEvent(sessionOf(sid), event);
    },
    startTurn(sid) {
      return openTurn(sessionOf(sid));
    },
    finishTurn(sid, text, reason = { kind: 'completed' }, extra = {}) {
      return completeTurn(sessionOf(sid), text, reason, extra);
    },
    finish(sid, text, reason, extra) {
      return completeTurn(sessionOf(sid), text, reason, extra);
    },
    addTool(sid, name, args = {}, options2 = {}) {
      const s = sessionOf(sid);
      const turn = openTurn(s);
      const callId = options2.callId || 'call-' + s.events.length;
      const event = pushEvent(s, {
        type: 'tool/call',
        data: { turn, step: 1, callId, name, arguments: typeof args === 'string' ? args : JSON.stringify(args) },
      });
      if (options2.result !== undefined) {
        pushEvent(s, {
          type: 'tool/result',
          data: {
            turn,
            step: 1,
            message: { role: 'tool', toolCallId: callId, content: [{ type: 'text', text: String(options2.result) }] },
          },
        });
      }
      return event;
    },
    addApproval(sid, { id = 'ap1', toolName = 'bash', outcome = 'rejected', ask = true } = {}) {
      const s = sessionOf(sid);
      const turn = openTurn(s);
      if (ask) pushEvent(s, { type: 'approval/asked', data: { id, toolName, reason: 'needs permission' } });
      if (outcome) pushEvent(s, { type: 'approval/decided', data: { id, outcome } });
      return turn;
    },
    addPolicyEvent(sid, policy = 'never') {
      const s = sessionOf(sid);
      pushEvent(s, { type: 'approval/policy', data: { policy } });
    },
    addHookBlock(sid, reason = 'hook denied') {
      const s = sessionOf(sid);
      const turn = openTurn(s);
      pushEvent(s, { type: 'hook/invoked', data: { name: 'policy-hook' } });
      pushEvent(s, { type: 'hook/result', data: { name: 'policy-hook', ok: false, reason } });
      return turn;
    },
  };
  return { h: host, ...helpers };
}

export function startQueue(plan, options = {}) {
  return import('../../src/engine.js').then(({ initial, control }) => {
    const q = initial(plan);
    if (options.retry) q.retry = options.retry;
    if (options.confirmation) q.confirmation = options.confirmation;
    if (options.unattended) q.unattended = options.unattended;
    if (options.modelSelection) q.modelSelection = options.modelSelection;
    if (options.enabled) control(q, 'start');
    return q;
  });
}
