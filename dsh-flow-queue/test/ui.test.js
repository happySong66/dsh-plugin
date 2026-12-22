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

test('状态快照不反复携带完整任务原文，并暴露状态、阶段与夜间摘要', () => {
  const q = initial({ tasks: [{ id: 'MAP', prompt: '第一行\n更多任务说明', evidence: 'docs/map.md' }] });
  const summary = publicQueue(q);
  assert.equal(summary.total, 1);
  assert.equal(summary.tasks[0].id, 'MAP');
  assert.equal(summary.tasks[0].title, '第一行');
  assert.equal(summary.tasks[0].evidence, 'docs/map.md');
  assert.equal(summary.tasks[0].state, 'pending');
  assert.equal(summary.tasks[0].prompt, undefined);
  assert.equal(summary.tasks[0].stage, undefined);
  assert.equal(publicQueue(q, true).tasks[0].prompt, '第一行\n更多任务说明');
  assert.equal(summary.summary.total, 1);
  assert.equal(summary.summary.pending, 1);
  assert.equal(summary.confirmation.enabled, true);
  assert.equal(summary.confirmationDefaults.maxAttempts, 1);
  assert.equal(summary.unattended.enabled, false);
  assert.equal(summary.unattendedDefaults.allowCloud, false);
  assert.deepEqual(summary.unattendedDefaults.fallbacks, []);
  assert.equal(
    summary.summary.done +
      summary.summary.running +
      summary.summary.deferred +
      summary.summary.waitingDependency +
      summary.summary.pending,
    summary.summary.total,
  );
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

function mountPage(initialState) {
  const { definition } = loadClient();
  let main;
  let dict;
  let states = initialState;
  let index = 0;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children: children.flat() } }),
    useEffect() {},
    useState(init) {
      const i = index++;
      if (!(i in states)) states[i] = typeof init === 'function' ? init() : init;
      return [
        states[i],
        (next) => {
          states[i] = typeof next === 'function' ? next(states[i]) : next;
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
  const page = main({ t: (key) => dict[key] });
  const render = () => {
    index = 0;
    const out = page.type(page.props);
    return out;
  };
  const nodes = (node) => {
    if (!node || typeof node !== 'object' || !node.props) return [];
    return [node, ...(node.props.children || []).flatMap(nodes)];
  };
  const text = (node) =>
    typeof node === 'string' || typeof node === 'number'
      ? String(node)
      : (node?.props?.children || []).map(text).join('');
  return { dict, render, nodes, text, states };
}

test('队列设置：显示补询/无人值守/生效范围/能力降级，保存时提交完整严格配置', () => {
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
  const nodes = (node) => {
    if (!node || typeof node !== 'object' || !node.props) return [];
    return [node, ...(node.props.children || []).flatMap(nodes)];
  };
  const textOf = (node) => {
    if (typeof node === 'string') return node;
    if (!node || typeof node !== 'object') return '';
    return (node.props?.children || []).map(textOf).join('');
  };
  const q = publicQueue(
    initial({
      tasks: [
        { id: 'A', prompt: '任务 A' },
        { id: 'B', prompt: '任务 B' },
      ],
    }),
  );
  const choices = [
    {
      key: 'p\u0000m1',
      label: 'P · M1',
      selection: { provider: 'p', model: 'm1' },
    },
    {
      key: 'c\u0000m2',
      label: 'C · M2',
      selection: { provider: 'c', model: 'm2', reasoningEffort: 'low' },
    },
  ];
  const capabilities = {
    hostCancel: true,
    hostState: true,
    hostEvents: true,
    perTurnToolRestriction: true,
    persistentCompactionProtocol: false,
    billing: 'count-only',
  };
  const page = main({ t: (key) => dict[key] });
  const pageState = [
    'workspace',
    0,
    { workspaces: [{ id: 'workspace', title: 'demo', queue: q }], capabilities },
    null,
    false,
  ];
  const tree = nodes(render(page, pageState));
  const settings = tree.find((n) => n.type.name === 'QueueSettings');
  const values = [];
  const calls = [];
  const run = (...args) => {
    calls.push(args);
    return true;
  };
  settings.props.run = run;
  settings.props.modelChoices = choices;
  settings.props.capabilities = capabilities;
  const fields = () => nodes(render(settings, values));
  // Effective scope preview and capability degradation are visible before saving.
  assert.match(textOf(fields().find((n) => n.props.className === 'fq-scope')), /生效范围预览/);
  assert.match(textOf(fields().find((n) => n.props.className === 'fq-scope')), /压缩后持久短协议/);
  // Enable unattended, add two fallbacks, enable cloud with daily limit 2, toggle confirmation tolerance.
  const label = (container, name) => fields().find((n) => n.type === 'label' && textOf(n).includes(name));
  const checkboxIn = (container, name) =>
    nodes(container).find((n) => n.type === 'input' && n.props.type === 'checkbox');
  checkboxIn(label(null, dict.unattendedEnabled), dict.unattendedEnabled).props.onChange({ target: { checked: true } });
  checkboxIn(label(null, dict.confirmationEnabled), dict.confirmationEnabled).props.onChange({
    target: { checked: false },
  });
  const addFallback = fields().find(
    (n) => n.props && typeof n.props.onClick === 'function' && textOf(n).includes(dict.addFallback),
  );
  addFallback.props.onClick();
  const addFallback2 = fields().find(
    (n) => n.props && typeof n.props.onClick === 'function' && textOf(n).includes(dict.addFallback),
  );
  addFallback2.props.onClick();
  // Change second fallback model to cloud option and allowCloud true.
  const selects = fields().filter((n) => n.type === 'select');
  const fbSelects = selects.filter((n) => nodes(n).some((o) => o.type === 'option' && o.props.value === 'p\u0000m1'));
  assert.ok(fbSelects.length >= 1);
  fbSelects[fbSelects.length - 1].props.onChange({ target: { value: 'c\u0000m2' } });
  checkboxIn(label(null, dict.allowCloudLabel), dict.allowCloudLabel).props.onChange({ target: { checked: true } });
  const dailyInput = nodes(label(null, dict.dailyCloudLimit)).find((n) => n.type === 'input');
  dailyInput.props.onChange({ target: { value: '2' } });
  const form = fields().find((n) => n.type === 'form');
  form.props.onSubmit({ preventDefault() {} });
  assert.equal(calls.length, 1);
  const payload = calls[0][3].settings;
  assert.equal(payload.confirmation.enabled, false);
  assert.equal(payload.unattended.enabled, true);
  assert.equal(payload.unattended.fallbacks.length, 2);
  const fbSel = JSON.parse(JSON.stringify(payload.unattended.fallbacks[1].modelSelection));
  assert.deepEqual(fbSel, { provider: 'c', model: 'm2', reasoningEffort: 'low' });
  assert.equal(payload.unattended.allowCloud, true);
  assert.equal(payload.unattended.dailyCloudLimit, 2);
  assert.equal(payload.unattended.onFailure, 'fallback_then_defer');
  assert.equal(payload.retry.enabled, true);
});

test('任务表单：依赖、禁止云端、任务时限与禁止自动重做可填写并提交', async () => {
  const { definition } = loadClient();
  let main, dict, states, index;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children: children.flat() } }),
    useEffect() {},
    useState(init) {
      const i = index++;
      if (!(i in states)) states[i] = typeof init === 'function' ? init() : init;
      return [states[i], (next) => (states[i] = typeof next === 'function' ? next(states[i]) : next)];
    },
  };
  definition
    .factory(() => react)
    .apply({
      effect: (fn) => fn(),
      locale: { register: (_, data) => (dict = data.zh), bind: () => (key) => dict[key] },
      slots: {
        inject: (_, fn) => fn(),
        register: (opts, fn) => {
          if (opts.name === 'main') main = fn;
        },
      },
    });
  const nodes = (node) => {
    if (!node || typeof node !== 'object' || !node.props) return [];
    return [node, ...(node.props.children || []).flatMap(nodes)];
  };
  const textOf = (node) => {
    if (typeof node === 'string') return node;
    if (!node || typeof node !== 'object') return '';
    return (node.props?.children || []).map(textOf).join('');
  };
  const page = main({ t: (key) => dict[key] });
  const q = publicQueue(initial({ tasks: [{ id: 'A', prompt: '任务 A' }] }));
  const pageState = [
    'workspace',
    0,
    { workspaces: [{ id: 'workspace', title: 'demo', queue: q }] },
    null,
    false,
    null,
    null,
    null,
    [],
    'add',
    'all',
    '',
    null,
    null,
    null,
    null,
  ];
  // Render page and find TaskForm element in append section.
  let pageTree;
  const render = (node, values) => {
    states = values;
    index = 0;
    return node.type(node.props);
  };
  pageTree = nodes(render(page, pageState));
  const taskFormEl = pageTree.find((n) => n.type.name === 'TaskForm');
  assert.ok(taskFormEl, 'append TaskForm rendered');
  const values = [];
  const calls = [];
  const run = async (...args) => {
    calls.push(args);
    return false;
  };
  taskFormEl.props.run = run;
  taskFormEl.props.modelChoices = [];
  taskFormEl.props.permissionOptions = [];
  const fields = () => nodes(render(taskFormEl, values));
  const inputByPlaceholder = (ph) => fields().find((n) => n.type === 'input' && n.props.placeholder === ph);
  // The form uses required id, prompt, evidence, deps and taskMinutes inputs.
  const inputs = fields().filter((n) => n.type === 'input');
  const bindByLabel = (name) => {
    const wrap = fields().find((n) => n.type === 'label' && textOf(n).includes(name));
    return nodes(wrap).find((n) => n.type === 'input' || n.type === 'textarea');
  };
  bindByLabel(dict.addIdLabel).props.onChange({ target: { value: 'T40' } });
  fields()
    .find((n) => n.type === 'textarea')
    .props.onChange({ target: { value: '新任务' } });
  bindByLabel(dict.dependsLabel).props.onChange({ target: { value: 'T27, T28' } });
  bindByLabel(dict.taskMinutesOverride).props.onChange({ target: { value: '25' } });
  const deny = fields().find((n) => n.type === 'label' && textOf(n).includes(dict.allowCloudTask));
  nodes(deny)
    .find((n) => n.type === 'input' && n.props.type === 'checkbox')
    .props.onChange({ target: { checked: true } });
  const noRetry = fields().find((n) => n.type === 'label' && textOf(n).includes(dict.noAutoRetryLabel));
  nodes(noRetry)
    .find((n) => n.type === 'input' && n.props.type === 'checkbox')
    .props.onChange({ target: { checked: true } });
  await fields()
    .find((n) => n.type === 'form')
    .props.onSubmit({ preventDefault() {} });
  assert.equal(calls.length, 1);
  const submitted = calls[0][3].task;
  assert.equal(submitted.id, 'T40');
  assert.deepEqual(Array.from(submitted.dependsOn), ['T27', 'T28']);
  assert.equal(submitted.allowCloud, false);
  assert.equal(submitted.taskMinutes, 25);
  assert.equal(submitted.noAutoRetry, true);
});

