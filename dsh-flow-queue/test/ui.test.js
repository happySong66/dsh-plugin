import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { initial } from '../src/engine.js';
import { publicQueue } from '../src/index.js';

function loadClient(extra = {}) {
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
    ...extra,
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
  const textOf = (node) => {
    if (typeof node === 'string') return node;
    if (!node || typeof node !== 'object') return '';
    return (node.props?.children || []).map(textOf).join('');
  };
  // Settings moved into a drawer: open it from the workspace header first.
  assert.equal(
    tree().find((n) => n.type.name === 'QueueSettings'),
    undefined,
  );
  tree()
    .find((n) => n.type?.name === 'Button' && textOf(n).includes(dict.settingsTitle))
    .props.onClick();
  const settings = tree().find((n) => n.type.name === 'QueueSettings');
  const calls = [];
  const run = (...args) => {
    calls.push(args);
    return true;
  };
  settings.props.run = run;
  const values = [];
  const fields = () => nodes(render(settings, values));
  const numberByLabel = (name) =>
    nodes(fields().find((n) => n.type === 'label' && textOf(n).includes(name))).find(
      (n) => n.type === 'input' && n.props.type === 'number',
    );
  numberByLabel(dict.maxAttempts).props.onChange({ target: { value: '3' } });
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
  tree.find((n) => n.type?.name === 'Button' && textOf(n).includes(dict.settingsTitle)).props.onClick();
  const openedTree = nodes(render(page, pageState));
  const settings = openedTree.find((n) => n.type.name === 'QueueSettings');
  assert.ok(settings, 'settings drawer is rendered after opening');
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
  assert.ok(
    fields().some((n) => n.props?.role === 'dialog' && n.props?.['aria-modal'] === 'true'),
    'settings render inside a modal drawer',
  );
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
  const allBtn = nodes(render()).find((n) => n.props?.className === 'fq-filter' && text(n).includes(dict.filterAll));
  allBtn.props.onClick();
  const pageTree = nodes(render());
  const fullText = pageTree.map(text).join('\n');
  assert.match(fullText, /队列因安全原因暂停/);
  assert.match(fullText, /src\/a\.js/);
  assert.match(fullText, /队列概览/);
  assert.match(fullText, /等待依赖/);
  assert.match(fullText, /已选|待处理/);
  // 紧凑任务行保留原始序号、编号、耗时、简称、状态与异常提示；完整模型/路径/依赖移入详情。
  const rowEl = pageTree.find((n) => n.type.name === 'TaskRow' && n.props.task.id === 'T27');
  assert.ok(rowEl);
  const rowTree = nodes(rowEl.type(rowEl.props));
  const rowText = rowTree.map(text).join(' ');
  assert.match(rowText, /2m 5s|125s/);
  assert.match(rowText, /L/);
  assert.match(rowText, /选甲还是乙/);
  assert.equal(rowText.includes('cloud / B'), false, '列表不重复展示完整模型路径');
  const detailEl = nodes(rowEl.type({ ...rowEl.props, expanded: true })).find((n) => n.type.name === 'TaskDetail');
  const detailText = nodes(detailEl.type(detailEl.props)).map(text).join(' ');
  assert.match(detailText, /备用模型 1/);
  assert.match(detailText, /cloud \/ B/);
  assert.match(detailText, /local \/ L/);
  const detailEl28 = nodes(
    pageTree
      .find((n) => n.type.name === 'TaskRow' && n.props.task.id === 'T28')
      .type({
        ...pageTree.find((n) => n.type.name === 'TaskRow' && n.props.task.id === 'T28').props,
        expanded: true,
      }),
  ).find((n) => n.type.name === 'TaskDetail');
  const detailText28 = nodes(detailEl28.type(detailEl28.props)).map(text).join(' ');
  assert.match(detailText28, /依赖/);
  assert.match(detailText28, /T27/);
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

function mountRuntime(initialPageState, extra = {}) {
  const { definition, source } = loadClient(extra);
  let main;
  let dict;
  let states = initialPageState;
  let index = 0;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children: children.flat() } }),
    useEffect() {},
    useState(init) {
      const i = index++;
      const arr = states;
      if (!(i in arr)) arr[i] = typeof init === 'function' ? init() : init;
      return [
        arr[i],
        (next) => {
          arr[i] = typeof next === 'function' ? next(arr[i]) : next;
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
  const withStates = (arr, fn) => {
    const prevStates = states;
    const prevIndex = index;
    states = arr;
    index = 0;
    try {
      return fn();
    } finally {
      states = prevStates;
      index = prevIndex;
    }
  };
  const nodes = (node) => {
    if (!node || typeof node !== 'object' || !node.props) return [];
    const children = node.props.children;
    return [node, ...(Array.isArray(children) ? children.flatMap(nodes) : [])];
  };
  const textOf = (node) => {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (!node || typeof node !== 'object') return '';
    const children = node.props?.children;
    return Array.isArray(children) ? children.map(textOf).join('') : '';
  };
  const renderPage = () => withStates(initialPageState, () => page.type(page.props));
  const renderComponent = (component, props, arr) => {
    const out = withStates(arr, () => {
      const el = { type: component, props };
      return el.type(el.props);
    });
    return { tree: nodes(out), text: textOf(out), root: out };
  };
  return { dict, source, states: initialPageState, page, withStates, renderPage, renderComponent, nodes, textOf };
}

function escapeRe(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function batchOneQueue() {
  const tasks = Array.from({ length: 85 }, (_, i) => ({ id: 'T' + (i + 1), prompt: '任务 ' + (i + 1) }));
  const raw = initial({ tasks, rules: '公共规则' });
  raw.phase = 'running';
  raw.enabled = true;
  raw.cursor = 40;
  raw.session = 'session-current-1234';
  for (let i = 0; i < 40; i += 1) {
    raw.tasks[i].state = 'done';
    raw.history.push({
      id: raw.tasks[i].id,
      session: 's' + i,
      finished: i + 1,
      remote: i % 19 === 0,
      durationMs: 900000,
    });
  }
  raw.tasks[40].state = 'running';
  raw.tasks[40].elapsedMs = 125000;
  raw.tasks[40].actualModel = { provider: 'local', model: 'L' };
  raw.tasks[40].plan = {
    mode: 'unattended',
    onFailure: 'fallback_then_defer',
    taskMinutes: 90,
    sessionMinutes: 30,
    inputMinutes: 3,
    sameErrorLimit: 3,
    stages: [
      {
        kind: 'primary',
        label: '主阶段',
        modelSelection: { provider: 'local', model: 'L' },
        remote: false,
        attempts: 2,
        minutes: 40,
      },
    ],
  };
  raw.tasks[40].stageIndex = 0;
  raw.tasks[40].stageState = { attemptsUsed: 1 };
  raw.modelSelection = { provider: 'local', model: 'L' };
  return publicQueue(raw);
}

test('第一批：工作台布局顺序、工作区侧栏、进度摘要与当前任务', () => {
  const view = batchOneQueue();
  assert.equal(view.completed, 40);
  assert.equal(view.summary.running, 1);
  assert.equal(view.summary.pending, 44);
  const rt = mountRuntime([
    'w1',
    0,
    {
      now: 1000,
      capabilities: { hostCancel: true, hostState: true, persistentCompactionProtocol: false },
      workspaces: [
        {
          id: 'w1',
          title: 'personal-flow-rust',
          path: '/work/personal-flow-rust',
          queue: view,
          updatedAt: 123,
          budget: { used: 3, limit: 10, day: '2026-12-22' },
        },
        { id: 'w2', title: 'empty-project', path: '/work/empty-project', queue: null },
      ],
    },
    null,
    false,
  ]);
  let tree = rt.nodes(rt.renderPage());
  const allBtn = tree.find((n) => n.props?.className === 'fq-filter' && rt.textOf(n).includes(rt.dict.filterAll));
  allBtn.props.onClick();
  tree = rt.nodes(rt.renderPage());
  const header = tree.find((n) => n.props?.className === 'fq-topbar');
  assert.ok(header, '顶部工具栏');
  const title = tree.find((n) => n.type === 'h1' && n.props.className === 'fq-title');
  assert.equal(rt.textOf(title), rt.dict.pageTitle);
  assert.ok(rt.textOf(header).includes(rt.dict.refreshedAt));
  assert.ok(
    tree.some((n) => n.type?.name === 'Button' && rt.textOf(n) === rt.dict.refresh),
    '刷新入口',
  );
  assert.ok(
    tree.some((n) => n.type?.name === 'Button' && rt.textOf(n) === rt.dict.helpTitle),
    '使用说明入口',
  );
  const side = tree.find((n) => n.props?.className === 'fq-side');
  assert.ok(side, '左侧工作区');
  assert.ok(
    tree.find((n) => n.props?.className === 'fq-grid'),
    '工作台网格',
  );
  const workspaceButtons = rt.nodes(side).filter((n) => n.type === 'button' && n.props?.className?.startsWith('fq-ws'));
  assert.equal(workspaceButtons.length, 2);
  assert.equal(workspaceButtons[0].props['aria-current'], 'page');
  assert.match(workspaceButtons[0].props.className, /fq-ws/);
  assert.match(workspaceButtons[1].props.className, /fq-ws--empty/);
  assert.ok(rt.textOf(workspaceButtons[0]).includes(rt.dict.phaseRunning));
  assert.ok(rt.textOf(workspaceButtons[1]).includes(rt.dict.noQueue));

  const parts = pageParts(rt);
  const sections = parts.sections;
  assert.ok(parts.main, '右侧主内容');
  assert.equal(parts.tabs.props.role, 'tablist', '两个 Tab 导航');
  assert.equal(parts.head.props.className, 'fq-panel fq-headPanel');
  assert.equal(parts.current.props.className, 'fq-panel fq-currentPanel');
  assert.equal(parts.overview.props['data-fq-tab'], 'overview');
  assert.equal(parts.plan.props['data-fq-tab'], 'plan');
  assert.equal(parts.overview.props.style.display, undefined, '默认进入运行概览');
  assert.equal(parts.plan.props.style.display, 'none', '任务计划面板默认隐藏');
  assert.ok(parts.fold && parts.fold.props.className.includes('fq-fold'), '添加任务折叠区');
  const overviewText = parts.overviewText;
  assert.match(overviewText, /personal-flow-rust/);
  assert.ok(rt.textOf(parts.head).includes(rt.dict.phaseRunning));
  assert.ok(overviewText.includes('/ 85 已完成'));
  assert.ok(overviewText.includes('47%'));
  assert.ok(
    rt
      .nodes(parts.overview)
      .some(
        (n) => n.props?.role === 'progressbar' && n.props['aria-valuenow'] === 40 && n.props['aria-valuemax'] === 85,
      ),
  );
  for (const key of [
    'queueOverviewTitle',
    'summaryTotal',
    'summaryDone',
    'summaryRunning',
    'summaryDeferred',
    'summaryWaitingDependency',
    'summaryPending',
    'summaryElapsed',
    'summaryTakeovers',
    'dailyCloudLimit',
  ])
    assert.match(overviewText, new RegExp(escapeRe(rt.dict[key])), `摘要字段 ${key}`);
  assert.ok(overviewText.includes('本地完成 37'));
  assert.ok(overviewText.includes('远程完成 3'));
  assert.ok(overviewText.includes('3 / 10'));
  assert.ok(
    rt.nodes(parts.head).some((n) => n.type?.name === 'Button' && rt.textOf(n) === rt.dict.pause),
    '调度操作',
  );
  assert.ok(
    rt.nodes(parts.head).some((n) => n.type?.name === 'Button' && rt.textOf(n) === rt.dict.settingsTitle),
    '队列设置入口',
  );
  assert.equal(
    rt.nodes(parts.overview).some((n) => n.props?.className === 'fq-taskList'),
    false,
    '运行概览不展示完整任务列表',
  );

  const currentText = rt.textOf(sections[1]);
  assert.ok(currentText.includes(rt.dict.currentTask));
  assert.ok(currentText.includes('T41'));
  assert.ok(currentText.includes('任务 41'));
  assert.ok(currentText.includes(rt.dict.currentSession));
  assert.ok(currentText.includes(rt.dict.stateUpdatedAt));
  assert.ok(currentText.includes(rt.dict.modelCombinedHint));
  assert.ok(currentText.includes(rt.dict.currentRecoveries));
  assert.ok(currentText.includes(rt.dict.openSession));
  assert.ok(
    rt.nodes(sections[1]).some((n) => n.type === 'dd' && n.props.title?.includes('local / L')),
    '完整模型名按需查看',
  );
  const sessionCode = rt.nodes(sections[1]).find((n) => n.type === 'code' && n.props?.className === 'fq-sessionId');
  assert.ok(sessionCode, '缩略会话 ID');
  assert.equal(rt.textOf(sessionCode), 'session-…1234');
  assert.equal(sessionCode.props.title, 'session-current-1234');
  assert.ok(
    rt.nodes(sections[1]).some((n) => n.props?.['aria-label'] === rt.dict.copySession),
    '复制会话入口',
  );

  const taskList = rt.nodes(sections[2]).find((n) => n.props?.className === 'fq-taskList');
  assert.ok(taskList, '任务列表');
  assert.equal(taskList.props.children.length, 85);
  assert.equal(taskList.props.children[0].props.task.id, 'T1');
  assert.equal(taskList.props.children[84].props.task.id, 'T85');
  const filterTexts = rt
    .nodes(sections[2])
    .filter((n) => n.props?.className === 'fq-filter')
    .map((n) => rt.textOf(n));
  assert.deepEqual(filterTexts, [
    rt.dict.filterAll + ' 85',
    rt.dict.filterOpen + ' 45',
    rt.dict.filterDone + ' 40',
    rt.dict.filterDeferred + ' 0',
  ]);

  // 设置不再内联在主内容中，也不显示为可展开的队列设置卡片。
  assert.equal(
    tree.some((n) => n.type?.name === 'QueueSettings'),
    false,
  );
  const settingsBtn = rt
    .nodes(sections[0])
    .find((n) => n.type?.name === 'Button' && rt.textOf(n) === rt.dict.settingsTitle);
  settingsBtn.props.onClick();
  assert.equal(rt.states[5], null, '打开设置不产生操作提示或请求');
  assert.equal(rt.states[6], null, '打开设置不进入待处理状态');
  const tree2 = rt.nodes(rt.renderPage());
  const settingsEl = tree2.find((n) => n.type?.name === 'QueueSettings');
  assert.ok(settingsEl, '点击队列设置按钮后出现抽屉');
  assert.equal(rt.states[16], true);
  assert.equal(settingsEl.props.q, view);
  const main2 = tree2.find((n) => n.props?.className === 'fq-main');
  assert.equal(
    rt.nodes(main2).some((n) => n.type?.name === 'QueueSettings'),
    false,
    '抽屉独立于主内容',
  );
  // 关闭设置不触发任何命令。
  settingsEl.props.onClose();
  assert.equal(rt.states[16], false);
  assert.equal(rt.states[6], null);

  // 使用说明仍在工具栏打开独立面板。
  const tree3 = rt.nodes(rt.renderPage());
  const helpBtn = tree3.find((n) => n.type?.name === 'Button' && rt.textOf(n) === rt.dict.helpTitle);
  helpBtn.props.onClick();
  const tree4 = rt.nodes(rt.renderPage());
  const helpPanel = tree4.find((n) => n.props?.id === 'fq-help' && n.props?.role === 'dialog');
  assert.ok(helpPanel, '使用说明面板');
  assert.ok(rt.textOf(helpPanel).includes(rt.dict.helpHow));
  assert.ok(rt.textOf(helpPanel).includes(rt.dict.helpCommands));
  assert.ok(rt.textOf(helpPanel).includes('/flow start'));
});

test('第一批：队列设置抽屉分类完整、保留全部字段/策略预览，未保存关闭提示与保存失败保留输入', async () => {
  const q = publicQueue(initial({ tasks: [{ id: 'A', prompt: '任务 A' }], rules: '原规则' }));
  const rt = mountRuntime([
    'workspace',
    0,
    {
      now: 1000,
      capabilities: {
        hostCancel: true,
        hostState: true,
        persistentCompactionProtocol: false,
        billing: 'count-only',
      },
      workspaces: [
        {
          id: 'workspace',
          title: 'demo',
          path: '/demo',
          queue: q,
          updatedAt: 123,
          budget: { used: 1, limit: 10, day: '2026-12-22' },
        },
      ],
    },
    null,
    false,
  ]);
  const pageTree = rt.nodes(rt.renderPage());
  const settingsBtn = pageTree.find((n) => n.type?.name === 'Button' && rt.textOf(n) === rt.dict.settingsTitle);
  settingsBtn.props.onClick();
  const opened = rt.nodes(rt.renderPage());
  const settingsEl = opened.find((n) => n.type?.name === 'QueueSettings');
  assert.ok(settingsEl);

  let childStates = [];
  let closed = 0;
  let runResult = false;
  const calls = [];
  const modelCalls = [];
  let childProps = {
    ...settingsEl.props,
    run: async (...args) => {
      calls.push(args);
      return runResult;
    },
    onClose: () => {
      closed += 1;
    },
    queueModelValue: 'local\u0000L',
    queueModelChoices: [
      { key: 'local\u0000L', label: 'Local · L' },
      { key: 'cloud\u0000P', label: 'Cloud · P' },
    ],
    onQueueModelChange: (value) => modelCalls.push(value),
    notice: null,
    onDismissNotice: () => {},
  };
  const draw = () => rt.renderComponent(settingsEl.type, childProps, childStates);
  const buttonByText = (text) => draw().tree.find((n) => n.type?.name === 'Button' && rt.textOf(n) === text);

  // 初始未修改，关闭直接生效。
  const initialDraw = draw();
  assert.ok(
    initialDraw.tree.some((n) => n.props?.role === 'dialog' && n.props?.['aria-modal'] === 'true'),
    '独立抽屉对话框',
  );
  assert.deepEqual(
    initialDraw.tree.filter((n) => n.props?.className === 'fq-setGroupTitle').map((n) => rt.textOf(n)),
    [
      rt.dict.groupExecution,
      rt.dict.groupModel,
      rt.dict.groupRetry,
      rt.dict.groupUnattended,
      rt.dict.groupTakeover,
      rt.dict.groupLimits,
    ],
  );
  draw()
    .tree.find((n) => n.props?.['aria-label'] === rt.dict.closeSettings)
    .props.onClick();
  assert.equal(closed, 1);
  assert.equal(
    draw().tree.some((n) => n.props?.role === 'alertdialog'),
    false,
  );
  closed = 0;

  // 启用无人值守后检查全部原有字段、提示和策略预览。
  const labelWithText = (name) => draw().tree.find((n) => n.type === 'label' && rt.textOf(n).includes(name));
  const checkboxIn = (label) => rt.nodes(label).find((n) => n.type === 'input' && n.props.type === 'checkbox');
  checkboxIn(labelWithText(rt.dict.unattendedEnabled)).props.onChange({ target: { checked: true } });
  const fullText = draw().text;
  for (const key of [
    'rulesTitle',
    'confirmationTitle',
    'confirmationEnabled',
    'formatToleranceLabel',
    'confirmationTimeout',
    'confirmationMaxAttempts',
    'confirmationMaxHint',
    'confirmationFrozenHint',
    'queueDefaultModel',
    'queueModelHint',
    'autoRetryLabel',
    'maxAttempts',
    'maxSameSessionFailures',
    'autoReplaceLabel',
    'maxSessionReplacements',
    'idleTimeoutMinutes',
    'settingsHint',
    'unattendedEnabled',
    'policyExclusive',
    'dependsWarningTitle',
    'dependsWarningBody',
    'onFailureLabel',
    'onFailureStop',
    'onFailureDefer',
    'onFailureFallback',
    'primaryTitle',
    'primaryAttempts',
    'primaryMinutes',
    'fallbacksTitle',
    'fallbackEmpty',
    'addFallback',
    'allowCloudLabel',
    'allowCloudHint',
    'dailyCloudLimit',
    'dailyCloudLimitHint',
    'sessionMinutes',
    'taskMinutes',
    'inputMinutes',
    'sameErrorLimit',
    'consecutiveFailures',
    'effectiveScopeTitle',
    'effectiveScopeFrozen',
    'effectiveScopeImmediate',
    'effectiveScopeDeps',
    'saveSettings',
    'resetRetry',
    'undoSettings',
  ])
    assert.ok(fullText.includes(rt.dict[key]), `设置字段/提示缺失：${key}`);
  const delayCount = Math.min(50, Math.max(0, Number(q.retry.maxAttempts) || 0));
  for (let i = 1; i <= delayCount; i += 1)
    assert.ok(fullText.includes(rt.dict.delaySeconds.replace('#', String(i))), `第 ${i} 次重试等待`);
  const scope = draw().tree.find((n) => n.props?.className === 'fq-scope');
  assert.ok(scope, '生效范围预览');
  assert.ok(rt.textOf(scope).includes(rt.dict.effectiveScopeTitle));
  assert.ok(rt.textOf(scope).includes(rt.dict.capabilityProtocol));
  assert.ok(draw().tree.some((n) => n.type === 'textarea' && n.props.value === '原规则'));

  // 修改后关闭需要确认，继续编辑保留输入，放弃修改才关闭。
  draw()
    .tree.find((n) => n.type === 'textarea')
    .props.onChange({ target: { value: '未保存的规则' } });
  assert.ok(draw().text.includes(rt.dict.unsavedTitle));
  draw()
    .tree.find((n) => n.props?.['aria-label'] === rt.dict.closeSettings)
    .props.onClick();
  const confirm = draw();
  assert.ok(
    confirm.tree.some((n) => n.props?.role === 'alertdialog'),
    '未保存关闭确认',
  );
  assert.ok(confirm.text.includes(rt.dict.unsavedBody));
  assert.equal(closed, 0);
  assert.equal(calls.length, 0);
  buttonByText(rt.dict.unsavedKeep).props.onClick();
  const afterKeep = draw();
  assert.equal(
    afterKeep.tree.some((n) => n.props?.role === 'alertdialog'),
    false,
  );
  assert.equal(afterKeep.tree.find((n) => n.type === 'textarea').props.value, '未保存的规则');
  assert.equal(closed, 0);
  draw()
    .tree.find((n) => n.props?.['aria-label'] === rt.dict.closeSettings)
    .props.onClick();
  buttonByText(rt.dict.unsavedDiscard).props.onClick();
  assert.equal(closed, 1);

  // 保存失败保留输入并显示错误。
  childStates = [];
  closed = 0;
  calls.length = 0;
  runResult = false;
  let d = draw();
  d.tree.find((n) => n.type === 'textarea').props.onChange({ target: { value: '失败也要保留' } });
  d = draw();
  await d.tree.find((n) => n.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'settings');
  assert.equal(calls[0][3].settings.rules, '失败也要保留');
  assert.equal(closed, 0);
  childProps = { ...childProps, notice: { kind: 'error', text: '保存失败：模拟网络错误' } };
  d = draw();
  assert.ok(
    d.tree.some(
      (n) => n.type?.name === 'Notice' && n.props.kind === 'error' && n.props.text === '保存失败：模拟网络错误',
    ),
    '保存失败在抽屉内显示错误',
  );
  assert.equal(d.tree.find((n) => n.type === 'textarea').props.value, '失败也要保留');

  // 保存成功才关闭。
  childStates = [];
  closed = 0;
  calls.length = 0;
  runResult = true;
  childProps = { ...childProps, notice: null };
  d = draw();
  d.tree.find((n) => n.type === 'textarea').props.onChange({ target: { value: '成功保存' } });
  d = draw();
  await d.tree.find((n) => n.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][3].settings.rules, '成功保存');
  assert.equal(closed, 1);

  // 抽屉内切换队列默认模型立即回调，且不关闭抽屉、不丢失其他未保存输入。
  childStates = [];
  closed = 0;
  modelCalls.length = 0;
  d = draw();
  d.tree.find((n) => n.type === 'textarea').props.onChange({ target: { value: '切换模型时保留' } });
  d = draw();
  const modelSelect = d.tree.find((n) => n.type === 'select' && n.props.id === 'fq-queue-default-model');
  assert.ok(modelSelect, '模型分类包含队列默认模型选择');
  modelSelect.props.onChange({ target: { value: 'cloud\u0000P' } });
  assert.deepEqual(modelCalls, ['cloud\u0000P']);
  assert.equal(closed, 0);
  d = draw();
  assert.equal(d.tree.find((n) => n.type === 'textarea').props.value, '切换模型时保留');
});

test('第一批补充：DSH 原生主题变量、黑白灰配色、焦点与窄屏滚动样式', () => {
  const { source } = loadClient();
  const cssStart = source.indexOf('const CSS = `');
  const cssEnd = source.indexOf('\n`;\n', cssStart);
  assert.ok(cssStart >= 0 && cssEnd > cssStart);
  const css = source.slice(cssStart, cssEnd);
  const tokenBlockEnd = css.indexOf('.fq-page *{');
  assert.ok(tokenBlockEnd > 0, '设计 token 集中在页面顶部');
  const afterTokens = css.slice(tokenBlockEnd);
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(afterTokens), false, 'token 块之外不应硬编码十六进制颜色');
  assert.equal(/rgba?\(/.test(afterTokens), false, 'token 块之外不应硬编码 rgb/rgba 颜色');

  // 复用 DSH 宿主变量，仅为缺失变量提供集中兜底。
  for (const token of [
    '--dsw-alias-bg-base',
    '--dsw-alias-bg-layer-1',
    '--dsw-alias-label-primary',
    '--dsw-alias-label-secondary',
    '--dsw-alias-label-tertiary',
    '--dsw-alias-label-caption',
    '--dsw-alias-border-l1',
    '--dsw-alias-border-l2',
    '--dsw-alias-border-l3',
    '--dsw-alias-border-l4',
    '--dsw-alias-button-primary-fill',
    '--dsw-alias-button-primary-hover',
    '--dsw-alias-label-primary-foreground',
    '--dsw-alias-interactive-bg-hover',
    '--dsw-specific-sidebar-nav-item-active',
    '--dsw-alias-state-business-primary',
    '--dsw-alias-state-success-primary',
    '--dsw-alias-state-warn-primary',
    '--dsw-alias-state-error-primary',
    '--dsw-alias-state-idle-primary',
    '--dsw-alias-bg-mask-1',
    '--dsw-radius-md',
    '--dsw-radius-sm',
    '--dsw-radius-xs',
    '--dsw-font-family',
    '--ds-font-family-code',
    '--dsh-hairline-width',
    '--dsw-focus-ring-color',
  ])
    assert.ok(css.includes(token), `缺少宿主变量 ${token}`);
  assert.match(source, /--fq-primary-bg:var\(--dsw-alias-button-primary-fill,#0f1115\)/);
  assert.match(source, /--fq-primary-fg:var\(--dsw-alias-label-primary-foreground,#ffffff\)/);
  assert.match(source, /--fq-running:var\(--dsw-alias-state-business-primary,#4176e6\)/);
  assert.match(source, /--fq-done:var\(--dsw-alias-state-success-primary,#22c55e\)/);
  assert.match(source, /--fq-retry:var\(--dsw-alias-state-warn-primary,#f59e0b\)/);
  assert.match(source, /--fq-fail:var\(--dsw-alias-state-error-primary,#ec1313\)/);
  assert.match(source, /--fq-idle:var\(--dsw-alias-state-idle-primary,#d4d4d4\)/);
  assert.match(source, /--fq-focus:var\(--dsw-focus-ring-color/);
  assert.match(source, /--fq-hairline:var\(--dsh-hairline-width,0\.5px\)/);
  assert.match(source, /--fq-font:var\(--dsw-font-family/);
  assert.match(source, /--fq-mono:var\(--ds-font-family-code/);

  // 废弃原灰雾蓝主题与左侧蓝灰强调条。
  for (const legacy of [
    '#526C8A',
    '#E8EFF6',
    '#F5F7FA',
    '#3B82F6',
    '#16A34A',
    '#D97706',
    '#DC2626',
    '#94A3B8',
    '--fq-accent',
    'inset 3px',
  ])
    assert.equal(source.includes(legacy), false, `不应保留旧主题值 ${legacy}`);
  assert.match(source, /\.fq-ws\[aria-current="page"\]\{background:var\(--fq-selected\)\}/);
  assert.match(
    source,
    /\.fq-badge--brand\{background:color-mix\(in srgb,var\(--fq-running\) 10%,transparent\);color:var\(--fq-running\)\}/,
  );
  assert.match(
    source,
    /\.fq-btn--primary\{background:var\(--fq-primary-bg\);border-color:transparent;color:var\(--fq-primary-fg\)\}/,
  );
  assert.match(source, /\.fq-progressFill--success\{background:var\(--fq-done\)\}/);

  // 紧凑列表：插入按钮在桌面仅悬停/聚焦时显现，保持任务行低噪声。
  assert.match(source, /\.fq-taskAction\{[^}]*opacity:0/);
  assert.match(source, /\.fq-task:hover \.fq-taskAction,\.fq-task:focus-within \.fq-taskAction\{opacity:1\}/);
  assert.match(
    source,
    /\.fq-filter\[aria-pressed="true"\]\{background:var\(--fq-hover\);color:var\(--fq-text\);font-weight:500\}/,
  );
  assert.match(source, /\.fq-metrics\{[^}]*background:var\(--fq-subtle\)/);

  assert.match(source, /\.fq-main\{[^}]*overflow:hidden/);
  assert.match(source, /\.fq-tabPanel--overview\{[^}]*overflow-y:auto/);
  assert.match(source, /\.fq-taskList\{[^}]*overflow-y:auto/);
  assert.match(source, /\.fq-page button:focus-visible/);
  assert.match(source, /@media \(max-width:860px\)/);
  assert.match(source, /@media \(max-width:860px\)\{[\s\S]*?\.fq-taskList\{[^}]*overflow:visible/);
  assert.match(source, /\.fq-drawer\{/);
});

function pageParts(rt) {
  const root = rt.renderPage();
  const tree = rt.nodes(root);
  const main = tree.find((n) => n.props?.className === 'fq-main');
  const children = main ? main.props.children.flat().filter(Boolean) : [];
  const hasClass = (n, cls) =>
    Boolean(n && n.props && typeof n.props.className === 'string' && n.props.className.includes(cls));
  const head = children.find((n) => hasClass(n, 'fq-headPanel'));
  const tabs = children.find((n) => n.props?.className === 'fq-tabs');
  const status = children.find((n) => hasClass(n, 'fq-statusBand'));
  const overview = children.find((n) => n.props?.['data-fq-tab'] === 'overview');
  const plan = children.find((n) => n.props?.['data-fq-tab'] === 'plan');
  const overviewKids = overview ? overview.props.children.flat().filter(Boolean) : [];
  const planKids = plan ? plan.props.children.flat().filter(Boolean) : [];
  const current = overviewKids.find((n) => hasClass(n, 'fq-currentPanel'));
  const queue = planKids.find((n) => hasClass(n, 'fq-queuePanel'));
  const fold = planKids.find((n) => hasClass(n, 'fq-fold'));
  const sections = [head, current, plan, fold].filter(Boolean);
  const overviewText = [head, status, overview]
    .filter(Boolean)
    .map((n) => rt.textOf(n))
    .join('\n');
  return { root, tree, main, head, tabs, status, overview, plan, current, queue, fold, sections, overviewText };
}

function batchTwoQueue() {
  const tasks = Array.from({ length: 85 }, (_, i) => ({ id: 'T' + (i + 1), prompt: '任务 ' + (i + 1) }));
  const raw = initial({ tasks, rules: '公共规则' });
  raw.phase = 'running';
  raw.enabled = true;
  raw.cursor = 40;
  raw.session = 'session-current-1234';
  for (let i = 0; i < 40; i += 1) {
    raw.tasks[i].state = 'done';
    raw.history.push({
      id: raw.tasks[i].id,
      session: 's' + i,
      finished: i + 1,
      remote: i % 19 === 0,
      durationMs: 900000,
    });
  }
  raw.tasks[40].state = 'running';
  raw.tasks[40].elapsedMs = 125000;
  raw.tasks[40].actualModel = { provider: 'local', model: 'L' };
  raw.tasks[40].plan = {
    mode: 'unattended',
    onFailure: 'fallback_then_defer',
    taskMinutes: 90,
    sessionMinutes: 30,
    inputMinutes: 3,
    sameErrorLimit: 3,
    stages: [
      {
        kind: 'primary',
        label: '主阶段',
        modelSelection: { provider: 'local', model: 'L' },
        remote: false,
        attempts: 2,
        minutes: 40,
      },
    ],
  };
  raw.tasks[40].stageIndex = 0;
  raw.tasks[40].stageState = { attemptsUsed: 1 };
  raw.modelSelection = { provider: 'local', model: 'L' };
  raw.recovery = { attempts: 1, at: 2000, strategy: 'resume', log: [], replacements: 0 };
  return publicQueue(raw);
}

function singleTaskQueue(title, options = {}) {
  const raw = initial({ tasks: [{ id: options.id || 'ONLY', prompt: '任务说明' }] });
  if (title !== undefined) raw.tasks[0].title = title;
  raw.phase = options.phase || 'running';
  raw.enabled = options.enabled !== undefined ? options.enabled : true;
  raw.cursor = 0;
  raw.tasks[0].state = options.state || 'running';
  if (options.session) raw.session = options.session;
  if (options.model) raw.modelSelection = options.model;
  if (options.actualModel) raw.tasks[0].actualModel = options.actualModel;
  if (options.patch) options.patch(raw);
  return publicQueue(raw);
}

test('第二批：摘要首屏、指标计数、当前任务模型/恢复/会话与长名称', async () => {
  const q = batchTwoQueue();
  const updatedAt = 1730000000000;
  const rt = mountRuntime([
    'w1',
    0,
    {
      now: 1000,
      capabilities: {},
      workspaces: [
        {
          id: 'w1',
          title: 'personal-flow-rust',
          path: '/work/personal-flow-rust',
          queue: q,
          updatedAt,
          budget: { used: 3, limit: 10, day: '2026-12-22' },
        },
      ],
    },
    null,
    false,
  ]);
  const { sections, overview } = pageParts(rt);
  assert.equal(sections[0].props.className, 'fq-panel fq-headPanel');
  const overviewKids = overview.props.children.flat().filter((n) => n && n.props && n.props.className);
  const classes = overviewKids.map((n) => n.props.className);
  assert.ok(classes.indexOf('fq-progressBlock') >= 0);
  assert.ok(classes.indexOf('fq-progressBlock') < classes.indexOf('fq-summaryBlock'), '摘要在首屏进度之后');
  const summaryText = rt.textOf(overviewKids.find((n) => n.props.className === 'fq-summaryBlock'));
  for (const expected of [
    rt.dict.queueOverviewTitle,
    rt.dict.summaryTotal,
    '85',
    rt.dict.summaryDone,
    '40',
    '本地完成 37',
    '远程完成 3',
    rt.dict.summaryRunning,
    '1',
    rt.dict.summaryPending,
    '44',
    rt.dict.summaryDeferred,
    '0',
    rt.dict.summaryWaitingDependency,
    rt.dict.summaryElapsed,
    '10h 2m',
    rt.dict.summaryTakeovers,
    rt.dict.dailyCloudLimit,
    '3 / 10',
    '2026-12-22',
  ])
    assert.ok(summaryText.includes(expected), `摘要应包含 ${expected}`);
  assert.equal(
    q.summary.done + q.summary.running + q.summary.deferred + q.summary.waitingDependency + q.summary.pending,
    q.summary.total,
  );

  const currentSection = sections[1];
  const currentText = rt.textOf(currentSection);
  for (const expected of [
    rt.dict.currentTask,
    'T41',
    '任务 41',
    rt.dict.modelLabel,
    'L · ' + rt.dict.modelSourceStage + ' · ' + rt.dict.modelCombinedHint,
    rt.dict.currentRecoveries,
    '1 / 5',
    rt.dict.stateUpdatedAt,
    rt.dict.currentSession,
  ])
    assert.ok(currentText.includes(expected), `当前任务应包含 ${expected}`);
  assert.ok(
    rt
      .nodes(currentSection)
      .some((n) => n.type === 'dd' && n.props.title?.includes('local / L · ' + rt.dict.modelSourceStage)),
    '完整模型名称按需查看',
  );
  const updatedDt = rt.nodes(currentSection).find((n) => n.type === 'dt' && rt.textOf(n) === rt.dict.stateUpdatedAt);
  assert.equal(updatedDt.props.title, rt.dict.queueFileHint, '状态变化时间不冒充模型心跳');

  const sessionCode = rt.nodes(currentSection).find((n) => n.type === 'code' && n.props?.className === 'fq-sessionId');
  assert.equal(rt.textOf(sessionCode), 'session-…1234');
  assert.equal(sessionCode.props.title, 'session-current-1234');
  const copyBtn = rt
    .nodes(currentSection)
    .find((n) => n.type === 'button' && n.props?.['aria-label'] === rt.dict.copySession);
  assert.ok(copyBtn, '复制会话按钮');
  assert.equal(copyBtn.props.title, rt.dict.copySession);

  // 长名称：直接完整展示，不截断、不只显示编号。
  const longTitle = '这是一个特别长的任务名称用于验证当前任务在标题超长时可以展开查看完整名称而不会被截断';
  const longQueue = singleTaskQueue(longTitle, { session: 'sess-long-1234567890' });
  const lrt = mountRuntime([
    'w1',
    0,
    { now: 1000, workspaces: [{ id: 'w1', title: 'long', path: '/work/long', queue: longQueue }] },
    null,
    false,
  ]);
  const lsections = pageParts(lrt).sections;
  const nameEl = lrt.nodes(lsections[1]).find((n) => n.props?.className === 'fq-currentName');
  assert.ok(nameEl, '当前任务名称直接显示');
  assert.equal(nameEl.props.className, 'fq-currentName');
  assert.equal(nameEl.props.title, longTitle);
  assert.equal(lrt.textOf(nameEl), longTitle, '完整任务名称可见，不截断');

  // 没有实际模型数据时只标注默认模型。
  const noActual = singleTaskQueue('仅有默认模型的任务', { model: { provider: 'q', model: 'M' } });
  const nrt = mountRuntime([
    'w1',
    0,
    { now: 1000, workspaces: [{ id: 'w1', title: 'no-actual', path: '/work/no', queue: noActual }] },
    null,
    false,
  ]);
  const ntext = nrt.textOf(pageParts(nrt).sections[1]);
  assert.equal(ntext.includes(nrt.dict.actualModelLabel), false, '无实际模型时不显示实际模型字段');
  assert.ok(ntext.includes(nrt.dict.defaultModelLabel));
  assert.ok(ntext.includes('M · ' + nrt.dict.modelSourceQueue));
  assert.ok(
    nrt.nodes(pageParts(nrt).sections[1]).some((n) => n.type === 'dd' && n.props.title?.includes('q / M')),
    '完整默认模型名按需查看',
  );
});

test('第二批：工作区侧栏搜索、状态类、完成进度与路径提示', () => {
  const paused = singleTaskQueue('暂停任务', { enabled: false, state: 'running', session: 's-paused' });
  const blockedRaw = initial({ tasks: [{ id: 'E1', prompt: '阻塞任务' }] });
  blockedRaw.phase = 'blocked';
  blockedRaw.enabled = false;
  blockedRaw.error = '自动检查失败';
  const blocked = publicQueue(blockedRaw);
  const doneRaw = initial({ tasks: [{ id: 'D1', prompt: '完成任务' }] });
  doneRaw.phase = 'done';
  doneRaw.enabled = false;
  doneRaw.tasks[0].state = 'done';
  doneRaw.history.push({ id: 'D1', session: 's-done', finished: 10, durationMs: 1000 });
  const done = publicQueue(doneRaw);
  const rt = mountRuntime([
    'w1',
    0,
    {
      now: 1000,
      workspaces: [
        { id: 'w1', title: 'running-project', path: '/work/running', queue: batchTwoQueue() },
        { id: 'w2', title: 'paused-project', path: '/work/paused', queue: paused },
        { id: 'w3', title: 'blocked-project', path: '/work/blocked', queue: blocked },
        { id: 'w4', title: 'done-project', path: '/work/done', queue: done },
        { id: 'w5', title: 'empty-project', path: '/work/empty', queue: null },
      ],
    },
    null,
    false,
  ]);
  const wsButtons = (nodesList) =>
    nodesList.filter((n) => n.type === 'button' && n.props?.className?.startsWith('fq-ws '));
  let { tree } = pageParts(rt);
  let buttons = wsButtons(tree);
  assert.deepEqual(
    buttons.map((n) => rt.textOf(n).includes('project') && n.props.title),
    ['/work/running', '/work/paused', '/work/blocked', '/work/done', '/work/empty'],
  );
  assert.match(buttons[0].props.className, /fq-ws--running/);
  assert.match(buttons[1].props.className, /fq-ws--paused/);
  assert.match(buttons[2].props.className, /fq-ws--error/);
  assert.match(buttons[3].props.className, /fq-ws--done/);
  assert.match(buttons[4].props.className, /fq-ws--empty/);
  for (const [i, path] of ['/work/running', '/work/paused', '/work/blocked', '/work/done', '/work/empty'].entries()) {
    assert.equal(buttons[i].props.title, path, '路径放入提示');
    assert.equal(rt.textOf(buttons[i]).includes(path), false, '侧栏不直接显示路径');
    assert.ok(buttons[i].props['aria-label'].includes(path), '无障碍标签包含路径');
  }
  const runningTree = rt.nodes(buttons[0]);
  const fill = runningTree.find((n) => n.props?.className === 'fq-wsBarFill');
  assert.ok(fill, '侧栏完成进度条');
  assert.equal(fill.props.style.width, '47%');
  assert.equal(fill.props['data-tone'], 'brand');
  assert.equal(
    runningTree.some((n) => n.props?.className === 'fq-wsBar'),
    true,
  );
  assert.equal(rt.textOf(buttons[0]).includes(rt.dict.phaseRunning), true);
  assert.equal(rt.textOf(buttons[1]).includes(rt.dict.phasePausedRunning), true);
  assert.equal(rt.textOf(buttons[4]).includes(rt.dict.noQueue), true);
  assert.equal(
    rt.nodes(buttons[4]).some((n) => n.props?.className === 'fq-wsBar'),
    false,
  );
  assert.equal(buttons[4].props['data-tone'], undefined);

  // 搜索仅过滤侧栏显示，不改变选中工作区和队列顺序。
  const searchInput = () =>
    pageParts(rt).tree.find((n) => n.type === 'input' && n.props?.className === 'fq-searchInput');
  assert.equal(searchInput().props['aria-label'], rt.dict.workspaceSearch);
  searchInput().props.onChange({ target: { value: 'blocked' } });
  ({ tree } = pageParts(rt));
  buttons = wsButtons(tree);
  assert.equal(buttons.length, 1);
  assert.ok(rt.textOf(buttons[0]).includes('blocked-project'));
  assert.ok(rt.textOf(tree.find((n) => n.props?.className === 'fq-wsHeading')).includes('running-project'));
  assert.equal(rt.states[0], 'w1', '搜索不改变选中工作区');
  assert.equal(rt.textOf(tree.find((n) => n.props?.className === 'fq-sideCount')), '1/5', '搜索时显示匹配数量');
  searchInput().props.onChange({ target: { value: 'zzz-no-match' } });
  tree = pageParts(rt).tree;
  assert.equal(wsButtons(tree).length, 0);
  assert.ok(tree.some((n) => rt.textOf(n) === rt.dict.workspaceNoMatch));
  const clearBtn = tree.find((n) => n.type === 'button' && n.props?.className === 'fq-searchClear');
  assert.ok(clearBtn, '清空搜索按钮');
  clearBtn.props.onClick();
  tree = pageParts(rt).tree;
  assert.equal(wsButtons(tree).length, 5);
  assert.equal(searchInput().props.value, '');
  assert.deepEqual(
    wsButtons(tree).map((n) => n.props.title),
    ['/work/running', '/work/paused', '/work/blocked', '/work/done', '/work/empty'],
    '过滤不改变工作区真实顺序',
  );
});

test('第二批：任务筛选计数、异常筛选、当前定位、状态标签、插入位置与刷新保留筛选', () => {
  const raw = initial({
    tasks: Array.from({ length: 85 }, (_, i) => ({ id: 'T' + (i + 1), prompt: '任务 ' + (i + 1) })),
  });
  raw.phase = 'running';
  raw.enabled = true;
  raw.cursor = 40;
  raw.session = 'session-current-1234';
  for (let i = 0; i < 40; i += 1) {
    raw.tasks[i].state = 'done';
    raw.history.push({ id: raw.tasks[i].id, session: 's' + i, finished: i + 1, remote: false, durationMs: 1000 });
  }
  raw.tasks[40].state = 'running';
  raw.tasks[50].state = 'deferred';
  raw.tasks[50].suspend = { reason: 'needs_input', message: '需要用户决定', question: '选哪个？', at: 5 };
  raw.tasks[51].state = 'deferred';
  raw.tasks[51].suspend = { reason: 'failed', message: '失败待处理', at: 6 };
  const view = publicQueue(raw);
  assert.equal(view.summary.deferred, 2);
  assert.equal(view.summary.pending, 42);
  const rt = mountRuntime([
    'w1',
    0,
    { now: 1000, workspaces: [{ id: 'w1', title: 'batch', path: '/work/batch', queue: view }] },
    null,
    false,
  ]);
  let sections = pageParts(rt).sections;
  const filterButtons = () =>
    rt.nodes(sections[2]).filter((n) => n.type === 'button' && n.props?.className === 'fq-filter');
  assert.deepEqual(
    filterButtons().map((n) => rt.textOf(n)),
    [rt.dict.filterAll + ' 85', rt.dict.filterOpen + ' 45', rt.dict.filterDone + ' 40', rt.dict.filterDeferred + ' 2'],
  );
  const rowIds = () =>
    rt
      .nodes(sections[2])
      .filter((n) => n.type?.name === 'TaskRow')
      .map((n) => n.props.task.id);
  assert.equal(filterButtons()[3].props['aria-pressed'], 'true', '有挂起项时默认展示待处理');
  assert.deepEqual(rowIds(), ['T51', 'T52'], '默认筛选为待处理');
  filterButtons()[0].props.onClick();
  sections = pageParts(rt).sections;
  assert.equal(rowIds().length, 85);
  assert.equal(rowIds()[0], 'T1');
  assert.equal(rowIds()[84], 'T85');

  filterButtons()[3].props.onClick();
  sections = pageParts(rt).sections;
  assert.deepEqual(rowIds(), ['T51', 'T52'], '待处理筛选只显示真实挂起项');
  assert.equal(filterButtons()[3].props['aria-pressed'], 'true');
  assert.equal(rt.states[10], 'deferred');

  // 自动刷新（新快照）不重置筛选。
  rt.states[2] = { ...rt.states[2] };
  sections = pageParts(rt).sections;
  assert.equal(rt.states[10], 'deferred');
  assert.deepEqual(rowIds(), ['T51', 'T52']);

  filterButtons()[1].props.onClick();
  sections = pageParts(rt).sections;
  const openIds = rowIds();
  assert.equal(openIds.length, 45);
  assert.equal(openIds[0], 'T41');
  assert.equal(openIds.includes('T1'), false);
  assert.equal(openIds.includes('T51'), true, '未完成包含挂起的待处理项');
  assert.equal(openIds.includes('T52'), true);
  assert.equal(openIds[openIds.length - 1], 'T85');

  filterButtons()[0].props.onClick();
  sections = pageParts(rt).sections;
  const allRows = rt.nodes(sections[2]).filter((n) => n.type?.name === 'TaskRow');
  const currentRow = allRows.find((n) => n.props.task.id === 'T41');
  assert.equal(currentRow, allRows[40], '任务顺序与真实队列一致');

  const rendered = rt.nodes(currentRow.type(currentRow.props));
  const li = rendered.find((n) => n.type === 'li');
  assert.equal(li.props['data-fq-current'], 'true', '当前任务行标记');
  assert.match(li.props.className, /fq-task--current/);
  const statePill = rendered.find((n) => n.props?.className?.startsWith('fq-taskState '));
  assert.match(statePill.props.className, /fq-taskState--active/);
  assert.equal(rt.textOf(statePill), rt.dict.taskStateRunning);
  assert.ok(rt.textOf(rendered.find((n) => n.props?.className === 'fq-taskTitleLine')).includes('T41'));
  assert.ok(rendered.some((n) => n.props?.className === 'fq-taskCurrentTag' && rt.textOf(n) === rt.dict.taskCurrent));

  const deferredRow = allRows.find((n) => n.props.task.id === 'T51');
  const deferredRendered = rt.nodes(deferredRow.type(deferredRow.props));
  const deferredPill = deferredRendered.find((n) => n.props?.className?.startsWith('fq-taskState '));
  assert.match(deferredPill.props.className, /fq-taskState--deferred/);
  assert.equal(rt.textOf(deferredPill), rt.dict.taskStateDeferred);
  assert.ok(rt.textOf(deferredRow.type(deferredRow.props)).includes('选哪个？'));

  // 插入位置明确显示在表单顶部。
  const rowA = allRows[0];
  assert.equal(typeof rowA.props.onInsert, 'function');
  rowA.props.onInsert();
  sections = pageParts(rt).sections;
  const insertRow = rt
    .nodes(sections[2])
    .filter((n) => n.type?.name === 'TaskRow')
    .find((n) => n.props.task.id === 'T1');
  assert.ok(insertRow.props.insertForm, '插入表单展开');
  const form = rt.renderComponent(insertRow.props.insertForm.type, insertRow.props.insertForm.props, []);
  assert.ok(form.text.includes('插入位置：在 T1 之后'));
});

function sceneRuntime(patch, options = {}) {
  const raw = initial({
    tasks: [
      { id: 'A', prompt: '任务 A' },
      { id: 'B', prompt: '任务 B' },
    ],
  });
  patch(raw);
  const view = publicQueue(raw);
  return mountRuntime([
    'w1',
    0,
    {
      now: 1000,
      workspaces: [
        {
          id: 'w1',
          title: 'scene',
          path: '/work/scene',
          queue: view,
          updatedAt: 1730000000000,
          ...(options.workspace || {}),
        },
      ],
    },
    options.failure || null,
    Boolean(options.loading),
  ]);
}

test('UI 回归：未启动且仅等待依赖时显示开始调度，不显示继续调度', () => {
  const rt = sceneRuntime((raw) => {
    raw.tasks[0].state = 'pending';
    raw.tasks[1].dependsOn = ['A'];
    raw.tasks[1].state = 'waiting_dependency';
  });
  const buttons = rt
    .nodes(rt.renderPage())
    .filter((n) => n.type?.name === 'Button')
    .map((n) => rt.textOf(n));
  assert.notEqual(rt.states[2].workspaces[0].queue.enabled, true);
  assert.equal(rt.states[2].workspaces[0].queue.phase, 'ready');
  assert.ok(buttons.includes(rt.dict.start), '从未启动、仅有等待依赖任务时应显示开始调度');
  assert.equal(buttons.includes(rt.dict.resume), false, '不应把尚未开始的等待依赖当成已开始过');
});

test('UI 回归：任务成功变更会清除旧的失败提示', () => {
  const rt = sceneRuntime(() => {});
  const row = rt.nodes(rt.renderPage()).find((n) => n.type?.name === 'TaskRow');
  assert.ok(row, '存在任务行');
  rt.states[5] = { kind: 'error', text: '编号无效或重复' };
  row.props.onChanged();
  assert.equal(rt.states[5], null, '成功编辑（无消息）应清除旧的失败提示');
  rt.states[5] = { kind: 'error', text: '旧错误' };
  row.props.onChanged(rt.dict.deleteSuccess);
  assert.equal(rt.states[5].kind, 'success');
  assert.equal(rt.states[5].text, rt.dict.deleteSuccess);
});

test('第二批：暂停/阻塞/安全暂停/重试等待/运行结束的介入提示与确认', () => {
  // 安全暂停 + 当前任务挂起：区分待处理与人工介入，展示原因/问题/文件。
  const safety = sceneRuntime((raw) => {
    raw.phase = 'blocked';
    raw.enabled = false;
    raw.cursor = 0;
    raw.error = '失败并留下修改';
    raw.pause = { kind: 'safety', code: 'workspace_residue', message: '留下修改', files: ['src/a.js'], at: 1 };
    raw.tasks[0].state = 'deferred';
    raw.tasks[0].suspend = {
      reason: 'needs_input',
      message: '需要用户决定',
      question: '选甲还是乙？',
      files: ['src/a.js'],
      at: 1,
      session: 's27',
    };
    raw.tasks[1].state = 'waiting_dependency';
  });
  let parts = pageParts(safety);
  let needHuman = safety.nodes(parts.sections[0]).find((n) => n.props?.className === 'fq-needHuman');
  assert.ok(needHuman, '需要人工介入提示');
  const needText = safety.textOf(needHuman);
  assert.ok(needText.includes(safety.dict.needHumanLabel));
  assert.ok(needText.includes(safety.dict.intSafety));
  assert.ok(needText.includes(safety.dict.intDeferred.replace('{n}', '1')));
  assert.ok(parts.tree.some((n) => n.type?.name === 'Button' && safety.textOf(n) === safety.dict.ackResidue));
  assert.ok(parts.overviewText.includes('失败并留下修改'));
  const issue = safety.nodes(parts.sections[1]).find((n) => n.props?.className === 'fq-currentIssue');
  assert.ok(issue, '当前任务异常原因');
  const issueText = safety.textOf(issue);
  assert.ok(issueText.includes(safety.dict.suspendReasonLabel + ' · needs_input'));
  assert.ok(issueText.includes('选甲还是乙？'));
  assert.ok(issueText.includes('src/a.js'));
  const currentBadge = safety.nodes(parts.sections[1]).find((n) => n.props?.className?.startsWith('fq-badge '));
  assert.ok(safety.textOf(currentBadge).includes(safety.dict.taskStateDeferred));

  // 普通阻塞：只有需要人工介入，不带待处理计数；重试需确认且处理中禁用。
  const blocked = sceneRuntime((raw) => {
    raw.phase = 'blocked';
    raw.enabled = false;
    raw.cursor = 0;
    raw.error = '自动检查未通过';
  });
  parts = pageParts(blocked);
  needHuman = blocked.nodes(parts.sections[0]).find((n) => n.props?.className === 'fq-needHuman');
  const blockedNeed = blocked.textOf(needHuman);
  assert.ok(blockedNeed.includes(blocked.dict.intBlocked));
  assert.equal(blockedNeed.includes(blocked.dict.intDeferred.replace('{n}', '0')), false, '不把待处理与人工介入等同');
  const retryBtn = blocked
    .nodes(parts.sections[0])
    .find((n) => n.type?.name === 'Button' && blocked.textOf(n) === blocked.dict.retryTask);
  assert.ok(retryBtn, '阻塞时可重试');
  retryBtn.props.onClick();
  parts = pageParts(blocked);
  assert.ok(
    parts.tree.some((n) => n.props?.role === 'alertdialog' && n.props['aria-label'] === blocked.dict.confirmRetryTitle),
    '重试前确认',
  );
  blocked.states[6] = 'retry';
  parts = pageParts(blocked);
  const disabledRetry = blocked
    .nodes(parts.sections[0])
    .find((n) => n.type?.name === 'Button' && /重试|retry/i.test(blocked.textOf(n)) && n.props.disabled);
  assert.ok(disabledRetry, '处理中禁止重复点击');
  blocked.states[6] = null;

  // 运行结束但仍有待处理/等待依赖。
  const halted = sceneRuntime((raw) => {
    raw.phase = 'halted';
    raw.enabled = false;
    raw.cursor = 0;
    raw.tasks[0].state = 'deferred';
    raw.tasks[0].suspend = { reason: 'failed', message: '失败待处理', at: 1 };
    raw.tasks[1].state = 'waiting_dependency';
  });
  parts = pageParts(halted);
  needHuman = halted.nodes(parts.sections[0]).find((n) => n.props?.className === 'fq-needHuman');
  const haltedNeed = halted.textOf(needHuman);
  assert.ok(haltedNeed.includes(halted.dict.intHalted));
  assert.ok(haltedNeed.includes(halted.dict.intDeferred.replace('{n}', '1')));
  assert.ok(parts.overviewText.includes(halted.dict.haltedHint));

  // 等待自动恢复：自动重试不算人工介入；显示恢复次数、策略与下次尝试；提供立即重试/新会话接管。
  const retry = sceneRuntime((raw) => {
    raw.phase = 'retry_wait';
    raw.enabled = true;
    raw.cursor = 0;
    raw.error = '超时未完成';
    raw.session = 'session-retry-9876';
    raw.tasks[0].state = 'running';
    raw.recovery = {
      attempts: 1,
      at: 2000,
      strategy: 'resume',
      log: [{ time: 1, action: 'resume', session: 'session-old-0001' }],
      replacements: 0,
    };
  });
  parts = pageParts(retry);
  assert.equal(
    retry.nodes(parts.sections[0]).some((n) => n.props?.className === 'fq-needHuman'),
    false,
    '等待自动恢复不标记为需要人工介入',
  );
  const retryOverview = retry.textOf(parts.sections[0]);
  assert.ok(retryOverview.includes(retry.dict.retryWait));
  const retryCurrent = retry.textOf(parts.sections[1]);
  assert.ok(retryCurrent.includes(retry.dict.recoveryLog + ' · 1 / 5'));
  assert.ok(retryCurrent.includes(retry.dict.nextRetry));
  assert.ok(retryCurrent.includes('超时未完成'));
  assert.ok(retryCurrent.includes('1 / 5'));
  assert.ok(
    retry.nodes(parts.sections[0]).some((n) => n.type?.name === 'Button' && retry.textOf(n) === retry.dict.retryNow),
    '立即重试入口',
  );
  assert.ok(
    retry
      .nodes(parts.sections[0])
      .some((n) => n.type?.name === 'Button' && retry.textOf(n) === retry.dict.replaceSession),
    '新会话接管入口',
  );

  // 暂停调度但当前项继续：保留“继续调度”语义，暂停按钮说明不会终止当前会话。
  const running = sceneRuntime((raw) => {
    raw.phase = 'running';
    raw.enabled = true;
    raw.cursor = 0;
    raw.tasks[0].state = 'running';
    raw.tasks[0].takeovers = 2;
  });
  parts = pageParts(running);
  const pauseBtn = running
    .nodes(parts.sections[0])
    .find((n) => n.type?.name === 'Button' && running.textOf(n) === running.dict.pause);
  assert.ok(pauseBtn);
  assert.equal(pauseBtn.props.title, running.dict.pauseHint);
  running.states[2] = {
    ...running.states[2],
    workspaces: [
      {
        ...running.states[2].workspaces[0],
        queue: { ...running.states[2].workspaces[0].queue, enabled: false },
      },
    ],
  };
  parts = pageParts(running);
  const overview = running.textOf(parts.sections[0]);
  assert.ok(overview.includes(running.dict.phasePausedRunning));
  assert.ok(
    running
      .nodes(parts.sections[0])
      .some((n) => n.type?.name === 'Button' && running.textOf(n) === running.dict.resume),
    '已开始过的队列暂停后显示继续调度',
  );
  assert.equal(
    running.nodes(parts.sections[0]).some((n) => n.type?.name === 'Button' && running.textOf(n) === running.dict.pause),
    false,
  );
});

test('第二批：加载、空队列、首次失败、刷新失败保留快照与过期提示', () => {
  // 首次加载中
  const loading = mountRuntime(['', 0, null, null, true]);
  const loadingTree = loading.nodes(loading.renderPage());
  const loadingText = loadingTree.map((n) => loading.textOf(n)).join('\n');
  assert.ok(loadingText.includes(loading.dict.loadingState));
  assert.ok(loadingTree.some((n) => n.props?.className === 'fq-spin'));

  // 首次失败且没有快照
  const failed = mountRuntime(['', 0, null, 'HTTP 503', false]);
  const failedTree = failed.nodes(failed.renderPage());
  const failedText = failedTree.map((n) => failed.textOf(n)).join('\n');
  assert.ok(failedText.includes(failed.dict.loadErrorTitle));
  assert.ok(failedText.includes('HTTP 503'));
  assert.ok(failedText.includes(failed.dict.retryLoad));

  const snapshot = {
    now: 1000,
    capabilities: {},
    workspaces: [
      {
        id: 'w1',
        title: 'running-project',
        path: '/work/running',
        queue: batchTwoQueue(),
        updatedAt: 1730000000000,
        budget: { used: 3, limit: 10, day: '2026-12-22' },
      },
    ],
  };

  // 连接中断：保留最近有效快照，提示更新时间与数据过期。
  const offline = mountRuntime(['w1', 0, snapshot, 'Failed to fetch', false]);
  const offlineTree = offline.nodes(offline.renderPage());
  const offlineText = offlineTree.map((n) => offline.textOf(n)).join('\n');
  const offlineNotice = offlineTree.find((n) => n.type?.name === 'Notice');
  assert.ok(offlineNotice, '刷新失败提示');
  assert.ok(offlineNotice.props.text.includes('连接中断'), '区分连接中断');
  assert.ok(offlineNotice.props.text.includes('最近有效快照'));
  const expectedTime = new Date(1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  assert.ok(offlineNotice.props.text.includes(expectedTime), '包含最近有效快照时间');
  assert.ok(offlineText.includes(offline.dict.staleExpired), '数据过期提示');
  assert.ok(offlineText.includes(offline.dict.retryLoad));
  const statusEl = offlineTree.find((n) => n.props?.className?.startsWith('fq-statusText'));
  assert.match(statusEl.props.className, /fq-statusText--warn/);
  assert.ok(offline.textOf(statusEl).includes('刷新失败'));
  // 旧数据仍完整可见，不被清空。
  assert.ok(offlineText.includes('running-project'));
  assert.ok(offlineText.includes(offline.dict.summaryTotal));
  assert.ok(offlineText.includes('85'));

  // HTTP 错误：提示最近有效数据时间与错误内容。
  const httpFail = mountRuntime(['w1', 0, snapshot, 'HTTP 500', false]);
  const httpTree = httpFail.nodes(httpFail.renderPage());
  const httpText = httpTree.map((n) => httpFail.textOf(n)).join('\n');
  const httpNotice = httpTree.find((n) => n.type?.name === 'Notice');
  assert.ok(httpNotice.props.text.includes('刷新失败，正在显示'));
  assert.ok(httpNotice.props.text.includes('HTTP 500'));
  assert.equal(httpNotice.props.text.includes('连接中断'), false);

  // 空队列
  const empty = mountRuntime([
    'w1',
    0,
    { now: 5000, workspaces: [{ id: 'w1', title: 'empty-project', path: '/work/empty', queue: null }] },
    null,
    false,
  ]);
  const emptyTree = empty.nodes(empty.renderPage());
  const emptyText = emptyTree.map((n) => empty.textOf(n)).join('\n');
  assert.ok(emptyText.includes(empty.dict.headlineEmpty));
  assert.ok(emptyText.includes(empty.dict.emptyHint));
  assert.ok(emptyTree.some((n) => n.props?.className?.includes('fq-ws--empty')));
  const entryTabs = emptyTree.filter((n) => n.type === 'button' && n.props?.role === 'tab');
  assert.deepEqual(
    entryTabs.map((n) => empty.textOf(n)),
    [empty.dict.tabAdd, empty.dict.tabImport],
    '空队列第二个入口应明确显示“批量导入”，不能复用主界面的“任务计划”文案',
  );
  entryTabs[1].props.onClick();
  const importTree = empty.nodes(empty.renderPage());
  assert.ok(
    importTree.some((n) => n.type?.name === 'Button' && empty.textOf(n) === empty.dict.loadPlan),
    '点击批量导入后出现计划 JSON 与加载按钮',
  );
});

test('第三批：当前任务耗时口径、最近事件、重试计划倒计时与次数', () => {
  const now = 1700000000000;
  const raw = initial({
    tasks: [
      { id: 'T1', prompt: '任务一' },
      { id: 'T2', prompt: '任务二' },
    ],
  });
  raw.phase = 'retry_wait';
  raw.enabled = true;
  raw.cursor = 0;
  raw.session = 'session-retry-1234';
  raw.tasks[0].state = 'recovering';
  raw.tasks[0].generation = 2;
  raw.tasks[0].elapsedMs = 125000;
  const log = [
    {
      time: now - 30000,
      task: 'T1',
      generation: 1,
      action: '已派发',
      kind: 'dispatch',
      session: 'session-retry-1234',
    },
    {
      time: now - 20000,
      task: 'T1',
      generation: 1,
      action: '执行失败：工具报错',
      kind: 'retry',
      session: 'session-retry-1234',
      reason: 'tool',
    },
    {
      time: now - 10000,
      task: 'T1',
      generation: 1,
      action: '临时错误，沿用退避等待后重试（60 秒）',
      kind: 'retry',
      session: 'session-retry-1234',
    },
  ];
  raw.tasks[0].log = log.slice();
  raw.recovery = {
    attempts: 2,
    failures: 1,
    replacements: 0,
    at: now + 65000,
    strategy: 'resume',
    log: log.slice(),
  };
  const view = publicQueue(raw, false, now);
  const ws = { id: 'w1', title: 'scene', path: '/work/scene', queue: view, updatedAt: now - 2000 };
  const rt = mountRuntime(['w1', 0, { now, workspaces: [ws] }, null, false]);
  let sections = pageParts(rt).sections;
  const currentText = rt.textOf(sections[1]);
  assert.ok(currentText.includes(rt.dict.currentElapsed), '显示任务耗时字段');
  assert.ok(currentText.includes('2m 5s'));
  assert.ok(currentText.includes(rt.dict.elapsedHint), '可见的耗时口径说明');
  assert.ok(currentText.includes(rt.dict.currentLastEvent), '最近记录事件');
  assert.ok(currentText.includes('临时错误，沿用退避等待后重试（60 秒）'));
  assert.ok(currentText.includes(rt.dict.stateUpdatedAt), '与状态变化分开显示');
  assert.ok(currentText.includes(rt.dict.retryPlanTitle));
  assert.ok(currentText.includes(rt.dict.retryAttemptsLabel.replace('{used}', '2').replace('{total}', '5')));
  assert.ok(currentText.includes(rt.dict.nextRetry));
  assert.ok(currentText.includes('1m 05s'), '倒计时基于快照时间与重试计划时间');
  assert.equal(currentText.includes('NaN'), false);

  const timelineItems = rt.nodes(sections[1]).filter((n) => n.props?.className === 'fq-timelineItem');
  assert.equal(timelineItems.length, 3, '任务日志与恢复日志合并去重且保持时间顺序');
  assert.deepEqual(
    timelineItems.map((n) => rt.textOf(rt.nodes(n).find((c) => c.props?.className === 'fq-timelineText'))),
    ['已派发', '执行失败：工具报错', '临时错误，沿用退避等待后重试（60 秒）'],
  );
  assert.deepEqual(
    timelineItems.map((n) => rt.textOf(rt.nodes(n).find((c) => c.props?.className?.startsWith('fq-tlTag')))),
    [rt.dict.timelineKindDispatch, rt.dict.timelineKindRetry, rt.dict.timelineKindRetry],
  );
  const sessionLinks = rt
    .nodes(sections[1])
    .filter((n) => n.props?.className?.includes('fq-timelineSession') && n.type === 'button');
  assert.equal(sessionLinks.length, 3);
  assert.equal(sessionLinks[0].props.title, 'session-retry-1234');
  const rawSummary = rt
    .nodes(sections[1])
    .find((n) => n.type === 'summary' && rt.textOf(n).includes(rt.dict.rawLogCount.replace('{n}', '3')));
  assert.ok(rawSummary, '保留原始日志入口');
  assert.ok(currentText.includes('已派发'));

  // 到期后显示即将重试，不出现负数倒计时。
  rt.states[2] = { ...rt.states[2], now: now + 70000 };
  sections = pageParts(rt).sections;
  const dueText = rt.textOf(sections[1]);
  assert.ok(dueText.includes(rt.dict.retryDueNow));
  assert.equal(dueText.includes('1m 05s'), false);

  // 暂停等待中的重试：不显示倒计时，只说明已暂停。
  rt.states[2] = {
    ...rt.states[2],
    now,
    workspaces: [{ ...ws, queue: { ...view, enabled: false } }],
  };
  sections = pageParts(rt).sections;
  const pausedText = rt.textOf(sections[1]);
  assert.ok(pausedText.includes(rt.dict.retryPlanPaused));
  assert.equal(pausedText.includes(rt.dict.nextRetry), false);

  // 无人值守临时错误：以可靠 waitUntil 与阶段次数展示倒计时。
  const raw2 = initial({ tasks: [{ id: 'U1', prompt: '任务 U1' }] });
  raw2.phase = 'retry_wait';
  raw2.enabled = true;
  raw2.cursor = 0;
  raw2.session = 'session-u-1';
  raw2.tasks[0].state = 'recovering';
  raw2.tasks[0].elapsedMs = 61000;
  raw2.tasks[0].waitUntil = now + 30000;
  raw2.tasks[0].plan = {
    mode: 'unattended',
    onFailure: 'fallback_then_defer',
    taskMinutes: 0,
    sessionMinutes: 0,
    inputMinutes: 0,
    sameErrorLimit: 3,
    stages: [
      {
        kind: 'primary',
        label: '主模型',
        modelSelection: { provider: 'local', model: 'M' },
        remote: false,
        attempts: 2,
        minutes: 0,
      },
    ],
  };
  raw2.tasks[0].stageIndex = 0;
  raw2.tasks[0].stageState = { attemptsUsed: 1, startedAt: now - 1000, sessionStartedAt: now - 1000 };
  raw2.recovery = { attempts: 0, failures: 1, replacements: 0, strategy: 'create', log: [] };
  const view2 = publicQueue(raw2, false, now);
  const rt2 = mountRuntime([
    'w1',
    0,
    { now, workspaces: [{ id: 'w1', title: 'u', path: '/work/u', queue: view2 }] },
    null,
    false,
  ]);
  const uText = rt2.textOf(pageParts(rt2).sections[1]);
  assert.ok(uText.includes(rt2.dict.retryPlanTitle));
  assert.ok(uText.includes('主模型 · ' + rt2.dict.retryStageAttempts.replace('{used}', '1').replace('{total}', '2')));
  assert.ok(uText.includes('0m 30s'));
  assert.ok(uText.includes(rt2.dict.nextRetry));

  // 缺少活动数据时不推断假死，不展示伪造时间线。
  const raw3 = initial({ tasks: [{ id: 'M1', prompt: '任务 M1' }] });
  raw3.phase = 'running';
  raw3.enabled = true;
  raw3.cursor = 0;
  raw3.tasks[0].state = 'running';
  const rt3 = mountRuntime([
    'w1',
    0,
    { now, workspaces: [{ id: 'w1', title: 'm', path: '/work/m', queue: publicQueue(raw3, false, now) }] },
    null,
    false,
  ]);
  const mSections = pageParts(rt3).sections;
  const mText = rt3.textOf(mSections[1]);
  assert.ok(mText.includes(rt3.dict.noEventData));
  assert.ok(mText.includes(rt3.dict.noEventHint));
  assert.equal(
    rt3.nodes(mSections[1]).some((n) => n.props?.className === 'fq-timelineWrap'),
    false,
  );
});

test('第三批：效率指标口径、可靠样本、时钟异常与估算样本门槛', () => {
  const now = 1800000000000;
  const raw = initial({
    tasks: Array.from({ length: 15 }, (_, i) => ({ id: 'T' + (i + 1), prompt: '任务' + (i + 1) })),
  });
  raw.phase = 'running';
  raw.enabled = true;
  raw.cursor = 10;
  raw.session = 's-current';
  const ends = [
    [10, 600000, 1, 0, false],
    [20, 900000, 1, 0, false],
    [30, 1200000, 2, 0, false],
    [40, 1500000, 3, 1, true],
    [50, 600000, 1, 0, false],
    [120, 900000, 1, 0, false],
    [-1, 600000, 1, 0, false],
    [5, 0, 1, 0, false],
    [6, undefined, 1, 0, false],
    [7, 600000, 1, 0, false],
  ];
  ends.forEach(([minsAgo, durationMs, generation, takeovers, remote], i) => {
    raw.tasks[i].state = 'done';
    raw.history.push({
      id: raw.tasks[i].id,
      session: 's' + i,
      finished: now - minsAgo * 60000,
      generation,
      takeovers,
      remote,
      durationMs,
      log: [],
    });
  });
  raw.tasks[10].state = 'running';
  raw.tasks[10].elapsedMs = 300000;

  const effMapOf = (rt, section) => {
    const map = {};
    for (const item of rt.nodes(section).filter((n) => n.props?.className === 'fq-eff')) {
      const dt = rt.nodes(item).find((n) => n.type === 'dt');
      const dd = rt.nodes(item).find((n) => n.type === 'dd');
      map[rt.textOf(dt)] = rt.textOf(dd);
    }
    return map;
  };

  let rt = mountRuntime([
    'w1',
    0,
    { now, workspaces: [{ id: 'w1', title: 'eff', path: '/work/eff', queue: publicQueue(raw, false, now) }] },
    null,
    false,
  ]);
  let overview = pageParts(rt).overview;
  let overviewText = rt.textOf(overview);
  assert.ok(overviewText.includes(rt.dict.efficiencyTitle));
  let eff = effMapOf(rt, overview);
  assert.ok(eff[rt.dict.effAvg].startsWith('14m 23s'), '有效耗时样本 8 项平均约 14m 23s');
  assert.ok(eff[rt.dict.effAvg].includes(rt.dict.effAvgSample.replace('{n}', '8')));
  assert.equal(eff[rt.dict.effRecentHour], rt.dict.effRecentHourValue.replace('{n}', '8'), '排除 2 小时前和未来时间戳');
  assert.ok(eff[rt.dict.effFirstPass].startsWith('80%'));
  assert.ok(eff[rt.dict.effFirstPass].includes(rt.dict.effRateSample.replace('{ok}', '8').replace('{n}', '10')));
  assert.ok(eff[rt.dict.effRetryRate].startsWith('20%'));
  assert.ok(eff[rt.dict.effRetryRate].includes(rt.dict.effRateSample.replace('{ok}', '2').replace('{n}', '10')));
  assert.ok(eff[rt.dict.effLocalRate].startsWith('90%'));
  assert.ok(eff[rt.dict.effLocalRate].includes(rt.dict.effRateSample.replace('{ok}', '9').replace('{n}', '10')));
  assert.ok(eff[rt.dict.effEstimate].startsWith(rt.dict.effEstimateValue.replace('{value}', '1h 6m')));
  assert.ok(eff[rt.dict.effEstimate].includes(rt.dict.effEstimateSample.replace('{n}', '8')));
  assert.equal(overviewText.includes('NaN'), false);
  assert.equal(overviewText.includes('Infinity'), false);

  // 历史记录缺少代次/接管次数：已完成数 10 但可靠样本只有 9，隐藏比率，保留平均值与估算。
  const partialRaw = JSON.parse(JSON.stringify(raw));
  delete partialRaw.history[4].generation;
  rt = mountRuntime([
    'w1',
    0,
    { now, workspaces: [{ id: 'w1', title: 'eff', path: '/work/eff', queue: publicQueue(partialRaw, false, now) }] },
    null,
    false,
  ]);
  overview = pageParts(rt).overview;
  eff = effMapOf(rt, overview);
  assert.equal(eff[rt.dict.effFirstPass], undefined, '分母不可靠时隐藏首次通过率');
  assert.equal(eff[rt.dict.effRetryRate], undefined);
  assert.equal(eff[rt.dict.effLocalRate], undefined);
  assert.ok(eff[rt.dict.effAvg].startsWith('14m 23s'));
  assert.ok(eff[rt.dict.effEstimate]);

  // 完成时间缺失：最近 1 小时与比率隐藏，不产生 0 或 NaN 误导。
  const noTimeRaw = JSON.parse(JSON.stringify(raw));
  noTimeRaw.history[4].finished = null;
  rt = mountRuntime([
    'w1',
    0,
    { now, workspaces: [{ id: 'w1', title: 'eff', path: '/work/eff', queue: publicQueue(noTimeRaw, false, now) }] },
    null,
    false,
  ]);
  overview = pageParts(rt).overview;
  overviewText = rt.textOf(overview);
  eff = effMapOf(rt, overview);
  assert.equal(eff[rt.dict.effRecentHour], undefined);
  assert.equal(eff[rt.dict.effFirstPass], undefined);
  assert.ok(eff[rt.dict.effAvg].startsWith('14m 23s'));
  assert.equal(overviewText.includes('NaN'), false);

  // 有效耗时样本只有 2 项：显示平均值，隐藏预计剩余。
  const small = initial({
    tasks: [
      { id: 'A', prompt: 'a' },
      { id: 'B', prompt: 'b' },
      { id: 'C', prompt: 'c' },
    ],
  });
  small.phase = 'ready';
  small.enabled = false;
  small.cursor = 2;
  for (let i = 0; i < 2; i += 1) {
    small.tasks[i].state = 'done';
    small.history.push({
      id: small.tasks[i].id,
      session: 's' + i,
      finished: now - 60000,
      generation: 1,
      takeovers: 0,
      remote: false,
      durationMs: 180000,
      log: [],
    });
  }
  rt = mountRuntime([
    'w1',
    0,
    { now, workspaces: [{ id: 'w1', title: 'small', path: '/work/small', queue: publicQueue(small, false, now) }] },
    null,
    false,
  ]);
  overview = pageParts(rt).overview;
  eff = effMapOf(rt, overview);
  assert.ok(eff[rt.dict.effAvg].startsWith('3m'));
  assert.ok(eff[rt.dict.effAvg].includes(rt.dict.effAvgSample.replace('{n}', '2')));
  assert.ok(eff[rt.dict.effFirstPass].startsWith('100%'));
  assert.equal(eff[rt.dict.effEstimate], undefined, '样本少于 3 项隐藏预计剩余');

  // 零完成：不显示效率指标，不出现零分母结果。
  const zero = initial({ tasks: [{ id: 'Z1', prompt: 'z' }] });
  rt = mountRuntime([
    'w1',
    0,
    { now, workspaces: [{ id: 'w1', title: 'zero', path: '/work/zero', queue: publicQueue(zero, false, now) }] },
    null,
    false,
  ]);
  overview = pageParts(rt).overview;
  eff = effMapOf(rt, overview);
  assert.equal(Object.keys(eff).length, 0);
  assert.equal(rt.textOf(overview).includes(rt.dict.efficiencyTitle), false);

  // 迁移历史缺少耗时、完成时间、代次与本地/远程标记：整体隐藏效率指标。
  const migrated = initial({
    tasks: [
      { id: 'M1', prompt: 'm' },
      { id: 'M2', prompt: 'm' },
    ],
  });
  migrated.phase = 'done';
  migrated.enabled = false;
  migrated.cursor = 2;
  migrated.tasks[0].state = 'done';
  migrated.tasks[1].state = 'done';
  migrated.history = [
    { id: 'M1', session: 'old1', finished: null, log: [] },
    { id: 'M2', session: 'old2', finished: null, log: [] },
  ];
  migrated.migratedFrom = { completed: 2, total: 2 };
  rt = mountRuntime([
    'w1',
    0,
    {
      now,
      workspaces: [{ id: 'w1', title: 'mig', path: '/work/mig', queue: publicQueue(migrated, false, now) }],
    },
    null,
    false,
  ]);
  overview = pageParts(rt).overview;
  overviewText = rt.textOf(overview);
  eff = effMapOf(rt, overview);
  assert.equal(Object.keys(eff).length, 0);
  assert.equal(overviewText.includes(rt.dict.efficiencyTitle), false);
  assert.equal(overviewText.includes('NaN'), false);
  assert.equal(overviewText.includes('Infinity'), false);
});

test('第三批：时间线顺序、分类标签、会话关联、原始日志与任务详情时间线', () => {
  const now = 1700000000000;
  const raw = initial({ tasks: [{ id: 'T1', prompt: '任务一' }] });
  raw.phase = 'done';
  raw.enabled = false;
  raw.cursor = 1;
  raw.tasks[0].state = 'done';
  const log = [
    {
      time: now - 50000,
      task: 'T1',
      generation: 1,
      action: '创建会话',
      kind: 'dispatch',
      session: 'session-old-1234',
    },
    { time: now - 49000, task: 'T1', generation: 1, action: '已派发', kind: 'dispatch', session: 'session-old-1234' },
    {
      time: now - 30000,
      task: 'T1',
      generation: 1,
      action: '执行失败：工具报错',
      kind: 'retry',
      session: 'session-old-1234',
      reason: 'tool',
    },
    {
      time: now - 20000,
      task: 'T1',
      generation: 2,
      action: '新会话重试派发',
      kind: 'retry',
      session: 'session-new-5678',
    },
    {
      time: now - 5000,
      task: 'T1',
      generation: 2,
      action: '验收通过',
      kind: 'acceptance',
      session: 'session-new-5678',
    },
  ];
  raw.history.push({
    id: 'T1',
    session: 'session-new-5678',
    finished: now - 1000,
    log,
    generation: 2,
    model: { provider: 'local', model: 'M' },
    remote: false,
    durationMs: 49000,
    takeovers: 0,
  });
  const view = publicQueue(raw, false, now);
  const rt = mountRuntime([
    'w1',
    0,
    { now, workspaces: [{ id: 'w1', title: 'done', path: '/work/done', queue: view }] },
    null,
    false,
  ]);
  const allBtn = rt
    .nodes(rt.renderPage())
    .find((n) => n.props?.className === 'fq-filter' && rt.textOf(n).includes(rt.dict.filterAll));
  allBtn.props.onClick();
  const sections = pageParts(rt).sections;
  const row = rt.nodes(sections[2]).find((n) => n.type?.name === 'TaskRow' && n.props.task.id === 'T1');
  assert.ok(row);
  const rendered = rt.nodes(row.type({ ...row.props, expanded: true }));
  const rtext = rendered.map((n) => rt.textOf(n)).join('\n');
  assert.ok(rtext.includes(rt.dict.timelineTitle));
  const items = rendered.filter((n) => n.props?.className === 'fq-timelineItem');
  assert.equal(items.length, 5);
  assert.deepEqual(
    items.map((n) => rt.textOf(rt.nodes(n).find((c) => c.props?.className === 'fq-timelineText'))),
    ['创建会话', '已派发', '执行失败：工具报错', '新会话重试派发', '验收通过'],
  );
  assert.deepEqual(
    items.map((n) => rt.textOf(rt.nodes(n).find((c) => c.props?.className?.startsWith('fq-tlTag')))),
    [
      rt.dict.timelineKindDispatch,
      rt.dict.timelineKindDispatch,
      rt.dict.timelineKindRetry,
      rt.dict.timelineKindRetry,
      rt.dict.timelineKindAcceptance,
    ],
  );
  const sessions = items.map((n) => {
    const btn = rt.nodes(n).find((c) => c.type === 'button' && c.props?.className?.includes('fq-timelineSession'));
    return btn ? btn.props.title : null;
  });
  assert.deepEqual(sessions, [
    'session-old-1234',
    'session-old-1234',
    'session-old-1234',
    'session-new-5678',
    'session-new-5678',
  ]);
  const rawSummary = rendered.find(
    (n) => n.type === 'summary' && rt.textOf(n) === rt.dict.rawLogCount.replace('{n}', '5'),
  );
  assert.ok(rawSummary, '展开任务详情保留原始日志');
  assert.equal(rtext.includes('正在分析'), false, '不推断模型分析阶段');
});

test('第三批：极端计数、超长耗时与搜索键盘操作', () => {
  const now = 1800000000000;
  const raw = initial({
    tasks: Array.from({ length: 500 }, (_, i) => ({ id: 'T' + (i + 1), prompt: '任务 ' + (i + 1) })),
  });
  raw.phase = 'running';
  raw.enabled = true;
  raw.cursor = 480;
  raw.session = 'session-extreme-0001';
  for (let i = 0; i < 480; i += 1) {
    raw.tasks[i].state = 'done';
    raw.history.push({
      id: raw.tasks[i].id,
      session: 's' + i,
      finished: now - (i % 50) * 60000,
      generation: 1,
      takeovers: 0,
      remote: false,
      durationMs: 600000,
      log: [],
    });
  }
  raw.tasks[480].state = 'running';
  raw.tasks[480].elapsedMs = 300000;
  const view = publicQueue(raw, false, now);
  const rt = mountRuntime([
    'w1',
    0,
    { now, workspaces: [{ id: 'w1', title: 'extreme', path: '/work/extreme', queue: view }] },
    null,
    false,
  ]);
  let parts = pageParts(rt);
  let sections = parts.sections;
  const overviewText = parts.overviewText;
  assert.ok(overviewText.includes('480'));
  assert.ok(overviewText.includes('/ 500 已完成'));
  assert.ok(overviewText.includes('96%'));
  const eff = {};
  for (const item of rt.nodes(parts.overview).filter((n) => n.props?.className === 'fq-eff')) {
    eff[rt.textOf(rt.nodes(item).find((n) => n.type === 'dt'))] = rt.textOf(
      rt.nodes(item).find((n) => n.type === 'dd'),
    );
  }
  assert.ok(eff[rt.dict.effAvg].startsWith('10m'));
  assert.ok(eff[rt.dict.effAvg].includes(rt.dict.effAvgSample.replace('{n}', '480')));
  assert.ok(eff[rt.dict.effEstimate].includes(rt.dict.effEstimateValue.replace('{value}', '3h 15m')));
  assert.equal(overviewText.includes('NaN'), false);
  assert.equal(overviewText.includes('Infinity'), false);
  const filters = rt.nodes(sections[2]).filter((n) => n.type === 'button' && n.props?.className === 'fq-filter');
  assert.deepEqual(
    filters.map((n) => rt.textOf(n)),
    [
      rt.dict.filterAll + ' 500',
      rt.dict.filterOpen + ' 20',
      rt.dict.filterDone + ' 480',
      rt.dict.filterDeferred + ' 0',
    ],
  );
  filters[2].props.onClick();
  sections = pageParts(rt).sections;
  assert.equal(rt.nodes(sections[2]).filter((n) => n.type?.name === 'TaskRow').length, 480);

  // 超过 24 小时的耗时显示为天/小时/分钟。
  const longRaw = initial({ tasks: [{ id: 'L1', prompt: '长任务' }] });
  longRaw.phase = 'running';
  longRaw.enabled = true;
  longRaw.cursor = 0;
  longRaw.tasks[0].state = 'running';
  longRaw.tasks[0].elapsedMs = 27 * 3600 * 1000 + 5 * 60000;
  const lrt = mountRuntime([
    'w1',
    0,
    { now, workspaces: [{ id: 'w1', title: 'long', path: '/work/long', queue: publicQueue(longRaw, false, now) }] },
    null,
    false,
  ]);
  const ltext = lrt.textOf(pageParts(lrt).sections[1]);
  assert.ok(ltext.includes(lrt.dict.currentElapsed));
  assert.ok(ltext.includes('1d 3h 5m'));
  assert.ok(pageParts(lrt).overviewText.includes('1d 3h 5m'));

  // 搜索框按 Esc 清空过滤。
  const srt = mountRuntime([
    'w1',
    0,
    {
      now,
      workspaces: [
        { id: 'w1', title: 'alpha', path: '/work/alpha', queue: publicQueue(longRaw, false, now) },
        { id: 'w2', title: 'beta', path: '/work/beta', queue: null },
      ],
    },
    null,
    false,
  ]);
  const search = () => pageParts(srt).tree.find((n) => n.type === 'input' && n.props?.className === 'fq-searchInput');
  search().props.onChange({ target: { value: 'zzz' } });
  assert.equal(
    pageParts(srt).tree.filter((n) => n.type === 'button' && n.props?.className?.startsWith('fq-ws ')).length,
    0,
  );
  let stopped = false;
  search().props.onKeyDown({
    key: 'Escape',
    stopPropagation: () => {
      stopped = true;
    },
  });
  assert.equal(stopped, true);
  assert.equal(search().props.value, '');
  assert.equal(
    pageParts(srt).tree.filter((n) => n.type === 'button' && n.props?.className?.startsWith('fq-ws ')).length,
    2,
  );
  search().props.onKeyDown({ key: 'Escape', stopPropagation: () => {} });
});

test('任务计划使用剩余可用高度，默认筛选优先待处理、否则未完成', () => {
  const { source } = loadClient();
  assert.match(source, /\.fq-tabPanel--plan\{[^}]*overflow:hidden/);
  assert.match(source, /\.fq-queuePanel\{[^}]*min-height:0/);
  assert.match(source, /\.fq-taskList\{[^}]*min-height:0/);
  assert.equal(/\.fq-queuePanel\{[^}]*min-height:700px/.test(source), false, '不设置不合理的固定高度');
  const raw = initial({ tasks: ['T1', 'T2', 'T3'].map((id) => ({ id, prompt: '任务 ' + id })) });
  raw.tasks[1].state = 'deferred';
  const deferredQueue = publicQueue(raw);
  const rt = mountRuntime([
    'w1',
    0,
    { now: 1000, workspaces: [{ id: 'w1', title: 'w', path: '/w', queue: deferredQueue }] },
    null,
    false,
  ]);
  let sections = pageParts(rt).sections;
  const filters = () => rt.nodes(sections[2]).filter((n) => n.type === 'button' && n.props?.className === 'fq-filter');
  const rows = () => rt.nodes(sections[2]).filter((n) => n.type?.name === 'TaskRow');
  assert.equal(filters()[3].props['aria-pressed'], 'true', '有挂起项时默认展示待处理');
  assert.deepEqual(
    rows().map((n) => n.props.task.id),
    ['T2'],
  );
  filters()[0].props.onClick();
  sections = pageParts(rt).sections;
  assert.equal(rows().length, 3, '手动选择全部后显示全部任务');

  const openQueue = singleTaskQueue('待办', { state: 'pending', phase: 'ready', enabled: false });
  const rt2 = mountRuntime([
    'w1',
    0,
    { now: 1000, workspaces: [{ id: 'w1', title: 'w', path: '/w', queue: openQueue }] },
    null,
    false,
  ]);
  const sections2 = pageParts(rt2).sections;
  const filters2 = rt2.nodes(sections2[2]).filter((n) => n.type === 'button' && n.props?.className === 'fq-filter');
  assert.equal(filters2[1].props['aria-pressed'], 'true', '无挂起项时默认展示未完成');
  assert.equal(rt2.nodes(sections2[2]).filter((n) => n.type?.name === 'TaskRow').length, 1);
});

test('手动改状态：任务行快捷标记完成、详情状态选项与请求体', async () => {
  const calls = [];
  const fetchStub = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => ({ ok: true, text: 'ok' }) };
  };
  const view = singleTaskQueue('卡住', {
    state: 'deferred',
    phase: 'blocked',
    enabled: false,
    patch: (raw) => {
      raw.tasks[0].suspend = { reason: 'needs_input', message: '需要决定', at: 1 };
    },
  });
  const rt = mountRuntime(
    ['w1', 0, { now: 1000, workspaces: [{ id: 'w1', title: 'w', path: '/w', queue: view }] }, null, false],
    { fetch: fetchStub },
  );
  let sections = pageParts(rt).sections;
  const row = rt.nodes(sections[2]).find((n) => n.type?.name === 'TaskRow');
  const markBtn = rt.nodes(row.type(row.props)).find((n) => n.props?.className === 'fq-taskAction fq-taskAction--done');
  assert.ok(markBtn, '任务行有快捷标记完成按钮');
  markBtn.props.onClick();
  sections = pageParts(rt).sections;
  const expanded = rt.nodes(sections[2]).find((n) => n.type?.name === 'TaskRow');
  const detail = rt.nodes(expanded.type(expanded.props)).find((n) => n.type?.name === 'TaskDetail');
  assert.ok(detail, '点击快捷按钮后展开详情');
  assert.equal(detail.props.stateDraft, 'done');

  const detailArr = [];
  const detailTree = rt.renderComponent(detail.type, detail.props, detailArr).tree;
  assert.ok(detailTree.some((n) => rt.textOf(n) === rt.dict.manualStateTitle));
  assert.ok(detailTree.some((n) => rt.textOf(n) === rt.dict.markDone));
  assert.ok(detailTree.some((n) => rt.textOf(n) === rt.dict.markPending));

  const confirmArr = [
    null,
    null,
    0,
    false,
    null,
    false,
    null,
    false,
    false,
    false,
    null,
    '',
    false,
    null,
    'done',
    true,
    false,
    null,
  ];
  const confirmTree = rt.renderComponent(detail.type, { ...detail.props, stateDraft: 'done' }, confirmArr).tree;
  assert.ok(confirmTree.some((n) => rt.textOf(n).includes(rt.dict.confirmStateDone)));
  const confirmBtn = confirmTree.find(
    (n) => n.type?.name === 'Button' && n.props?.variant === 'primary' && n.props.children?.[0] === rt.dict.applyState,
  );
  assert.ok(confirmBtn, '确认标记为完成的按钮');
  await confirmBtn.props.onClick();
  await Promise.resolve();
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/api\/task-state$/);
  assert.deepEqual(JSON.parse(calls[0].options.body), { workspaceId: 'w1', id: 'ONLY', state: 'done' });

  const doneView = singleTaskQueue('自动完成', {
    state: 'done',
    phase: 'done',
    enabled: false,
    patch: (raw) => {
      raw.history.push({ id: 'ONLY', finished: 2, durationMs: 1000, remote: false });
    },
  });
  const rtDone = mountRuntime([
    'w1',
    0,
    { now: 1000, workspaces: [{ id: 'w1', title: 'w', path: '/w', queue: doneView }] },
    null,
    false,
    null,
    null,
    null,
    [],
    'add',
    'all',
    null,
    null,
    'ONLY',
  ]);
  const doneRow = rtDone.nodes(pageParts(rtDone).sections[2]).find((n) => n.type?.name === 'TaskRow');
  const doneDetail = rtDone.nodes(doneRow.type(doneRow.props)).find((n) => n.type?.name === 'TaskDetail');
  const doneTree = rtDone.renderComponent(doneDetail.type, doneDetail.props, []).tree;
  assert.ok(doneTree.some((n) => rtDone.textOf(n) === rtDone.dict.stateImmutableHint));
});

// V1.2：Tab 拆分、公共区域、状态持久化与调度生命周期隔离
function mountV12(initialPageState, storage = {}, extra = {}, pageProps = {}) {
  const source = fs.readFileSync(new URL('../src/client.js', import.meta.url), 'utf8');
  const store = { ...storage };
  const fakeStorage = {
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
    },
    setItem(key, value) {
      store[key] = String(value);
    },
    removeItem(key) {
      delete store[key];
    },
  };
  let definition;
  vm.runInNewContext(source, {
    window: {
      __ModuleLoader__: {
        load(value) {
          definition = value;
        },
      },
      localStorage: fakeStorage,
    },
    ...extra,
  });
  let main;
  let dict;
  let states = initialPageState;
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
  const page = main({ t: (key) => dict[key], ...pageProps });
  const renderPage = () => {
    index = 0;
    return page.type(page.props);
  };
  const nodes = (node) => {
    if (!node || typeof node !== 'object' || !node.props) return [];
    return [node, ...(node.props.children || []).flatMap(nodes)];
  };
  const textOf = (node) => {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (!node || typeof node !== 'object') return '';
    const children = node.props?.children;
    return Array.isArray(children) ? children.map(textOf).join('') : '';
  };
  const parts = () => {
    const root = renderPage();
    const tree = nodes(root);
    const mainEl = tree.find((n) => n.props?.className === 'fq-main');
    const children = mainEl ? mainEl.props.children.flat().filter(Boolean) : [];
    const hasClass = (n, cls) =>
      Boolean(n && n.props && typeof n.props.className === 'string' && n.props.className.includes(cls));
    return {
      root,
      tree,
      main: mainEl,
      head: children.find((n) => hasClass(n, 'fq-headPanel')),
      tabs: children.find((n) => n.props?.className === 'fq-tabs'),
      status: children.find((n) => hasClass(n, 'fq-statusBand')),
      overview: children.find((n) => n.props?.['data-fq-tab'] === 'overview'),
      plan: children.find((n) => n.props?.['data-fq-tab'] === 'plan'),
      side: tree.find((n) => n.props?.className === 'fq-side'),
      grid: tree.find((n) => n.props?.className?.startsWith('fq-grid')),
      topbar: tree.find((n) => n.props?.className === 'fq-topbar'),
    };
  };
  return { dict, source, states, store, parts, nodes, textOf, renderPage };
}

test('V1.2：仅两个原生风格 Tab、默认运行概览、恢复上次选择与切换工作区保持 Tab', () => {
  const q1 = batchOneQueue();
  const q2 = singleTaskQueue('另一个工作区', { state: 'pending', phase: 'ready', enabled: false });
  const baseState = [
    'w1',
    0,
    {
      now: 1000,
      workspaces: [
        { id: 'w1', title: 'one', path: '/work/one', queue: q1 },
        { id: 'w2', title: 'two', path: '/work/two', queue: q2 },
      ],
    },
    null,
    false,
  ];
  const rt = mountV12(baseState);
  let p = rt.parts();
  const tabButtons = rt.nodes(p.tabs).filter((n) => n.type === 'button' && n.props.role === 'tab');
  assert.equal(tabButtons.length, 2, '仅设置运行概览与任务计划两个 Tab');
  assert.equal(rt.textOf(tabButtons[0]), rt.dict.tabOverview);
  assert.ok(rt.textOf(tabButtons[1]).includes(rt.dict.tabPlan));
  assert.ok(rt.textOf(tabButtons[1]).includes('40/85'), '任务计划显示完成数量');
  assert.equal(tabButtons[0].props['aria-selected'], 'true', '默认进入运行概览');
  assert.equal(p.overview.props.style.display, undefined);
  assert.equal(p.plan.props.style.display, 'none');
  assert.equal(
    rt.nodes(p.overview).some((n) => n.props?.className === 'fq-taskList'),
    false,
    '运行概览不展示任务列表',
  );
  assert.ok(rt.nodes(p.overview).some((n) => n.props?.className === 'fq-progressBlock'));
  assert.ok(rt.nodes(p.overview).some((n) => n.props?.className === 'fq-summaryBlock'));

  // 切换 Tab 只改变 UI 状态，不重建快照轮询或调度器。
  const snapshotRef = rt.states[2];
  tabButtons[1].props.onClick();
  p = rt.parts();
  assert.equal(rt.states[2], snapshotRef, 'Tab 切换不改变队列状态快照');
  assert.equal(rt.states[1], 0, 'Tab 切换不触发额外刷新');
  assert.equal(p.plan.props.style.display, undefined);
  assert.equal(p.overview.props.style.display, 'none');
  assert.ok(rt.nodes(p.plan).some((n) => n.props?.className === 'fq-taskList'));
  assert.equal(JSON.parse(rt.store['dsh-flow-queue.ui-state']).activeTab, 'plan');

  // 切换工作区保持当前 Tab 类型。
  const wsButtons = rt.nodes(p.side).filter((n) => n.type === 'button' && n.props?.className?.startsWith('fq-ws '));
  wsButtons[1].props.onClick();
  p = rt.parts();
  assert.equal(rt.states[0], 'w2');
  assert.equal(p.plan.props.style.display, undefined, '切换工作区后保持任务计划 Tab');
  assert.equal(rt.states[2], snapshotRef, '切换工作区仅更新选中项，不重建快照');

  // 重新进入插件恢复上次 Tab。
  const restored = mountV12([...baseState], rt.store);
  const restoredTabs = rt.nodes(restored.parts().tabs).filter((n) => n.type === 'button' && n.props.role === 'tab');
  assert.equal(restoredTabs[1].props['aria-selected'], 'true', '恢复上次选择的 Tab');

  // 单一数据源与轮询入口，客户端不接触调度器。
  assert.equal((rt.source.match(/useFlowSnapshot\(/g) || []).length, 2, '仅定义并调用一次快照轮询');
  assert.equal(rt.source.includes('engine.js'), false, '客户端不引用调度器');
});

test('V1.2：侧边栏折叠/展开与公共工作区操作栏、路径辅助信息', () => {
  const raw = initial({ tasks: [{ id: 'A', prompt: '任务 A' }] });
  raw.phase = 'blocked';
  raw.enabled = false;
  raw.error = '自动检查失败';
  const q = publicQueue(raw);
  const rt = mountV12([
    'w1',
    0,
    { now: 1000, workspaces: [{ id: 'w1', title: 'demo', path: '/work/demo', queue: q }] },
    null,
    false,
  ]);
  let p = rt.parts();
  const toggle = () =>
    rt.nodes(p.topbar).find((n) => n.type === 'button' && n.props?.['aria-label'] === rt.dict.collapseSidebar) ||
    rt.nodes(p.topbar).find((n) => n.type === 'button' && n.props?.['aria-label'] === rt.dict.expandSidebar);
  assert.ok(toggle(), '顶栏提供折叠入口');
  assert.ok(p.side, '默认展开侧边栏');
  assert.ok(rt.nodes(p.head).some((n) => n.type?.name === 'Button' && rt.textOf(n) === rt.dict.settingsTitle));
  assert.ok(rt.nodes(p.head).some((n) => n.type?.name === 'Button' && rt.textOf(n) === rt.dict.retryTask));
  const title = rt.nodes(p.head).find((n) => n.props?.className === 'fq-wsHeading');
  assert.equal(title.props.title, '/work/demo', '完整路径按需查看');
  const pathLine = rt.nodes(p.head).find((n) => n.props?.className === 'fq-wsPathLine');
  assert.ok(pathLine, '路径为辅助行内信息');
  assert.equal(p.tabs.props.role, 'tablist');
  assert.ok(
    rt.nodes(p.tabs).some((n) => n.props?.className === 'fq-tabDot'),
    '异常时 Tab 轻量提示',
  );

  toggle().props.onClick();
  p = rt.parts();
  assert.equal(p.side, undefined, '侧边栏已折叠');
  assert.match(p.grid.props.className, /fq-grid--collapsed/);
  assert.equal(JSON.parse(rt.store['dsh-flow-queue.ui-state']).sideCollapsed, true);
  const collapsedStore = { ...rt.store };
  const expand = rt.nodes(p.topbar).find((n) => n.props?.['aria-label'] === rt.dict.expandSidebar);
  assert.ok(expand, '折叠后仍可恢复');
  expand.props.onClick();
  p = rt.parts();
  assert.ok(p.side, '侧边栏恢复正常');
  const restored = mountV12(
    ['w1', 0, { now: 1000, workspaces: [{ id: 'w1', title: 'demo', path: '/work/demo', queue: q }] }, null, false],
    collapsedStore,
  );
  assert.equal(restored.parts().side, undefined, '折叠状态持久化');
});

test('V1.2：任务计划工具栏、搜索、原始序号、定位与滚动状态保持', () => {
  const raw = initial({
    tasks: Array.from({ length: 60 }, (_, i) => ({ id: 'T' + (i + 1), prompt: '任务 ' + (i + 1) })),
  });
  raw.phase = 'running';
  raw.enabled = true;
  raw.cursor = 20;
  raw.session = 'session-current-1234';
  for (let i = 0; i < 20; i += 1) {
    raw.tasks[i].state = 'done';
    raw.history.push({ id: raw.tasks[i].id, session: 's' + i, finished: i + 1, remote: false, durationMs: 1000 });
  }
  raw.tasks[20].state = 'running';
  raw.tasks[30].state = 'deferred';
  raw.tasks[30].suspend = { reason: 'failed', message: '失败待处理', at: 1 };
  const q = publicQueue(raw);
  const rt = mountV12([
    'w1',
    0,
    { now: 1000, workspaces: [{ id: 'w1', title: 'plan', path: '/work/plan', queue: q }] },
    null,
    false,
  ]);
  const planTab = () =>
    rt
      .nodes(rt.parts().tabs)
      .find((n) => n.type === 'button' && n.props.role === 'tab' && rt.textOf(n).includes(rt.dict.tabPlan));
  planTab().props.onClick();
  let p = rt.parts();
  const toolbar = rt.nodes(p.plan).find((n) => n.props?.className === 'fq-taskToolbar');
  assert.ok(toolbar, '顶部任务工具栏');
  const toolbarText = rt.textOf(toolbar);
  assert.ok(toolbarText.includes(rt.dict.tasksTitle));
  assert.ok(toolbarText.includes('20/60'));
  assert.ok(
    toolbarText.includes(
      rt.dict.currentBrief
        .replace('{name}', '任务 21')
        .replace('{id}', 'T21')
        .replace('{state}', rt.dict.taskStateRunning),
    ),
  );
  const addBtn = rt.nodes(toolbar).find((n) => n.type?.name === 'Button' && rt.textOf(n) === rt.dict.addTaskTop);
  assert.ok(addBtn, '顶部添加任务入口');
  addBtn.props.onClick();
  assert.ok(rt.nodes(rt.parts().plan).some((n) => n.props?.className === 'fq-taskAddForm'));

  // 默认待处理筛选：当前运行任务不在视图中，给出明确提示。
  let planTree = rt.nodes(rt.parts().plan);
  assert.ok(planTree.some((n) => n.props?.className === 'fq-taskHint' && rt.textOf(n) === rt.dict.currentFilteredOut));
  let filters = planTree.filter((n) => n.props?.className === 'fq-filter');
  assert.equal(filters[3].props['aria-pressed'], 'true');
  let rows = planTree.filter((n) => n.type?.name === 'TaskRow');
  assert.deepEqual(
    rows.map((n) => n.props.task.id),
    ['T31'],
  );

  // 搜索与筛选均保留原始队列序号。
  filters[0].props.onClick();
  planTree = rt.nodes(rt.parts().plan);
  const search = planTree.find((n) => n.type === 'input' && n.props?.className === 'fq-taskSearch');
  search.props.onChange({ target: { value: 'T2' } });
  planTree = rt.nodes(rt.parts().plan);
  rows = planTree.filter((n) => n.type?.name === 'TaskRow');
  assert.deepEqual(
    rows.map((n) => n.props.index),
    [1, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28],
  );
  assert.equal(rows[0].props.index, 1, '搜索不重排原始队列序号');
  const row21 = rows.find((n) => n.props.task.id === 'T21');
  assert.equal(row21.props.index, 20);
  const renderedRow21 = rt.nodes(row21.type(row21.props));
  const indexSpan = renderedRow21.find((n) => n.props?.className === 'fq-taskIndex');
  assert.equal(rt.textOf(indexSpan), '21', '显示原始队列序号 21');

  // 定位当前任务：筛选排除时提示并切换筛选。
  filters = planTree.filter((n) => n.props?.className === 'fq-filter');
  filters[2].props.onClick(); // 已完成
  planTree = rt.nodes(rt.parts().plan);
  const locate = () =>
    rt.nodes(rt.parts().plan).find((n) => n.type?.name === 'Button' && rt.textOf(n) === rt.dict.locateCurrent);
  locate().props.onClick();
  planTree = rt.nodes(rt.parts().plan);
  filters = planTree.filter((n) => n.props?.className === 'fq-filter');
  assert.equal(filters[0].props['aria-pressed'], 'true', '定位时切换到可展示当前任务的筛选');
  assert.equal(planTree.find((n) => n.props?.className === 'fq-taskSearch').props.value, '');
  assert.equal(rt.states[10], 'all', '筛选条件保存在 UI 状态');
  assert.ok(
    rt
      .nodes(rt.parts().main)
      .some((n) => n.type?.name === 'Notice' && n.props?.text?.includes(rt.dict.currentFilteredOut)),
  );

  // 自动刷新不重置筛选/搜索，列表滚动位置写入 UI 状态。
  search.props.onChange({ target: { value: 'T25' } });
  planTree = rt.nodes(rt.parts().plan);
  const list = planTree.find((n) => n.props?.className === 'fq-taskList');
  list.props.onScroll({ target: { scrollTop: 240 } });
  rt.states[2] = { ...rt.states[2], now: 2000 };
  planTree = rt.nodes(rt.parts().plan);
  assert.equal(planTree.find((n) => n.props?.className === 'fq-taskSearch').props.value, 'T25');
  assert.equal(rt.states[10], 'all');
  assert.equal(rt.states[25], 'T25');
  const prefs = JSON.parse(rt.store['dsh-flow-queue.ui-state']);
  assert.equal(prefs.workspaces.w1.scrollTop, 240);
  assert.equal(prefs.workspaces.w1.search, 'T25');
  assert.equal(prefs.workspaces.w1.filter, 'all');
});

test('V1.2：迁移提示可一次性关闭、恢复空态与事件时间线近期/完整切换', () => {
  const raw = initial({
    tasks: [
      { id: 'A', prompt: 'A' },
      { id: 'B', prompt: 'B' },
    ],
  });
  raw.phase = 'running';
  raw.enabled = true;
  raw.cursor = 0;
  raw.tasks[0].state = 'running';
  raw.tasks[1].state = 'done';
  raw.history.push({
    id: 'B',
    session: 'sB',
    finished: 1000,
    durationMs: 60000,
    generation: 1,
    takeovers: 0,
    remote: false,
    log: [],
  });
  raw.migratedFrom = { completed: 1, total: 2 };
  raw.recovery = { attempts: 0, maxAttempts: 5, strategy: 'create', log: [] };
  raw.tasks[0].log = Array.from({ length: 20 }, (_, i) => ({
    time: 1000 + i * 1000,
    task: 'A',
    action: '事件 ' + (i + 1),
    kind: i % 4 === 0 ? 'retry' : 'dispatch',
    session: 's' + i,
  }));
  const q = publicQueue(raw, false, 30000);
  const rt = mountV12([
    'w1',
    0,
    { now: 30000, workspaces: [{ id: 'w1', title: 'mig', path: '/work/mig', queue: q }] },
    null,
    false,
  ]);
  let overview = rt.parts().overview;
  let overviewText = rt.textOf(overview);
  assert.ok(overviewText.includes('已从旧版队列自动升级'));
  assert.ok(overviewText.includes('暂无恢复记录'));
  const timelineItems = () => rt.nodes(rt.parts().overview).filter((n) => n.props?.className === 'fq-timelineItem');
  assert.equal(timelineItems().length, 12, '默认展示近期事件');
  const fullBtn = rt
    .nodes(rt.parts().overview)
    .find((n) => n.type === 'button' && rt.textOf(n) === rt.dict.viewRecentEvents);
  assert.ok(fullBtn, '支持查看完整记录');
  fullBtn.props.onClick();
  assert.equal(timelineItems().length, 20, '展开后展示完整记录');
  const dismiss = rt.nodes(rt.parts().overview).find((n) => n.props?.['aria-label'] === rt.dict.dismissMigration);
  assert.ok(dismiss, '迁移提示可关闭');
  dismiss.props.onClick();
  assert.equal(rt.textOf(rt.parts().overview).includes('已从旧版队列自动升级'), false, '关闭后不长期占据内容区');
  assert.equal(q.migratedFrom.completed, 1, '不删除迁移记录');
  const persisted = JSON.parse(rt.store['dsh-flow-queue.ui-state']);
  assert.equal(Object.values(persisted.dismissals)[0], true, '一次性关闭状态持久化');
  const reopened = mountV12(
    ['w1', 0, { now: 30000, workspaces: [{ id: 'w1', title: 'mig', path: '/work/mig', queue: q }] }, null, false],
    rt.store,
  );
  assert.equal(rt.textOf(reopened.parts().overview).includes('已从旧版队列自动升级'), false, '重新进入不重复提示');
  assert.ok(rt.textOf(overview).includes(rt.dict.efficiencyDetails), '效率统计口径可展开查看');
});

test('V1.2：任务列表与当前任务展示完整任务名称，不只显示编号', () => {
  const longTitle = '梳理现有模块边界与依赖关系并更新 docs/flow-map.md 的完整验收说明 #41';
  const raw = initial({
    tasks: [
      { id: 'T1', prompt: longTitle },
      { id: 'T2', prompt: '短任务' },
      { id: 'T3', title: 'T3', prompt: '标题与编号相同的任务' },
    ],
  });
  raw.phase = 'running';
  raw.enabled = true;
  raw.cursor = 0;
  raw.tasks[0].state = 'running';
  const q = publicQueue(raw);
  const rt = mountV12([
    'w1',
    0,
    { now: 1000, workspaces: [{ id: 'w1', title: 'names', path: '/work/names', queue: q }] },
    null,
    false,
  ]);
  const planTab = () =>
    rt
      .nodes(rt.parts().tabs)
      .find((n) => n.type === 'button' && n.props.role === 'tab' && rt.textOf(n).includes(rt.dict.tabPlan));
  planTab().props.onClick();
  const planTree = rt.nodes(rt.parts().plan);
  const rows = planTree.filter((n) => n.type?.name === 'TaskRow');
  assert.equal(rows.length, 3);
  const rendered = rows.map((row) => rt.nodes(row.type(row.props)));
  const titleOf = (tree) => tree.find((n) => n.props?.className === 'fq-taskTitle');
  assert.equal(rt.textOf(titleOf(rendered[0])), longTitle, '长任务名称在列表中完整展示');
  assert.equal(titleOf(rendered[0]).props.title, longTitle);
  assert.equal(rt.textOf(titleOf(rendered[1])), '短任务');
  assert.equal(rt.textOf(titleOf(rendered[2])), 'T3', '缺少独立标题时回退编号但不重复显示');
  assert.equal(rendered[2].filter((n) => n.props?.className === 'fq-taskId').length, 0, '标题与编号相同时不重复编号');
  assert.match(rt.source, /\.fq-taskTitle\{[^}]*white-space:normal/, '任务名称不单行省略');
  assert.equal(/\.fq-taskTitle\{[^}]*text-overflow:ellipsis/.test(rt.source), false);

  const overview = rt.nodes(rt.parts().overview);
  const nameEl = overview.find((n) => n.props?.className === 'fq-currentName');
  assert.equal(rt.textOf(nameEl), longTitle, '运行概览当前任务展示完整任务名称');
  assert.equal(
    rt.nodes(rt.parts().overview).some((n) => n.props?.className === 'fq-currentName--clamped'),
    false,
  );
});

test('已归档队列：顶栏入口、范围筛选、任务原文、历史会话与错误回退', async () => {
  const q = singleTaskQueue('当前队列', { state: 'pending', phase: 'ready', enabled: false });
  const archivedAt = 1798118040565;
  const hash = 'a'.repeat(64);
  const first = {
    id: `${hash}.json.${archivedAt}.bak`,
    archivedAt,
    workspacePath: '/work/one',
    workspaceId: 'w1',
    workspaceTitle: 'one',
    phase: 'done',
    enabled: false,
    total: 2,
    completed: 1,
  };
  const second = {
    id: `${'b'.repeat(64)}.json.${archivedAt - 1000}.bak`,
    archivedAt: archivedAt - 1000,
    workspacePath: '/work/two-archive',
    workspaceId: null,
    workspaceTitle: null,
    phase: 'blocked',
    enabled: false,
    total: 1,
    completed: 0,
  };
  const detail = {
    ...first,
    rules: '归档规则内容',
    tasks: [
      {
        id: 'A',
        title: '归档任务 A',
        prompt: '归档时保存的任务 A 原文',
        state: 'done',
        session: 'sess-archive-a',
        finished: archivedAt - 1000,
        durationMs: 1234,
        actualModel: { provider: 'local', model: 'L' },
        evidence: 'docs/a.md',
      },
      {
        id: 'B',
        title: '归档任务 B',
        prompt: '归档时保存的任务 B 原文',
        state: 'pending',
        session: 'sess-archive-b',
      },
    ],
  };
  const fetched = [];
  const mockFetch = async (url, options) => {
    fetched.push({ url, options });
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, archive: detail }),
    };
  };
  const rt = mountV12(
    [
      'w1',
      0,
      {
        now: 1000,
        workspaces: [{ id: 'w1', title: 'one', path: '/work/one', queue: q }],
        archives: [first, second],
      },
      null,
      false,
    ],
    {},
    { fetch: mockFetch },
    {
      useWorkspaces: (selector) => selector({ archivedSessionIds: ['sess-archive-a'] }),
    },
  );

  let p = rt.parts();
  const entry = rt
    .nodes(p.topbar)
    .find((n) => n.type?.name === 'Button' && rt.textOf(n).includes(rt.dict.archivesButton));
  assert.ok(entry, '顶栏提供已归档入口');
  assert.equal(rt.textOf(entry), rt.dict.archivesButton + ' 2');
  assert.ok(entry.props.className.includes('fq-archiveTrigger'), '归档入口使用醒目的强调按钮');
  assert.ok(rt.nodes(entry).some((n) => n.props?.className === 'fq-archiveBtnCount' && rt.textOf(n) === '2'));
  entry.props.onClick();

  let tree = rt.nodes(rt.renderPage());
  let drawer = tree.find((n) => n.props?.id === 'fq-archives');
  assert.ok(drawer, '打开归档抽屉');
  assert.equal(rt.states[27], true);
  assert.ok(rt.textOf(drawer).includes(rt.dict.archivesHint));
  assert.ok(rt.textOf(drawer).includes('one'));
  assert.ok(rt.textOf(drawer).includes('two-archive'), '工作区标题为空时显示路径末段');
  let filters = rt.nodes(drawer).filter((n) => n.props?.className === 'fq-filter');
  assert.equal(filters.length, 2);
  assert.ok(rt.textOf(filters[0]).includes('2'));
  assert.ok(rt.textOf(filters[1]).includes('1'));
  assert.equal(filters[0].props['aria-pressed'], 'true');

  filters.find((n) => rt.textOf(n).includes(rt.dict.archivesFilterWorkspace)).props.onClick();
  tree = rt.nodes(rt.renderPage());
  drawer = tree.find((n) => n.props?.id === 'fq-archives');
  assert.equal(rt.states[28], 'workspace');
  assert.ok(rt.textOf(drawer).includes('one'));
  assert.equal(rt.textOf(drawer).includes('two-archive'), false, '当前工作区筛选不混入其他归档');
  const items = rt.nodes(drawer).filter((n) => n.props?.className === 'fq-archiveItem');
  assert.equal(items.length, 1);
  assert.equal(items[0].props['data-fq-archive-id'], first.id);

  await items[0].props.onClick();
  assert.equal(fetched.length, 1);
  assert.ok(fetched[0].url.includes('archive?id='));
  assert.ok(fetched[0].url.includes(encodeURIComponent(first.id)));
  tree = rt.nodes(rt.renderPage());
  drawer = tree.find((n) => n.props?.id === 'fq-archives');
  const detailText = rt.textOf(drawer);
  assert.ok(detailText.includes('归档时保存的任务 A 原文'));
  assert.ok(detailText.includes('归档时保存的任务 B 原文'));
  assert.ok(detailText.includes('归档规则内容'));
  assert.ok(detailText.includes(rt.dict.taskStateDone));
  assert.ok(detailText.includes(rt.dict.openSession));
  assert.ok(detailText.includes(rt.dict.archivesTaskSessionArchived));
  const detailRows = rt.nodes(drawer).filter((n) => n.type === 'details' && n.props?.className === 'fq-archiveTask');
  assert.equal(detailRows.length, 2, '归档任务默认折叠，避免长队列铺满整屏');
  assert.equal(detailRows[0].props.open, undefined);
  assert.ok(rt.textOf(detailRows[0]).includes(rt.dict.archivesTaskSessionArchived));
  assert.equal(rt.textOf(detailRows[0]).includes(rt.dict.openSession), false);
  assert.ok(
    rt
      .nodes(drawer)
      .find((n) => n.type === 'header')
      .props.children.flat()
      .map(rt.textOf)
      .join('')
      .includes(rt.dict.archivesBack),
    '返回列表入口固定在抽屉头部',
  );
  assert.equal(rt.nodes(drawer).find((n) => n.props?.className === 'fq-sessionId').props.title, 'sess-archive-a');

  const search = rt.nodes(drawer).find((n) => n.type === 'input' && n.props?.type === 'search');
  assert.ok(search, '归档详情支持搜索长队列');
  assert.equal(search.props.placeholder, rt.dict.archivesTaskSearch);
  search.props.onChange({ target: { value: '任务 B' } });
  tree = rt.nodes(rt.renderPage());
  drawer = tree.find((n) => n.props?.id === 'fq-archives');
  assert.equal(
    rt.nodes(drawer).filter((n) => n.type === 'details' && n.props?.className === 'fq-archiveTask').length,
    1,
  );
  assert.ok(rt.textOf(drawer).includes('归档时保存的任务 B 原文'));
  assert.equal(rt.textOf(drawer).includes('归档时保存的任务 A 原文'), false);
  rt.nodes(drawer)
    .find((n) => n.props?.['aria-label'] === rt.dict.clearTaskSearch)
    .props.onClick();
  tree = rt.nodes(rt.renderPage());
  drawer = tree.find((n) => n.props?.id === 'fq-archives');
  assert.equal(
    rt.nodes(drawer).filter((n) => n.type === 'details' && n.props?.className === 'fq-archiveTask').length,
    2,
  );

  rt.nodes(drawer)
    .find((n) => n.type === 'button' && rt.textOf(n).includes(rt.dict.archivesBack))
    .props.onClick();
  tree = rt.nodes(rt.renderPage());
  drawer = tree.find((n) => n.props?.id === 'fq-archives');
  assert.ok(drawer, '返回后仍显示归档列表');
  assert.ok(rt.nodes(drawer).some((n) => n.props?.className === 'fq-archiveItem'));

  // 详情读取失败时展示错误与重试入口，不丢弃归档列表。
  const failed = mountV12(
    [
      'w1',
      0,
      {
        now: 1000,
        workspaces: [{ id: 'w1', title: 'one', path: '/work/one', queue: q }],
        archives: [first],
      },
      null,
      false,
    ],
    {},
    { fetch: async () => Promise.reject(new Error('archive unavailable')) },
  );
  failed
    .nodes(failed.renderPage())
    .find((n) => n.type?.name === 'Button' && failed.textOf(n).includes(failed.dict.archivesButton))
    .props.onClick();
  await failed
    .nodes(failed.renderPage())
    .find((n) => n.props?.className === 'fq-archiveItem')
    .props.onClick();
  const failedText = failed.textOf(failed.renderPage());
  assert.ok(failedText.includes(failed.dict.archivesLoadFailed), '错误在详情抽屉内呈现');
  assert.ok(failedText.includes('archive unavailable'));
  assert.ok(failedText.includes(failed.dict.retryLoad));

  rt.nodes(rt.renderPage())
    .find((n) => n.props?.['aria-label'] === rt.dict.archivesClose)
    .props.onClick();
  assert.equal(
    rt.nodes(rt.renderPage()).some((n) => n.props?.id === 'fq-archives'),
    false,
  );
});

test('归档空态：当前工作区有归档时给出入口并只列该工作区的记录', () => {
  const archivedAt = 1798118040565;
  const first = {
    id: `${'c'.repeat(64)}.json.${archivedAt}.bak`,
    archivedAt,
    workspacePath: '/work/empty',
    workspaceId: 'w1',
    workspaceTitle: 'empty-project',
    phase: 'ready',
    enabled: false,
    total: 3,
    completed: 0,
  };
  const second = {
    id: `${'d'.repeat(64)}.json.${archivedAt - 1000}.bak`,
    archivedAt: archivedAt - 1000,
    workspacePath: '/work/other',
    workspaceId: null,
    workspaceTitle: null,
    phase: 'done',
    enabled: false,
    total: 1,
    completed: 1,
  };
  const withArchives = mountRuntime([
    'w1',
    0,
    {
      now: 1000,
      workspaces: [{ id: 'w1', title: 'empty-project', path: '/work/empty', queue: null }],
      archives: [first, second],
    },
    null,
    false,
  ]);
  let tree = withArchives.nodes(withArchives.renderPage());
  const callout = tree.find((n) => n.props?.className === 'fq-archiveCallout');
  assert.ok(callout, '空队列时直接暴露已归档入口');
  assert.ok(withArchives.textOf(callout).includes(withArchives.dict.archivesWorkspaceHint.replace('{n}', '1')));
  const openButton = withArchives
    .nodes(callout)
    .find((n) => n.type?.name === 'Button' && withArchives.textOf(n) === withArchives.dict.archivesOpenWorkspace);
  assert.ok(openButton);
  openButton.props.onClick();
  tree = withArchives.nodes(withArchives.renderPage());
  const drawer = tree.find((n) => n.props?.id === 'fq-archives');
  assert.ok(drawer);
  assert.equal(withArchives.states[28], 'workspace');
  assert.ok(withArchives.textOf(drawer).includes('empty-project'));
  assert.equal(withArchives.textOf(drawer).includes('/work/other'), false);
});
