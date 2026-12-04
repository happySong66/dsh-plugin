import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../plugin/dsh/client.js', import.meta.url), 'utf8');
let plugin;
let timer;
let button;
let selected = 'session-current';
let navigation = { token: 'token-a', sessionId: 'session-current', pending: true };
const actions = [];
const react = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  useState: (value) => [value, () => {}],
};
runInNewContext(source, {
  window: { __ModuleLoader__: { load: ({ factory }) => { plugin = factory(() => react); } } },
  AbortController,
  console,
  setTimeout: (callback) => { timer = callback; },
  clearTimeout: () => {},
  fetch: async (route, options) => {
    assert.equal(route, 'codex-dsh-bridge/switch');
    if (options?.method === 'POST') actions.push(JSON.parse(options.body));
    return { ok: true, json: async () => navigation };
  },
});

let dispose;
plugin.apply({
  slots: {
    inject: (_name, register) => register(),
    register: (_definition, component) => { button = component; },
  },
  effect: (start) => { dispose = start(); },
  sessions: { list: { getSnapshot: () => ({
    byId: selected ? { [selected]: { id: selected, retainedBy: { mainView: 1 } } } : {},
  }) } },
  uiWorkspace: {
    clearMain: () => { selected = undefined; },
    openSession: (id) => { selected = id; },
  },
});

await timer();
assert.equal(selected, undefined);
assert.deepEqual(actions, []);
navigation = { ...navigation, pending: false };
await timer();
assert.equal(selected, 'session-current');
assert.deepEqual(actions, [{ action: 'finishNavigation', token: 'token-a' }]);

await button().children[0].props.onClick();
assert.deepEqual(actions.at(-1), { action: 'openCodex', sessionId: 'session-current' });
assert.equal(selected, undefined);
dispose();
console.log('切换界面按状态释放并打开 DSH 会话，回程按钮自动取得当前会话');
