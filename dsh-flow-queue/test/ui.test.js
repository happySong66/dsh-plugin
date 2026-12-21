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

test('图形表单可调整重试、公共规则并在所选任务下插入', async () => {
  const { definition } = loadClient();
  let main, dict, states, index;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children: children.flat() } }),
    useEffect() {},
    useState(init) {
      const i = index++;
      const local = states;
      if (!(i in states)) states[i] = typeof init === 'function' ? init() : init;
      return [
        states[i],
        (next) => {
          local[i] = typeof next === 'function' ? next(local[i]) : next;
        },
      ];
    },
  };
  definition
    .factory(() => react)
    .apply({
      effect: (fn) => fn(),
      locale: {
        register: (_, data) => {
          dict = data.zh;
        },
        bind: () => (key) => dict[key],
      },
      slots: {
        inject: (_, fn) => fn(),
        register: (opts, fn) => {
          if (opts.name === 'main') main = fn;
        },
      },
    });
  const render = (node, values) => {
    states = values;
    index = 0;
    return node.type(node.props);
  };
  function nodes(node) {
    if (!node?.props) return [];
    return [node, ...node.props.children.flatMap(nodes)];
  }
  const q = publicQueue(
    initial({
      tasks: [
        { id: 'A', prompt: '任务 A' },
        { id: 'B', prompt: '任务 B' },
      ],
    }),
  );
  const page = main({ t: (key) => dict[key] });
  const pageState = ['workspace', 0, { workspaces: [{ id: 'workspace', title: 'demo', queue: q }] }, null, false];
  const tree = () => nodes(render(page, pageState));
  const settings = tree().find((n) => n.type.name === 'QueueSettings');
  const calls = [];
  const run = (...args) => {
    calls.push(args);
    return true;
  };
  settings.props.run = run;
  const values = [];
  const fields = () => nodes(render(settings, values));
  fields()
    .find((n) => n.props.type === 'number')
    .props.onChange({ target: { value: '3' } });
  fields()
    .find((n) => n.type === 'textarea')
    .props.onChange({ target: { value: '不要修改文件' } });
  const form = fields().find((n) => n.type === 'form');
  form.props.onSubmit({ preventDefault() {} });
  assert.equal(calls[0][3].settings.retry.maxAttempts, 3);
  assert.equal(calls[0][3].settings.retry.delaysSeconds.length, 3);
  assert.equal(calls[0][3].settings.rules, '不要修改文件');
  const row = () => tree().find((n) => n.type.name === 'TaskRow' && n.props.task.id === 'A');
  row().props.onInsert();
  const insert = row().props.insertForm;
  assert.equal(insert.props.afterId, 'A');
  insert.props.run = run;
  const entry = [];
  const controls = () => nodes(render(insert, entry));
  controls()
    .find((n) => n.type === 'input')
    .props.onChange({ target: { value: 'X' } });
  controls()
    .find((n) => n.type === 'textarea')
    .props.onChange({ target: { value: '插入内容' } });
  await controls()
    .find((n) => n.type === 'form')
    .props.onSubmit({ preventDefault() {} });
  assert.equal(calls[1][3].afterId, 'A');
  assert.equal(calls[1][3].task.prompt, '插入内容');
  assert.equal(row().props.insertForm, null);
});