test('任务行与安全暂停/夜间摘要界面：显示阶段、实际模型、耗时、下一动作、依赖、挂起问题与继续入口', () => {
  const q = initial({
    tasks: [
      { id: 'T27', prompt: '需要选择', dependsOn: [], allowCloud: false },
      { id: 'T28', prompt: '计算 3+4', dependsOn: ['T27'] },
      { id: 'T30', prompt: '计算 5+6' },
    ],
  });
  q.phase = 'blocked';
  q.enabled = false;
  q.pausedBy = 'system';
  q.pause = {
    kind: 'safety',
    code: 'workspace_residue',
    message: '失败并留下修改',
    files: ['src/a.js'],
    at: 1,
    entry: 'ack',
  };
  q.residue = { taskId: 'T27', files: ['src/a.js'], at: 1 };
  q.error = '失败并留下修改';
  q.tasks[0].state = 'deferred';
  q.tasks[0].generation = 2;
  q.tasks[0].actualModel = { provider: 'local', model: 'L' };
  q.tasks[0].elapsedMs = 125000;
  q.tasks[0].takeovers = 1;
  q.tasks[0].plan = {
    mode: 'unattended',
    onFailure: 'fallback_then_defer',
    taskMinutes: 90,
    sessionMinutes: 30,
    inputMinutes: 3,
    sameErrorLimit: 3,
    stages: [
      {
        kind: 'primary',
        label: '主模型',
        modelSelection: { provider: 'local', model: 'L' },
        remote: false,
        attempts: 2,
        minutes: 40,
      },
      {
        kind: 'fallback',
        label: '备用模型 1',
        modelSelection: { provider: 'cloud', model: 'B' },
        remote: true,
        attempts: 1,
        minutes: 20,
      },
    ],
  };
  q.tasks[0].stageIndex = 1;
  q.tasks[0].stageState = { attemptsUsed: 1, startedAt: 1, sameError: null, sessionStartedAt: 1 };
  q.tasks[0].suspend = {
    reason: 'needs_input',
    message: '需要用户决定',
    question: '选甲还是乙？',
    files: ['src/a.js'],
    session: 's27',
    at: 1,
    generation: 2,
  };
  q.tasks[1].state = 'waiting_dependency';
  q.tasks[2].state = 'done';
  q.history.push({ id: 'T30', session: 's30', finished: 2, remote: false, durationMs: 5000, takeovers: 0 });
  q.tasks[2].state = 'done';
  q.cursor = 0;
  const view = publicQueue(q);
  const { dict, render, nodes, text } = mountPage([
    'workspace',
    0,
    { workspaces: [{ id: 'workspace', title: 'demo', queue: view }] },
    null,
    false,
  ]);
  const pageTree = nodes(render());
  const fullText = pageTree.map(text).join('\n');
  assert.match(fullText, /队列因安全原因暂停/);
  assert.match(fullText, /src\/a\.js/);
  assert.match(fullText, /夜间摘要/);
  assert.match(fullText, /等待依赖/);
  assert.match(fullText, /已选|待处理/);
  // TaskRow rendering includes stage, actual model, elapsed, dependency, suspend question and takeover count.
  const rowEl = pageTree.find((n) => n.type.name === 'TaskRow' && n.props.task.id === 'T27');
  assert.ok(rowEl);
  const rowTree = nodes(rowEl.type(rowEl.props));
  const rowText = rowTree.map(text).join(' ');
  assert.match(rowText, /备用模型 1/);
  assert.match(rowText, /cloud \/ B/);
  assert.match(rowText, /actual|实际模型|local \/ L/i);
  assert.match(rowText, /2m 5s|125s/);
  assert.match(rowText, /选甲还是乙/);
  // Dependent task row shows its dependency.
  const rowEl28 = pageTree.find((n) => n.type.name === 'TaskRow' && n.props.task.id === 'T28');
  assert.ok(rowEl28);
  const rowText28 = nodes(rowEl28.type(rowEl28.props)).map(text).join(' ');
  assert.match(rowText28, /依赖/);
  assert.match(rowText28, /T27/);
  // Acknowledgement entry appears as a button/component.
  const ackEl = rowTree
    .concat(pageTree)
    .find((n) => n.props && typeof n.props.onClick === 'function' && text(n).includes(dict.ackResidue));
  assert.ok(ackEl, 'ack button present');
  // Checkbox for batch retry exists on deferred task row.
  const checkbox = rowTree.find(
    (n) => n.type === 'input' && n.props.type === 'checkbox' && n.props['aria-label']?.includes('T27'),
  );
  assert.ok(checkbox, 'retry selection checkbox present');
});
