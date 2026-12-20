import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { initial } from '../src/engine.js';
import { publicQueue } from '../src/index.js';

function loadClient() {
  const source = fs.readFileSync(new URL('../src/client.js', import.meta.url), 'utf8');
  let definition;
  vm.runInNewContext(source, {
    window: {
      __ModuleLoader__: {
        load(value) {
          definition = value;
        },
      },
    },
  });
  return { definition, source };
}

test('客户端注册侧栏入口和主面板', () => {
  const { definition, source } = loadClient();
  assert.equal(definition.id, 'dsh-flow-queue');
  let dictionaries;
  const registrations = [];
  const injected = [];
  const reactStub = { createElement() {}, useState() {}, useEffect() {} };
  const plugin = definition.factory((name) => {
    assert.equal(name, 'react');
    return reactStub;
  });
  const ctx = {
    effect(fn) {
      return fn();
    },
    locale: {
      register(namespace, value) {
        assert.equal(namespace, 'dsh-flow-queue');
        dictionaries = value;
        return () => {};
      },
      bind() {
        return (key) => key;
      },
    },
    slots: {
      inject(name, callback) {
        injected.push(name);
        return callback();
      },
      register(options) {
        registrations.push(options);
        return () => {};
      },
    },
    get() {
      return undefined;
    },
  };
  plugin.apply(ctx);
  assert.deepEqual(injected, ['sidebar.panellist', 'main']);
  assert.deepEqual(
    registrations.map((item) => item.name),
    ['sidebar.panellist', 'main'],
  );
  assert.equal(registrations[0].id, 'dsh-flow-queue');
  assert.equal(registrations[1].key, 'dsh-flow-queue');
  assert.deepEqual(Object.keys(dictionaries.zh).sort(), Object.keys(dictionaries.en).sort());
  assert.ok(Object.keys(dictionaries.zh).length > 50);
  const used = new Set([...source.matchAll(/\bt\('([^']+)'\)/g)].map((match) => match[1]));
  for (const key of used) assert.ok(dictionaries.zh[key] !== undefined, `missing translation: ${key}`);
});

test('状态快照不反复携带完整任务原文', () => {
  const q = initial({ tasks: [{ id: 'MAP', prompt: '第一行\n更多任务说明', evidence: 'docs/map.md' }] });
  const summary = publicQueue(q);
  assert.equal(summary.total, 1);
  assert.deepEqual(summary.tasks, [{ id: 'MAP', title: '第一行', evidence: 'docs/map.md' }]);
  assert.equal(publicQueue(q, true).tasks[0].prompt, '第一行\n更多任务说明');
});
