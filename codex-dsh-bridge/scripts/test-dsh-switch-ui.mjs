import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../plugin/dsh/client.js', import.meta.url), 'utf8');
let plugin;
let timer;
let button;
let selected = 'session-current';
let navigation = { token: 'token-a', sessionId: 'session-new', pending: false, title: '待写入的标题', live: false };
let refreshCanSeeNew = false;
const catalog = new Set(['session-current', 'session-previous', 'session-manually-opened']);
const actions = [];
const nativeButton = Symbol('DSH Button');
const react = {
  Fragment: Symbol('React.Fragment'),
  createElement: (type, props, ...children) => ({ type, props, children }),
  useState: (value) => [value, () => {}],
};
runInNewContext(source, {
  window: {
    __ModuleLoader__: {
      load: ({ factory }) => {
        plugin = factory((name) => (name === 'react' ? react : { Button: nativeButton }));
      },
    },
  },
  AbortController,
  console,
  setTimeout: (callback) => {
    timer = callback;
  },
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
    register: (definition, component) => {
      assert.equal(definition.name, 'conversation.input.right');
      button = component;
    },
  },
  effect: (start) => {
    dispose = start();
  },
  sessions: {
    refresh: async () => {
      if (refreshCanSeeNew) catalog.add('session-new');
    },
    list: {
      getSnapshot: () => ({
        byId: Object.fromEntries(
          [...catalog].map((id) => [id, { id, retainedBy: { mainView: Number(id === selected) } }]),
        ),
      }),
    },
  },
  uiWorkspace: {
    openSession: (id) => {
      assert(catalog.has(id));
      selected = id;
    },
  },
});

await timer();
assert.equal(selected, 'session-current');
assert.deepEqual(actions, []);
navigation = { ...navigation, title: '' };
await timer();
assert.equal(selected, 'session-current');
assert.deepEqual(actions, []);
refreshCanSeeNew = true;
await timer();
assert.equal(selected, 'session-new');
assert.deepEqual(actions, [{ action: 'finishNavigation', token: 'token-a' }]);

navigation = { token: 'token-b', sessionId: 'session-previous', pending: true, live: true };
await timer();
assert.equal(selected, 'session-previous');
assert.equal(actions.length, 1);
selected = 'session-manually-opened';
await timer();
assert.equal(selected, 'session-manually-opened');
navigation = { ...navigation, pending: false };
await timer();
assert.equal(selected, 'session-manually-opened');
assert.deepEqual(actions.at(-1), { action: 'finishNavigation', token: 'token-b' });

const control = button().children[0];
assert.equal(control.type, nativeButton);
assert.equal(control.props.variant, 'ghost');
await control.props.onClick();
assert.deepEqual(actions.at(-1), { action: 'openCodex', sessionId: 'session-manually-opened' });
assert.equal(selected, 'session-manually-opened');
dispose();
console.log('刷新目录后打开新会话、定位活会话及保留手动选择均通过');
