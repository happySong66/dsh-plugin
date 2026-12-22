window.__ModuleLoader__.load({
  id: 'dsh-flow-queue',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useState } = React;
    const NS = 'dsh-flow-queue';
    const STORAGE_KEY = 'dsh-flow-queue.selected-workspace';
    const API_ROOT = 'dsh-flow-queue/api/';
    const SAMPLE_PLAN = JSON.stringify(
      {
        rules: '只回复，不调用工具，不读写文件。',
        tasks: [
          { id: 'QTEST1', title: '队列验证一', prompt: '计算 2+3。' },
          { id: 'QTEST2', title: '队列验证二', prompt: '计算 6+7。' },
        ],
      },
      null,
      2,
    );
    const COMMANDS = [
      '/flow add 编号 任务说明',
      '/flow load <JSON>',
      '/flow start',
      '/flow status',
      '/flow pause',
      '/flow retry 编号',
      '/flow replace 编号',
      '/flow reset CONFIRM',
      '/flow help',
    ].join('\n');

    const zh = {
      settingsTitle: '队列设置',
      settingsSaved: '队列设置已保存。',
      rulesHint: '所有任务都要遵守的要求，例如只修改文档。',
      autoRetryLabel: '失败后自动重试',
      maxAttempts: '每项最多重试（次）',
      maxSameSessionFailures: '原会话重试次数',
      autoReplaceLabel: '原会话不可用时，允许新会话接管',
      maxSessionReplacements: '每项最多换会话次数',
      delaySeconds: '第 # 次等待（秒）',
      idleTimeoutMinutes: '无进展超时（分钟，0 表示不限制）',
      settingsHint:
        '公共规则从下次派发起生效。关闭重试会取消等待中的重试。时间上限填 0 表示不限制（默认）。超时后先检查会话，不会强制终止正在运行的工具。',
      saveSettings: '保存设置',
      resetRetry: '恢复默认重试设置',
      undoSettings: '撤销修改',
      disabledRetry: '自动重试已关闭',
      insertTask: '插入任务',
      insertAfter: '在此任务后插入',
      inserted: '已插入任务。正在执行的任务会先完成。',
      titleHint: '选填，默认使用说明第一行',
      evidenceHint: '选填，填写工作区相对路径，如 docs/report.md',

      panelLabel: '任务队列',
      pageTitle: '任务队列',
      pageLead: '每项任务使用独立会话。当前项通过检查后，再执行下一项。',
      refresh: '刷新',
      refreshing: '刷新中…',
      refreshedAt: '刷新于',
      migratedNotice:
        '已从旧版队列自动升级，保留了 {completed} / {total} 项完成记录、任务说明和设置。原文件已另存备份。',
      stateUpdatedAt: '最后状态变化',
      modelLabel: '模型',
      permissionLabel: '访问权限',
      modelDefaultOption: '默认（队列级或 DSH 默认模型）',
      queueDefaultModel: '本队列默认模型',
      queueModelDefaultOption: '不指定（使用 DSH 默认模型）',
      queueModelHint: '未单独指定模型的任务会使用这个模型。',
      queueModelSaved: '队列默认模型已保存。',
      permissionDefaultOption: '默认（完全访问）',
      permReadOnly: '仅可查看',
      permWorkspace: '工作区内修改',
      permFull: '完全权限',
      loadFailed: '无法读取队列状态：',
      retryLoad: '重试',
      workspaces: '工作区',
      workspaceNote: '每个工作区有独立的队列，互不影响。',
      noWorkspaces: '还没有可用的工作区。请先在 DSH 中打开一个本地项目，再回到这里。',
      noQueue: '无队列',
      phaseReady: '待开始',
      phaseQueued: '调度中',
      phaseWaiting: '等待其他会话结束',
      retryWait: '等待自动恢复',
      recoveryLog: '恢复记录',
      replaceSession: '新会话接管',
      replaceInfo: '请确认原会话已停止。新会话将收到原任务、会话 ID 和可用的历史摘录，已有修改会保留。',
      retryNow: '立即重试',
      inspect: '核实会话状态',
      create: '创建会话',
      recovering: '恢复原会话',
      replacing: '正在接管',
      nextRetry: '下次尝试',
      phaseRunning: '执行中',
      phaseCreating: '正在派发',
      phaseBlocked: '已阻塞',
      phasePaused: '已暂停',
      phasePausedRunning: '已暂停 · 当前项继续',
      phaseDone: '全部完成',
      headlineEmpty: '这个工作区还没有队列',
      headlineReady: '队列已就绪',
      headlineQueued: '正在等待派发',
      headlineRunning: '正在执行当前任务',
      headlineCreating: '正在创建新会话',
      headlinePaused: '队列已暂停',
      headlinePausedRunning: '已暂停，当前会话仍会执行完成',
      headlineBlocked: '队列已在当前任务处停下',
      headlineDone: '全部任务已完成',
      emptyHint: '先添加一项任务，再设置公共规则和自动重试。',
      tabPlan: '批量导入',
      tabAdd: '添加一项任务',
      filterAll: '全部',
      filterOpen: '未完成',
      filterDone: '已完成',
      noFilteredTasks: '没有符合条件的任务。',
      planLabel: '计划 JSON',
      planHint: '粘贴已有计划。每项只需编号 id 和说明 prompt。导入后可在「队列设置」中调整自动重试。',
      useSample: '填入示例',
      loadPlan: '加载计划',
      addIdLabel: '任务编号',
      addIdHint: '1–48 位字母、数字、下划线或短横线',
      addPromptLabel: '任务说明',
      addPromptHint: '写清范围、交付物和检查方法。标题默认取说明第一行。',
      addTask: '添加任务',
      needing: '处理中…',
      planRequired: '请先填写计划 JSON。',
      jsonInvalid: 'JSON 格式有误：',
      loadSuccess: '计划已加载。点击“开始调度”启动第一项。',
      addSuccess: '任务已追加。',
      actionDone: '操作已完成。',
      commandReply: '命令回执',
      tasksTitle: '任务计划',
      currentTask: '当前任务',
      currentSession: '当前会话',
      noCurrentTask: '无',
      noSession: '尚未创建会话',
      openSession: '打开会话',
      openSessionFailed: '无法打开会话：当前界面没有提供会话导航服务。',
      progressLabel: '队列进度',
      completedSuffix: '已完成',
      waitingHint: '工作区里还有活跃会话，本轮先等待，检查会自动继续。',
      legacyTitle: '旧版队列无法自动迁移',
      legacyHelp:
        '该队列文件格式不完整，无法自动升级。请核对任务和历史后归档，再创建通用队列。原文件会保留，不会被自动删除。',
      blockedTitle: '这一项没有通过自动检查，队列已停止。',
      blockedHelp: '检查原会话、文件差异和已有副作用后，再决定是否重试。已有文件修改不会回滚。',
      retryTask: '重试当前任务',
      confirmRetryTitle: '确认重试当前任务？',
      confirmRetryBody: '将按恢复策略继续当前任务；已有文件修改不会回滚。',
      confirmRetry: '确认重试',
      cancel: '取消',
      start: '开始调度',
      resume: '继续调度',
      pause: '暂停调度',
      startSuccess: '已开始调度。',
      resumeSuccess: '已继续调度。',
      pauseSuccess: '已暂停：当前会话不会被中止，完成本项后不再派发下一项。',
      retrySuccess: '已安排恢复当前任务。',
      archive: '归档队列',
      confirmResetTitle: '归档这个队列？',
      confirmResetBody: '队列状态将从列表移除，已完成的会话与项目文件都会保留。归档后可重新加载新计划。',
      confirmReset: '确认归档',
      resetSuccess: '队列已归档，会话和项目文件保留。',
      addBlockedHint: '当前无法追加任务；请刷新状态或稍后重试。',
      addSection: '追加任务',
      rulesTitle: '公共规则',
      evidence: '验收文件',
      evidenceNote: '需在派发前新增或发生变化',
      promptTitle: '任务说明',
      editTask: '编辑',
      deleteTask: '删除任务',
      confirmDelete: '确认删除',
      deleteConfirm: '确认删除这个任务？',
      deleteConfirmBody: '删除后不能恢复，后面的任务会前移。',
      deleteSuccess: '任务已删除。',
      saveEdit: '保存修改',
      editHint: '未开始的任务，以及已中止或暂停队列的当前任务可编辑；编号不变。',
      editSaved: '已保存修改。',
      editTitleLabel: '标题',
      editEvidenceHint: '留空表示不需要验收文件',
      promptRequired: '任务说明不能为空。',
      taskDone: '已完成',
      taskCurrent: '当前',
      taskUpcoming: '等待中',
      finishedAt: '完成于',
      doneHint: '可以插入新任务，或归档后另建队列。',
      helpTitle: '使用说明',
      helpHow:
        '选择工作区 → 导入计划或添加任务 → 开始调度。当前项完成并确认后，自动派发下一项；每项都会创建一个新的标准会话。',
      helpFields:
        '每个队列最多 500 项。编号不能重复。点任务右侧的「插入任务」可在该项后添加一步，正在执行的任务会先做完。',
      helpComplete:
        '推进条件：本轮正常完成，最后一条回复的最后一行单独写 FLOW_DONE 编号，并且（若填写验收文件）验收文件存在、非空、相对派发前发生变化。元数据变化不代表内容正确。',
      helpBoundary:
        '新会话不继承上项回答，需要交接时请用 验收文件。默认使用完全访问权限；提示词里“不提交、不推送”等约定不是权限隔离。',
      helpCommands: '命令行仍可使用：',
      helpState:
        '状态和任务原文保存在本机 ~/.dsh/flow-queue 下。归档只移除队列状态，不会删除会话或项目文件。每行都可以插入任务。在「队列设置」调整重试和会话接管。',
      helpExternal: '配置了 external 的工作区由外部调度器管理，这里只读显示状态。',
      footer: 'DSH Flow Queue · 状态保存在本机 · 每 2 秒自动刷新',
      externalBadge: '外部调度器',
      externalTitle: '这个工作区由外部调度器管理',
      externalBody: '任务派发和暂停由外部调度器负责；这里只显示它发布的状态。',
      externalItem: '当前项',
      externalPhase: '阶段',
      externalSession: '会话',
      externalReadFailed: '无法读取外部调度器状态：',
      readErrorTitle: '读取队列文件失败',
      dismiss: '关闭提示',
      noTasks: '计划里没有任务。',

      // 无人值守、补询与夜间运维
      confirmationTitle: '末尾状态与补询',
      confirmationEnabled: '漏标时发送一次短确认（补询）',
      formatToleranceLabel: '容错解析末尾状态（成对加粗、✅、单行代码块）',
      confirmationTimeout: '补询等待时间（秒，0 表示不限制）',
      confirmationMaxAttempts: '每次开发尝试最多补询（次）',
      confirmationMaxHint: '最多一次；0 表示不补询。补询独立于普通重试，不扣开发尝试或接管次数，但耗时计入阶段与任务。',
      confirmationPromptOnly: '当前宿主无法按轮强制禁用工具，补询将以“仅提示约束”发送；可在此关闭补询。',
      confirmationEnforced: '宿主支持会话级工具限制，补询期间会强制禁用工具。',
      confirmationFrozenHint: '运行中的任务冻结执行计划；保存后对之后开始或手动重试的任务生效。',
      unattendedTitle: '无人值守与模型接管',
      unattendedEnabled: '启用无人值守阶段策略',
      policyExclusive:
        '无人值守阶段策略与“失败后自动重试”互斥：启用后按阶段尝试次数执行（含首次正式派发，使用新会话），不再叠加原恢复的 5 次；原退避时间与空闲超时仍复用。原自动重试开关关闭时不会自动重派或接管。',
      onFailureLabel: '失败后的处理',
      onFailureStop: '停止队列（沿用阻塞语义）',
      onFailureDefer: '挂起当前任务并继续独立任务',
      onFailureFallback: '备用模型依次接管，仍失败则挂起',
      sessionMinutes: '单会话硬超时（分钟，0 表示不限制）',
      taskMinutes: '任务总时限（分钟，0 表示不限制）',
      inputMinutes: '等待用户输入超时（分钟，0 表示不限制）',
      sameErrorLimit: '连续相同错误上限（次）',
      primaryTitle: '主阶段（含首次正式开发）',
      primaryAttempts: '主阶段尝试次数（含首次）',
      primaryMinutes: '主阶段时长（分钟，0 表示不限制）',
      fallbacksTitle: '备用模型接管链',
      addFallback: '添加备用模型',
      removeFallback: '移除',
      moveUp: '上移',
      moveDown: '下移',
      fallbackModel: '备用模型',
      fallbackRemote: '远程（云端，消耗日预算）',
      fallbackAttempts: '尝试次数',
      fallbackMinutes: '时长（分钟，0 表示不限制）',
      allowCloudLabel: '允许自动云端授权（远程备用阶段）',
      allowCloudHint:
        '关闭后不会向远程模型发送任何请求或摘录。开启后，远程备用阶段会发送：原始任务要求、公共规则、验收条件、失败摘要、工作区修改路径、已执行检查与脱敏摘录（不含密钥）；需显式开启并设置每日次数上限，未接入计费接口时只显示次数。',
      dailyCloudLimit: '每日远程接管上限（次）',
      dailyCloudLimitHint: '按工作区本地自然日持久计数，跨队列、归档与重启不重置；0 表示禁用。',
      consecutiveFailures: '连续失败触发健康检查（个任务）',
      fallbackEmpty: '备用链为空：耗尽主阶段后按失败策略挂起。',
      effectiveScopeTitle: '生效范围预览',
      effectiveScopeFrozen: '保存后：新任务与手动重试使用新计划；运行中的任务保持冻结。',
      effectiveScopeImmediate: '立即生效：暂停队列、撤销云端授权、收紧每日预算。',
      effectiveScopeDeps:
        '启用无人值守后，未标注 dependsOn 的任务会被视为相互独立；启用前请为有顺序关系的任务标注实际依赖。',
      dependsWarningTitle: '启用无人值守前请标注实际依赖',
      dependsWarningBody:
        '启用后，已挂起的任务会被跳过，无依赖且可执行的任务继续运行。依赖独立不能证明文件互不影响；未标注 dependsOn 的任务会被视为独立任务。',
      dependsLabel: '依赖任务编号',
      dependsHint: '逗号分隔，例如 T27,T28。必须指向队列中已有编号，允许前向引用，不能自依赖或成环。',
      allowCloudTask: '禁止本任务使用云端',
      allowCloudTaskHint: '勾选后本任务不会进入远程备用阶段；若同时显式指定远程模型，派发前会提示冲突。',
      taskMinutesOverride: '本任务总时限（分钟，0 表示不限制，留空用队列默认）',
      noAutoRetryLabel: '禁止自动重做（有不可重复副作用）',
      noAutoRetryHint: '失败后不自动重试或接管，由人工核实后处理。',
      nightSummaryTitle: '夜间摘要',
      summaryDone: '已完成',
      summaryLocal: '本地完成',
      summaryRemote: '远程完成',
      summaryRunning: '运行中',
      summaryDeferred: '待处理',
      summaryWaitingDependency: '等待依赖',
      summaryPending: '未开始',
      summaryElapsed: '总耗时',
      summaryTakeovers: '接管次数',
      summaryTotal: '总数',
      phaseHalted: '运行结束，待处理',
      phaseSuspended: '安全暂停',
      phaseSystemPaused: '系统暂停',
      headlineHalted: '没有可运行的任务，仍有待处理或等待依赖项',
      haltedHint: '已停止轮询派发。处理或重试挂起项后，依赖它的任务会自动解锁。',
      blockedTitleSafety: '队列因安全原因暂停，未自动继续。',
      blockedHelpSafety: '请核对涉及文件与会话后确认已处理，再继续独立任务；插件不会清理或覆盖用户修改。',
      residueFiles: '涉及文件',
      ackResidue: '确认已处理，继续独立任务',
      ackSuccess: '已确认现场，继续调度独立任务。',
      systemPauseTitle: '系统暂停，等待健康探测',
      systemPauseNext: '下次探测',
      systemPauseHint:
        '探测只检查模型目录、工作区可写性与调度连接，不会创建真实开发任务或付费请求。探测恢复只解除系统暂停，不解除人工暂停。',
      suspendReasonLabel: '挂起原因',
      suspendQuestionLabel: '待回答的问题',
      taskConflictLabel: '模型与云端禁止配置冲突',
      retrySelected: '批量重试选中项',
      selectForRetry: '选择以便批量重试',
      selectedCount: '已选 {n} 项',
      retryModelLabel: '本次重试指定模型',
      retryWithModel: '指定模型重试',
      defaultStage: '阶段',
      stageLabel: '阶段',
      actualModelLabel: '实际模型',
      elapsedLabel: '耗时',
      nextActionLabel: '下一动作',
      dependenciesLabel: '依赖',
      takeoversLabel: '接管次数',
      batchRetrySuccess: '已安排重试选中项。',
      noRetrySelection: '请先勾选已挂起的任务。',
      capabilityTitle: '宿主能力与降级',
      capabilityCancel: '停止当前会话',
      capabilityState: '等待输入/审批状态',
      capabilityEvents: '会话事件读取',
      capabilityTools: '补询按轮禁用工具',
      capabilityProtocol: '压缩后持久短协议',
      capabilityBilling: '费用预算',
      capabilityAvailable: '可用',
      capabilityDegraded: '降级/不可用',
      capabilityPromptOnly: '仅提示约束（运行中会话无法强制禁用工具）',
      capabilityCountOnly: '仅计数，不承诺金额封顶',
      phaseConfirming: '补询确认中',
      phaseRecovering: '恢复/重试中',
      confirmToolsEnforced: '已强制禁用工具',
      confirmToolsPromptOnly: '仅提示约束',
      confirmUsedLabel: '补询已用',
      taskStatePending: '未开始',
      taskStateRunning: '运行中',
      taskStateConfirming: '补询确认中',
      taskStateRecovering: '恢复中',
      taskStateDeferred: '待处理',
      taskStateWaiting: '等待依赖',
      taskStateDone: '已完成',
      supplementPrompt: '补充要求',
      editModelConflict: '模型冲突：任务禁止云端但显式指定了远程或来源不明模型。',
      blockedDefaultTitle: '这一项没有通过自动检查，队列已停止。',
      waitingTitle: '等待用户输入',
      waitingQuestion: '当前问题',
    };

    const en = {
      settingsTitle: 'Queue settings',
      settingsSaved: 'Queue settings saved.',
      rulesHint: 'Instructions shared by all tasks.',
      autoRetryLabel: 'Retry failed tasks automatically',
      maxAttempts: 'Retries per task',
      maxSameSessionFailures: 'Retries in the original session',
      autoReplaceLabel: 'Allow a new session to take over',
      maxSessionReplacements: 'Session replacements per task',
      delaySeconds: 'Delay # (seconds)',
      idleTimeoutMinutes: 'Idle timeout (minutes, 0 = no limit)',
      settingsHint:
        'Rules apply on the next dispatch. Turning off retries cancels a scheduled retry. A time limit of 0 means no limit (default). Timeouts check activity without stopping running tools.',
      saveSettings: 'Save settings',
      resetRetry: 'Restore retry defaults',
      undoSettings: 'Undo changes',
      disabledRetry: 'Retries off',
      insertTask: 'Insert task',
      insertAfter: 'Insert after this task',
      inserted: 'Task inserted. Active work will continue.',
      titleHint: 'Optional, defaults to the first line',
      evidenceHint: 'Optional workspace path, e.g. docs/report.md',

      panelLabel: 'Flow queue',
      pageTitle: 'Flow queue',
      pageLead:
        'Hand a plan to fresh sessions, one at a time. The next task is dispatched only after the current one checks out. View progress and run every queue action here.',
      refresh: 'Refresh',
      refreshing: 'Refreshing…',
      refreshedAt: 'Refreshed',
      migratedNotice:
        'Upgraded automatically from a legacy queue. Kept {completed} / {total} completed records, task prompts and settings. A backup of the original file was saved.',
      stateUpdatedAt: 'Last queue change',
      modelLabel: 'Model',
      permissionLabel: 'Access',
      modelDefaultOption: 'Default (queue or DSH default)',
      queueDefaultModel: 'Queue default model',
      queueModelDefaultOption: 'Unspecified (use DSH default model)',
      queueModelHint: 'Tasks without their own model use this selection.',
      queueModelSaved: 'Queue default model saved.',
      permissionDefaultOption: 'Default (full access)',
      permReadOnly: 'Read only',
      permWorkspace: 'Workspace write',
      permFull: 'Full access',
      loadFailed: 'Couldn’t load queue state: ',
      retryLoad: 'Retry',
      workspaces: 'Workspaces',
      workspaceNote: 'Each workspace has its own queue and state.',
      noWorkspaces: 'No workspace is available yet. Open a local project in DSH, then come back here.',
      noQueue: 'No queue',
      phaseReady: 'Ready',
      phaseQueued: 'Scheduled',
      phaseWaiting: 'Waiting for other sessions',
      retryWait: 'Waiting to retry',
      recoveryLog: 'Recovery history',
      replaceSession: 'Continue in a new session',
      replaceInfo:
        'Confirm the previous session has stopped. The new session receives the task, prior ID and available excerpts. Existing changes are kept.',
      retryNow: 'Retry now',
      inspect: 'Check session',
      create: 'Create session',
      recovering: 'Resume session',
      replacing: 'Transferring task',
      nextRetry: 'Next attempt',
      phaseRunning: 'Running',
      phaseCreating: 'Dispatching',
      phaseBlocked: 'Blocked',
      phasePaused: 'Paused',
      phasePausedRunning: 'Paused · current task continues',
      phaseDone: 'All done',
      headlineEmpty: 'No queue in this workspace yet',
      headlineReady: 'Queue is ready',
      headlineQueued: 'Waiting to dispatch',
      headlineRunning: 'Running the current task',
      headlineCreating: 'Creating a new session',
      headlinePaused: 'Queue paused',
      headlinePausedRunning: 'Paused; the current session will finish',
      headlineBlocked: 'Queue stopped at the current task',
      headlineDone: 'All tasks are done',
      emptyHint: 'Import a complete plan or add a single task. Every task runs in a fresh session.',
      tabPlan: 'Bulk import',
      tabAdd: 'Add one task',
      filterAll: 'All',
      filterOpen: 'Open',
      filterDone: 'Done',
      noFilteredTasks: 'No tasks match this filter.',
      planLabel: 'Plan JSON',
      planHint:
        'Paste an existing plan. Each task needs an id and prompt. Configure retries in Queue settings after import.',
      useSample: 'Use example',
      loadPlan: 'Load plan',
      addIdLabel: 'Task ID',
      addIdHint: '1–48 letters, digits, underscores or hyphens',
      addPromptLabel: 'Task prompt',
      addPromptHint: 'Describe the scope, deliverable and checks. The title defaults to the first line of the prompt.',
      addTask: 'Add task',
      needing: 'Working…',
      planRequired: 'Enter a plan JSON first.',
      jsonInvalid: 'Invalid JSON: ',
      loadSuccess: 'Plan loaded. Choose “Start queue” to dispatch the first task.',
      addSuccess: 'Task added.',
      actionDone: 'Done.',
      commandReply: 'Command reply',
      tasksTitle: 'Task plan',
      currentTask: 'Current task',
      currentSession: 'Current session',
      noCurrentTask: 'None',
      noSession: 'No session yet',
      openSession: 'Open session',
      openSessionFailed: 'Couldn’t open the session: this UI has no session navigation service.',
      progressLabel: 'Queue progress',
      completedSuffix: 'done',
      waitingHint:
        'Another session is active in this workspace, so dispatch waits for it. This check repeats automatically.',
      legacyTitle: 'Legacy queue could not be upgraded',
      legacyHelp:
        'This queue file is incomplete and could not be migrated automatically. Review its tasks and history, then archive it and create a general queue. The original file is kept.',
      blockedTitle: 'This task did not pass the automatic check; the queue has stopped.',
      blockedHelp:
        'Review the original session, file changes and side effects before retrying. Existing changes are kept.',
      retryTask: 'Retry current task',
      confirmRetryTitle: 'Retry the current task?',
      confirmRetryBody: 'Recovery will continue the current task. Existing file changes will not be rolled back.',
      confirmRetry: 'Retry task',
      cancel: 'Cancel',
      start: 'Start queue',
      resume: 'Resume queue',
      pause: 'Pause queue',
      startSuccess: 'Queue started.',
      resumeSuccess: 'Queue resumed.',
      pauseSuccess: 'Paused. The current session is not stopped; no further task will be dispatched after it finishes.',
      retrySuccess: 'Task recovery scheduled.',
      archive: 'Archive queue',
      confirmResetTitle: 'Archive this queue?',
      confirmResetBody:
        'The queue state will be removed from the list; its sessions and project files stay. You can load a new plan afterwards.',
      confirmReset: 'Confirm archive',
      resetSuccess: 'Queue archived. Sessions and project files were kept.',
      addBlockedHint: 'Tasks cannot be added right now. Refresh the status or try again later.',
      addSection: 'Add a task',
      rulesTitle: 'Shared rules',
      evidence: 'Evidence file',
      evidenceNote: 'must be created or changed before dispatch',
      promptTitle: 'Task prompt',
      editTask: 'Edit',
      deleteTask: 'Delete task',
      confirmDelete: 'Delete',
      deleteConfirm: 'Delete this task?',
      deleteConfirmBody: 'This cannot be undone; later tasks move up.',
      deleteSuccess: 'Task deleted.',
      saveEdit: 'Save changes',
      editHint:
        'Not-yet-started tasks and the current task of a stopped or paused queue are editable. The task ID stays unchanged.',
      editSaved: 'Changes saved.',
      editTitleLabel: 'Title',
      editEvidenceHint: 'Leave blank for no evidence file',
      promptRequired: 'The task prompt is required.',
      taskDone: 'Done',
      taskCurrent: 'Current',
      taskUpcoming: 'Upcoming',
      finishedAt: 'Finished',
      doneHint: 'Insert a task or archive this queue to start another.',
      helpTitle: 'How it works',
      helpHow:
        'Choose a workspace → import a plan or add a task → start the queue. After a task checks out, the next one is dispatched to a fresh standard session.',
      helpFields:
        'Plan fields: tasks (1–500). Each task needs id (1–48 letters, digits, underscores or hyphens) and prompt (up to 12,000 characters), plus optional title (up to 70), evidence (a workspace-relative path), modelSelection (configured provider/model) and permission (access preset). rules is capped at 8,000 characters. Tasks can be added while the queue is running.',
      helpComplete:
        'A task advances only when its turn completed normally, the last line of its final reply is FLOW_DONE <id> on its own line, and — when evidence is set — that file exists, is non-empty and changed since dispatch. A metadata change is not proof the content is correct.',
      helpBoundary:
        'A new session does not inherit the previous answer; use an evidence file for handoff. Tasks run with full access by default. Prompt instructions such as “do not commit or push” are not permission isolation.',
      helpCommands: 'The commands are still available:',
      helpState:
        'State and the original task text live under ~/.dsh/flow-queue on this machine. Archiving removes only queue state, not sessions or project files. Loading never overwrites an existing queue. Insert tasks from any row. Manage retries in Queue settings.',
      helpExternal:
        'Workspaces configured for an external scheduler are managed there; this page only displays the state it publishes.',
      footer: 'DSH Flow Queue · state stays on this machine · refreshes every 2 seconds',
      externalBadge: 'External scheduler',
      externalTitle: 'This workspace is managed by an external scheduler',
      externalBody:
        'Task dispatch and pause are controlled by the external scheduler. This page only shows the state it publishes.',
      externalItem: 'Current item',
      externalPhase: 'Phase',
      externalSession: 'Session',
      externalReadFailed: 'Couldn’t read the external scheduler state: ',
      readErrorTitle: 'Couldn’t read the queue file',
      dismiss: 'Dismiss',
      noTasks: 'The plan has no tasks.',

      confirmationTitle: 'Final state and confirmation',
      confirmationEnabled: 'Send one short confirmation when the marker is missing',
      formatToleranceLabel: 'Tolerate marker formatting (paired bold, ✅, single-line fenced block)',
      confirmationTimeout: 'Confirmation timeout (seconds, 0 = no limit)',
      confirmationMaxAttempts: 'Confirmations per development attempt',
      confirmationMaxHint:
        'At most one; 0 disables confirmation. Confirmation is independent of ordinary retries and does not consume attempts or takeovers, but its time counts toward stage and task limits.',
      confirmationPromptOnly:
        'This host cannot force-disable tools per turn; confirmation falls back to prompt-only wording. You can turn confirmation off here.',
      confirmationEnforced:
        'The host supports session-scoped tool restrictions; tools are force-disabled during confirmation.',
      confirmationFrozenHint:
        'Running tasks keep a frozen plan; saved changes apply to tasks started or manually retried later.',
      unattendedTitle: 'Unattended execution and model takeover',
      unattendedEnabled: 'Enable unattended stage policy',
      policyExclusive:
        'Unattended stage policy and automatic retries are mutually exclusive: stages count formal dispatches (including the first) and retry in fresh sessions instead of adding the old five recoveries. Original backoff delays and idle timeout are still reused. When automatic retry is off, nothing is redispatched or taken over automatically.',
      onFailureLabel: 'After final failure',
      onFailureStop: 'Stop the queue (legacy blocked behaviour)',
      onFailureDefer: 'Suspend this task and continue independent tasks',
      onFailureFallback: 'Take over with fallback models in order, then suspend',
      sessionMinutes: 'Hard per-session timeout (minutes, 0 = no limit)',
      taskMinutes: 'Total task limit (minutes, 0 = no limit)',
      inputMinutes: 'Waiting-for-input timeout (minutes, 0 = no limit)',
      sameErrorLimit: 'Consecutive same-error limit',
      primaryTitle: 'Primary stage (includes first formal dispatch)',
      primaryAttempts: 'Primary attempts (including first)',
      primaryMinutes: 'Primary stage duration (minutes, 0 = no limit)',
      fallbacksTitle: 'Fallback takeover chain',
      addFallback: 'Add fallback model',
      removeFallback: 'Remove',
      moveUp: 'Move up',
      moveDown: 'Move down',
      fallbackModel: 'Fallback model',
      fallbackRemote: 'Remote (cloud, consumes daily budget)',
      fallbackAttempts: 'Attempts',
      fallbackMinutes: 'Duration (minutes, 0 = no limit)',
      allowCloudLabel: 'Allow automatic cloud authorization (remote fallback stages)',
      allowCloudHint:
        'When off, no request or excerpt is sent to a remote model. When enabled, remote fallback stages send the original task requirements, shared rules, acceptance conditions, failure summary, changed file paths, executed checks and sanitized excerpts (no secrets). Enable explicitly and set a daily count limit; without a billing API only counts are shown.',
      dailyCloudLimit: 'Daily remote takeover limit (count)',
      dailyCloudLimitHint:
        'Persisted per workspace local calendar day across queues, archives and restarts. 0 disables remote stages.',
      consecutiveFailures: 'Consecutive failed tasks before health check',
      fallbackEmpty: 'No fallback models: exhausting the primary stage suspends according to the failure policy.',
      effectiveScopeTitle: 'Effective scope preview',
      effectiveScopeFrozen: 'After saving: new tasks and manual retries use the new plan; running tasks stay frozen.',
      effectiveScopeImmediate:
        'Immediate: pausing the queue, revoking cloud authorization, tightening the daily budget.',
      effectiveScopeDeps:
        'With unattended mode, tasks without dependsOn are treated as independent. Mark real dependencies before enabling it.',
      dependsWarningTitle: 'Mark real dependencies before enabling unattended mode',
      dependsWarningBody:
        'Suspended tasks will be skipped so runnable independent tasks can continue. Independent dependencies do not prove files do not overlap; tasks without dependsOn are treated as independent.',
      dependsLabel: 'Dependency task IDs',
      dependsHint:
        'Comma-separated, e.g. T27,T28. Must reference existing IDs; forward references are allowed; self/duplicate/cycles are rejected.',
      allowCloudTask: 'Forbid cloud for this task',
      allowCloudTaskHint:
        'When checked this task never enters remote fallback stages. Explicitly selecting a remote/unknown-source model prompts a conflict before dispatch.',
      taskMinutesOverride: 'Task total limit (minutes, 0 = no limit, blank uses queue default)',
      noAutoRetryLabel: 'Disable automatic redo (non-repeatable side effects)',
      noAutoRetryHint:
        'After failure the task is not retried or taken over automatically; verify and handle it manually.',
      nightSummaryTitle: 'Overnight summary',
      summaryDone: 'Done',
      summaryLocal: 'Local done',
      summaryRemote: 'Remote done',
      summaryRunning: 'Running',
      summaryDeferred: 'Pending action',
      summaryWaitingDependency: 'Waiting on dependency',
      summaryPending: 'Not started',
      summaryElapsed: 'Total time',
      summaryTakeovers: 'Takeovers',
      summaryTotal: 'Total',
      phaseHalted: 'Run ended, items pending',
      phaseSuspended: 'Safely paused',
      phaseSystemPaused: 'System paused',
      headlineHalted: 'Nothing runnable remains; deferred or dependency-waiting items are left',
      haltedHint: 'Dispatch polling stopped. Retry or resolve a suspended item to unlock its dependents.',
      blockedTitleSafety: 'The queue paused for safety and did not continue.',
      blockedHelpSafety:
        'Review the involved files and session, confirm they are handled, then continue independent tasks. The plugin never cleans or overwrites user changes.',
      residueFiles: 'Involved files',
      ackResidue: 'Confirm handled and continue independent tasks',
      ackSuccess: 'Scene confirmed; continuing independent tasks.',
      systemPauseTitle: 'System paused; waiting for health probe',
      systemPauseNext: 'Next probe',
      systemPauseHint:
        'Probes only check the model catalog, workspace writability and scheduler connection. They never start real tasks or paid requests. Recovery only lifts a system pause, never a manual pause.',
      suspendReasonLabel: 'Suspend reason',
      suspendQuestionLabel: 'Question awaiting an answer',
      taskConflictLabel: 'Model conflicts with cloud prohibition',
      retrySelected: 'Retry selected',
      selectForRetry: 'Select for batch retry',
      selectedCount: '{n} selected',
      retryModelLabel: 'Model for this retry',
      retryWithModel: 'Retry with model',
      defaultStage: 'Stage',
      stageLabel: 'Stage',
      actualModelLabel: 'Actual model',
      elapsedLabel: 'Elapsed',
      nextActionLabel: 'Next action',
      dependenciesLabel: 'Dependencies',
      takeoversLabel: 'Takeovers',
      batchRetrySuccess: 'Selected tasks scheduled for retry.',
      noRetrySelection: 'Select suspended tasks first.',
      capabilityTitle: 'Host capabilities and degradation',
      capabilityCancel: 'Stop current session',
      capabilityState: 'Waiting input/approval state',
      capabilityEvents: 'Session event reading',
      capabilityTools: 'Per-turn tool disabling for confirmation',
      capabilityProtocol: 'Persistent protocol after compaction',
      capabilityBilling: 'Cost budget',
      capabilityAvailable: 'Available',
      capabilityDegraded: 'Degraded/unavailable',
      capabilityPromptOnly: 'Prompt-only constraint (cannot force-disable tools on live sessions)',
      capabilityCountOnly: 'Count-only; no monetary cap promised',
      phaseConfirming: 'Confirming',
      phaseRecovering: 'Recovering/retrying',
      confirmToolsEnforced: 'Tools force-disabled',
      confirmToolsPromptOnly: 'Prompt-only constraint',
      confirmUsedLabel: 'Confirmations used',
      taskStatePending: 'Not started',
      taskStateRunning: 'Running',
      taskStateConfirming: 'Confirming',
      taskStateRecovering: 'Recovering',
      taskStateDeferred: 'Pending action',
      taskStateWaiting: 'Waiting on dependency',
      taskStateDone: 'Done',
      supplementPrompt: 'Supplement requirements',
      editModelConflict: 'Model conflict: this task forbids cloud but names a remote/unknown-source model.',
      blockedDefaultTitle: 'This task did not pass the automatic check; the queue has stopped.',
      waitingTitle: 'Waiting for user input',
      waitingQuestion: 'Current question',
    };

    const CSS = `
.fq-page{height:100%;overflow-y:auto;box-sizing:border-box;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.55;text-align:left}
.fq-page *{box-sizing:border-box}
.fq-shell{width:100%;max-width:1120px;margin:0 auto;padding:28px clamp(18px,4vw,40px) 56px}
.fq-top{display:flex;align-items:flex-start;justify-content:space-between;gap:20px;flex-wrap:wrap;padding-top:var(--dsh-frame-top-clearance,0px)}
.fq-kicker{font-size:11px;line-height:16px;letter-spacing:.08em;text-transform:uppercase;color:var(--dsw-alias-label-secondary)}
.fq-title{margin:4px 0 6px;font-size:22px;line-height:28px;font-weight:600;letter-spacing:-.01em}
.fq-lead{margin:0;max-width:64ch;color:var(--dsw-alias-label-secondary);line-height:1.65}
.fq-topRight{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.fq-statusText{font-size:12px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.fq-grid{display:grid;grid-template-columns:250px minmax(0,1fr);gap:24px;align-items:start;margin-top:24px}
.fq-side{min-width:0}
.fq-sideHead{display:flex;align-items:center;justify-content:space-between;padding:0 4px 8px}
.fq-sideTitle{font-size:12px;font-weight:600;letter-spacing:.02em;color:var(--dsw-alias-label-secondary)}
.fq-sideCount{font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.fq-workspaceList{display:flex;flex-direction:column;gap:4px}
.fq-ws{display:flex;align-items:flex-start;gap:10px;width:100%;text-align:left;padding:10px;border-radius:10px;border:1px solid transparent;background:transparent;color:inherit;font:inherit;cursor:pointer}
.fq-ws:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent)}
.fq-ws[aria-current="page"]{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 9%,var(--dsw-alias-bg-layer-1));border-color:var(--dsw-alias-border-l2);box-shadow:inset 3px 0 0 var(--dsw-alias-brand-primary)}
.fq-ws:disabled{opacity:.6;cursor:default}
.fq-wsDot{flex:none;width:8px;height:8px;margin-top:5px;border-radius:50%;background:var(--dsw-alias-state-idle-primary)}
.fq-wsDot[data-tone="brand"]{background:var(--dsw-alias-brand-primary)}
.fq-wsDot[data-tone="success"]{background:var(--dsw-alias-state-success-primary)}
.fq-wsDot[data-tone="error"]{background:var(--dsw-alias-state-error-primary)}
.fq-wsDot[data-tone="warn"]{background:var(--dsw-alias-state-warn-primary)}
.fq-wsCopy{min-width:0;flex:1;display:flex;flex-direction:column;gap:1px}
.fq-wsTitle{font-size:13px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fq-wsPath{font-size:11px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fq-wsMeta{flex:none;font-size:11px;color:var(--dsw-alias-label-secondary);padding-top:1px;font-variant-numeric:tabular-nums;max-width:86px;text-align:right}
.fq-sideNote{margin:12px 4px 0;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary)}
.fq-main{min-width:0;display:flex;flex-direction:column;gap:16px}
.fq-card{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:14px;padding:18px 20px;min-width:0}
.fq-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:30px;padding:4px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;font-weight:500;line-height:20px;white-space:nowrap;cursor:pointer;transition:background .12s ease,border-color .12s ease,opacity .12s ease}
.fq-btn:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent)}
.fq-btn:disabled{opacity:.45;cursor:not-allowed}
.fq-btn--primary{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base)}
.fq-btn--primary:hover:not(:disabled){background:var(--dsw-alias-brand-primary);opacity:.88}
.fq-btn--quiet{border-color:transparent;color:var(--dsw-alias-label-secondary)}
.fq-btn--quiet:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent);color:var(--dsw-alias-label-primary)}
.fq-btn--icon{padding:4px 6px;min-height:28px}
.fq-link{appearance:none;border:0;background:transparent;padding:0;font:inherit;color:var(--dsw-alias-brand-primary);cursor:pointer;text-align:left;text-decoration:underline;text-decoration-color:color-mix(in srgb,var(--dsw-alias-label-primary) 40%,transparent);text-underline-offset:2px}
.fq-link:hover{text-decoration:underline}
.fq-dangerLink{color:var(--dsw-alias-state-error-primary)}
.fq-btn:focus-visible,.fq-link:focus-visible,.fq-ws:focus-visible,.fq-tab:focus-visible,.fq-taskToggle:focus-visible,.fq-summary:focus-visible,.fq-input:focus-visible,.fq-textarea:focus-visible,.fq-select:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.fq-spin{animation:fq-spin 1s linear infinite}
@keyframes fq-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.fq-spin{animation:none}}
.fq-badge{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:500;line-height:18px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2)}
.fq-badge--brand{color:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}
.fq-badge--success{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-state-success-primary);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 10%,transparent)}
.fq-badge--error{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent)}
.fq-badge--warn{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-state-warn-primary);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 12%,transparent)}
.fq-notice{display:flex;align-items:flex-start;gap:10px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;padding:10px 12px;background:var(--dsw-alias-bg-layer-1);min-width:0}
.fq-notice--error{border-color:var(--dsw-alias-state-error-primary)}
.fq-notice--success{border-color:var(--dsw-alias-state-success-primary)}
.fq-noticeIcon{flex:none;margin-top:2px}
.fq-notice--error .fq-noticeIcon{color:var(--dsw-alias-state-error-primary)}
.fq-notice--success .fq-noticeIcon{color:var(--dsw-alias-state-success-primary)}
.fq-notice--info .fq-noticeIcon{color:var(--dsw-alias-brand-primary)}
.fq-noticeBody{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px}
.fq-noticeText{overflow-wrap:anywhere}
.fq-noticeDetail{font-size:12px;color:var(--dsw-alias-label-secondary)}
.fq-noticeDetail summary{cursor:pointer}
.fq-summaryHead{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap}
.fq-badges{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.fq-headline{margin:8px 0 2px;font-size:18px;line-height:24px;font-weight:600}
.fq-sub{margin:0;color:var(--dsw-alias-label-secondary);line-height:1.6}
.fq-migrated{margin-top:12px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.6}
.fq-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:flex-end}
.fq-progress{height:8px;background:var(--dsw-alias-bg-layer-2);border-radius:999px;overflow:hidden;margin-top:18px}
.fq-progressFill{height:100%;border-radius:999px;background:var(--dsw-alias-brand-primary);transition:width .25s ease}
.fq-progressMeta{display:flex;justify-content:space-between;gap:12px;margin-top:6px;font-size:12px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.fq-modelSetting{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px;margin-top:14px;padding-top:12px;border-top:1px solid var(--dsw-alias-border-l1)}
.fq-modelSetting .fq-select{width:auto;flex:1 1 260px;max-width:360px;min-height:30px;padding:4px 8px;font-size:12px}
.fq-modelSetting .fq-fieldHint{flex:1 1 100%}
.fq-facts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:16px 0 0;padding-top:14px;border-top:1px solid var(--dsw-alias-border-l1)}
.fq-fact{min-width:0}
.fq-fact dt{font-size:11px;color:var(--dsw-alias-label-secondary);margin-bottom:2px}
.fq-fact dd{margin:0;font-size:12px;overflow-wrap:anywhere}
.fq-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px}
.fq-sessionRow{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.fq-statusLine{display:flex;align-items:center;gap:6px;color:var(--dsw-alias-state-error-primary);font-weight:500}
.fq-blocked{margin-top:14px;display:flex;gap:10px;align-items:flex-start;border:1px solid var(--dsw-alias-state-error-primary);border-radius:10px;padding:10px 12px;background:var(--dsw-alias-bg-layer-1)}
.fq-blocked .fq-noticeIcon{color:var(--dsw-alias-state-error-primary)}
.fq-blockedBody{min-width:0;display:flex;flex-direction:column;gap:4px}
.fq-blockedBody strong{font-size:13px}
.fq-errorText{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--dsw-alias-state-error-primary);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px}
.fq-blockedBody p{margin:0;color:var(--dsw-alias-label-secondary);line-height:1.6}
.fq-confirm{margin-top:14px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;padding:12px 14px;background:var(--dsw-alias-bg-layer-2)}
.fq-confirm h4{margin:0 0 4px;font-size:13px;font-weight:600}
.fq-confirm p{margin:0 0 10px;color:var(--dsw-alias-label-secondary);line-height:1.6}
.fq-formRow{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.fq-cardHeader{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px}
.fq-filterRow{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 8px}
.fq-filter{appearance:none;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;line-height:18px;padding:2px 9px;cursor:pointer}
.fq-filter:hover{border-color:var(--dsw-alias-border-l2)}
.fq-filter[aria-pressed="true"]{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary);font-weight:600}
.fq-filter:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.fq-h3{margin:0;font-size:14px;font-weight:600}
.fq-count{font-size:12px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.fq-taskList{list-style:none;margin:0 2px 0 0;padding:0;display:flex;flex-direction:column;max-height:min(46vh,420px);overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable;--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2)}
.fq-task{border-top:1px solid var(--dsw-alias-border-l1);padding:0}
.fq-task:first-child{border-top:0}
.fq-taskRow{display:flex;align-items:center;gap:10px;min-width:0}
.fq-taskToggle{flex:1;min-width:0;display:flex;align-items:center;gap:10px;border:0;background:transparent;color:inherit;font:inherit;text-align:left;padding:9px 0;cursor:pointer}
.fq-taskToggle:hover .fq-taskTitle{color:var(--dsw-alias-brand-primary)}
.fq-taskIndex{flex:none;width:24px;height:24px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:11px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.fq-task--done .fq-taskIndex{background:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-bg-base)}
.fq-task--active .fq-taskIndex{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);font-weight:600}
.fq-taskText{flex:1;min-width:0;display:flex;flex-direction:column}
.fq-taskTitle{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}
.fq-task--upcoming .fq-taskTitle{font-weight:400}
.fq-taskSub{font-size:11px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.fq-taskState{flex:none;font-size:11px;color:var(--dsw-alias-label-secondary)}
.fq-task--active .fq-taskState{color:var(--dsw-alias-label-primary);font-weight:600}
.fq-task--done .fq-taskState{color:var(--dsw-alias-label-primary)}
.fq-chev{flex:none;color:var(--dsw-alias-label-secondary);transition:transform .15s ease}
.fq-taskToggle[aria-expanded="true"] .fq-chev{transform:rotate(180deg)}
.fq-taskDetail{margin:0 0 12px 34px;padding:10px 12px;border-radius:9px;background:var(--dsw-alias-bg-layer-2)}
.fq-detailLabel{font-size:11px;color:var(--dsw-alias-label-secondary)}
.fq-pre{margin:4px 0 10px;white-space:pre-wrap;overflow-wrap:anywhere;font-family:inherit;font-size:12px;line-height:1.65}
.fq-code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px}
.fq-evidence{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px;margin:2px 0 8px}
.fq-taskFoot{display:flex;flex-wrap:wrap;align-items:center;gap:10px;color:var(--dsw-alias-label-secondary);font-size:12px;margin-top:4px}
.fq-muted{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.6;margin:8px 0 0}
.fq-tabRow{display:flex;gap:4px;border-bottom:1px solid var(--dsw-alias-border-l1);margin:14px 0 14px}
.fq-tab{appearance:none;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-weight:500;padding:6px 10px 8px;margin-bottom:-1px;cursor:pointer}
.fq-tab[aria-selected="true"]{color:var(--dsw-alias-label-primary);border-bottom-color:var(--dsw-alias-brand-primary)}
.fq-form{display:flex;flex-direction:column;gap:10px}
.fq-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:10px}
.fq-fields>*{min-width:0}
.fq-task>.fq-form{padding:8px 12px 16px}
.fq-field{display:flex;flex-direction:column;gap:4px}
.fq-editForm{display:flex;flex-direction:column;gap:10px}
.fq-editHead{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap}
.fq-editForm .fq-textarea{min-height:120px}
.fq-fieldLabel{font-size:12px;font-weight:500}
.fq-fieldHint{font-size:11px;color:var(--dsw-alias-label-secondary);line-height:1.5}
.fq-input,.fq-textarea,.fq-select{width:100%;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;padding:7px 9px;line-height:1.55}
.fq-select{min-height:34px}
.fq-input::placeholder,.fq-textarea::placeholder{color:var(--dsw-alias-label-secondary);opacity:.75}
.fq-textarea{resize:vertical;min-height:100px}
.fq-textarea--code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;min-height:180px;tab-size:2}
.fq-summary{cursor:pointer;list-style:none;display:flex;align-items:center;justify-content:space-between;gap:12px;font-weight:600}
.fq-summary::-webkit-details-marker{display:none}
.fq-fold{padding:0}
.fq-foldBody{padding:0 20px 18px}
.fq-foldHead{padding:16px 20px}
.fq-fold[open] .fq-chev{transform:rotate(180deg)}
.fq-addFold{margin-top:0}
.fq-help{border:1px solid var(--dsw-alias-border-l1);border-radius:14px;background:var(--dsw-alias-bg-layer-1);margin-top:18px}
.fq-helpSummary{list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 20px;font-weight:600;border-radius:14px}
.fq-helpSummary::-webkit-details-marker{display:none}
.fq-helpSummary span{display:inline-flex;align-items:center;gap:8px}
.fq-helpBody{padding:0 20px 18px;color:var(--dsw-alias-label-secondary);line-height:1.65}
.fq-helpBody p{margin:0 0 8px}
.fq-helpBody ul{margin:0 0 8px;padding-left:18px}
.fq-helpBody li{margin:3px 0}
.fq-help[open] .fq-chev{transform:rotate(180deg)}
.fq-help pre{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:10px 12px;background:var(--dsw-alias-bg-base)}
.fq-footer{margin-top:18px;color:var(--dsw-alias-label-secondary);font-size:11px}
.fq-emptyIcon{display:inline-flex;align-items:center;justify-content:center;width:42px;height:42px;border-radius:12px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-brand-primary);margin-bottom:10px}
.fq-workspaceEmpty{display:flex;align-items:center;justify-content:center;min-height:240px;color:var(--dsw-alias-label-secondary);text-align:center}
.fq-help .fq-code{margin:0 0 8px}
.fq-sep{border:0;border-top:1px solid var(--dsw-alias-border-l1);margin:6px 0}
.fq-fallback{border:1px solid var(--dsw-alias-border-l1);border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:8px}
.fq-scope{border:1px solid var(--dsw-alias-border-l1);border-radius:10px;padding:10px 12px;background:var(--dsw-alias-bg-layer-2);display:flex;flex-direction:column;gap:4px}
.fq-summaryGrid{grid-template-columns:repeat(4,minmax(0,1fr))}
@media (max-width:820px){
  .fq-grid{grid-template-columns:minmax(0,1fr);gap:16px}
  .fq-workspaceList{flex-direction:row;overflow-x:auto;padding-bottom:2px}
  .fq-ws{flex:0 0 210px}
  .fq-sideNote{margin-top:6px}
  .fq-facts{grid-template-columns:1fr 1fr}
}
@media (max-width:520px){
  .fq-shell{padding:20px 14px 40px}
  .fq-card{padding:14px}
  .fq-facts{grid-template-columns:1fr}
  .fq-taskDetail{margin-left:0}
  .fq-actions{justify-content:flex-start}
  .fq-foldHead{padding:14px 14px}
  .fq-foldBody{padding:0 14px 14px}
  .fq-helpSummary,.fq-helpBody{padding-left:14px;padding-right:14px}
}
`;

    function Icon({ name, size = 16, className }) {
      const base = {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: 'false',
        className,
      };
      switch (name) {
        case 'refresh':
          return h('svg', base, h('path', { d: 'M20 11a8 8 0 1 0-2.35 5.65' }), h('path', { d: 'M20 4v7h-7' }));
        case 'play':
          return h('svg', base, h('path', { d: 'M8 5.5v13l10.5-6.5z', fill: 'currentColor', stroke: 'none' }));
        case 'pause':
          return h(
            'svg',
            base,
            h('rect', { x: 7, y: 5, width: 3.5, height: 14, rx: 1.2, fill: 'currentColor', stroke: 'none' }),
            h('rect', { x: 13.5, y: 5, width: 3.5, height: 14, rx: 1.2, fill: 'currentColor', stroke: 'none' }),
          );
        case 'retry':
          return h('svg', base, h('path', { d: 'M20 11a8 8 0 0 0-14.5-2' }), h('path', { d: 'M4 4v5h5' }));
        case 'archive':
          return h(
            'svg',
            base,
            h('path', { d: 'M4 7h16v3H4z' }),
            h('path', { d: 'M6 10v9h12v-9' }),
            h('path', { d: 'M10 13h4' }),
          );
        case 'plus':
          return h('svg', base, h('path', { d: 'M12 5v14M5 12h14' }));
        case 'check':
          return h('svg', base, h('path', { d: 'M5 12.5l4.2 4.2L19 7' }));
        case 'chevron':
          return h('svg', base, h('path', { d: 'M6 9l6 6 6-6' }));
        case 'alert':
          return h('svg', base, h('circle', { cx: 12, cy: 12, r: 9 }), h('path', { d: 'M12 7.5v5.5M12 16.3v.2' }));
        case 'info':
          return h('svg', base, h('circle', { cx: 12, cy: 12, r: 9 }), h('path', { d: 'M12 11v5M12 7.7v.2' }));
        case 'x':
          return h('svg', base, h('path', { d: 'M6 6l12 12M18 6L6 18' }));
        case 'queue':
          return h('svg', base, h('path', { d: 'M5 7h14M5 12h10M5 17h6' }), h('path', { d: 'M16 17h3M17.5 15.5V19' }));
        default:
          return null;
      }
    }

    function apiPath(name) {
      const relative = API_ROOT + name;
      if (typeof document === 'undefined') return '/' + relative;
      return new URL(relative, document.baseURI).pathname;
    }

    async function requestJson(url, options) {
      let response;
      try {
        response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...options });
      } catch (error) {
        throw new Error(error && error.message ? error.message : String(error));
      }
      let body = null;
      try {
        body = await response.json();
      } catch {}
      if (!response.ok || !body || body.ok !== true) {
        throw new Error(body && body.error ? body.error : 'HTTP ' + response.status);
      }
      return body;
    }

    function useFlowSnapshot(refreshTick) {
      const [snapshot, setSnapshot] = useState(null);
      const [failure, setFailure] = useState(null);
      const [loading, setLoading] = useState(true);
      useEffect(() => {
        let stopped = false;
        const controller = new AbortController();
        let timer = null;
        async function load() {
          try {
            const next = await requestJson(apiPath('state'), { signal: controller.signal });
            if (stopped) return;
            setSnapshot(next);
            setFailure(null);
          } catch (error) {
            if (stopped || (error && error.name === 'AbortError')) return;
            setFailure(String(error && error.message ? error.message : error));
          } finally {
            if (!stopped) {
              setLoading(false);
              timer = setTimeout(load, 2000);
            }
          }
        }
        setLoading(true);
        load();
        return () => {
          stopped = true;
          controller.abort();
          if (timer) clearTimeout(timer);
        };
      }, [refreshTick]);
      return { snapshot, failure, loading };
    }

    function recoveryLog(log, t, open) {
      if (!log?.length) return null;
      return h(
        'details',
        null,
        h('summary', null, t('recoveryLog')),
        log.map((entry, i) =>
          h(
            'div',
            { key: i, style: { overflowWrap: 'anywhere' } },
            formatClock(entry.time) + ' · ' + entry.action + ' ',
            entry.session
              ? h('button', { type: 'button', className: 'fq-link', onClick: () => open(entry.session) }, entry.session)
              : null,
          ),
        ),
      );
    }

    function formatClock(ms) {
      if (!ms) return '';
      try {
        return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      } catch {
        return '';
      }
    }

    function formatDate(ms) {
      if (!ms) return '';
      try {
        return new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      } catch {
        return '';
      }
    }

    function formatDuration(ms) {
      if (!Number.isFinite(ms) || ms <= 0) return '0s';
      const total = Math.round(ms / 1000);
      if (total < 60) return total + 's';
      const minutes = Math.floor(total / 60);
      const seconds = total % 60;
      if (minutes < 60) return minutes + 'm' + (seconds ? ' ' + seconds + 's' : '');
      const hours = Math.floor(minutes / 60);
      return hours + 'h ' + (minutes % 60) + 'm';
    }

    function badgeTone(phase, enabled, waiting) {
      if (phase === 'done') return 'success';
      if (phase === 'blocked') return 'error';
      if (phase === 'halted') return 'warn';
      if (phase === 'running' || phase === 'creating') return enabled ? 'brand' : 'warn';
      if (phase === 'ready') return enabled ? (waiting ? 'warn' : 'brand') : 'idle';
      return 'idle';
    }

    function phaseLabel(workspace, t) {
      if (workspace.isExternal) return t('externalBadge');
      const q = workspace.queue;
      if (!q) return t('noQueue');
      if (q.phase === 'done') return t('phaseDone');
      if (q.phase === 'halted') return t('phaseHalted');
      if (q.phase === 'blocked')
        return q.pause?.kind === 'safety'
          ? t('phaseSuspended')
          : q.pause?.kind === 'system'
            ? t('phaseSystemPaused')
            : t('phaseBlocked');
      if (q.phase === 'retry_wait') return q.enabled ? t('retryWait') : t('phasePaused');
      if (['replacing', 'recovering'].includes(q.phase)) return t(q.phase);
      if (q.phase === 'creating') return t('phaseCreating');
      if (q.phase === 'running') return q.enabled ? t('phaseRunning') : t('phasePausedRunning');
      if (q.phase === 'ready') {
        if (q.enabled) return workspace.waiting ? t('phaseWaiting') : t('phaseQueued');
        return q.completed === 0 ? t('phaseReady') : t('phasePaused');
      }
      return String(q.phase);
    }

    function phaseTone(workspace) {
      if (workspace.isExternal) return 'brand';
      const q = workspace.queue;
      if (!q) return 'idle';
      return badgeTone(q.phase, q.enabled, workspace.waiting);
    }

    function permissionName(value, t) {
      if (value === 'read-only') return t('permReadOnly');
      if (value === 'workspace-write') return t('permWorkspace');
      if (value === 'danger-full-access') return t('permFull');
      return value;
    }

    function headlineFor(workspace, t) {
      const q = workspace.queue;
      if (q.phase === 'done') return t('headlineDone');
      if (q.phase === 'halted') return t('headlineHalted');
      if (q.phase === 'blocked')
        return q.pause?.kind === 'safety'
          ? t('blockedTitleSafety')
          : q.pause?.kind === 'system'
            ? t('systemPauseTitle')
            : t('headlineBlocked');
      if (q.phase === 'retry_wait') return q.enabled ? t('retryWait') : t('phasePaused');
      if (['replacing', 'recovering'].includes(q.phase)) return t(q.phase);
      if (q.phase === 'creating') return t('headlineCreating');
      if (q.phase === 'running') return q.enabled ? t('headlineRunning') : t('headlinePausedRunning');
      if (q.phase === 'ready') {
        if (q.enabled) return workspace.waiting ? t('phaseWaiting') : t('headlineQueued');
        return q.completed === 0 ? t('headlineReady') : t('headlinePaused');
      }
      return '';
    }

    function Button(props) {
      const { variant, icon, children, ...rest } = props;
      const tone = variant === 'primary' ? ' fq-btn--primary' : variant === 'quiet' ? ' fq-btn--quiet' : '';
      return h(
        'button',
        { type: 'button', className: 'fq-btn' + tone, ...rest },
        icon ? h(Icon, { name: icon, size: 14 }) : null,
        children,
      );
    }

    function Notice({ kind, text, detail, t, onDismiss, children }) {
      const icon = kind === 'error' ? 'alert' : kind === 'success' ? 'check' : 'info';
      return h(
        'div',
        {
          className: 'fq-notice fq-notice--' + kind,
          role: kind === 'error' ? 'alert' : 'status',
          'aria-live': kind === 'error' ? 'assertive' : 'polite',
        },
        h(Icon, { name: icon, size: 16, className: 'fq-noticeIcon' }),
        h(
          'div',
          { className: 'fq-noticeBody' },
          h('div', { className: 'fq-noticeText' }, text),
          children || null,
          detail
            ? h(
                'details',
                { className: 'fq-noticeDetail' },
                h('summary', null, t('commandReply')),
                h('pre', { className: 'fq-pre fq-code' }, detail),
              )
            : null,
        ),
        onDismiss
          ? h(
              'button',
              {
                type: 'button',
                className: 'fq-btn fq-btn--quiet fq-btn--icon',
                onClick: onDismiss,
                'aria-label': t('dismiss'),
                title: t('dismiss'),
              },
              h(Icon, { name: 'x', size: 14 }),
            )
          : null,
      );
    }

    function TaskDetail({
      workspaceId,
      index,
      task,
      q,
      t,
      history,
      session,
      onOpenSession,
      editable,
      modelChoices,
      permissionOptions,
      onChanged,
      onRetry,
    }) {
      const [detail, setDetail] = useState(null);
      const [failure, setFailure] = useState(null);
      const [attempt, setAttempt] = useState(0);
      const [editing, setEditing] = useState(false);
      const [draft, setDraft] = useState(null);
      const [saving, setSaving] = useState(false);
      const [saveError, setSaveError] = useState(null);
      const [saved, setSaved] = useState(false);
      const [confirmDelete, setConfirmDelete] = useState(false);
      const [deleting, setDeleting] = useState(false);
      const [deleteError, setDeleteError] = useState(null);
      const [retryModel, setRetryModel] = useState('');
      const [retrying, setRetrying] = useState(false);
      const [retryError, setRetryError] = useState(null);
      useEffect(() => {
        let stopped = false;
        const controller = new AbortController();
        setDetail(null);
        setFailure(null);
        const query = new URLSearchParams({ workspaceId, id: task.id }).toString();
        requestJson(apiPath('task') + '?' + query, { signal: controller.signal })
          .then((body) => {
            if (!stopped) setDetail(body.task);
          })
          .catch((error) => {
            if (!stopped) setFailure(String(error && error.message ? error.message : error));
          });
        return () => {
          stopped = true;
          controller.abort();
        };
      }, [workspaceId, task.id, attempt]);

      const currentModel = detail && detail.modelSelection ? detail.modelSelection : null;
      const currentModelKey = currentModel ? currentModel.provider + '\u0000' + currentModel.model : '';
      const currentPermission = detail && detail.permission ? detail.permission : '';
      const editModelChoices = (Array.isArray(modelChoices) ? modelChoices : []).map((choice) =>
        currentModelKey && choice.key === currentModelKey ? { ...choice, selection: currentModel } : choice,
      );
      if (currentModel && !editModelChoices.some((choice) => choice.key === currentModelKey)) {
        editModelChoices.push({
          key: currentModelKey,
          label: currentModel.provider + ' · ' + currentModel.model,
          selection: currentModel,
        });
      }
      const editPermissionOptions = Array.isArray(permissionOptions) ? permissionOptions : [];
      if (currentPermission && !editPermissionOptions.some((option) => option.value === currentPermission)) {
        editPermissionOptions.push({ value: currentPermission, name: currentPermission });
      }

      function beginEdit() {
        if (!detail || !editable) return;
        setDraft({
          title: detail.title || '',
          prompt: detail.prompt || '',
          evidence: detail.evidence || '',
          model: currentModelKey,
          permission: detail.permission || '',
          dependsOn: (detail.dependsOn || []).join(','),
          denyCloud: detail.allowCloud === false,
          taskMinutes: detail.taskMinutes ?? '',
          noAutoRetry: Boolean(detail.noAutoRetry),
        });
        setSaveError(null);
        setSaved(false);
        setConfirmDelete(false);
        setEditing(true);
      }

      async function retryWithModel() {
        if (!onRetry || retrying) return;
        setRetrying(true);
        setRetryError(null);
        try {
          const choice = editModelChoices.find((item) => item.key === retryModel);
          await onRetry(task.id, choice ? choice.selection : null);
        } catch (error) {
          setRetryError(String(error && error.message ? error.message : error));
        } finally {
          setRetrying(false);
        }
      }

      async function saveEdit() {
        if (!draft || saving) return;
        if (!draft.prompt.trim()) {
          setSaveError(t('promptRequired'));
          return;
        }
        setSaving(true);
        setSaveError(null);
        try {
          const modelChoice = editModelChoices.find((choice) => choice.key === draft.model);
          const deps = parseDeps(draft.dependsOn);
          const patch = {
            title: draft.title.trim() || null,
            prompt: draft.prompt,
            evidence: draft.evidence.trim() || null,
            modelSelection: modelChoice ? modelChoice.selection : null,
            permission: draft.permission || null,
            dependsOn: deps.length ? deps : null,
            allowCloud: draft.denyCloud ? false : null,
            taskMinutes:
              draft.taskMinutes === '' || draft.taskMinutes === undefined || draft.taskMinutes === null
                ? null
                : Number(draft.taskMinutes),
            noAutoRetry: draft.noAutoRetry ? true : null,
          };
          await requestJson(apiPath('edit'), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ workspaceId, index, id: task.id, task: patch }),
          });
          setEditing(false);
          setDraft(null);
          setSaved(true);
          setAttempt((value) => value + 1);
          if (onChanged) onChanged();
        } catch (error) {
          setSaveError(String(error && error.message ? error.message : error));
        } finally {
          setSaving(false);
        }
      }

      async function removeThisTask() {
        if (deleting) return;
        setDeleting(true);
        setDeleteError(null);
        try {
          await requestJson(apiPath('remove-task'), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ workspaceId, index, id: task.id }),
          });
          setConfirmDelete(false);
          setDeleting(false);
          if (onChanged) onChanged(t('deleteSuccess'));
        } catch (error) {
          setDeleteError(String(error && error.message ? error.message : error));
          setDeleting(false);
        }
      }

      if (editing && draft) {
        return h(
          'div',
          { className: 'fq-taskDetail' },
          h(
            'div',
            { className: 'fq-editForm' },
            h(
              'div',
              { className: 'fq-editHead' },
              h('strong', null, t('editTask')),
              h('span', { className: 'fq-muted' }, t('editHint')),
            ),
            h(
              'label',
              { className: 'fq-field' },
              h('span', { className: 'fq-fieldLabel' }, t('editTitleLabel')),
              h('input', {
                className: 'fq-input',
                value: draft.title,
                disabled: saving,
                onChange: (event) => setDraft({ ...draft, title: event.target.value }),
              }),
            ),
            h(
              'label',
              { className: 'fq-field' },
              h('span', { className: 'fq-fieldLabel' }, t('addPromptLabel')),
              h('textarea', {
                className: 'fq-textarea',
                value: draft.prompt,
                disabled: saving,
                onChange: (event) => setDraft({ ...draft, prompt: event.target.value }),
              }),
            ),
            h(
              'label',
              { className: 'fq-field' },
              h('span', { className: 'fq-fieldLabel' }, t('evidence')),
              h('span', { className: 'fq-fieldHint' }, t('editEvidenceHint')),
              h('input', {
                className: 'fq-input',
                value: draft.evidence,
                disabled: saving,
                onChange: (event) => setDraft({ ...draft, evidence: event.target.value }),
              }),
            ),
            h(
              'label',
              { className: 'fq-field' },
              h('span', { className: 'fq-fieldLabel' }, t('dependsLabel')),
              h('span', { className: 'fq-fieldHint' }, t('dependsHint')),
              h('input', {
                className: 'fq-input',
                value: draft.dependsOn || '',
                placeholder: 'T27,T28',
                disabled: saving,
                onChange: (event) => setDraft({ ...draft, dependsOn: event.target.value }),
              }),
            ),
            h(
              'label',
              { className: 'fq-field' },
              h('span', { className: 'fq-fieldLabel' }, t('taskMinutesOverride')),
              h('input', {
                className: 'fq-input',
                type: 'number',
                min: 0,
                max: 10080,
                step: 1,
                value: draft.taskMinutes ?? '',
                disabled: saving,
                onChange: (event) => setDraft({ ...draft, taskMinutes: event.target.value }),
              }),
            ),
            h(
              'label',
              { className: 'fq-formRow' },
              h('input', {
                type: 'checkbox',
                checked: Boolean(draft.denyCloud),
                disabled: saving,
                onChange: (event) => setDraft({ ...draft, denyCloud: event.target.checked }),
              }),
              h('span', { className: 'fq-fieldLabel' }, t('allowCloudTask')),
            ),
            h('span', { className: 'fq-fieldHint' }, t('allowCloudTaskHint')),
            h(
              'label',
              { className: 'fq-formRow' },
              h('input', {
                type: 'checkbox',
                checked: Boolean(draft.noAutoRetry),
                disabled: saving,
                onChange: (event) => setDraft({ ...draft, noAutoRetry: event.target.checked }),
              }),
              h('span', { className: 'fq-fieldLabel' }, t('noAutoRetryLabel')),
            ),
            h('span', { className: 'fq-fieldHint' }, t('noAutoRetryHint')),
            h(
              'label',
              { className: 'fq-field' },
              h('span', { className: 'fq-fieldLabel' }, t('modelLabel')),
              h(
                'select',
                {
                  className: 'fq-select',
                  value: draft.model,
                  disabled: saving,
                  onChange: (event) => setDraft({ ...draft, model: event.target.value }),
                },
                h('option', { value: '' }, t('modelDefaultOption')),
                ...editModelChoices.map((choice) => h('option', { key: choice.key, value: choice.key }, choice.label)),
              ),
            ),
            h(
              'label',
              { className: 'fq-field' },
              h('span', { className: 'fq-fieldLabel' }, t('permissionLabel')),
              h(
                'select',
                {
                  className: 'fq-select',
                  value: draft.permission,
                  disabled: saving,
                  onChange: (event) => setDraft({ ...draft, permission: event.target.value }),
                },
                h('option', { value: '' }, t('permissionDefaultOption')),
                ...editPermissionOptions.map((option) =>
                  h(
                    'option',
                    {
                      key: option.value,
                      value: option.value,
                      title: option.description || option.name,
                    },
                    ['read-only', 'workspace-write', 'danger-full-access'].includes(option.value)
                      ? permissionName(option.value, t)
                      : option.name || option.value,
                  ),
                ),
              ),
            ),
            saveError ? h('p', { className: 'fq-errorText' }, saveError) : null,
            h(
              'div',
              { className: 'fq-formRow' },
              h(
                Button,
                { variant: 'primary', disabled: saving, onClick: saveEdit },
                saving ? t('needing') : t('saveEdit'),
              ),
              h(
                Button,
                {
                  disabled: saving,
                  onClick: () => {
                    setEditing(false);
                    setDraft(null);
                    setSaveError(null);
                  },
                },
                t('cancel'),
              ),
            ),
          ),
        );
      }

      return h(
        'div',
        { className: 'fq-taskDetail' },
        h('div', { className: 'fq-detailLabel' }, t('promptTitle')),
        failure
          ? h(
              'div',
              null,
              h('p', { className: 'fq-errorText' }, t('loadFailed') + failure),
              h(
                'button',
                { type: 'button', className: 'fq-btn', onClick: () => setAttempt((value) => value + 1) },
                t('retryLoad'),
              ),
            )
          : detail
            ? h('pre', { className: 'fq-pre' }, detail.prompt)
            : h('p', { className: 'fq-muted' }, t('needing')),
        task.modelSelection
          ? h(
              'div',
              { className: 'fq-evidence' },
              h('span', { className: 'fq-detailLabel' }, t('modelLabel')),
              h(
                'code',
                { className: 'fq-mono' },
                task.modelSelection.provider +
                  ' / ' +
                  task.modelSelection.model +
                  (task.modelSelection.reasoningEffort ? ' · ' + task.modelSelection.reasoningEffort : ''),
              ),
            )
          : null,
        task.permission
          ? h(
              'div',
              { className: 'fq-evidence' },
              h('span', { className: 'fq-detailLabel' }, t('permissionLabel')),
              h('span', null, permissionName(task.permission, t)),
            )
          : null,
        task.evidence
          ? h(
              'div',
              { className: 'fq-evidence' },
              h('span', { className: 'fq-detailLabel' }, t('evidence')),
              h('code', { className: 'fq-mono' }, task.evidence),
              h('span', { className: 'fq-detailLabel' }, t('evidenceNote')),
            )
          : null,
        task.dependsOn?.length
          ? h(
              'div',
              { className: 'fq-evidence' },
              h('span', { className: 'fq-detailLabel' }, t('dependenciesLabel')),
              h('code', { className: 'fq-mono' }, task.dependsOn.join(', ')),
            )
          : null,
        task.allowCloud === false
          ? h('div', { className: 'fq-evidence' }, h('span', { className: 'fq-detailLabel' }, t('allowCloudTask')))
          : null,
        task.taskMinutes !== undefined
          ? h(
              'div',
              { className: 'fq-evidence' },
              h('span', { className: 'fq-detailLabel' }, t('taskMinutesOverride')),
              h('span', null, String(task.taskMinutes) + ' 分钟'),
            )
          : null,
        task.noAutoRetry
          ? h('div', { className: 'fq-evidence' }, h('span', { className: 'fq-detailLabel' }, t('noAutoRetryLabel')))
          : null,
        task.conflict
          ? h(
              'div',
              { className: 'fq-blocked', role: 'alert' },
              h(
                'div',
                { className: 'fq-blockedBody' },
                h('strong', null, t('taskConflictLabel')),
                h('pre', { className: 'fq-errorText' }, task.conflict),
              ),
            )
          : null,
        task.suspend
          ? h(
              'div',
              { className: 'fq-blocked', role: 'status' },
              h(
                'div',
                { className: 'fq-blockedBody' },
                h('strong', null, t('suspendReasonLabel') + ' · ' + (task.suspend.reason || '')),
                task.suspend.question
                  ? h(
                      'div',
                      null,
                      h('div', { className: 'fq-detailLabel' }, t('suspendQuestionLabel')),
                      h('pre', { className: 'fq-pre' }, task.suspend.question),
                    )
                  : null,
                task.suspend.message ? h('p', null, task.suspend.message) : null,
                task.suspend.files?.length
                  ? h('p', null, t('residueFiles') + '：' + task.suspend.files.join(', '))
                  : null,
              ),
            )
          : null,
        task.suspendHistory?.length
          ? h(
              'details',
              { className: 'fq-muted' },
              h('summary', null, t('suspendReasonLabel') + ' (' + task.suspendHistory.length + ')'),
              ...task.suspendHistory.map((entry, i) =>
                h(
                  'div',
                  { key: i, style: { overflowWrap: 'anywhere', marginTop: '4px' } },
                  h('span', { className: 'fq-detailLabel' }, (entry.reason || '') + ' · ' + formatDate(entry.at) + ' '),
                  entry.session
                    ? h(
                        'button',
                        { type: 'button', className: 'fq-link', onClick: () => onOpenSession(entry.session) },
                        entry.session,
                      )
                    : null,
                  entry.question ? h('pre', { className: 'fq-pre' }, entry.question) : null,
                ),
              ),
            )
          : null,
        task.state === 'deferred' && !q?.legacy && onRetry
          ? h(
              'div',
              { className: 'fq-confirm', role: 'group', 'aria-label': t('retryWithModel') },
              h('h4', null, t('retryWithModel')),
              h(
                'div',
                { className: 'fq-formRow' },
                h(
                  'select',
                  {
                    className: 'fq-select',
                    style: { maxWidth: '300px' },
                    value: retryModel,
                    disabled: retrying,
                    onChange: (event) => setRetryModel(event.target.value),
                  },
                  h('option', { value: '' }, t('modelDefaultOption')),
                  ...editModelChoices.map((choice) =>
                    h('option', { key: choice.key, value: choice.key }, choice.label),
                  ),
                ),
                h(
                  Button,
                  { variant: 'primary', icon: 'retry', disabled: retrying, onClick: retryWithModel },
                  retrying ? t('needing') : t('retryWithModel'),
                ),
              ),
              retryError ? h('p', { className: 'fq-errorText' }, retryError) : null,
            )
          : null,
        saved ? h('p', { className: 'fq-muted' }, t('editSaved')) : null,
        !history && task.log?.length ? recoveryLog(task.log, t, onOpenSession) : null,
        confirmDelete
          ? h(
              'div',
              { className: 'fq-confirm', role: 'alertdialog', 'aria-label': t('deleteConfirm') },
              h('h4', null, t('deleteConfirm')),
              h('p', null, t('deleteConfirmBody')),
              deleteError ? h('p', { className: 'fq-errorText' }, deleteError) : null,
              h(
                'div',
                { className: 'fq-formRow' },
                h(
                  Button,
                  { variant: 'primary', disabled: deleting, onClick: removeThisTask },
                  deleting ? t('needing') : t('confirmDelete'),
                ),
                h(
                  Button,
                  {
                    disabled: deleting,
                    onClick: () => {
                      setConfirmDelete(false);
                      setDeleteError(null);
                    },
                  },
                  t('cancel'),
                ),
              ),
            )
          : null,
        h(
          'div',
          { className: 'fq-taskFoot' },
          history && history.finished ? h('span', null, t('finishedAt') + ' ' + formatDate(history.finished)) : null,
          editable && detail
            ? h('button', { type: 'button', className: 'fq-link', onClick: beginEdit }, t('supplementPrompt'))
            : null,
          editable && detail
            ? h('button', { type: 'button', className: 'fq-link', onClick: beginEdit }, t('editTask'))
            : null,
          editable && detail
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'fq-link fq-dangerLink',
                  onClick: () => {
                    setConfirmDelete(true);
                    setDeleteError(null);
                  },
                },
                t('deleteTask'),
              )
            : null,
          session
            ? h(
                'button',
                { type: 'button', className: 'fq-link', onClick: () => onOpenSession(session) },
                t('openSession'),
              )
            : null,
        ),
      );
    }

    function modelKeyOf(selection) {
      return selection ? selection.provider + '\u0000' + selection.model : '';
    }

    function QueueSettings({ q, t, pending, run, modelChoices = [], capabilities }) {
      const [draft, setDraft] = useState(() => JSON.parse(JSON.stringify(q.retry)));
      const [conf, setConf] = useState(() => JSON.parse(JSON.stringify(q.confirmation || q.confirmationDefaults)));
      const [un, setUn] = useState(() => JSON.parse(JSON.stringify(q.unattended || q.unattendedDefaults)));
      const [rules, setRules] = useState(q.rules);
      const update = (key, value) => setDraft((old) => ({ ...old, [key]: value }));
      const updateConf = (key, value) => setConf((old) => ({ ...old, [key]: value }));
      const updateUn = (key, value) => setUn((old) => ({ ...old, [key]: value }));
      const toggle = (key, label) =>
        h(
          'label',
          { className: 'fq-formRow' },
          h('input', { type: 'checkbox', checked: draft[key], onChange: (e) => update(key, e.target.checked) }),
          t(label),
        );
      function number(label, value, min, max, onChange) {
        return h(
          'label',
          { key: label, className: 'fq-field' },
          h('span', { className: 'fq-fieldLabel' }, label),
          h('input', {
            className: 'fq-input',
            type: 'number',
            min,
            max,
            step: 1,
            required: true,
            value,
            onChange: (e) => onChange(e.target.value === '' ? '' : Number(e.target.value)),
          }),
        );
      }
      const field = (key, min = 0, max = 50) => number(t(key), draft[key], min, max, (value) => update(key, value));
      const count = Math.min(50, Math.max(0, Number(draft.maxAttempts) || 0));
      const delays = Array.from({ length: count }, (_, i) => draft.delaysSeconds[i] ?? draft.delaysSeconds.at(-1));

      const choicesFor = (current) => {
        const list = Array.isArray(modelChoices) ? modelChoices.slice() : [];
        const key = modelKeyOf(current);
        if (key && !list.some((choice) => choice.key === key))
          list.push({
            key,
            label: current.provider + ' · ' + current.model,
            selection: current,
          });
        return list;
      };
      function fallbackSelection(key, old) {
        if (!key) return old || null;
        const choice = choicesFor(old).find((item) => item.key === key);
        return choice ? choice.selection : old;
      }
      function updateFallback(index, patch) {
        setUn((oldState) => {
          const list = oldState.fallbacks.slice();
          list[index] = { ...list[index], ...patch };
          return { ...oldState, fallbacks: list };
        });
      }
      function moveFallback(index, delta) {
        setUn((oldState) => {
          const list = oldState.fallbacks.slice();
          const target = index + delta;
          if (target < 0 || target >= list.length) return oldState;
          [list[index], list[target]] = [list[target], list[index]];
          return { ...oldState, fallbacks: list };
        });
      }
      function addFallback() {
        const first = Array.isArray(modelChoices) && modelChoices[0] ? modelChoices[0].selection : null;
        setUn((oldState) => ({
          ...oldState,
          fallbacks: [...oldState.fallbacks, { modelSelection: first, remote: true, attempts: 1, minutes: 0 }],
        }));
      }
      function removeFallback(index) {
        setUn((oldState) => ({ ...oldState, fallbacks: oldState.fallbacks.filter((_, i) => i !== index) }));
      }

      function save(e) {
        e.preventDefault();
        const retry = draft.enabled
          ? {
              ...draft,
              delaysSeconds: delays.length ? delays : q.retry.delaysSeconds,
              maxSessionReplacements: draft.autoReplaceSession
                ? draft.maxSessionReplacements
                : q.retry.maxSessionReplacements,
            }
          : { ...q.retry, enabled: false, idleTimeoutMinutes: draft.idleTimeoutMinutes };
        const confirmation = {
          enabled: Boolean(conf.enabled),
          formatTolerance: Boolean(conf.formatTolerance),
          timeoutSeconds: Number(conf.timeoutSeconds),
          maxAttempts: Number(conf.maxAttempts),
        };
        const unattended = {
          enabled: Boolean(un.enabled),
          onFailure: un.onFailure,
          sessionMinutes: Number(un.sessionMinutes),
          taskMinutes: Number(un.taskMinutes),
          inputMinutes: Number(un.inputMinutes),
          sameErrorLimit: Number(un.sameErrorLimit),
          primary: { attempts: Number(un.primary.attempts), minutes: Number(un.primary.minutes) },
          fallbacks: (un.fallbacks || []).map((fb) => ({
            modelSelection: fb.modelSelection
              ? {
                  provider: fb.modelSelection.provider,
                  model: fb.modelSelection.model,
                  ...(fb.modelSelection.reasoningEffort ? { reasoningEffort: fb.modelSelection.reasoningEffort } : {}),
                }
              : undefined,
            remote: fb.remote !== false,
            attempts: Number(fb.attempts),
            minutes: Number(fb.minutes),
          })),
          allowCloud: Boolean(un.allowCloud),
          dailyCloudLimit: Number(un.dailyCloudLimit),
          consecutiveFailures: Number(un.consecutiveFailures),
        };
        run('settings', undefined, t('settingsSaved'), {
          settings: { retry, rules, confirmation, unattended },
        });
      }

      const onFailureText = (value) =>
        value === 'stop' ? t('onFailureStop') : value === 'defer' ? t('onFailureDefer') : t('onFailureFallback');
      const previewLines = [
        t('effectiveScopeFrozen'),
        t('effectiveScopeImmediate'),
        un.enabled
          ? '无人值守：' +
            onFailureText(un.onFailure) +
            ' · 主阶段 ' +
            un.primary.attempts +
            ' 次/' +
            un.primary.minutes +
            ' 分 · 备用阶段 ' +
            (un.fallbacks?.length || 0) +
            ' 个' +
            (un.allowCloud ? ' · 已授权云端，日限额 ' + un.dailyCloudLimit : ' · 未授权云端') +
            ' · 单会话 ' +
            un.sessionMinutes +
            ' 分 · 任务 ' +
            un.taskMinutes +
            ' 分 · 输入 ' +
            un.inputMinutes +
            ' 分 · 同错 ' +
            un.sameErrorLimit +
            ' 次 · 连续失败 ' +
            un.consecutiveFailures +
            ' 个触发健康检查'
          : '无人值守未启用：沿用失败后自动重试（或人工处理）。',
        conf.enabled
          ? '补询：开启 · ' +
            conf.timeoutSeconds +
            ' 秒 · 每次最多 ' +
            conf.maxAttempts +
            ' 次 · ' +
            (conf.formatTolerance ? '格式容错' : '严格匹配')
          : '补询：关闭。',
        draft.enabled ? '自动重试：开启 · 最多 ' + draft.maxAttempts + ' 次' : '自动重试：关闭（不自动重派或接管）。',
        t('effectiveScopeDeps'),
      ];
      const capLine = capabilities
        ? t('capabilityTitle') +
          '：' +
          t('capabilityCancel') +
          (capabilities.hostCancel ? ' ✓' : ' ✗') +
          ' · ' +
          t('capabilityState') +
          (capabilities.hostState ? ' ✓' : ' ✗') +
          ' · ' +
          t('capabilityTools') +
          (q.confirm?.toolsMode === 'prompt-only' ? '（' + t('capabilityPromptOnly') + '）' : ' ✓') +
          ' · ' +
          t('capabilityProtocol') +
          (capabilities.persistentCompactionProtocol ? ' ✓' : ' ✗') +
          ' · ' +
          t('capabilityBilling') +
          '（' +
          t('capabilityCountOnly') +
          '）'
        : null;

      const fallbackRows = (un.fallbacks || []).map((fb, index) =>
        h(
          'div',
          { key: 'fallback-' + index, className: 'fq-fallback' },
          h(
            'div',
            { className: 'fq-fields' },
            h(
              'label',
              { className: 'fq-field' },
              h('span', { className: 'fq-fieldLabel' }, t('fallbackModel')),
              h(
                'select',
                {
                  className: 'fq-select',
                  value: modelKeyOf(fb.modelSelection),
                  onChange: (e) =>
                    updateFallback(index, { modelSelection: fallbackSelection(e.target.value, fb.modelSelection) }),
                },
                h('option', { value: '' }, t('modelDefaultOption')),
                ...choicesFor(fb.modelSelection).map((choice) =>
                  h('option', { key: choice.key, value: choice.key }, choice.label),
                ),
              ),
            ),
            number(t('fallbackAttempts'), fb.attempts, 1, 50, (value) => updateFallback(index, { attempts: value })),
            number(t('fallbackMinutes'), fb.minutes, 0, 10080, (value) => updateFallback(index, { minutes: value })),
          ),
          h(
            'div',
            { className: 'fq-formRow' },
            h(
              'label',
              { className: 'fq-formRow' },
              h('input', {
                type: 'checkbox',
                checked: fb.remote !== false,
                onChange: (e) => updateFallback(index, { remote: e.target.checked }),
              }),
              t('fallbackRemote'),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'fq-link',
                disabled: !!pending || index === 0,
                onClick: () => moveFallback(index, -1),
              },
              t('moveUp'),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'fq-link',
                disabled: !!pending || index === (un.fallbacks || []).length - 1,
                onClick: () => moveFallback(index, 1),
              },
              t('moveDown'),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'fq-link fq-dangerLink',
                disabled: !!pending,
                onClick: () => removeFallback(index),
              },
              t('removeFallback'),
            ),
          ),
        ),
      );

      return h(
        'details',
        { className: 'fq-card' },
        h(
          'summary',
          { className: 'fq-summary' },
          h('span', null, t('settingsTitle')),
          h(
            'span',
            { className: 'fq-muted' },
            (q.unattended?.enabled ? t('unattendedTitle') + ' · ' : '') +
              (q.retry.enabled && q.retry.maxAttempts
                ? t('maxAttempts') + ' · ' + q.retry.maxAttempts
                : t('disabledRetry')) +
              (q.confirmation?.enabled ? ' · ' + t('confirmationTitle') : ''),
          ),
          h(Icon, { name: 'chevron', className: 'fq-chev' }),
        ),
        h(
          'form',
          { className: 'fq-form', style: { marginTop: '14px' }, onSubmit: save },
          h(
            'label',
            { className: 'fq-field' },
            h('span', { className: 'fq-fieldLabel' }, t('rulesTitle')),
            h('textarea', {
              className: 'fq-textarea',
              maxLength: 8000,
              value: rules,
              onChange: (e) => setRules(e.target.value),
              placeholder: t('rulesHint'),
            }),
          ),
          h('strong', null, t('autoRetryLabel')),
          toggle('enabled', 'autoRetryLabel'),
          draft.enabled
            ? h(
                'div',
                { className: 'fq-form' },
                h('div', { className: 'fq-fields' }, field('maxAttempts'), field('maxSameSessionFailures')),
                count
                  ? h(
                      'div',
                      { className: 'fq-fields' },
                      ...delays.map((value, i) =>
                        number(t('delaySeconds').replace('#', String(i + 1)), value, 1, 86400, (v) => {
                          const next = delays.slice();
                          next[i] = v;
                          update('delaysSeconds', next);
                        }),
                      ),
                    )
                  : null,
                toggle('autoReplaceSession', 'autoReplaceLabel'),
                draft.autoReplaceSession ? field('maxSessionReplacements') : null,
              )
            : null,
          field('idleTimeoutMinutes', 0, 1440),
          h('span', { className: 'fq-fieldHint' }, t('settingsHint')),

          h('hr', { className: 'fq-sep' }),
          h('strong', null, t('confirmationTitle')),
          h(
            'label',
            { className: 'fq-formRow' },
            h('input', {
              type: 'checkbox',
              checked: Boolean(conf.enabled),
              onChange: (e) => updateConf('enabled', e.target.checked),
            }),
            t('confirmationEnabled'),
          ),
          h(
            'label',
            { className: 'fq-formRow' },
            h('input', {
              type: 'checkbox',
              checked: Boolean(conf.formatTolerance),
              onChange: (e) => updateConf('formatTolerance', e.target.checked),
            }),
            t('formatToleranceLabel'),
          ),
          h(
            'div',
            { className: 'fq-fields' },
            number(t('confirmationTimeout'), conf.timeoutSeconds, 0, 3600, (v) => updateConf('timeoutSeconds', v)),
            number(t('confirmationMaxAttempts'), conf.maxAttempts, 0, 1, (v) => updateConf('maxAttempts', v)),
          ),
          h('span', { className: 'fq-fieldHint' }, t('confirmationMaxHint')),
          h('span', { className: 'fq-fieldHint' }, t('confirmationFrozenHint')),
          q.confirm?.status
            ? h(
                'div',
                { className: 'fq-notice fq-notice--info' },
                h(
                  'div',
                  { className: 'fq-noticeBody' },
                  h(
                    'div',
                    { className: 'fq-noticeText' },
                    t('phaseConfirming') +
                      ' · ' +
                      t('confirmUsedLabel') +
                      ' ' +
                      q.confirm.used +
                      '/' +
                      q.confirm.maxAttempts +
                      ' · ' +
                      (q.confirm.toolsMode === 'enforced' ? t('confirmToolsEnforced') : t('confirmToolsPromptOnly')),
                  ),
                ),
              )
            : null,
          q.confirm?.toolsMode === 'prompt-only'
            ? h('span', { className: 'fq-fieldHint' }, t('confirmationPromptOnly'))
            : null,

          h('hr', { className: 'fq-sep' }),
          h('strong', null, t('unattendedTitle')),
          h(
            'label',
            { className: 'fq-formRow' },
            h('input', {
              type: 'checkbox',
              checked: Boolean(un.enabled),
              onChange: (e) => updateUn('enabled', e.target.checked),
            }),
            t('unattendedEnabled'),
          ),
          h('span', { className: 'fq-fieldHint' }, t('policyExclusive')),
          un.enabled
            ? h(
                'div',
                { className: 'fq-form' },
                h(
                  'div',
                  { className: 'fq-notice fq-notice--info' },
                  h(
                    'div',
                    { className: 'fq-noticeBody' },
                    h('strong', { className: 'fq-noticeText' }, t('dependsWarningTitle')),
                    h('span', { className: 'fq-fieldHint' }, t('dependsWarningBody')),
                  ),
                ),
                h(
                  'label',
                  { className: 'fq-field' },
                  h('span', { className: 'fq-fieldLabel' }, t('onFailureLabel')),
                  h(
                    'select',
                    {
                      className: 'fq-select',
                      value: un.onFailure,
                      onChange: (e) => updateUn('onFailure', e.target.value),
                    },
                    h('option', { value: 'stop' }, t('onFailureStop')),
                    h('option', { value: 'defer' }, t('onFailureDefer')),
                    h('option', { value: 'fallback_then_defer' }, t('onFailureFallback')),
                  ),
                ),
                h(
                  'div',
                  { className: 'fq-fields' },
                  number(t('sessionMinutes'), un.sessionMinutes, 0, 10080, (v) => updateUn('sessionMinutes', v)),
                  number(t('taskMinutes'), un.taskMinutes, 0, 10080, (v) => updateUn('taskMinutes', v)),
                  number(t('inputMinutes'), un.inputMinutes, 0, 10080, (v) => updateUn('inputMinutes', v)),
                  number(t('sameErrorLimit'), un.sameErrorLimit, 1, 50, (v) => updateUn('sameErrorLimit', v)),
                  number(t('consecutiveFailures'), un.consecutiveFailures, 1, 100, (v) =>
                    updateUn('consecutiveFailures', v),
                  ),
                ),
                h('strong', null, t('primaryTitle')),
                h(
                  'div',
                  { className: 'fq-fields' },
                  number(t('primaryAttempts'), un.primary.attempts, 1, 50, (v) =>
                    updateUn('primary', { ...un.primary, attempts: v }),
                  ),
                  number(t('primaryMinutes'), un.primary.minutes, 0, 10080, (v) =>
                    updateUn('primary', { ...un.primary, minutes: v }),
                  ),
                ),
                h('strong', null, t('fallbacksTitle')),
                ...fallbackRows,
                (un.fallbacks || []).length ? null : h('span', { className: 'fq-fieldHint' }, t('fallbackEmpty')),
                h(Button, { icon: 'plus', disabled: !!pending, onClick: addFallback }, t('addFallback')),
                h(
                  'label',
                  { className: 'fq-formRow' },
                  h('input', {
                    type: 'checkbox',
                    checked: Boolean(un.allowCloud),
                    onChange: (e) => updateUn('allowCloud', e.target.checked),
                  }),
                  t('allowCloudLabel'),
                ),
                h('span', { className: 'fq-fieldHint' }, t('allowCloudHint')),
                h(
                  'div',
                  { className: 'fq-fields' },
                  number(t('dailyCloudLimit'), un.dailyCloudLimit, 0, 100000, (v) => updateUn('dailyCloudLimit', v)),
                ),
                h('span', { className: 'fq-fieldHint' }, t('dailyCloudLimitHint')),
              )
            : null,

          h('hr', { className: 'fq-sep' }),
          h(
            'div',
            { className: 'fq-scope' },
            h('strong', null, t('effectiveScopeTitle')),
            ...previewLines.map((line, i) => h('div', { key: i, className: 'fq-fieldHint' }, line)),
            capLine ? h('div', { className: 'fq-fieldHint' }, capLine) : null,
          ),
          h(
            'div',
            { className: 'fq-formRow' },
            h(Button, { type: 'submit', variant: 'primary', disabled: !!pending }, t('saveSettings')),
            h(Button, { disabled: !!pending, onClick: () => setDraft(q.retryDefaults) }, t('resetRetry')),
            h(
              Button,
              {
                variant: 'quiet',
                disabled: !!pending,
                onClick: () => {
                  setDraft(JSON.parse(JSON.stringify(q.retry)));
                  setConf(JSON.parse(JSON.stringify(q.confirmation || q.confirmationDefaults)));
                  setUn(JSON.parse(JSON.stringify(q.unattended || q.unattendedDefaults)));
                  setRules(q.rules);
                },
              },
              t('undoSettings'),
            ),
          ),
        ),
      );
    }

    function parseDeps(raw) {
      const list = String(raw || '')
        .split(/[,，\s]+/)
        .map((item) => item.trim())
        .filter(Boolean);
      return [...new Set(list)];
    }

    function TaskForm({ t, modelChoices, permissionOptions, pending, run, afterId, onClose }) {
      const [draft, setDraft] = useState({});
      const bind = (key) => ({
        value: draft[key] || '',
        onChange: (e) => {
          const value = e.target.value;
          setDraft((old) => ({ ...old, [key]: value }));
        },
      });
      const field = (key, label, options = {}, tag = 'input') =>
        h(
          'label',
          { className: 'fq-field' },
          h('span', { className: 'fq-fieldLabel' }, t(label)),
          h(tag, { className: tag === 'input' ? 'fq-input' : 'fq-textarea', ...bind(key), ...options }),
        );
      const select = (key, label, defaultLabel, choices) =>
        h(
          'label',
          { className: 'fq-field' },
          h('span', { className: 'fq-fieldLabel' }, t(label)),
          h(
            'select',
            { className: 'fq-select', ...bind(key) },
            h('option', { value: '' }, t(defaultLabel)),
            ...choices.map((item) => h('option', { key: item.key, value: item.key }, item.label)),
          ),
        );
      const check = (key, label, hint) =>
        h(
          'label',
          { className: 'fq-formRow' },
          h('input', {
            type: 'checkbox',
            checked: Boolean(draft[key]),
            onChange: (e) => setDraft((old) => ({ ...old, [key]: e.target.checked })),
          }),
          h('span', { className: 'fq-fieldLabel' }, t(label)),
          hint ? h('span', { className: 'fq-fieldHint' }, t(hint)) : null,
        );
      async function submit(e) {
        e.preventDefault();
        const task = { id: draft.id.trim(), prompt: draft.prompt.trim() };
        for (const key of ['title', 'evidence', 'permission']) if (draft[key]?.trim()) task[key] = draft[key].trim();
        if (draft.model) task.modelSelection = modelChoices.find((m) => m.key === draft.model)?.selection;
        const deps = parseDeps(draft.dependsOn);
        if (deps.length) task.dependsOn = deps;
        if (draft.denyCloud) task.allowCloud = false;
        if (draft.taskMinutes !== undefined && String(draft.taskMinutes).trim() !== '')
          task.taskMinutes = Number(draft.taskMinutes);
        if (draft.noAutoRetry) task.noAutoRetry = true;
        if (await run('add', undefined, afterId ? t('inserted') : t('addSuccess'), { task, afterId })) {
          setDraft({});
          onClose?.();
        }
      }
      return h(
        'form',
        { className: 'fq-form', onSubmit: submit },
        afterId ? h('strong', null, t('insertAfter') + ' · ' + afterId) : null,
        h(
          'div',
          { className: 'fq-fields' },
          field('id', 'addIdLabel', {
            required: true,
            maxLength: 48,
            pattern: '[A-Za-z0-9_\\x2d]{1,48}',
            placeholder: 'MAP',
            title: t('addIdHint'),
            autoFocus: !!afterId,
          }),
          field('title', 'editTitleLabel', { maxLength: 70, placeholder: t('titleHint') }),
        ),
        field(
          'prompt',
          'addPromptLabel',
          { required: true, maxLength: 12000, placeholder: t('addPromptHint') },
          'textarea',
        ),
        field('evidence', 'evidence', { placeholder: t('evidenceHint') }),
        h(
          'label',
          { className: 'fq-field' },
          h('span', { className: 'fq-fieldLabel' }, t('dependsLabel')),
          h('input', { className: 'fq-input', placeholder: 'T27,T28', ...bind('dependsOn') }),
          h('span', { className: 'fq-fieldHint' }, t('dependsHint')),
        ),
        h(
          'div',
          { className: 'fq-fields' },
          select('model', 'modelLabel', 'modelDefaultOption', modelChoices),
          select(
            'permission',
            'permissionLabel',
            'permissionDefaultOption',
            permissionOptions.map((o) => ({
              key: o.value,
              label: ['read-only', 'workspace-write', 'danger-full-access'].includes(o.value)
                ? permissionName(o.value, t)
                : o.name,
            })),
          ),
          h(
            'label',
            { className: 'fq-field' },
            h('span', { className: 'fq-fieldLabel' }, t('taskMinutesOverride')),
            h('input', {
              className: 'fq-input',
              type: 'number',
              min: 0,
              max: 10080,
              step: 1,
              value: draft.taskMinutes ?? '',
              onChange: (e) => setDraft((old) => ({ ...old, taskMinutes: e.target.value })),
            }),
          ),
        ),
        check('denyCloud', 'allowCloudTask', 'allowCloudTaskHint'),
        check('noAutoRetry', 'noAutoRetryLabel', 'noAutoRetryHint'),
        h(
          'div',
          { className: 'fq-formRow' },
          h(
            Button,
            { type: 'submit', variant: 'primary', icon: 'plus', disabled: !!pending },
            pending === 'add' ? t('needing') : afterId ? t('insertTask') : t('addTask'),
          ),
          onClose ? h(Button, { onClick: onClose, disabled: !!pending }, t('cancel')) : null,
        ),
      );
    }

    function TaskRow({
      onInsert,
      insertForm,
      task,
      index,
      state,
      history,
      q,
      workspaceId,
      t,
      expanded,
      onToggle,
      onOpenSession,
      modelChoices,
      permissionOptions,
      onChanged,
      selectedForRetry,
      onSelectRetry,
      onRetry,
      retryPending,
    }) {
      const stateName = task.state || state || (history ? 'done' : 'pending');
      const label = t(
        {
          done: 'taskStateDone',
          running: 'taskStateRunning',
          confirming: 'taskStateConfirming',
          recovering: 'taskStateRecovering',
          deferred: 'taskStateDeferred',
          waiting_dependency: 'taskStateWaiting',
          pending: 'taskStatePending',
        }[stateName] || 'taskStatePending',
      );
      const rowState =
        stateName === 'done'
          ? 'done'
          : ['running', 'confirming', 'recovering'].includes(stateName)
            ? 'active'
            : 'upcoming';
      const editable =
        !q.legacy &&
        (stateName === 'deferred' ||
          ((stateName === 'pending' || stateName === 'waiting_dependency') && true) ||
          (index === q.cursor &&
            (q.phase === 'blocked' || q.phase === 'halted' || (q.phase === 'ready' && !q.enabled))));
      let session = null;
      if (index === q.cursor) session = q.session || task.suspend?.session || null;
      else if (history) session = history.session;
      else if (task.suspend?.session) session = task.suspend.session;
      const stage = task.plan?.stage;
      const subParts = [task.id];
      if (task.evidence) subParts.push(task.evidence);
      if (task.dependsOn?.length) subParts.push(t('dependenciesLabel') + ': ' + task.dependsOn.join(','));
      const metaParts = [];
      if (stage) {
        metaParts.push(
          t('stageLabel') +
            ': ' +
            stage.label +
            ' ' +
            (stage.attemptsUsed || 0) +
            '/' +
            stage.attempts +
            ' · ' +
            (stage.modelSelection
              ? stage.modelSelection.provider + ' / ' + stage.modelSelection.model
              : t('defaultStage')),
        );
      }
      if (task.actualModel)
        metaParts.push(t('actualModelLabel') + ': ' + task.actualModel.provider + ' / ' + task.actualModel.model);
      if (task.elapsedMs) metaParts.push(t('elapsedLabel') + ': ' + formatDuration(task.elapsedMs));
      if (stateName === 'deferred' && task.suspend?.reason)
        metaParts.push(t('suspendReasonLabel') + ': ' + task.suspend.reason);
      if (stateName === 'running' && task.nextAction) metaParts.push(t('nextActionLabel') + ': ' + task.nextAction);
      if (task.takeovers) metaParts.push(t('takeoversLabel') + ': ' + task.takeovers);
      const canSelect = stateName === 'deferred' && Boolean(onSelectRetry);
      return h(
        'li',
        { className: 'fq-task fq-task--' + rowState },
        h(
          'div',
          { className: 'fq-taskRow' },
          canSelect
            ? h('input', {
                type: 'checkbox',
                'aria-label': t('selectForRetry') + ' ' + task.id,
                checked: Boolean(selectedForRetry),
                onChange: (e) => onSelectRetry(task.id, e.target.checked),
              })
            : null,
          h(
            'button',
            {
              type: 'button',
              className: 'fq-taskToggle',
              'aria-expanded': expanded ? 'true' : 'false',
              onClick: () => onToggle(task.id),
            },
            h(
              'span',
              { className: 'fq-taskIndex', 'aria-hidden': true },
              stateName === 'done' ? h(Icon, { name: 'check', size: 14 }) : String(index + 1).padStart(2, '0'),
            ),
            h(
              'span',
              { className: 'fq-taskText' },
              h('span', { className: 'fq-taskTitle' }, task.title || task.id),
              h('span', { className: 'fq-taskSub' }, subParts.join(' · ')),
              metaParts.length ? h('span', { className: 'fq-taskSub' }, metaParts.join(' · ')) : null,
              task.suspend?.question
                ? h('span', { className: 'fq-taskSub' }, t('suspendQuestionLabel') + ': ' + task.suspend.question)
                : null,
              task.conflict ? h('span', { className: 'fq-taskSub fq-errorText' }, t('taskConflictLabel')) : null,
            ),
            h('span', { className: 'fq-taskState' }, label),
            h(Icon, { name: 'chevron', size: 14, className: 'fq-chev' }),
          ),
          onInsert
            ? h(
                Button,
                { icon: 'plus', variant: 'quiet', onClick: onInsert, 'aria-label': t('insertAfter') + ' ' + task.id },
                t('insertTask'),
              )
            : null,
        ),
        insertForm,
        expanded && history ? recoveryLog(history.log, t, onOpenSession) : null,
        expanded
          ? h(TaskDetail, {
              workspaceId,
              index,
              task,
              q,
              t,
              history,
              session,
              onOpenSession,
              editable,
              modelChoices,
              permissionOptions,
              onChanged,
              onRetry,
              retryPending,
            })
          : null,
      );
    }

    function FlowQueuePage(props) {
      const { t } = props;
      const [selectedId, setSelectedId] = useState(() => {
        try {
          return window.localStorage.getItem(STORAGE_KEY) || '';
        } catch {
          return '';
        }
      });
      const [refreshTick, setRefreshTick] = useState(0);
      const { snapshot, failure, loading } = useFlowSnapshot(refreshTick);
      const [notice, setNotice] = useState(null);
      const [pending, setPending] = useState(null);
      const [confirm, setConfirm] = useState(null);
      const [selectedRetry, setSelectedRetry] = useState([]);
      const [entryTab, setEntryTab] = useState('add');
      const [taskFilter, setTaskFilter] = useState('all');
      const [planText, setPlanText] = useState('');
      const [insertId, setInsertId] = useState(null);
      const [expandedTask, setExpandedTask] = useState(null);
      const [modelCatalog, setModelCatalog] = useState(null);
      const [permissionCatalog, setPermissionCatalog] = useState(null);

      useEffect(() => {
        let alive = true;
        const controller = new AbortController();
        requestJson(apiPath('catalog'), { signal: controller.signal })
          .then((body) => {
            if (!alive) return;
            setModelCatalog(body.models);
            setPermissionCatalog(body.permissions);
          })
          .catch(() => {});
        return () => {
          alive = false;
          controller.abort();
        };
      }, []);

      const modelChoices = [];
      if (modelCatalog && Array.isArray(modelCatalog.groups)) {
        for (const group of modelCatalog.groups) {
          for (const model of group.models || []) {
            modelChoices.push({
              key: group.id + '\u0000' + model.id,
              label: (group.name || group.id) + ' · ' + (model.name || model.id),
              selection: {
                provider: group.id,
                model: model.id,
                ...(model.reasoning && model.reasoning.defaultEffort
                  ? { reasoningEffort: model.reasoning.defaultEffort }
                  : {}),
              },
            });
          }
        }
      }
      const catalogPermissions =
        permissionCatalog && Array.isArray(permissionCatalog.options) ? permissionCatalog.options : null;
      const permissionOptions =
        catalogPermissions && catalogPermissions.length
          ? catalogPermissions
          : [
              { value: 'read-only', name: t('permReadOnly') },
              { value: 'workspace-write', name: t('permWorkspace') },
              { value: 'danger-full-access', name: t('permFull') },
            ];

      const workspaces = snapshot && Array.isArray(snapshot.workspaces) ? snapshot.workspaces : [];
      const selected =
        workspaces.find((w) => w.id === selectedId) ||
        workspaces.find((w) => w.queue || w.isExternal) ||
        workspaces[0] ||
        null;
      const q = selected && selected.queue ? selected.queue : null;
      const current = q && q.cursor < q.total ? q.tasks[q.cursor] : null;
      const canReset = Boolean(
        q && !q.enabled && !['creating', 'running', 'recovering', 'replacing'].includes(q.phase),
      );
      const canAdd = Boolean(selected && !selected.isExternal && !selected.readError && !q?.legacy);
      const queueModelValue =
        q && q.modelSelection ? q.modelSelection.provider + '\u0000' + q.modelSelection.model : '';
      const queueModelChoices = modelChoices.map((choice) =>
        queueModelValue && choice.key === queueModelValue ? { ...choice, selection: q.modelSelection } : choice,
      );
      if (queueModelValue && !queueModelChoices.some((choice) => choice.key === queueModelValue)) {
        queueModelChoices.push({
          key: queueModelValue,
          label: q.modelSelection.provider + ' · ' + q.modelSelection.model,
          selection: q.modelSelection,
        });
      }

      useEffect(() => {
        setNotice(null);
        setConfirm(null);
        setExpandedTask(null);
        setEntryTab('add');
        setInsertId(null);
        setPlanText('');
        setTaskFilter('all');
        setSelectedRetry([]);
      }, [selected && selected.id]);

      useEffect(() => {
        const currentTask = q && q.cursor < q.total ? q.tasks[q.cursor] : null;
        const retryable = Boolean(
          q &&
            !q.legacy &&
            ((['blocked', 'retry_wait', 'halted'].includes(q.phase) && !(q.pause && q.pause.kind === 'safety')) ||
              currentTask?.state === 'deferred'),
        );
        if (['retry', 'replace'].includes(confirm) && !retryable) setConfirm(null);
        if (confirm === 'replace' && q && !(q.session && ['blocked', 'retry_wait'].includes(q.phase))) setConfirm(null);
        if (confirm === 'reset' && !canReset) setConfirm(null);
      }, [confirm, q && q.phase, q && q.enabled, canReset, q]);

      async function run(key, input, successText, extra) {
        if (!selected || pending) return;
        setPending(key);
        setNotice(null);
        try {
          const body = await requestJson(apiPath('command'), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(extra ? { workspaceId: selected.id, ...extra } : { workspaceId: selected.id, input }),
          });
          setNotice({ kind: 'success', text: successText || t('actionDone'), detail: body.text });
          if (key === 'load') setPlanText('');
          if (key === 'add') setTaskFilter('all');
          if (key === 'reset') setInsertId(null);
          setConfirm(null);
          return true;
        } catch (error) {
          setNotice({ kind: 'error', text: String(error && error.message ? error.message : error) });
        } finally {
          setPending(null);
          setRefreshTick((value) => value + 1);
        }
      }

      async function retrySelected(ids, modelSelection) {
        if (!selected || pending) return false;
        setPending('retry-batch');
        setNotice(null);
        try {
          const payload = { workspaceId: selected.id, ids };
          if (modelSelection) payload.modelSelection = modelSelection;
          const body = await requestJson(apiPath('retry'), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          });
          setNotice({ kind: 'success', text: t('batchRetrySuccess'), detail: body.text });
          setSelectedRetry([]);
          setConfirm(null);
          return true;
        } catch (error) {
          const text = String(error && error.message ? error.message : error);
          setNotice({ kind: 'error', text });
          throw error;
        } finally {
          setPending(null);
          setRefreshTick((value) => value + 1);
        }
      }

      async function changeQueueModel(value) {
        if (!selected || !q || pending) return;
        const choice = queueModelChoices.find((choice) => choice.key === value);
        setPending('queue-model');
        setNotice(null);
        try {
          const body = await requestJson(apiPath('queue-model'), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ workspaceId: selected.id, modelSelection: choice ? choice.selection : null }),
          });
          setNotice({ kind: 'success', text: t('queueModelSaved'), detail: body.text });
          setRefreshTick((value) => value + 1);
        } catch (error) {
          setNotice({ kind: 'error', text: String(error && error.message ? error.message : error) });
        } finally {
          setPending(null);
        }
      }

      function chooseWorkspace(id) {
        if (pending) return;
        setSelectedId(id);
        try {
          window.localStorage.setItem(STORAGE_KEY, id);
        } catch {}
      }

      function tryOpenSession(sessionId) {
        if (!sessionId) return;
        let opened = false;
        try {
          opened = props.openSession(sessionId);
        } catch {
          opened = false;
        }
        if (!opened) setNotice({ kind: 'error', text: t('openSessionFailed') });
      }

      function submitPlan() {
        if (pending) return;
        const text = planText.trim();
        if (!text) {
          setNotice({ kind: 'error', text: t('planRequired') });
          return;
        }
        try {
          JSON.parse(text);
        } catch (error) {
          setNotice({
            kind: 'error',
            text: t('jsonInvalid') + ' ' + String(error && error.message ? error.message : error),
          });
          return;
        }
        run('load', 'load ' + text, t('loadSuccess'));
      }

      const taskFormProps = { t, modelChoices, permissionOptions, pending, run };
      const sideItems = workspaces.map((workspace) => {
        const isActive = Boolean(selected && workspace.id === selected.id);
        const qq = workspace.queue;
        let meta;
        if (workspace.isExternal) meta = t('externalBadge');
        else if (!qq) meta = t('noQueue');
        else meta = qq.completed + '/' + qq.total;
        return h(
          'button',
          {
            key: workspace.id,
            type: 'button',
            className: 'fq-ws',
            'aria-current': isActive ? 'page' : undefined,
            'aria-label': (workspace.title || workspace.path) + ' — ' + phaseLabel(workspace, t),
            disabled: Boolean(pending),
            title: workspace.path,
            onClick: () => chooseWorkspace(workspace.id),
          },
          h('span', { className: 'fq-wsDot', 'data-tone': phaseTone(workspace), 'aria-hidden': true }),
          h(
            'span',
            { className: 'fq-wsCopy' },
            h('span', { className: 'fq-wsTitle' }, workspace.title || workspace.path),
            h('span', { className: 'fq-wsPath' }, workspace.path),
          ),
          h('span', { className: 'fq-wsMeta' }, meta),
        );
      });

      let mainContent = null;
      if (!snapshot) {
        mainContent = h(
          'section',
          { className: 'fq-card fq-workspaceEmpty' },
          h('div', null, loading ? t('refreshing') : t('loadFailed') + (failure || '')),
        );
      } else if (!selected) {
        mainContent = h('section', { className: 'fq-card fq-workspaceEmpty' }, h('p', null, t('noWorkspaces')));
      } else if (selected.isExternal) {
        const ext = selected.external || {};
        mainContent = h(
          'section',
          { className: 'fq-card' },
          h(
            'div',
            { className: 'fq-badges' },
            h('span', { className: 'fq-badge fq-badge--brand' }, t('externalBadge')),
          ),
          h('h2', { className: 'fq-headline' }, t('externalTitle')),
          h('p', { className: 'fq-sub' }, t('externalBody')),
          ext.error ? h('p', { className: 'fq-muted' }, t('externalReadFailed') + ext.error) : null,
          h(
            'dl',
            { className: 'fq-facts' },
            h('div', { className: 'fq-fact' }, h('dt', null, t('externalItem')), h('dd', null, ext.item || '—')),
            h('div', { className: 'fq-fact' }, h('dt', null, t('externalPhase')), h('dd', null, ext.phase || '—')),
            h(
              'div',
              { className: 'fq-fact' },
              h('dt', null, t('externalSession')),
              h(
                'dd',
                null,
                ext.session
                  ? h(
                      'span',
                      { className: 'fq-sessionRow' },
                      h('span', { className: 'fq-mono' }, ext.session),
                      h(
                        'button',
                        { type: 'button', className: 'fq-link', onClick: () => tryOpenSession(ext.session) },
                        t('openSession'),
                      ),
                    )
                  : '—',
              ),
            ),
          ),
        );
      } else if (selected.readError) {
        mainContent = h(
          'section',
          { className: 'fq-card' },
          h('h2', { className: 'fq-headline' }, t('readErrorTitle')),
          h('pre', { className: 'fq-errorText' }, selected.readError),
          h('p', { className: 'fq-muted' }, '~/.dsh/flow-queue'),
        );
      } else if (!q) {
        mainContent = h(
          'section',
          { className: 'fq-card' },
          h('div', { className: 'fq-emptyIcon', 'aria-hidden': true }, h(Icon, { name: 'queue', size: 24 })),
          h('h2', { className: 'fq-headline' }, t('headlineEmpty')),
          h('p', { className: 'fq-sub' }, t('emptyHint')),
          h(
            'div',
            { className: 'fq-tabRow', role: 'tablist', 'aria-label': t('headlineEmpty') },
            h(
              'button',
              {
                type: 'button',
                role: 'tab',
                className: 'fq-tab',
                'aria-selected': entryTab === 'add' ? 'true' : 'false',
                onClick: () => setEntryTab('add'),
              },
              t('tabAdd'),
            ),
            h(
              'button',
              {
                type: 'button',
                role: 'tab',
                className: 'fq-tab',
                'aria-selected': entryTab === 'plan' ? 'true' : 'false',
                onClick: () => setEntryTab('plan'),
              },
              t('tabPlan'),
            ),
          ),
          entryTab === 'plan'
            ? h(
                'div',
                { className: 'fq-form' },
                h(
                  'label',
                  { className: 'fq-field', htmlFor: 'fq-plan-json' },
                  h('span', { className: 'fq-fieldLabel' }, t('planLabel')),
                  h('span', { className: 'fq-fieldHint' }, t('planHint')),
                  h('textarea', {
                    id: 'fq-plan-json',
                    className: 'fq-textarea fq-textarea--code',
                    value: planText,
                    onChange: (event) => setPlanText(event.target.value),
                    spellCheck: false,
                    placeholder: SAMPLE_PLAN,
                  }),
                ),
                h(
                  'div',
                  { className: 'fq-formRow' },
                  h(
                    Button,
                    { variant: 'primary', icon: 'plus', disabled: Boolean(pending), onClick: submitPlan },
                    pending === 'load' ? t('needing') : t('loadPlan'),
                  ),
                  h(
                    Button,
                    { variant: 'quiet', onClick: () => setPlanText(SAMPLE_PLAN), disabled: Boolean(pending) },
                    t('useSample'),
                  ),
                ),
              )
            : h(TaskForm, { ...taskFormProps, key: selected.id }),
        );
      }

      if (selected && q) {
        const actions = [];
        if (q.enabled) {
          actions.push(
            h(
              Button,
              {
                key: 'pause',
                icon: 'pause',
                disabled: Boolean(pending),
                onClick: () => run('pause', 'pause', t('pauseSuccess')),
              },
              pending === 'pause' ? t('needing') : t('pause'),
            ),
          );
        } else if (
          ['ready', 'running', 'retry_wait', 'halted'].includes(q.phase) ||
          (q.phase === 'blocked' && q.pause?.kind === 'system')
        ) {
          actions.push(
            h(
              Button,
              {
                key: 'start',
                variant: 'primary',
                icon: 'play',
                disabled: Boolean(pending),
                onClick: () =>
                  run(
                    'start',
                    'start',
                    q.completed === 0 && q.phase !== 'halted' ? t('startSuccess') : t('resumeSuccess'),
                  ),
              },
              pending === 'start'
                ? t('needing')
                : q.completed === 0 &&
                    q.phase !== 'halted' &&
                    q.phase !== 'retry_wait' &&
                    !(
                      q.phase === 'ready' &&
                      q.enabled === false &&
                      q.tasks.some((task) => task.state !== 'pending' && task.state !== 'done')
                    )
                  ? t('start')
                  : t('resume'),
            ),
          );
        }
        if (q.phase === 'blocked' && q.pause?.kind === 'safety') {
          actions.push(
            h(
              Button,
              {
                key: 'ack',
                variant: 'primary',
                icon: 'check',
                disabled: Boolean(pending),
                onClick: () => run('ack', 'ack', t('ackSuccess')),
              },
              pending === 'ack' ? t('needing') : t('ackResidue'),
            ),
          );
        }
        const currentDeferred = current?.state === 'deferred';
        const retryablePhase =
          (['blocked', 'retry_wait', 'halted'].includes(q.phase) || currentDeferred) &&
          !(q.pause && q.pause.kind === 'safety');
        if (retryablePhase && current && !q.legacy) {
          if (q.session && ['blocked', 'retry_wait'].includes(q.phase))
            actions.push(
              h(
                Button,
                { key: 'replace', icon: 'plus', disabled: Boolean(pending), onClick: () => setConfirm('replace') },
                t('replaceSession'),
              ),
            );
          actions.push(
            h(
              Button,
              {
                key: 'retry',
                variant: q.pause?.kind === 'safety' ? undefined : 'primary',
                icon: 'retry',
                disabled: Boolean(pending),
                onClick: () => setConfirm('retry'),
              },
              q.phase === 'retry_wait' ? t('retryNow') : t('retryTask'),
            ),
          );
        }
        if (canReset) {
          actions.push(
            h(
              Button,
              {
                key: 'archive',
                variant: q.phase === 'done' ? 'primary' : undefined,
                icon: 'archive',
                disabled: Boolean(pending),
                onClick: () => setConfirm('reset'),
              },
              t('archive'),
            ),
          );
        }

        const pct = q.total ? Math.round((q.completed / q.total) * 100) : 0;
        const sub =
          q.phase === 'done'
            ? t('doneHint')
            : q.phase === 'halted'
              ? t('haltedHint')
              : q.phase === 'blocked' && q.pause?.kind === 'system'
                ? t('systemPauseHint')
                : q.phase === 'blocked' && q.pause?.kind === 'safety'
                  ? t('blockedHelpSafety')
                  : q.phase === 'ready' && q.enabled && selected.waiting
                    ? t('waitingHint')
                    : '';
        const history = new Map(q.history.map((item) => [item.id, item]));
        const taskRows = q.tasks
          .map((task, index) => ({ task, index }))
          .filter(({ task }) => {
            const isDone = (task.state || (history.has(task.id) ? 'done' : 'pending')) === 'done';
            return taskFilter === 'all' || isDone === (taskFilter === 'done');
          })
          .map(({ task, index }) =>
            h(TaskRow, {
              key: selected.id + ':' + task.id,
              onInsert: canAdd ? () => setInsertId(insertId === task.id ? null : task.id) : null,
              insertForm:
                insertId === task.id
                  ? h(TaskForm, { ...taskFormProps, afterId: task.id, onClose: () => setInsertId(null) })
                  : null,
              task,
              index,
              state:
                task.state ||
                (history.has(task.id) ? 'done' : index === q.cursor && q.phase !== 'done' ? 'active' : 'upcoming'),
              history: history.get(task.id),
              q,
              workspaceId: selected.id,
              t,
              expanded: expandedTask === task.id,
              onToggle: (id) => setExpandedTask((value) => (value === id ? null : id)),
              onOpenSession: tryOpenSession,
              modelChoices,
              permissionOptions,
              selectedForRetry: selectedRetry.includes(task.id),
              onSelectRetry: (id, checked) =>
                setSelectedRetry((old) => (checked ? [...new Set([...old, id])] : old.filter((item) => item !== id))),
              onRetry: (id, selection) => retrySelected([id], selection),
              retryPending: pending === 'retry-batch',
              onChanged: (message) => {
                setRefreshTick((value) => value + 1);
                if (message) setNotice({ kind: 'success', text: message });
              },
            }),
          );
        const statusTone = phaseTone(selected);
        const resetConfirm = confirm === 'reset' && canReset;
        const retryConfirm =
          ['retry', 'replace'].includes(confirm) &&
          (['blocked', 'retry_wait', 'halted'].includes(q.phase) || current?.state === 'deferred') &&
          current &&
          !(q.pause && q.pause.kind === 'safety');
        const confirmTitle = confirm === 'replace' ? t('replaceSession') : t('confirmRetryTitle');
        const showAppend = canAdd;
        const summary = q.summary || null;
        const activeSession = q.session || current?.suspend?.session || null;

        mainContent = [
          h(
            'section',
            { key: 'summary', className: 'fq-card' },
            h(
              'div',
              { className: 'fq-summaryHead' },
              h(
                'div',
                null,
                h(
                  'div',
                  { className: 'fq-badges' },
                  h('span', { className: 'fq-badge fq-badge--' + statusTone }, phaseLabel(selected, t)),
                ),
                h('h2', { className: 'fq-headline' }, headlineFor(selected, t)),
                sub ? h('p', { className: 'fq-sub' }, sub) : null,
              ),
              h('div', { className: 'fq-actions' }, ...actions),
            ),
            h(
              'div',
              {
                className: 'fq-progress',
                role: 'progressbar',
                'aria-label': t('progressLabel'),
                'aria-valuemin': 0,
                'aria-valuemax': q.total,
                'aria-valuenow': q.completed,
              },
              h('div', { className: 'fq-progressFill', style: { width: pct + '%' } }),
            ),
            h(
              'div',
              { className: 'fq-progressMeta' },
              h('span', null, q.completed + ' / ' + q.total + ' ' + t('completedSuffix')),
              h('span', null, pct + '%'),
            ),
            q.migratedFrom || q.upgradedFrom
              ? h(
                  'div',
                  { className: 'fq-migrated', role: 'status' },
                  t('migratedNotice')
                    .replace('{completed}', String((q.migratedFrom || q.upgradedFrom).completed ?? q.completed))
                    .replace('{total}', String((q.migratedFrom || q.upgradedFrom).total ?? q.total)),
                )
              : null,
            !q.legacy &&
              h(
                'div',
                { className: 'fq-modelSetting' },
                h('label', { className: 'fq-fieldLabel', htmlFor: 'fq-queue-default-model' }, t('queueDefaultModel')),
                h(
                  'select',
                  {
                    id: 'fq-queue-default-model',
                    className: 'fq-select fq-queueSelect',
                    value: queueModelValue,
                    disabled: Boolean(pending),
                    onChange: (event) => changeQueueModel(event.target.value),
                  },
                  h('option', { value: '' }, t('queueModelDefaultOption')),
                  ...queueModelChoices.map((choice) =>
                    h('option', { key: choice.key, value: choice.key }, choice.label),
                  ),
                ),
                h('span', { className: 'fq-fieldHint' }, t('queueModelHint')),
              ),
            h(
              'dl',
              { className: 'fq-facts' },
              h(
                'div',
                { className: 'fq-fact' },
                h('dt', null, t('currentTask')),
                h('dd', null, current ? current.id + ' · ' + (current.title || current.id) : t('noCurrentTask')),
              ),
              h(
                'div',
                { className: 'fq-fact' },
                h('dt', null, t('currentSession')),
                h(
                  'dd',
                  null,
                  activeSession
                    ? h(
                        'span',
                        { className: 'fq-sessionRow' },
                        h('span', { className: 'fq-mono' }, activeSession),
                        h(
                          'button',
                          { type: 'button', className: 'fq-link', onClick: () => tryOpenSession(activeSession) },
                          t('openSession'),
                        ),
                      )
                    : t('noSession'),
                ),
              ),
              h(
                'div',
                { className: 'fq-fact' },
                h('dt', null, t('stateUpdatedAt')),
                h('dd', null, selected.updatedAt ? formatDate(selected.updatedAt) : '—'),
              ),
            ),
            q.recovery
              ? h(
                  'div',
                  { className: 'fq-fact' },
                  h('strong', null, t('recoveryLog') + ' · ' + q.recovery.attempts + ' / ' + q.recovery.maxAttempts),
                  q.phase === 'retry_wait'
                    ? h(
                        'p',
                        null,
                        t(
                          { replace: 'replaceSession', resume: 'recovering', inspect: 'inspect', create: 'create' }[
                            q.recovery.strategy
                          ],
                        ) + (q.enabled ? ' · ' + t('nextRetry') + ' ' + formatClock(q.recovery.at) : ''),
                      )
                    : null,
                  q.phase === 'retry_wait' ? h('pre', { className: 'fq-errorText' }, q.error) : null,
                  recoveryLog(q.recovery.log, t, tryOpenSession),
                )
              : null,
            q.phase === 'blocked'
              ? h(
                  'div',
                  { className: 'fq-blocked', role: 'alert' },
                  h(Icon, { name: 'alert', size: 16, className: 'fq-noticeIcon' }),
                  h(
                    'div',
                    { className: 'fq-blockedBody' },
                    h(
                      'strong',
                      null,
                      q.legacy
                        ? t('legacyTitle')
                        : q.pause?.kind === 'safety'
                          ? t('blockedTitleSafety')
                          : q.pause?.kind === 'system'
                            ? t('systemPauseTitle')
                            : t('blockedTitle'),
                    ),
                    q.legacy ? h('p', null, t('legacyHelp')) : null,
                    h('pre', { className: 'fq-errorText' }, q.error || q.pause?.message || '—'),
                    q.pause?.kind === 'safety'
                      ? h('p', null, t('blockedHelpSafety'))
                      : q.pause?.kind === 'system'
                        ? h(
                            'p',
                            null,
                            t('systemPauseHint') +
                              (q.pause.nextProbeAt
                                ? ' · ' + t('systemPauseNext') + ' ' + formatClock(q.pause.nextProbeAt)
                                : ''),
                          )
                        : !q.legacy
                          ? h('p', null, t('blockedHelp'))
                          : null,
                    q.pause?.files?.length ? h('p', null, t('residueFiles') + '：' + q.pause.files.join(', ')) : null,
                    q.pause?.kind === 'safety'
                      ? h(
                          Button,
                          {
                            variant: 'primary',
                            icon: 'check',
                            disabled: Boolean(pending),
                            onClick: () => run('ack', 'ack', t('ackSuccess')),
                          },
                          pending === 'ack' ? t('needing') : t('ackResidue'),
                        )
                      : null,
                  ),
                )
              : q.phase === 'halted'
                ? h(
                    'div',
                    { className: 'fq-migrated', role: 'status' },
                    t('haltedHint') +
                      (summary
                        ? ' · ' +
                          t('summaryDeferred') +
                          ' ' +
                          summary.deferred +
                          ' · ' +
                          t('summaryWaitingDependency') +
                          ' ' +
                          summary.waitingDependency
                        : ''),
                  )
                : null,
            q.waiting
              ? h(
                  'div',
                  { className: 'fq-notice fq-notice--info' },
                  h(
                    'div',
                    { className: 'fq-noticeBody' },
                    h('strong', { className: 'fq-noticeText' }, t('waitingTitle')),
                    q.waiting.question
                      ? h('span', { className: 'fq-noticeDetail' }, t('waitingQuestion') + '：' + q.waiting.question)
                      : null,
                  ),
                )
              : null,
            q.confirm
              ? h(
                  'div',
                  { className: 'fq-notice fq-notice--info' },
                  h(
                    'div',
                    { className: 'fq-noticeBody' },
                    h(
                      'span',
                      { className: 'fq-noticeText' },
                      t('phaseConfirming') +
                        ' · ' +
                        t('confirmUsedLabel') +
                        ' ' +
                        (q.confirm.used || 0) +
                        '/' +
                        (q.confirm.maxAttempts || 1) +
                        ' · ' +
                        (q.confirm.toolsMode === 'enforced' ? t('confirmToolsEnforced') : t('confirmToolsPromptOnly')),
                    ),
                    q.confirm.toolsMode === 'prompt-only'
                      ? h('span', { className: 'fq-fieldHint' }, t('confirmationPromptOnly'))
                      : null,
                  ),
                )
              : null,
            retryConfirm
              ? h(
                  'div',
                  { className: 'fq-confirm', role: 'alertdialog', 'aria-label': confirmTitle },
                  h('h4', null, confirmTitle),
                  h('p', null, confirm === 'replace' ? t('replaceInfo') : t('confirmRetryBody')),
                  h(
                    'div',
                    { className: 'fq-formRow' },
                    h(
                      Button,
                      {
                        variant: 'primary',
                        icon: 'retry',
                        disabled: Boolean(pending),
                        onClick: () => run(confirm, confirm + ' ' + current.id, t('retrySuccess')),
                      },
                      pending ? t('needing') : confirm === 'replace' ? t('replaceSession') : t('confirmRetry'),
                    ),
                    h(Button, { onClick: () => setConfirm(null), disabled: Boolean(pending) }, t('cancel')),
                  ),
                )
              : null,
            resetConfirm
              ? h(
                  'div',
                  { className: 'fq-confirm', role: 'alertdialog', 'aria-label': t('confirmResetTitle') },
                  h('h4', null, t('confirmResetTitle')),
                  h('p', null, t('confirmResetBody')),
                  h(
                    'div',
                    { className: 'fq-formRow' },
                    h(
                      Button,
                      {
                        variant: 'primary',
                        icon: 'archive',
                        disabled: Boolean(pending),
                        onClick: () => run('reset', 'reset CONFIRM', t('resetSuccess')),
                      },
                      pending === 'reset' ? t('needing') : t('confirmReset'),
                    ),
                    h(Button, { onClick: () => setConfirm(null), disabled: Boolean(pending) }, t('cancel')),
                  ),
                )
              : null,
          ),
          !q.legacy
            ? h(QueueSettings, {
                q,
                t,
                run,
                pending,
                modelChoices,
                capabilities: snapshot?.capabilities,
                key: selected.id + JSON.stringify([q.retry, q.confirmation, q.unattended, q.rules]),
              })
            : null,
          summary
            ? h(
                'section',
                { key: 'summary-card', className: 'fq-card' },
                h('h3', { className: 'fq-h3' }, t('nightSummaryTitle')),
                h(
                  'dl',
                  { className: 'fq-facts fq-summaryGrid' },
                  h(
                    'div',
                    { className: 'fq-fact' },
                    h('dt', null, t('summaryTotal')),
                    h('dd', null, String(summary.total)),
                  ),
                  h(
                    'div',
                    { className: 'fq-fact' },
                    h('dt', null, t('summaryDone')),
                    h(
                      'dd',
                      null,
                      String(summary.done) +
                        ' · ' +
                        t('summaryLocal') +
                        ' ' +
                        summary.doneLocal +
                        ' / ' +
                        t('summaryRemote') +
                        ' ' +
                        summary.doneRemote,
                    ),
                  ),
                  h(
                    'div',
                    { className: 'fq-fact' },
                    h('dt', null, t('summaryRunning')),
                    h('dd', null, String(summary.running)),
                  ),
                  h(
                    'div',
                    { className: 'fq-fact' },
                    h('dt', null, t('summaryDeferred')),
                    h('dd', null, String(summary.deferred)),
                  ),
                  h(
                    'div',
                    { className: 'fq-fact' },
                    h('dt', null, t('summaryWaitingDependency')),
                    h('dd', null, String(summary.waitingDependency)),
                  ),
                  h(
                    'div',
                    { className: 'fq-fact' },
                    h('dt', null, t('summaryPending')),
                    h('dd', null, String(summary.pending)),
                  ),
                  h(
                    'div',
                    { className: 'fq-fact' },
                    h('dt', null, t('summaryElapsed')),
                    h('dd', null, formatDuration(summary.elapsedMs)),
                  ),
                  h(
                    'div',
                    { className: 'fq-fact' },
                    h('dt', null, t('summaryTakeovers')),
                    h('dd', null, String(summary.takeovers)),
                  ),
                  h(
                    'div',
                    { className: 'fq-fact' },
                    h('dt', null, t('queueDefaultModel')),
                    h('dd', null, q.modelSelection ? q.modelSelection.provider + ' / ' + q.modelSelection.model : '—'),
                  ),
                  selected.budget
                    ? h(
                        'div',
                        { className: 'fq-fact' },
                        h('dt', null, t('dailyCloudLimit')),
                        h(
                          'dd',
                          null,
                          selected.budget.used + ' / ' + selected.budget.limit + ' · ' + selected.budget.day,
                        ),
                      )
                    : null,
                ),
              )
            : null,
          h(
            'section',
            { key: 'tasks', className: 'fq-card' },
            h(
              'div',
              { className: 'fq-cardHeader' },
              h('h3', { className: 'fq-h3' }, t('tasksTitle')),
              h(
                'div',
                { className: 'fq-formRow' },
                selectedRetry.length
                  ? h(
                      'span',
                      { className: 'fq-count' },
                      t('selectedCount').replace('{n}', String(selectedRetry.length)),
                    )
                  : null,
                selectedRetry.length && !q.legacy
                  ? h(
                      Button,
                      {
                        icon: 'retry',
                        disabled: Boolean(pending),
                        onClick: () => {
                          retrySelected(selectedRetry).catch(() => {});
                        },
                      },
                      pending === 'retry-batch' ? t('needing') : t('retrySelected'),
                    )
                  : null,
                h('span', { className: 'fq-count' }, q.completed + '/' + q.total),
              ),
            ),
            h(
              'div',
              { className: 'fq-filterRow', role: 'group', 'aria-label': t('tasksTitle') },
              ...[
                ['all', 'filterAll'],
                ['open', 'filterOpen'],
                ['done', 'filterDone'],
              ].map(([value, key]) =>
                h(
                  'button',
                  {
                    key: value,
                    type: 'button',
                    className: 'fq-filter',
                    'aria-pressed': taskFilter === value ? 'true' : 'false',
                    onClick: () => setTaskFilter(value),
                  },
                  t(key),
                ),
              ),
            ),
            q.tasks.length
              ? taskRows.length
                ? h('ol', { className: 'fq-taskList' }, ...taskRows)
                : h('p', { className: 'fq-muted' }, t('noFilteredTasks'))
              : h('p', { className: 'fq-muted' }, t('noTasks')),
          ),
          !q.legacy &&
            h(
              'section',
              { key: 'add', className: 'fq-card fq-fold', style: { padding: 0 } },
              h(
                'details',
                null,
                h(
                  'summary',
                  { className: 'fq-summary fq-foldHead' },
                  h(
                    'span',
                    { className: 'fq-inline', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
                    h(Icon, { name: 'plus', size: 14 }),
                    t('addSection'),
                  ),
                  h(Icon, { name: 'chevron', size: 14, className: 'fq-chev' }),
                ),
                h(
                  'div',
                  { className: 'fq-foldBody' },
                  showAppend ? h(TaskForm, { ...taskFormProps, key: selected.id }) : h('p', null, t('addBlockedHint')),
                ),
              ),
            ),
        ];
      }

      const header = h(
        'header',
        { className: 'fq-top' },
        h(
          'div',
          null,
          h('div', { className: 'fq-kicker' }, 'DSH Flow Queue'),
          h('h1', { className: 'fq-title' }, t('pageTitle')),
          h('p', { className: 'fq-lead' }, t('pageLead')),
        ),
        h(
          'div',
          { className: 'fq-topRight' },
          h(
            Button,
            {
              icon: 'info',
              variant: 'quiet',
              onClick: () => {
                const help = document.getElementById('fq-help');
                if (help) {
                  help.open = true;
                  help.scrollIntoView({ block: 'start' });
                }
              },
            },
            t('helpTitle'),
          ),
          h(
            'span',
            { className: 'fq-statusText' },
            loading
              ? t('refreshing')
              : snapshot && snapshot.now
                ? t('refreshedAt') + ' ' + formatClock(snapshot.now)
                : '',
          ),
          h(
            Button,
            {
              icon: 'refresh',
              variant: 'quiet',
              disabled: loading,
              onClick: () => setRefreshTick((value) => value + 1),
            },
            loading ? t('refreshing') : t('refresh'),
          ),
        ),
      );

      const sidebar = h(
        'aside',
        { className: 'fq-side' },
        h(
          'div',
          { className: 'fq-sideHead' },
          h('span', { className: 'fq-sideTitle' }, t('workspaces')),
          h('span', { className: 'fq-sideCount' }, String(workspaces.length)),
        ),
        h('div', { className: 'fq-workspaceList', role: 'navigation', 'aria-label': t('workspaces') }, ...sideItems),
        h('p', { className: 'fq-sideNote' }, t('workspaceNote')),
      );

      return h(
        'div',
        { className: 'fq-page' },
        h('style', null, CSS),
        h(
          'div',
          { className: 'fq-shell' },
          header,
          failure && snapshot
            ? h(
                'div',
                { style: { marginTop: '14px' } },
                h(
                  Notice,
                  { kind: 'error', text: t('loadFailed') + failure, t },
                  h(
                    'button',
                    { type: 'button', className: 'fq-btn', onClick: () => setRefreshTick((value) => value + 1) },
                    t('retryLoad'),
                  ),
                ),
              )
            : null,
          notice
            ? h(
                'div',
                { style: { marginTop: '14px' } },
                h(Notice, {
                  kind: notice.kind,
                  text: notice.text,
                  detail: notice.detail,
                  t,
                  onDismiss: () => setNotice(null),
                }),
              )
            : null,
          h(
            'div',
            { className: 'fq-grid' },
            sidebar,
            h('main', { className: 'fq-main' }, Array.isArray(mainContent) ? mainContent : mainContent),
          ),
          h(
            'details',
            { className: 'fq-help', id: 'fq-help' },
            h(
              'summary',
              { className: 'fq-helpSummary' },
              h('span', null, h(Icon, { name: 'info', size: 15 }), t('helpTitle')),
              h(Icon, { name: 'chevron', size: 14, className: 'fq-chev' }),
            ),
            h(
              'div',
              { className: 'fq-helpBody' },
              h('p', null, t('helpHow')),
              h(
                'ul',
                null,
                h('li', null, t('helpFields')),
                h('li', null, t('helpComplete')),
                h('li', null, t('helpBoundary')),
                h('li', null, t('helpState')),
                h('li', null, t('helpExternal')),
              ),
              h('p', null, t('helpCommands')),
              h('pre', { className: 'fq-pre fq-code' }, COMMANDS),
            ),
          ),
          h('div', { className: 'fq-footer' }, t('footer')),
        ),
      );
    }

    function QueueNavIcon({ size = 18, active }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 36 36',
          fill: 'none',
          'aria-hidden': true,
          focusable: 'false',
          style: { display: 'block', opacity: active ? 1 : 0.82 },
        },
        h('rect', { x: 6.5, y: 5, width: 23, height: 7.5, rx: 3.75, fill: '#4f6fd8' }),
        h('path', {
          d: 'M12 8.75l2.1 2.1 4-4.2',
          stroke: '#fff',
          strokeWidth: 2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
        h('rect', { x: 6.5, y: 14.25, width: 23, height: 7.5, rx: 3.75, fill: '#4f6fd8', 'fill-opacity': 0.38 }),
        h('rect', { x: 6.5, y: 23.5, width: 23, height: 7.5, rx: 3.75, fill: '#4f6fd8', 'fill-opacity': 0.18 }),
        h('circle', { cx: 26, cy: 27.25, r: 6.25, fill: '#e8a33d' }),
        h('path', {
          d: 'M26 23.8v6.4M23.6 27.8l2.4 2.4 2.4-2.4',
          stroke: '#fff',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }));
        const t = ctx.locale.bind(NS);
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: 'dsh-flow-queue',
              order: 30,
              label: () => t('panelLabel'),
            },
            QueueNavIcon,
          ),
        );
        ctx.slots.inject('main', () =>
          ctx.slots.register(
            {
              name: 'main',
              key: 'dsh-flow-queue',
              locale: NS,
            },
            (props) =>
              h(FlowQueuePage, {
                ...props,
                openSession: (sessionId) => {
                  const service = ctx.get('uiWorkspace');
                  if (!service || typeof service.openSession !== 'function') return false;
                  service.openSession(sessionId);
                  return true;
                },
              }),
          ),
        );
      },
    };
  },
});
