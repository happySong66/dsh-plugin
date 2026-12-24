window.__ModuleLoader__.load({
  id: 'dsh-flow-queue',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useState } = React;
    const NS = 'dsh-flow-queue';
    const STORAGE_KEY = 'dsh-flow-queue.selected-workspace';
    const UI_STORAGE_KEY = 'dsh-flow-queue.ui-state';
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
      settingsDrawerHint: '设置仅影响后续派发，不会暂停、重启或重新派发当前调度。',
      settingsNavLabel: '设置分类',
      groupExecution: '执行规则',
      groupModel: '模型',
      groupRetry: '重试与恢复',
      groupUnattended: '无人值守',
      groupTakeover: '接管',
      groupLimits: '限制',
      closeSettings: '关闭设置',
      unsavedTitle: '有未保存的修改',
      unsavedBody: '关闭后，本次未保存的修改会丢失；已保存的队列设置保持不变。',
      unsavedDiscard: '放弃修改并关闭',
      unsavedKeep: '继续编辑',
      queueModelImmediateHint: '修改后立即生效并保存，仅影响之后派发的任务。',
      takeoverInactiveHint: '启用无人值守阶段策略后，可配置备用模型接管链与云端授权。',
      limitsInactiveHint: '启用无人值守阶段策略后，以下时间与错误限制生效。',
      closeHelp: '关闭使用说明',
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
      tabImport: '批量导入',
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
      confirmResetBody:
        '队列状态将从列表移除，已完成的会话与项目文件都会保留。归档后可在「已归档」中查看任务，也可以重新加载新计划。',
      confirmReset: '确认归档',
      resetSuccess: '队列已归档，可在「已归档」中查看任务。会话和项目文件保留。',
      archivesButton: '已归档队列',
      archivesTitle: '已归档队列',
      archivesHint: '这里保留已归档队列的快照。可以查看归档时的任务、完成情况与会话；归档的队列不会自动重新执行。',
      archivesEmpty: '还没有已归档队列。归档一个已停止的队列后，会出现在这里。',
      archivesWorkspaceEmpty: '这个工作区没有已归档队列。',
      archivesFilterAll: '全部工作区',
      archivesFilterWorkspace: '当前工作区',
      archivesWorkspaceHint: '这个工作区有 {n} 个已归档队列，仍可查看任务和会话。',
      archivesOpenWorkspace: '查看已归档队列',
      archivesArchivedAt: '归档于',
      archivesProgress: '已完成 {done} / {total}',
      archivesTaskSessionArchived: '该会话已在 DSH 侧栏归档，先在侧栏取消归档后即可打开。',
      archivesTaskSearch: '搜索归档任务（编号、标题或说明）',
      archivesSearchSummary: '显示 {shown} / {total} 项',
      archivesPhaseAt: '归档时状态',
      archivesUnknownWorkspace: '未知工作区',
      archivesUnreadable: '无法读取',
      archivesBack: '返回归档列表',
      archivesLoading: '正在读取归档…',
      archivesLoadFailed: '无法读取归档：',
      archivesTaskPrompt: '任务说明',
      archivesTaskSession: '会话',
      archivesTaskNoSession: '无会话记录',
      archivesTaskRemote: '远程阶段',
      archivesTaskManual: '手动标记',
      archivesClose: '关闭已归档队列',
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
      confirmationPromptOnly: '当前宿主无法按轮限制工具，补询将以“仅提示约束”发送；可在此关闭补询。',
      confirmationEnforced:
        '宿主支持会话级工具限制，补询期间会禁用可限制的工具；run_code/cua_run_code 等宿主保留工具仍可能可用。',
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
      capabilityTools: '补询按轮限制工具（保留工具除外）',
      capabilityProtocol: '压缩后持久短协议',
      capabilityBilling: '费用预算',
      capabilityAvailable: '可用',
      capabilityDegraded: '降级/不可用',
      capabilityPromptOnly: '仅提示约束（运行中会话无法限制工具）',
      capabilityCountOnly: '仅计数，不承诺金额封顶',
      phaseConfirming: '补询确认中',
      phaseRecovering: '恢复/重试中',
      confirmToolsEnforced: '已限制可禁用工具',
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

      // 第二批：运行监控与任务交互
      workspaceSearch: '搜索工作区',
      clearSearch: '清空搜索',
      workspaceNoMatch: '没有匹配的工作区',
      needHumanLabel: '需要人工介入',
      intSafety: '安全暂停待确认',
      intBlocked: '队列已阻塞',
      intHalted: '存在待处理或等待依赖项',
      intWaiting: '等待用户输入',
      intDeferred: '待处理 {n} 项',
      defaultModelLabel: '默认模型',
      modelSourceTask: '任务指定',
      modelSourceStage: '阶段指定',
      modelSourceQueue: '队列默认',
      modelSourceDsh: 'DSH 默认',
      currentRecoveries: '恢复次数',
      viewFullTitle: '查看全文',
      collapseTitle: '收起',
      copySession: '复制会话 ID',
      copied: '已复制',
      copyFailed: '复制失败，请手动选择会话 ID 复制。',
      filterDeferred: '待处理',
      manualStateTitle: '手动改状态',
      manualStateHint: '用于你已自行处理或需要暂时搁置的任务。标记完成不会核实或修改工作区文件，依赖它的任务会解锁。',
      markDone: '标记为完成',
      markDeferred: '设为待处理',
      markPending: '恢复为未完成',
      undoDone: '撤销手动完成',
      applyState: '应用',
      confirmStateTitle: '确认手动修改状态？',
      confirmStateDone: '确认把这项任务标记为完成？不会核实工作区或修改文件，依赖它的任务将解锁。',
      confirmStateUndo: '确认撤销这项手动完成，并恢复为未完成？',
      stateChanged: '任务状态已更新。',
      stateRunningHint: '任务执行中，不能手动修改状态。',
      stateImmutableHint: '自动完成的任务不可撤销；仅手动标记完成的任务可以撤销。',
      staleBanner: '刷新失败，正在显示 {time} 的最近有效快照：{error}',
      offlineBanner: '连接中断，正在显示 {time} 的最近有效快照，将自动重试。',
      staleExpired: '数据可能已过期，请检查 DSH 连接。',
      updatedAtFailed: '更新于 {time} · 刷新失败',
      loadingState: '正在加载队列状态…',
      loadErrorTitle: '无法读取队列状态',
      budgetDisabled: '今日未启用',
      queueFileHint: '最近状态变化时间取自队列状态文件的修改时间，不代表会话心跳或模型响应。',
      insertPosition: '插入位置：在 {id} 之后',
      pauseHint: '暂停后不再派发下一项；当前会话会继续执行完成。',

      // 第三批：可观测性与最终细节
      currentElapsed: '任务耗时',
      elapsedHint:
        '自首次派发起累计（含自动重试等待）；仅暂停队列不会中止当前会话，仍继续计时；任务挂起、阻塞或完成后冻结。',
      currentLastEvent: '最近记录事件',
      lastEventHint:
        '来自调度器记录的真实事件时间（创建会话、派发、重试、接管等），与队列状态变化时间分开；没有事件不代表任务停滞。',
      noEventData: '暂无事件数据',
      noEventHint: '缺少活动数据，不判断任务是否假死。',
      retryPlanTitle: '自动重试计划',
      retryCountdown: '{left} 后重试',
      retryDueNow: '即将重试',
      retryPlanPaused: '队列已暂停，自动重试不会执行；继续调度后按原计划恢复。',
      retryStageAttempts: '第 {used}/{total} 次尝试',
      retryAttemptsLabel: '恢复次数 {used}/{total}',
      timelineTitle: '事件时间线',
      timelineTruncated: '仅显示最近 {n} 条，完整记录见原始日志',
      rawLogCount: '原始日志（{n} 条）',
      timelineKindDispatch: '派发',
      timelineKindRetry: '重试',
      timelineKindSwitch: '切换/接管',
      timelineKindAcceptance: '完成',
      timelineKindSafePause: '失败/暂停',
      timelineKindManualAbort: '人工中止',
      timelineKindConfirm: '补询',
      timelineKindSuspend: '挂起',
      timelineKindHealth: '健康检查',
      timelineKindWaiting: '等待输入',
      timelineKindManualRetry: '手动重试',
      efficiencyTitle: '效率指标',
      efficiencyHint: '基于当前队列真实完成记录；历史缺失或不完整时不计算对应比率',
      effAvg: '平均任务耗时',
      effAvgSample: '样本 {n} 项已完成任务',
      effAvgHint: '仅统计有有效耗时（大于 0）的已完成任务；迁移或缺失耗时的记录不计入。',
      effRecentHour: '最近 1 小时完成',
      effRecentHourValue: '{n} 项',
      effRecentHourHint:
        '按完成事件时间统计当前时间前 1 小时内的完成项；完成时间缺失、晚于当前时间或历史不完整时不显示。',
      effFirstPass: '首次通过率',
      effRetryRate: '重试率',
      effLocalRate: '本地完成率',
      effRateSample: '{ok} / {n} 项',
      effRatesHint: '仅在全部已完成记录都包含代次、接管次数与本地/远程标记时展示。',
      effEstimate: '预计剩余',
      effEstimateValue: '约 {value}',
      effEstimateSoon: '不足 1 分钟',
      effEstimateSample: '估算 · 样本 {n} 项',
      effEstimateHint: '剩余 {remaining} 项 × 平均耗时，并扣除当前任务已耗时；样本少于 3 项或任务已全部完成时隐藏。',

      // V1.2：Tab 拆分与最终 UI 精修
      tabOverview: '运行概览',
      tabPlan: '任务计划',
      queueOverviewTitle: '队列概览',
      tabAttention: '需人工介入',
      collapseSidebar: '折叠工作区侧栏',
      expandSidebar: '展开工作区侧栏',
      workspacePath: '工作区路径',
      taskSearch: '搜索任务',
      clearTaskSearch: '清空任务搜索',
      noTaskMatch: '没有匹配的任务',
      locateCurrent: '定位当前任务',
      currentFilteredOut: '当前任务已被筛选排除，点击定位将切换筛选',
      noCurrentToLocate: '暂无当前任务',
      addTaskTop: '添加任务',
      hideAddForm: '收起添加表单',
      currentBrief: '当前 {name}（{id}）· {state}',
      viewRecentEvents: '查看完整记录',
      showRecentEvents: '仅显示近期事件',
      noRecovery: '暂无恢复记录',
      efficiencyDetails: '统计口径说明',
      dismissMigration: '关闭迁移提示',
      modelCombinedHint: '实际与默认一致',
      pathAux: '路径',
      taskIndexLabel: '队列序号',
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
      settingsDrawerHint:
        'Settings apply to later dispatches only. Opening this panel never pauses, restarts or redispatches current work.',
      settingsNavLabel: 'Settings sections',
      groupExecution: 'Execution rules',
      groupModel: 'Model',
      groupRetry: 'Retry & recovery',
      groupUnattended: 'Unattended',
      groupTakeover: 'Takeover',
      groupLimits: 'Limits',
      closeSettings: 'Close settings',
      unsavedTitle: 'Unsaved changes',
      unsavedBody: 'Closing discards the changes in this panel. Saved queue settings stay unchanged.',
      unsavedDiscard: 'Discard and close',
      unsavedKeep: 'Keep editing',
      queueModelImmediateHint: 'Saves immediately; applies only to tasks dispatched later.',
      takeoverInactiveHint:
        'Enable the unattended stage policy to configure the fallback takeover chain and cloud authorization.',
      limitsInactiveHint: 'These time and error limits apply after the unattended stage policy is enabled.',
      closeHelp: 'Close help',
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
      tabImport: 'Bulk import',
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
        'The queue state will be removed from the list; its sessions and project files stay. You can view its tasks in Archived, or load a new plan afterwards.',
      confirmReset: 'Confirm archive',
      resetSuccess: 'Queue archived. View it in Archived. Sessions and project files were kept.',
      archivesButton: 'Archived queues',
      archivesTitle: 'Archived queues',
      archivesHint:
        'Snapshots of archived queues stay here. You can review their tasks, completion, and sessions; archived queues never run again automatically.',
      archivesEmpty: 'No archived queues yet. Archive a stopped queue and it will appear here.',
      archivesWorkspaceEmpty: 'This workspace has no archived queues.',
      archivesFilterAll: 'All workspaces',
      archivesFilterWorkspace: 'This workspace',
      archivesWorkspaceHint: 'This workspace has {n} archived queue(s); their tasks and sessions are still available.',
      archivesOpenWorkspace: 'View archived queues',
      archivesArchivedAt: 'Archived',
      archivesProgress: '{done} / {total} completed',
      archivesTaskSessionArchived: 'This session is archived in the DSH sidebar. Unarchive it there to open it.',
      archivesTaskSearch: 'Search archived tasks by ID, title, or prompt',
      archivesSearchSummary: 'Showing {shown} / {total}',
      archivesPhaseAt: 'Status when archived',
      archivesUnknownWorkspace: 'Unknown workspace',
      archivesUnreadable: 'Unreadable',
      archivesBack: 'Back to archives',
      archivesLoading: 'Loading archive…',
      archivesLoadFailed: 'Could not load archive: ',
      archivesTaskPrompt: 'Task prompt',
      archivesTaskSession: 'Session',
      archivesTaskNoSession: 'No session recorded',
      archivesTaskRemote: 'Remote stage',
      archivesTaskManual: 'Marked manually',
      archivesClose: 'Close archived queues',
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
        'This host cannot restrict tools per turn; confirmation falls back to prompt-only wording. You can turn confirmation off here.',
      confirmationEnforced:
        'The host supports session-scoped tool restrictions. Restrictable tools are denied during confirmation, but host-reserved tools such as run_code/cua_run_code may remain available.',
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
      capabilityPromptOnly: 'Prompt-only constraint (cannot restrict tools on live sessions)',
      capabilityCountOnly: 'Count-only; no monetary cap promised',
      phaseConfirming: 'Confirming',
      phaseRecovering: 'Recovering/retrying',
      confirmToolsEnforced: 'Restrictable tools disabled',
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

      // Batch 2: run monitoring and task interaction
      workspaceSearch: 'Search workspaces',
      clearSearch: 'Clear search',
      workspaceNoMatch: 'No matching workspaces',
      needHumanLabel: 'Needs attention',
      intSafety: 'Safety pause awaiting confirmation',
      intBlocked: 'Queue blocked',
      intHalted: 'Deferred or dependency-waiting tasks remain',
      intWaiting: 'Waiting for user input',
      intDeferred: '{n} deferred',
      defaultModelLabel: 'Default model',
      modelSourceTask: 'task',
      modelSourceStage: 'stage',
      modelSourceQueue: 'queue default',
      modelSourceDsh: 'DSH default',
      currentRecoveries: 'Recoveries',
      viewFullTitle: 'Show full name',
      collapseTitle: 'Collapse',
      copySession: 'Copy session ID',
      copied: 'Copied',
      copyFailed: 'Copy failed. Select and copy the session ID manually.',
      filterDeferred: 'Deferred',
      manualStateTitle: 'Change status manually',
      manualStateHint:
        'For tasks you handled outside the queue or want to hold. Marking done does not verify or change workspace files; dependent tasks unlock.',
      markDone: 'Mark done',
      markDeferred: 'Mark deferred',
      markPending: 'Mark open',
      undoDone: 'Undo manual completion',
      applyState: 'Apply',
      confirmStateTitle: 'Confirm status change?',
      confirmStateDone: 'Mark this task done? Workspace files are not verified or changed; dependent tasks unlock.',
      confirmStateUndo: 'Undo this manual completion and mark the task open again?',
      stateChanged: 'Task status updated.',
      stateRunningHint: 'Status cannot be changed while the task is running.',
      stateImmutableHint: 'Automatic completions cannot be undone; only manually completed tasks can be reverted.',
      staleBanner: 'Refresh failed. Showing the last valid snapshot from {time}: {error}',
      offlineBanner: 'Connection lost. Showing the last valid snapshot from {time}. Retrying automatically.',
      staleExpired: 'Data may be stale. Check the DSH connection.',
      updatedAtFailed: 'Updated {time} · refresh failed',
      loadingState: 'Loading queue status…',
      loadErrorTitle: 'Unable to read queue status',
      budgetDisabled: 'Disabled today',
      queueFileHint: 'Last change is the queue file modification time, not a session heartbeat or model response.',
      insertPosition: 'Insert position: after {id}',
      pauseHint: 'Pausing stops dispatching the next task; the current session keeps running to completion.',

      // Batch 3: observability and final polish
      currentElapsed: 'Task elapsed',
      elapsedHint:
        'Counts from the first dispatch (including automatic retry waits). Pausing the queue does not stop the current session, so time keeps counting. Frozen when the task is suspended, blocked or completed.',
      currentLastEvent: 'Latest recorded event',
      lastEventHint:
        'Real event time recorded by the scheduler (session creation, dispatch, retry, takeover and so on), separate from queue state change time. No event does not mean the task is stuck.',
      noEventData: 'No event data yet',
      noEventHint: 'Activity data is unavailable; no liveness judgement is made.',
      retryPlanTitle: 'Automatic retry plan',
      retryCountdown: 'retry in {left}',
      retryDueNow: 'Retry is due now',
      retryPlanPaused: 'The queue is paused, so automatic retries will not run; the plan resumes after you continue.',
      retryStageAttempts: 'Attempt {used}/{total}',
      retryAttemptsLabel: 'Recoveries {used}/{total}',
      timelineTitle: 'Event timeline',
      timelineTruncated: 'Showing the latest {n} events; see the raw log for the full record',
      rawLogCount: 'Raw log ({n})',
      timelineKindDispatch: 'Dispatch',
      timelineKindRetry: 'Retry',
      timelineKindSwitch: 'Switch/takeover',
      timelineKindAcceptance: 'Completed',
      timelineKindSafePause: 'Failure/pause',
      timelineKindManualAbort: 'Manual abort',
      timelineKindConfirm: 'Confirmation',
      timelineKindSuspend: 'Suspended',
      timelineKindHealth: 'Health check',
      timelineKindWaiting: 'Waiting input',
      timelineKindManualRetry: 'Manual retry',
      efficiencyTitle: 'Efficiency',
      efficiencyHint:
        'Based on real completion records of this queue; rates are omitted when history is missing or incomplete',
      effAvg: 'Average task duration',
      effAvgSample: 'Sample: {n} completed tasks',
      effAvgHint:
        'Only completed tasks with a valid duration greater than 0 are included; migrated or missing-duration records are excluded.',
      effRecentHour: 'Completed in the last hour',
      effRecentHourValue: '{n} tasks',
      effRecentHourHint:
        'Counts completion events within one hour before now; hidden when completion times are missing, in the future, or history is incomplete.',
      effFirstPass: 'First-pass rate',
      effRetryRate: 'Retry rate',
      effLocalRate: 'Local completion rate',
      effRateSample: '{ok} / {n} tasks',
      effRatesHint: 'Shown only when every completed record has generation, takeover count and a local/remote flag.',
      effEstimate: 'Estimated remaining',
      effEstimateValue: '~ {value}',
      effEstimateSoon: 'under 1 minute',
      effEstimateSample: 'Estimate · sample {n} tasks',
      effEstimateHint:
        'Remaining {remaining} tasks × average duration, minus elapsed time of the current task; hidden with fewer than 3 samples or when everything is complete.',

      // V1.2: tab split and final UI polish
      tabOverview: 'Overview',
      tabPlan: 'Task plan',
      queueOverviewTitle: 'Queue overview',
      tabAttention: 'Needs attention',
      collapseSidebar: 'Collapse workspace sidebar',
      expandSidebar: 'Expand workspace sidebar',
      workspacePath: 'Workspace path',
      taskSearch: 'Search tasks',
      clearTaskSearch: 'Clear task search',
      noTaskMatch: 'No matching tasks',
      locateCurrent: 'Locate current task',
      currentFilteredOut: 'Current task is hidden by the filter; locating will change the filter',
      noCurrentToLocate: 'No current task',
      addTaskTop: 'Add task',
      hideAddForm: 'Hide add form',
      currentBrief: 'Current {name} ({id}) · {state}',
      viewRecentEvents: 'Show full history',
      showRecentEvents: 'Show recent only',
      noRecovery: 'No recovery records yet',
      efficiencyDetails: 'Calculation details',
      dismissMigration: 'Dismiss migration notice',
      modelCombinedHint: 'Same as default',
      pathAux: 'Path',
      taskIndexLabel: 'Queue index',
    };

    const CSS = `
/* DSH native visual tokens: reuse host --dsw-* variables; private --fq-* aliases only normalize names/fallbacks. All colors live in this token block. */
.fq-page{
  --fq-bg:var(--dsw-alias-bg-base,#ffffff);
  --fq-panel:var(--dsw-alias-bg-layer-1,#ffffff);
  --fq-panel-strong:var(--dsw-alias-bg-layer-2,#ffffff);
  --fq-panel-input:var(--dsw-alias-bg-layer-3,#ffffff);
  --fq-text:var(--dsw-alias-label-primary,#0f1115);
  --fq-text-2:var(--dsw-alias-label-secondary,#61666b);
  --fq-text-3:var(--dsw-alias-label-tertiary,#81858c);
  --fq-text-4:var(--dsw-alias-label-caption,#adb2b8);
  --fq-border:var(--dsw-alias-border-l2,rgba(0,0,0,.1));
  --fq-border-soft:var(--dsw-alias-border-l1,rgba(0,0,0,.04));
  --fq-border-control:var(--dsw-alias-border-l3,rgba(0,0,0,.12));
  --fq-border-strong:var(--dsw-alias-border-l4,rgba(0,0,0,.16));
  --fq-hairline:var(--dsh-hairline-width,0.5px);
  --fq-hover:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06));
  --fq-selected:var(--dsw-specific-sidebar-nav-item-active,var(--fq-hover));
  --fq-subtle:color-mix(in srgb,var(--fq-text) 4%,transparent);
  --fq-primary-bg:var(--dsw-alias-button-primary-fill,#0f1115);
  --fq-primary-fg:var(--dsw-alias-label-primary-foreground,#ffffff);
  --fq-primary-hover:var(--dsw-alias-button-primary-hover,#43454a);
  --fq-link:var(--dsw-alias-link,#4176e6);
  --fq-running:var(--dsw-alias-state-business-primary,#4176e6);
  --fq-done:var(--dsw-alias-state-success-primary,#22c55e);
  --fq-retry:var(--dsw-alias-state-warn-primary,#f59e0b);
  --fq-fail:var(--dsw-alias-state-error-primary,#ec1313);
  --fq-idle:var(--dsw-alias-state-idle-primary,#d4d4d4);
  --fq-radius-card:var(--dsw-radius-md,12px);
  --fq-radius-control:var(--dsw-radius-md,12px);
  --fq-radius-sm:var(--dsw-radius-sm,8px);
  --fq-radius-xs:var(--dsw-radius-xs,4px);
  --fq-font:var(--dsw-font-family,var(--dsh-font-family-text-default,-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Hiragino Sans GB','Microsoft YaHei','Helvetica Neue',Helvetica,Arial,sans-serif));
  --fq-mono:var(--ds-font-family-code,var(--dsh-font-family-code-default,'SF Mono','JetBrains Mono',Menlo,Consolas,monospace));
  --fq-focus:var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#4176e6));
  --fq-focus-width:var(--dsw-focus-ring-width,2px);
  --fq-mask:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.24));
  height:100%;overflow:hidden;display:flex;flex-direction:column;box-sizing:border-box;
  background:var(--fq-bg);color:var(--fq-text);font-family:var(--fq-font);font-size:14px;line-height:1.5;text-align:left;
  -webkit-font-smoothing:antialiased
}
.fq-page *{box-sizing:border-box}
.fq-page button,.fq-page input,.fq-page select,.fq-page textarea{font-family:inherit}
.fq-page button:focus-visible,.fq-page input:focus-visible,.fq-page select:focus-visible,.fq-page textarea:focus-visible,.fq-page summary:focus-visible,.fq-page [tabindex]:focus-visible{outline:var(--fq-focus-width) solid var(--fq-focus);outline-offset:2px}
.fq-page .fq-input:focus-visible,.fq-page .fq-textarea:focus-visible,.fq-page .fq-select:focus-visible{outline:none;border-color:var(--fq-running)}
.fq-topbar{flex:none;display:flex;align-items:center;justify-content:space-between;gap:16px;min-width:0;padding:10px 24px;padding-top:calc(10px + var(--dsh-frame-top-clearance,0px));background:var(--fq-bg);border-bottom:var(--fq-hairline) solid var(--fq-border)}
.fq-topbarLeft{display:flex;align-items:center;gap:8px;min-width:0}
.fq-titleGroup{min-width:0;display:flex;align-items:baseline;gap:12px;flex-wrap:wrap}
.fq-title{margin:0;font-size:20px;line-height:28px;font-weight:500;letter-spacing:0;white-space:nowrap;color:var(--fq-text)}
.fq-lead{margin:0;max-width:64ch;font-size:12px;line-height:20px;color:var(--fq-text-3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fq-topbarRight{flex:none;display:flex;align-items:center;justify-content:flex-end;gap:4px;flex-wrap:wrap}
.fq-statusText{margin-right:8px;font-size:12px;color:var(--fq-text-3);white-space:nowrap;font-variant-numeric:tabular-nums}
.fq-statusText--warn{color:var(--fq-retry)}
.fq-shell{flex:1;min-height:0;width:100%;display:flex;flex-direction:column;padding:0 24px 24px}
.fq-grid{flex:1;min-height:0;width:100%;display:grid;grid-template-columns:232px minmax(0,1fr);gap:0;align-items:stretch}
.fq-grid--collapsed{grid-template-columns:minmax(0,1fr)}
.fq-side{min-width:0;min-height:0;overflow:hidden;display:flex;flex-direction:column;padding:14px 12px 12px 0;border-right:var(--fq-hairline) solid var(--fq-border)}
.fq-sideHead{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 8px 8px;flex:none}
.fq-sideTitle{font-size:12px;line-height:18px;font-weight:600;color:var(--fq-text-3)}
.fq-sideCount{font-size:12px;line-height:18px;color:var(--fq-text-4);font-variant-numeric:tabular-nums}
.fq-searchWrap{position:relative;display:flex;align-items:center;margin:0 8px 8px;min-width:0}
.fq-searchIcon{position:absolute;left:8px;color:var(--fq-text-3);pointer-events:none}
.fq-searchInput{width:100%;height:30px;padding:0 26px 0 28px;border:var(--fq-hairline) solid var(--fq-border-control);border-radius:var(--fq-radius-sm);background:var(--fq-panel-input);color:var(--fq-text);font:inherit;font-size:12px;line-height:18px}
.fq-searchInput::placeholder{color:var(--fq-text-3);opacity:1}
.fq-searchInput::-webkit-search-cancel-button{display:none}
.fq-searchClear{position:absolute;right:4px;display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border:0;border-radius:var(--fq-radius-xs);background:transparent;color:var(--fq-text-3);cursor:pointer}
.fq-searchClear:hover{background:var(--fq-hover);color:var(--fq-text)}
.fq-sideEmpty{margin:4px 8px;font-size:12px;color:var(--fq-text-3)}
.fq-workspaceList{display:flex;flex-direction:column;gap:2px;flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable;padding-right:2px}
.fq-ws{display:flex;align-items:flex-start;gap:8px;width:100%;min-width:0;padding:6px 8px;border:0;border-radius:var(--fq-radius-sm);background:transparent;color:inherit;font:inherit;font-size:13px;text-align:left;cursor:pointer;transition:background .12s ease}
.fq-ws:hover:not(:disabled){background:var(--fq-hover)}
.fq-ws[aria-current="page"]{background:var(--fq-selected)}
.fq-ws:disabled{opacity:.5;cursor:default}
.fq-ws--empty .fq-wsTitle{font-weight:400;color:var(--fq-text-2)}
.fq-ws--empty .fq-wsState{color:var(--fq-text-3)}
.fq-ws--running .fq-wsTitle{font-weight:600}
.fq-ws--running .fq-wsState{color:var(--fq-running);font-weight:500}
.fq-ws--paused .fq-wsState{color:var(--fq-retry)}
.fq-ws--error .fq-wsState{color:var(--fq-fail);font-weight:500}
.fq-ws--done .fq-wsState{color:var(--fq-text-3)}
.fq-wsDot{flex:none;width:6px;height:6px;margin-top:6px;border-radius:50%;background:var(--fq-idle)}
.fq-wsDot[data-tone="brand"]{background:var(--fq-running)}
.fq-wsDot[data-tone="success"]{background:var(--fq-done)}
.fq-wsDot[data-tone="error"]{background:var(--fq-fail)}
.fq-wsDot[data-tone="warn"]{background:var(--fq-retry)}
.fq-wsCopy{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}
.fq-wsTop{display:flex;align-items:baseline;justify-content:space-between;gap:8px;min-width:0}
.fq-wsTitle{min-width:0;font-size:13px;line-height:18px;font-weight:500;color:var(--fq-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fq-ws[aria-current="page"] .fq-wsTitle{font-weight:600}
.fq-wsMeta{flex:none;font-size:11px;line-height:18px;color:var(--fq-text-3);font-variant-numeric:tabular-nums}
.fq-wsStateRow{display:flex;align-items:center;gap:8px;min-width:0}
.fq-wsState{flex:none;font-size:11px;line-height:16px;color:var(--fq-text-3);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fq-wsBar{flex:1 1 auto;min-width:24px;height:3px;border-radius:999px;background:var(--fq-subtle);overflow:hidden}
.fq-wsBarFill{display:block;height:100%;border-radius:999px;background:var(--fq-idle)}
.fq-wsBarFill[data-tone="brand"]{background:var(--fq-running)}
.fq-wsBarFill[data-tone="success"]{background:var(--fq-done)}
.fq-wsBarFill[data-tone="warn"]{background:var(--fq-retry)}
.fq-wsBarFill[data-tone="error"]{background:var(--fq-fail)}
.fq-sideNote{margin:8px 8px 0;font-size:11px;line-height:1.55;color:var(--fq-text-3);flex:none}
.fq-footer{margin:8px 8px 0;padding-top:8px;border-top:var(--fq-hairline) solid var(--fq-border-soft);color:var(--fq-text-3);font-size:11px;line-height:1.5;flex:none}
.fq-main{min-width:0;min-height:0;display:flex;flex-direction:column;gap:0;overflow:hidden;padding:0 2px 0 20px}
.fq-main>.fq-panel:not(.fq-queuePanel),.fq-main>.fq-card{flex:0 0 auto}
.fq-main>.fq-queuePanel{flex:1 1 auto}
.fq-panel{background:transparent;border:0;border-radius:0;padding:14px 0;min-width:0}
.fq-main>.fq-panel+.fq-panel{border-top:var(--fq-hairline) solid var(--fq-border)}
.fq-card{background:var(--fq-panel);border:var(--fq-hairline) solid var(--fq-border);border-radius:var(--fq-radius-card);padding:16px 18px;min-width:0}
.fq-headPanel{flex:none;display:flex;flex-direction:column;gap:6px;padding:12px 0 10px;border-bottom:var(--fq-hairline) solid var(--fq-border)}
.fq-headRow{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
.fq-headMain{min-width:0;flex:1 1 320px;display:flex;flex-direction:column;gap:2px}
.fq-titleLine{display:flex;align-items:center;gap:8px;flex-wrap:nowrap;min-width:0}
.fq-wsHeading{margin:0;font-size:16px;line-height:24px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:0 1 auto}
.fq-wsPathLine{font-size:11px;line-height:18px;color:var(--fq-text-3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1 1 auto}
.fq-tabs{flex:none;display:flex;align-items:center;gap:2px;padding:0 20px;border-bottom:var(--fq-hairline) solid var(--fq-border);min-width:0;overflow-x:auto;scrollbar-width:none}
.fq-tabs::-webkit-scrollbar{display:none}
.fq-mainTab{appearance:none;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--fq-text-3);font:inherit;font-size:13px;line-height:20px;font-weight:500;padding:9px 12px 8px;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;cursor:pointer;margin-bottom:-1px}
.fq-mainTab:hover{color:var(--fq-text)}
.fq-mainTab[aria-selected="true"]{color:var(--fq-text);border-bottom-color:var(--fq-running);font-weight:600}
.fq-tabDot{width:6px;height:6px;border-radius:50%;background:var(--fq-retry);flex:none}
.fq-tabCount{font-size:12px;color:var(--fq-text-3);font-variant-numeric:tabular-nums;font-weight:400}
.fq-mainTab[aria-selected="true"] .fq-tabCount{color:var(--fq-text-2)}
.fq-statusBand{flex:none;display:flex;flex-direction:column;gap:8px;padding-top:10px;min-width:0}
.fq-tabPanel{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;padding:0 20px 0 0;min-width:0}
.fq-tabPanel--overview{overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable}
.fq-tabPanel--plan{overflow:hidden}
.fq-tabPanel--overview>.fq-panel{padding:12px 0}
.fq-tabPanel--overview>.fq-panel+.fq-panel{border-top:var(--fq-hairline) solid var(--fq-border)}
.fq-headline{margin:4px 0 0;font-size:14px;line-height:22px;font-weight:500;color:var(--fq-text)}
.fq-sub{margin:0;max-width:76ch;font-size:12px;line-height:18px;color:var(--fq-text-2)}
.fq-needHuman{display:flex;align-items:flex-start;gap:6px;font-size:12px;line-height:18px;font-weight:500;color:var(--fq-retry);overflow-wrap:anywhere}
.fq-needHuman svg{flex:none;margin-top:2px}
.fq-actions{display:flex;align-items:center;justify-content:flex-end;flex:0 1 auto;gap:8px;flex-wrap:wrap}
.fq-badges{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.fq-badge{display:inline-flex;align-items:center;gap:4px;padding:1px 8px;border-radius:999px;border:0;background:var(--fq-subtle);color:var(--fq-text-2);font-size:11px;line-height:17px;font-weight:500;white-space:nowrap}
.fq-badge--brand{background:color-mix(in srgb,var(--fq-running) 10%,transparent);color:var(--fq-running)}
.fq-badge--success{background:color-mix(in srgb,var(--fq-done) 10%,transparent);color:var(--fq-done)}
.fq-badge--error{background:color-mix(in srgb,var(--fq-fail) 10%,transparent);color:var(--fq-fail)}
.fq-badge--warn{background:color-mix(in srgb,var(--fq-retry) 12%,transparent);color:var(--fq-retry)}
.fq-badge--idle{background:var(--fq-subtle);color:var(--fq-text-2)}
.fq-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 12px;border:var(--fq-hairline) solid var(--fq-border-control);border-radius:var(--fq-radius-control);background:var(--fq-panel);color:var(--fq-text);font:inherit;font-size:13px;font-weight:500;line-height:20px;white-space:nowrap;cursor:pointer;transition:background .12s ease,border-color .12s ease,opacity .12s ease}
.fq-btn:hover:not(:disabled){background:var(--fq-hover)}
.fq-btn:disabled{opacity:.4;cursor:not-allowed}
.fq-btn--primary{background:var(--fq-primary-bg);border-color:transparent;color:var(--fq-primary-fg)}
.fq-btn--primary:hover:not(:disabled){background:var(--fq-primary-hover)}
.fq-btn--quiet{border-color:transparent;background:transparent;color:var(--fq-text-2);height:28px;padding:0 8px;border-radius:var(--fq-radius-sm);font-weight:400}
.fq-btn--quiet:hover:not(:disabled){background:var(--fq-hover);color:var(--fq-text)}
.fq-btn--icon{padding:0;width:28px;height:28px}
.fq-link{appearance:none;border:0;background:transparent;padding:0;font:inherit;font-size:12px;color:var(--fq-link);cursor:pointer;text-align:left;text-decoration:none;border-radius:var(--fq-radius-xs)}
.fq-link:hover{text-decoration:underline;text-underline-offset:2px}
.fq-link:disabled{opacity:.45;cursor:not-allowed}
.fq-dangerLink{color:var(--fq-fail)}
.fq-spin{animation:fq-spin 1s linear infinite}
@keyframes fq-spin{to{transform:rotate(360deg)}}
.fq-notice{display:flex;align-items:flex-start;gap:8px;border:var(--fq-hairline) solid var(--fq-border);border-radius:var(--fq-radius-card);padding:10px 12px;background:var(--fq-panel);min-width:0}
.fq-notice--error{border-color:color-mix(in srgb,var(--fq-fail) 32%,var(--fq-border));background:color-mix(in srgb,var(--fq-fail) 5%,transparent)}
.fq-notice--success{border-color:color-mix(in srgb,var(--fq-done) 32%,var(--fq-border));background:color-mix(in srgb,var(--fq-done) 5%,transparent)}
.fq-noticeIcon{flex:none;margin-top:2px}
.fq-notice--error .fq-noticeIcon{color:var(--fq-fail)}
.fq-notice--success .fq-noticeIcon{color:var(--fq-done)}
.fq-notice--info .fq-noticeIcon{color:var(--fq-running)}
.fq-noticeBody{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px;align-items:flex-start}
.fq-noticeText{font-size:13px;overflow-wrap:anywhere}
.fq-noticeDetail{font-size:12px;color:var(--fq-text-2)}
.fq-noticeDetail summary{cursor:pointer}
.fq-migrated{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:8px 12px;border:0;border-radius:10px;background:var(--fq-subtle);color:var(--fq-text-2);font-size:12px;line-height:1.5}
.fq-migratedText{min-width:0;overflow-wrap:anywhere}
.fq-progressBlock{display:flex;flex-direction:column;gap:8px;padding:0 0 4px}
.fq-progressTop{display:flex;align-items:baseline;justify-content:flex-start;gap:10px;flex-wrap:wrap}
.fq-progressNums{display:flex;align-items:baseline;gap:6px;min-width:0}
.fq-bigNum{font-size:28px;line-height:32px;font-weight:600;letter-spacing:-.01em;font-variant-numeric:tabular-nums;color:var(--fq-text)}
.fq-bigDenom{font-size:13px;color:var(--fq-text-2);font-variant-numeric:tabular-nums}
.fq-bigPct{font-size:20px;line-height:28px;font-weight:600;letter-spacing:-.01em;color:var(--fq-running);font-variant-numeric:tabular-nums;margin-left:2px}
.fq-progress{height:6px;background:var(--fq-subtle);border-radius:999px;overflow:hidden}
.fq-progressFill{height:100%;border-radius:999px;background:var(--fq-running);transition:width .25s ease}
.fq-progressFill--brand{background:var(--fq-running)}
.fq-progressFill--success{background:var(--fq-done)}
.fq-progressFill--warn{background:var(--fq-retry)}
.fq-progressFill--error{background:var(--fq-fail)}
.fq-progressFill--idle{background:var(--fq-text-3)}
.fq-summaryBlock{display:flex;flex-direction:column;gap:8px;padding-top:12px;border-top:var(--fq-hairline) solid var(--fq-border-soft)}
.fq-h3{margin:0;font-size:14px;line-height:22px;font-weight:600;color:var(--fq-text)}
.fq-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(126px,1fr));gap:12px 20px;margin:0;padding:12px 16px;border-radius:10px;background:var(--fq-subtle)}
.fq-metric{min-width:0}
.fq-metric dt{font-size:11px;line-height:16px;font-weight:600;color:var(--fq-text-2)}
.fq-metric dd{margin:1px 0 0;font-size:18px;line-height:24px;font-weight:600;overflow-wrap:anywhere;font-variant-numeric:tabular-nums;color:var(--fq-text)}
.fq-metric--primary dd{font-size:22px;line-height:28px}
.fq-metricSub{display:block;font-size:11px;line-height:16px;font-weight:400;color:var(--fq-text-3)}
.fq-currentPanel{display:flex;flex-direction:column;gap:8px}
.fq-panelHead{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.fq-currentTitleBlock{display:flex;flex-direction:column;gap:2px;min-width:0}
.fq-currentIdLine{display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:wrap}
.fq-currentId{font-family:var(--fq-mono);font-size:11px;line-height:18px;padding:0 6px;border-radius:var(--fq-radius-xs);background:var(--fq-subtle);color:var(--fq-text-2)}
.fq-currentName{font-size:18px;line-height:26px;font-weight:600;letter-spacing:-.01em;overflow-wrap:anywhere}
.fq-currentEmpty{font-weight:400;font-size:14px;color:var(--fq-text-3)}
.fq-currentMetaBlock{display:flex;flex-direction:column;gap:6px;min-width:0}
.fq-currentMetaGrid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px 16px;margin:2px 0 0}
.fq-currentCell{min-width:0}
.fq-currentCell--wide{grid-column:span 2}
.fq-currentCell dt{font-size:11px;line-height:16px;font-weight:600;color:var(--fq-text-3);margin-bottom:1px}
.fq-currentCell dd{margin:0;font-size:12px;line-height:18px;color:var(--fq-text-2);overflow-wrap:anywhere}
.fq-currentCell .fq-mono{font-family:var(--fq-mono);font-size:11px;color:var(--fq-text-3)}
.fq-currentHint{margin:0;font-size:11px;line-height:16px;color:var(--fq-text-3);overflow-wrap:anywhere}
.fq-currentIssue{display:flex;flex-direction:column;gap:4px;padding:8px 10px;border:var(--fq-hairline) solid color-mix(in srgb,var(--fq-retry) 32%,transparent);border-radius:var(--fq-radius-sm);background:color-mix(in srgb,var(--fq-retry) 6%,transparent);font-size:12px;line-height:1.55}
.fq-currentIssue strong{font-size:12px;font-weight:600;color:var(--fq-text)}
.fq-currentIssue p{margin:0;color:var(--fq-text-2)}
.fq-currentIssue--error{border-color:color-mix(in srgb,var(--fq-fail) 32%,transparent);background:color-mix(in srgb,var(--fq-fail) 6%,transparent)}
.fq-retryPlan{display:flex;flex-direction:column;gap:2px;padding:8px 10px;border:var(--fq-hairline) solid color-mix(in srgb,var(--fq-retry) 28%,var(--fq-border));border-radius:var(--fq-radius-sm);background:var(--fq-subtle);font-size:12px;line-height:18px;color:var(--fq-text-2)}
.fq-retryPlan strong{font-size:12px;font-weight:600;color:var(--fq-text)}
.fq-timelineSection{display:flex;flex-direction:column;gap:8px;min-width:0;padding-top:4px}
.fq-taskTimeline{display:flex;flex-direction:column;gap:8px;min-width:0;padding:8px 12px 0}
.fq-timelineWrap{display:flex;flex-direction:column;gap:6px;min-width:0}
.fq-timelineHead{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap}
.fq-timeline{list-style:none;margin:0;padding:0 2px 0 0;display:flex;flex-direction:column;gap:2px;max-height:240px;overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable}
.fq-timelineItem{display:grid;grid-template-columns:58px 76px minmax(0,1fr) auto;align-items:baseline;gap:8px;padding:3px 0;font-size:12px;line-height:18px;min-width:0}
.fq-timelineTime{font-size:11px;color:var(--fq-text-3);font-variant-numeric:tabular-nums;white-space:nowrap}
.fq-timelineText{color:var(--fq-text-2);overflow-wrap:anywhere;min-width:0}
.fq-timelineSession{font-size:11px;justify-self:end;white-space:nowrap}
.fq-tlTag{display:inline-flex;align-items:center;justify-self:start;padding:0 6px;border-radius:999px;background:var(--fq-subtle);font-size:11px;line-height:17px;color:var(--fq-text-2);white-space:nowrap}
.fq-tlTag--info{background:color-mix(in srgb,var(--fq-running) 10%,transparent);color:var(--fq-running)}
.fq-tlTag--success{background:color-mix(in srgb,var(--fq-done) 10%,transparent);color:var(--fq-done)}
.fq-tlTag--warn{background:color-mix(in srgb,var(--fq-retry) 12%,transparent);color:var(--fq-retry)}
.fq-tlTag--error{background:color-mix(in srgb,var(--fq-fail) 10%,transparent);color:var(--fq-fail)}
.fq-tlTag--neutral{background:var(--fq-subtle);color:var(--fq-text-2)}
.fq-tlTag--none{visibility:hidden}
.fq-rawLog{margin-top:2px}
.fq-rawLog summary{cursor:pointer;font-size:12px;color:var(--fq-text-3);border-radius:var(--fq-radius-xs)}
.fq-rawLogLine{font-size:12px;line-height:18px;color:var(--fq-text-3);overflow-wrap:anywhere;margin-top:2px}
.fq-efficiency{display:flex;flex-direction:column;gap:6px;padding-top:12px;border-top:var(--fq-hairline) solid var(--fq-border)}
.fq-effTitle{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;font-size:13px;font-weight:600;color:var(--fq-text)}
.fq-effTitle .fq-fieldHint{font-weight:400}
.fq-effList{display:grid;grid-template-columns:repeat(auto-fit,minmax(126px,1fr));gap:8px 20px;margin:0}
.fq-eff{min-width:0}
.fq-eff dt{font-size:11px;line-height:16px;color:var(--fq-text-3)}
.fq-eff dd{margin:0;font-size:16px;line-height:22px;font-weight:600;color:var(--fq-text);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.fq-effSub{display:block;font-size:11px;line-height:16px;font-weight:400;color:var(--fq-text-3)}
.fq-effDetails{font-size:11px;color:var(--fq-text-3)}
.fq-effDetails summary{cursor:pointer}
.fq-effDetails p{margin:4px 0 0;line-height:1.55}
.fq-facts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:16px 0 0;padding-top:14px;border-top:var(--fq-hairline) solid var(--fq-border-soft)}
.fq-fact{min-width:0}
.fq-fact dt{font-size:11px;color:var(--fq-text-3);margin-bottom:2px}
.fq-fact dd{margin:0;font-size:12px;overflow-wrap:anywhere}
.fq-sessionRow{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
.fq-sessionId{display:inline-block;padding:1px 6px;border-radius:var(--fq-radius-xs);background:var(--fq-subtle);font-family:var(--fq-mono);font-size:11px;line-height:17px;color:var(--fq-text-2)}
.fq-copyBtn{width:24px;height:24px;min-height:24px;padding:0}
.fq-copied{font-size:11px;color:var(--fq-done)}
.fq-mono{font-family:var(--fq-mono);font-size:12px;overflow-wrap:anywhere}
.fq-errorText{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--fq-fail);font-family:var(--fq-mono);font-size:12px;line-height:1.5}
.fq-blocked{display:flex;gap:10px;align-items:flex-start;border:var(--fq-hairline) solid color-mix(in srgb,var(--fq-fail) 30%,transparent);border-radius:var(--fq-radius-card);padding:12px 14px;background:color-mix(in srgb,var(--fq-fail) 6%,transparent)}
.fq-blocked .fq-noticeIcon{color:var(--fq-fail)}
.fq-blockedBody{min-width:0;display:flex;flex-direction:column;gap:6px;align-items:flex-start}
.fq-blockedBody strong{font-size:13px;font-weight:600}
.fq-blockedBody p{margin:0;color:var(--fq-text-2);font-size:12px;line-height:1.55}
.fq-blocked .fq-btn{height:30px}
.fq-confirm{border:var(--fq-hairline) solid var(--fq-border);border-radius:var(--fq-radius-card);padding:12px 14px;background:var(--fq-subtle)}
.fq-confirm h4{margin:0 0 4px;font-size:13px;font-weight:600}
.fq-confirm p{margin:0 0 10px;color:var(--fq-text-2);font-size:12px;line-height:1.55}
.fq-recoveryBlock{display:flex;flex-direction:column;gap:6px;padding-top:10px;border-top:var(--fq-hairline) solid var(--fq-border-soft);font-size:12px}
.fq-recoveryHead{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;font-weight:600}
.fq-cardHeader{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.fq-queuePanel{flex:1 1 auto;display:flex;flex-direction:column;gap:6px;min-height:0;overflow:hidden}
.fq-taskToolbar{flex:none;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 0 4px;min-width:0}
.fq-taskToolbarLeft{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;min-width:0}
.fq-taskToolbarRight{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
.fq-taskSearchWrap{position:relative;display:flex;align-items:center;min-width:0}
.fq-taskSearch{width:170px;height:30px;padding:0 26px 0 28px;border:var(--fq-hairline) solid var(--fq-border-control);border-radius:var(--fq-radius-sm);background:var(--fq-panel-input);color:var(--fq-text);font:inherit;font-size:12px;line-height:18px}
.fq-taskSearch::placeholder{color:var(--fq-text-3);opacity:1}
.fq-taskSearch::-webkit-search-cancel-button{display:none}
.fq-taskHint{font-size:11px;line-height:16px;color:var(--fq-retry)}
.fq-taskAddForm{flex:none;padding:8px 10px;border:var(--fq-hairline) solid var(--fq-border);border-radius:var(--fq-radius-sm);background:var(--fq-panel);margin:4px 0}
.fq-count{font-size:12px;color:var(--fq-text-3);font-variant-numeric:tabular-nums}
.fq-filterRow{display:flex;flex-wrap:wrap;align-items:center;gap:4px;align-self:flex-start;padding:0;border:0;background:transparent;flex:none}
.fq-filter{appearance:none;border:0;border-radius:var(--fq-radius-sm);background:transparent;color:var(--fq-text-3);font:inherit;font-size:13px;line-height:20px;height:28px;padding:0 10px;cursor:pointer}
.fq-filter:hover{background:var(--fq-hover);color:var(--fq-text)}
.fq-filter[aria-pressed="true"]{background:var(--fq-hover);color:var(--fq-text);font-weight:500}
.fq-filterCount{font-variant-numeric:tabular-nums;font-weight:400;color:var(--fq-text-3)}
.fq-taskList{list-style:none;margin:0;padding:2px 0 0;display:flex;flex-direction:column;gap:1px;flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable;--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l1,var(--fq-border-strong));--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l1,var(--fq-text-3))}
.fq-task{border:0;border-radius:var(--fq-radius-sm);padding:0;background:transparent;transition:background .12s ease}
.fq-task:hover,.fq-task:has(.fq-taskDetail),.fq-task--active,.fq-task--current{background:var(--fq-subtle)}
.fq-task--current{box-shadow:inset 2px 0 0 var(--fq-running)}
.fq-task--located{background:color-mix(in srgb,var(--fq-running) 12%,transparent)}
.fq-taskRow{display:flex;align-items:center;gap:2px;min-width:0;padding:0 2px 0 0}
.fq-taskToggle{flex:1;min-width:0;display:flex;align-items:center;gap:8px;border:0;border-radius:var(--fq-radius-sm);background:transparent;color:inherit;font:inherit;text-align:left;padding:3px 8px;cursor:pointer}
.fq-taskIndex{flex:none;width:24px;height:18px;display:inline-flex;align-items:center;justify-content:flex-end;border:0;border-radius:0;background:transparent;color:var(--fq-text-3);font-size:11px;line-height:18px;font-variant-numeric:tabular-nums}
.fq-task--done .fq-taskIndex{color:var(--fq-text-4)}
.fq-task--active .fq-taskIndex{color:var(--fq-running);font-weight:600}
.fq-taskText{flex:1;min-width:0;display:flex;flex-direction:column;gap:0}
.fq-taskTitleLine{display:flex;align-items:baseline;gap:6px;min-width:0;line-height:18px}
.fq-taskId{flex:none;font-family:var(--fq-mono);font-size:11px;line-height:18px;color:var(--fq-text-3);font-weight:400}
.fq-taskCurrentTag{flex:none;font-size:11px;line-height:15px;padding:0 5px;border-radius:var(--fq-radius-xs);background:var(--fq-panel);color:var(--fq-text-2);border:var(--fq-hairline) solid var(--fq-border)}
.fq-taskTitle{display:block;min-width:0;flex:1 1 auto;font-size:13px;line-height:18px;font-weight:500;color:var(--fq-text);white-space:normal;overflow-wrap:anywhere}
.fq-task--upcoming .fq-taskTitle{font-weight:400}
.fq-task--waiting .fq-taskTitle{font-weight:400;color:var(--fq-text-2)}
.fq-task--done .fq-taskTitle{font-weight:400;color:var(--fq-text-2)}
.fq-taskSub{font-size:11px;line-height:15px;color:var(--fq-text-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fq-taskNote{color:var(--fq-text-2)}
.fq-taskState{flex:none;display:inline-flex;align-items:center;padding:1px 8px;border-radius:999px;background:var(--fq-subtle);font-size:11px;line-height:16px;color:var(--fq-text-3);white-space:nowrap}
.fq-taskState--active{background:color-mix(in srgb,var(--fq-running) 10%,transparent);color:var(--fq-running);font-weight:500}
.fq-taskState--done{background:transparent;color:var(--fq-text-3)}
.fq-taskState--deferred{background:color-mix(in srgb,var(--fq-retry) 12%,transparent);color:var(--fq-retry);font-weight:500}
.fq-taskState--waiting{background:var(--fq-subtle);color:var(--fq-text-3)}
.fq-taskState--upcoming{background:transparent;color:var(--fq-text-3)}
.fq-task--deferred .fq-taskTitle{color:var(--fq-text)}
.fq-chev{flex:none;color:var(--fq-text-3);transition:transform .15s ease}
.fq-taskToggle[aria-expanded="true"] .fq-chev,.fq-fold details[open]>summary .fq-chev{transform:rotate(180deg)}
.fq-taskAction{flex:none;width:28px;min-height:28px;height:28px;padding:0;gap:0;overflow:hidden;font-size:0;opacity:0;color:var(--fq-text-3);background:transparent;border-color:transparent}
.fq-task:hover .fq-taskAction,.fq-task:focus-within .fq-taskAction{opacity:1}
.fq-taskAction:hover:not(:disabled){background:var(--fq-hover);color:var(--fq-text)}
.fq-taskAction--done:hover:not(:disabled){color:var(--fq-done)}
.fq-stateBox{margin-top:8px}
.fq-taskDetail{margin:0 8px 10px 36px;padding:10px 12px;border:var(--fq-hairline) solid var(--fq-border-soft);border-radius:var(--fq-radius-sm);background:var(--fq-panel)}
.fq-detailLabel{font-size:12px;color:var(--fq-text-3)}
.fq-pre{margin:4px 0 10px;white-space:pre-wrap;overflow-wrap:anywhere;font-family:inherit;font-size:13px;line-height:1.6}
.fq-code{font-family:var(--fq-mono);font-size:12px}
.fq-evidence{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px;margin:2px 0 8px}
.fq-taskFoot{display:flex;flex-wrap:wrap;align-items:center;gap:10px;color:var(--fq-text-3);font-size:12px;margin-top:4px}
.fq-muted{color:var(--fq-text-3);font-size:12px;line-height:1.5;margin:0}
.fq-form{display:flex;flex-direction:column;gap:10px}
.fq-formRow{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px}
.fq-page input[type="checkbox"]{flex:none;appearance:none;width:16px;height:16px;margin:0;border:var(--fq-hairline) solid var(--fq-border-strong);border-radius:var(--fq-radius-xs);background:var(--fq-panel);display:inline-grid;place-content:center;cursor:pointer}
.fq-page input[type="checkbox"]::before{content:'';width:9px;height:5px;border-left:2px solid var(--fq-primary-fg);border-bottom:2px solid var(--fq-primary-fg);transform:translateY(-1px) rotate(-45deg) scale(0);transition:transform .1s ease}
.fq-page input[type="checkbox"]:checked{background:var(--fq-primary-bg);border-color:var(--fq-primary-bg)}
.fq-page input[type="checkbox"]:checked::before{transform:translateY(-1px) rotate(-45deg) scale(1)}
.fq-page input[type="checkbox"]:disabled{opacity:.4;cursor:not-allowed}
.fq-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:8px 12px}
.fq-fields>*{min-width:0}
.fq-field{display:flex;flex-direction:column;gap:4px;min-width:0}
.fq-fieldLabel{font-size:13px;line-height:20px;font-weight:500;color:var(--fq-text)}
.fq-fieldHint{font-size:12px;color:var(--fq-text-3);line-height:1.5}
.fq-input,.fq-textarea,.fq-select{width:100%;border:var(--fq-hairline) solid var(--fq-border-strong);border-radius:var(--fq-radius-control);background:var(--fq-panel-input);color:var(--fq-text);font:inherit;font-size:13px;line-height:1.5;padding:0 10px;height:34px}
.fq-textarea{height:auto;min-height:100px;padding:7px 10px;resize:vertical}
.fq-select{min-height:34px;padding-right:24px}
.fq-input::placeholder,.fq-textarea::placeholder{color:var(--fq-text-3);opacity:1}
.fq-textarea--code{font-family:var(--fq-mono);font-size:12px;min-height:180px;tab-size:2}
.fq-tabRow{display:flex;gap:4px;border-bottom:var(--fq-hairline) solid var(--fq-border);margin:12px 0}
.fq-tab{appearance:none;border:0;border-bottom:2px solid transparent;border-radius:var(--fq-radius-xs) var(--fq-radius-xs) 0 0;background:transparent;color:var(--fq-text-3);font:inherit;font-size:13px;font-weight:500;padding:6px 8px 8px;margin-bottom:-1px;cursor:pointer}
.fq-tab:hover{color:var(--fq-text)}
.fq-tab[aria-selected="true"]{color:var(--fq-text);border-bottom-color:var(--fq-primary-bg)}
.fq-editForm{display:flex;flex-direction:column;gap:10px}
.fq-editHead{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap}
.fq-editForm .fq-textarea{min-height:120px}
.fq-task>.fq-form{padding:8px 12px 16px}
.fq-summary{list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:13px;font-weight:500;color:var(--fq-text-2)}
.fq-summary:hover{color:var(--fq-text)}
.fq-summary::-webkit-details-marker{display:none}
.fq-fold{padding:0}
.fq-foldHead{padding:12px 0}
.fq-foldBody{padding:0 0 16px;display:flex;flex-direction:column;gap:8px}
.fq-helpBody p{margin:0 0 10px;font-size:13px;line-height:1.65}
.fq-helpBody ul{margin:0 0 10px;padding-left:18px;color:var(--fq-text-2)}
.fq-helpBody li{margin:4px 0;font-size:13px;line-height:1.65}
.fq-helpBody pre{border:var(--fq-hairline) solid var(--fq-border);border-radius:var(--fq-radius-sm);padding:10px 12px;background:var(--fq-subtle);margin:0}
.fq-sep{border:0;border-top:var(--fq-hairline) solid var(--fq-border-soft);margin:2px 0;width:100%}
.fq-fallback{border:var(--fq-hairline) solid var(--fq-border);border-radius:var(--fq-radius-sm);padding:10px;display:flex;flex-direction:column;gap:8px;background:var(--fq-panel)}
.fq-scope{border:var(--fq-hairline) solid var(--fq-border-soft);border-radius:var(--fq-radius-sm);padding:10px 12px;background:var(--fq-subtle);display:flex;flex-direction:column;gap:4px}
.fq-scope strong{font-size:12px;font-weight:600;color:var(--fq-text-2)}
.fq-emptyIcon{display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:var(--fq-radius-sm);background:var(--fq-subtle);color:var(--fq-text-3);margin-bottom:8px}
.fq-workspaceEmpty{display:flex;align-items:center;justify-content:center;min-height:240px;color:var(--fq-text-3);text-align:center;font-size:13px}
.fq-loadingState{display:flex;align-items:center;justify-content:center;gap:8px;padding:36px 0;color:var(--fq-text-3);font-size:13px}
.fq-insertPosition{display:flex;align-items:center;gap:6px;font-size:12px;line-height:18px;font-weight:500;color:var(--fq-text-2)}
.fq-emptyPanel{display:flex;flex-direction:column;align-items:stretch;gap:8px;max-width:760px;padding:20px 0}
.fq-emptyPanel .fq-headline{margin:0;font-size:16px;line-height:24px;font-weight:600}
.fq-emptyPanel .fq-form{width:100%}
.fq-emptyPanel .fq-tabRow{margin:8px 0}
.fq-drawerLayer{position:fixed;inset:0;z-index:60;display:flex;justify-content:flex-end}
.fq-drawerBackdrop{position:absolute;inset:0;background:var(--fq-mask)}
.fq-drawer{position:relative;display:flex;flex-direction:column;width:min(600px,100vw);height:100%;min-width:0;background:var(--fq-panel-strong);border-left:var(--fq-hairline) solid var(--fq-border-control);color:var(--fq-text);font-family:var(--fq-font);font-size:14px;line-height:1.5}
.fq-drawerHead{flex:none;display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:16px 24px 12px;padding-top:calc(16px + var(--dsh-frame-top-clearance,0px));border-bottom:var(--fq-hairline) solid var(--fq-border)}
.fq-drawerTitle{margin:0;font-size:16px;line-height:24px;font-weight:500}
.fq-drawerSub{margin:2px 0 0;font-size:12px;line-height:1.5;color:var(--fq-text-3)}
.fq-setNav{flex:none;display:flex;gap:4px;overflow-x:auto;padding:8px 24px;border-bottom:var(--fq-hairline) solid var(--fq-border);background:var(--fq-bg)}
.fq-setNavBtn{appearance:none;border:0;border-radius:var(--fq-radius-sm);background:transparent;color:var(--fq-text-3);font:inherit;font-size:13px;line-height:20px;font-weight:500;height:28px;padding:0 10px;white-space:nowrap;cursor:pointer}
.fq-setNavBtn:hover{background:var(--fq-hover);color:var(--fq-text)}
.fq-drawerForm{flex:1;min-height:0;display:flex;flex-direction:column}
.fq-drawerBody{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:16px 24px 24px;display:flex;flex-direction:column;gap:16px}
.fq-drawerFoot{flex:none;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:12px 24px;border-top:var(--fq-hairline) solid var(--fq-border);background:var(--fq-panel-strong)}
.fq-setGroup{display:flex;flex-direction:column;gap:10px;padding-bottom:16px;border-bottom:var(--fq-hairline) solid var(--fq-border);scroll-margin-top:12px}
.fq-setGroup:last-of-type{border-bottom:0;padding-bottom:4px}
.fq-setGroupTitle{margin:0;font-size:14px;line-height:22px;font-weight:600}
.fq-subTitle{font-size:13px;line-height:20px;font-weight:600}
.fq-dirtyHint{margin-left:auto;font-size:12px;color:var(--fq-retry)}
.fq-confirmLayer{position:absolute;inset:0;z-index:2;display:flex;align-items:center;justify-content:center;padding:20px;background:var(--fq-mask)}
.fq-confirmBox{width:min(360px,100%);display:flex;flex-direction:column;gap:8px;padding:16px;background:var(--fq-panel);border:var(--fq-hairline) solid var(--fq-border-strong);border-radius:var(--fq-radius-card)}
.fq-confirmBox h4{margin:0;font-size:15px;line-height:22px;font-weight:600}
.fq-confirmBox p{margin:0;font-size:13px;line-height:1.6;color:var(--fq-text-2)}
.fq-helpDrawer{width:min(560px,100vw)}
.fq-archiveTrigger{padding:0 8px 0 10px;background:color-mix(in srgb,var(--fq-running) 10%,var(--fq-panel));border-color:color-mix(in srgb,var(--fq-running) 35%,var(--fq-border-control));font-weight:600}
.fq-archiveTrigger:hover:not(:disabled){background:color-mix(in srgb,var(--fq-running) 16%,var(--fq-panel));border-color:var(--fq-running)}
.fq-archiveBtnCount{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;padding:0 6px;border-radius:999px;background:var(--fq-primary-bg);color:var(--fq-primary-fg);font-size:11px;line-height:1;font-weight:700;font-variant-numeric:tabular-nums}
.fq-archiveDrawer{width:min(640px,100vw)}
.fq-archiveBody{gap:12px}
.fq-archiveFilters{margin-bottom:2px}
.fq-archiveList{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;min-width:0}
.fq-archiveItem{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;padding:10px 12px;border:var(--fq-hairline) solid var(--fq-border);border-radius:var(--fq-radius-sm);background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;min-width:0}
.fq-archiveItem:hover:not(:disabled){background:var(--fq-hover);border-color:var(--fq-border-control)}
.fq-archiveItem:disabled{cursor:default;opacity:.78}
.fq-archiveItem>.fq-chev{transform:rotate(-90deg)}
.fq-archiveItemMain{display:flex;flex-direction:column;gap:3px;min-width:0;flex:1}
.fq-archiveItemTop{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.fq-archiveWorkspace{font-size:13px;line-height:20px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.fq-archivePath{font-size:11px;line-height:16px;color:var(--fq-text-3);overflow-wrap:anywhere}
.fq-archiveMeta{display:flex;align-items:center;gap:6px 10px;flex-wrap:wrap;font-size:12px;line-height:18px;color:var(--fq-text-2)}
.fq-archiveEmpty{margin:0;padding:20px 0;text-align:center;font-size:13px;line-height:1.6;color:var(--fq-text-3)}
.fq-archiveHeadTitle{display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-width:0}
.fq-archiveBack{align-self:flex-start}
.fq-archiveBack .fq-chev{transform:rotate(90deg)}
.fq-archiveDetail{display:flex;flex-direction:column;gap:14px;min-width:0}
.fq-archiveDetailHead{display:flex;flex-direction:column;gap:6px;min-width:0}
.fq-archiveDetailTitle{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0;font-size:16px;line-height:24px;font-weight:600;overflow-wrap:anywhere}
.fq-archiveDetailStats{display:flex;align-items:center;gap:6px 12px;flex-wrap:wrap;font-size:12px;line-height:18px;color:var(--fq-text-2)}
.fq-archiveSearchRow{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
.fq-archiveTaskSearch{width:min(280px,65vw)}
.fq-archiveRules summary{cursor:pointer;font-size:12px;line-height:20px;color:var(--fq-text-2)}
.fq-archiveRules pre{margin:4px 0 0;padding:8px 10px;border:var(--fq-hairline) solid var(--fq-border-soft);border-radius:var(--fq-radius-sm);background:var(--fq-subtle)}
.fq-archiveTasks{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px;min-width:0}
.fq-archiveTask{display:block;min-width:0;padding:0;border:var(--fq-hairline) solid var(--fq-border);border-radius:var(--fq-radius-sm);background:var(--fq-panel);overflow:hidden}
.fq-archiveTaskHead{display:flex;align-items:flex-start;gap:6px;flex-wrap:wrap;min-width:0;padding:10px 12px;cursor:pointer;list-style:none}
.fq-archiveTaskHead::-webkit-details-marker{display:none}
.fq-archiveTaskHead:hover{background:var(--fq-hover)}
.fq-archiveTask[open] .fq-archiveTaskHead .fq-chev{transform:rotate(180deg)}
.fq-archiveTaskBody{display:flex;flex-direction:column;gap:4px;min-width:0;padding:0 12px 10px}
.fq-archiveTaskHead .fq-taskIndex{flex:none;width:auto;padding:0;justify-content:flex-start}
.fq-archiveTaskTitle{font-size:13px;line-height:18px;font-weight:600;overflow-wrap:anywhere;min-width:0}
.fq-archiveTaskHead .fq-taskState{margin-left:auto}
.fq-archivePromptBlock{display:flex;flex-direction:column;gap:2px;min-width:0}
.fq-archiveTaskPrompt{margin:2px 0 0;font-size:13px;line-height:1.6}
.fq-archiveTask .fq-taskFoot{margin-top:2px}
.fq-archiveCallout{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:4px;padding-top:12px;border-top:var(--fq-hairline) solid var(--fq-border-soft)}
.fq-archiveCalloutText{flex:1 1 240px;min-width:0;display:flex;flex-direction:column;gap:2px}
.fq-archiveCalloutTitle{font-size:13px;line-height:20px;font-weight:500}
@media (max-width:900px){
  .fq-currentMetaGrid{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
  .fq-lead{display:none}
  .fq-wsPathLine{display:none}
}
@media (max-width:860px){
  .fq-page{display:block;height:100%;overflow-y:auto;overflow-x:hidden}
  .fq-topbar{position:sticky;top:0;z-index:10;padding:10px 16px;padding-top:calc(10px + var(--dsh-frame-top-clearance,0px));background:var(--fq-bg)}
  .fq-shell{display:block;padding:0 16px 24px}
  .fq-grid{display:flex;flex-direction:column;gap:0}
  .fq-side{display:block;overflow:visible;padding:12px 0;border-right:0;border-bottom:var(--fq-hairline) solid var(--fq-border)}
  .fq-searchWrap{margin:0 0 8px;max-width:320px}
  .fq-workspaceList{flex-direction:row;gap:8px;overflow-x:auto;padding-bottom:4px}
  .fq-ws{flex:0 0 220px}
  .fq-sideNote{margin:8px 8px 0}
  .fq-footer{margin:10px 8px 0}
  .fq-tabs{padding:0 16px}
  .fq-main{overflow:visible;padding:0}
  .fq-tabPanel{padding:0}
  .fq-tabPanel--overview,.fq-tabPanel--plan{overflow:visible;flex:none}
  .fq-tabPanel[style*="display: none"]{display:none !important}
  .fq-queuePanel{flex:none;min-height:0;overflow:visible}
  .fq-taskList{flex:none;min-height:0;overflow:visible}
  .fq-taskAction{opacity:1;width:auto;padding:0 8px;gap:6px;font-size:12px;height:28px}
  .fq-drawer{width:100%}
  .fq-actions{justify-content:flex-start}
}
@media (max-width:560px){
  .fq-title{font-size:20px}
  .fq-topbar{flex-wrap:wrap;gap:8px}
  .fq-topbarRight{flex:1 1 100%;justify-content:flex-start}
  .fq-statusText{margin-right:0}
  .fq-currentMetaGrid,.fq-facts{grid-template-columns:minmax(0,1fr)}
  .fq-currentCell--wide{grid-column:auto}
  .fq-timelineItem{grid-template-columns:54px 72px minmax(0,1fr)}
  .fq-timelineSession{grid-column:2 / -1;justify-self:start}
  .fq-taskRow{flex-wrap:wrap}
  .fq-taskToggle{flex:1 1 220px}
  .fq-taskDetail{margin-left:0}
  .fq-taskSearch{width:140px}
  .fq-drawerHead,.fq-setNav,.fq-drawerBody,.fq-drawerFoot{padding-left:16px;padding-right:16px}
}
@media (prefers-reduced-motion:reduce){.fq-spin{animation:none}.fq-progressFill{transition:none}.fq-chev{transition:none}.fq-task{transition:none}}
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
        case 'settings':
          return h(
            'svg',
            base,
            h('path', { d: 'M4 7h9M17 7h3M4 17h3M11 17h9' }),
            h('circle', { cx: 15, cy: 7, r: 2.2 }),
            h('circle', { cx: 9, cy: 17, r: 2.2 }),
          );
        case 'copy':
          return h(
            'svg',
            base,
            h('rect', { x: 9, y: 9, width: 10, height: 10, rx: 2 }),
            h('path', { d: 'M5 15V6a2 2 0 0 1 2-2h9' }),
          );
        case 'search':
          return h('svg', base, h('circle', { cx: 11, cy: 11, r: 6 }), h('path', { d: 'M20 20l-4.2-4.2' }));
        case 'sidebar':
          return h(
            'svg',
            base,
            h('rect', { x: 3.5, y: 4.5, width: 17, height: 15, rx: 2 }),
            h('path', { d: 'M9 4.5v15' }),
          );
        case 'crosshair':
          return h(
            'svg',
            base,
            h('circle', { cx: 12, cy: 12, r: 7 }),
            h('path', { d: 'M12 2v3M12 19v3M2 12h3M19 12h3' }),
            h('circle', { cx: 12, cy: 12, r: 1.5, fill: 'currentColor', stroke: 'none' }),
          );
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
        const wrapped = new Error(error && error.message ? error.message : String(error));
        wrapped.network = true;
        throw wrapped;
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

    function defaultUiPrefs() {
      return { activeTab: 'overview', sideCollapsed: false, workspaces: {}, dismissals: {} };
    }

    function loadUiPrefs() {
      try {
        const raw = window.localStorage.getItem(UI_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            return {
              activeTab: parsed.activeTab === 'plan' ? 'plan' : 'overview',
              sideCollapsed: Boolean(parsed.sideCollapsed),
              workspaces: parsed.workspaces && typeof parsed.workspaces === 'object' ? parsed.workspaces : {},
              dismissals: parsed.dismissals && typeof parsed.dismissals === 'object' ? parsed.dismissals : {},
            };
          }
        }
      } catch {}
      return defaultUiPrefs();
    }

    function persistUiPrefs(prefs) {
      try {
        window.localStorage.setItem(UI_STORAGE_KEY, JSON.stringify(prefs));
      } catch {}
    }

    let locateTimer = null;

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
        { className: 'fq-rawLog' },
        h('summary', null, t('rawLogCount').replace('{n}', String(log.length))),
        log.map((entry, i) =>
          h(
            'div',
            { key: i, className: 'fq-rawLogLine' },
            formatClock(entry.time) + ' · ' + entry.action + ' ',
            entry.session
              ? h('button', { type: 'button', className: 'fq-link', onClick: () => open(entry.session) }, entry.session)
              : null,
          ),
        ),
      );
    }

    function isoTime(ms) {
      try {
        return new Date(ms).toISOString();
      } catch {
        return '';
      }
    }

    function timelineKindMeta(kind, t) {
      const map = {
        dispatch: ['timelineKindDispatch', 'info'],
        retry: ['timelineKindRetry', 'warn'],
        switch: ['timelineKindSwitch', 'info'],
        acceptance: ['timelineKindAcceptance', 'success'],
        safe_pause: ['timelineKindSafePause', 'error'],
        manual_abort: ['timelineKindManualAbort', 'error'],
        confirm: ['timelineKindConfirm', 'info'],
        suspend: ['timelineKindSuspend', 'warn'],
        health: ['timelineKindHealth', 'neutral'],
        waiting: ['timelineKindWaiting', 'warn'],
        manual_retry: ['timelineKindManualRetry', 'info'],
      }[kind];
      return map ? { label: t(map[0]), tone: map[1] } : null;
    }

    function timelineEntries(entries) {
      const seen = new Set();
      const list = [];
      for (const entry of Array.isArray(entries) ? entries : []) {
        if (!entry || typeof entry !== 'object' || typeof entry.action !== 'string') continue;
        const time = Number(entry.time);
        if (!Number.isFinite(time) || time <= 0) continue;
        const key = [
          time,
          entry.task || '',
          entry.generation ?? '',
          entry.action,
          entry.kind || '',
          entry.session || '',
          entry.reason || '',
          entry.model || '',
          entry.stage || '',
          entry.attempts || '',
        ].join('\u0000');
        if (seen.has(key)) continue;
        seen.add(key);
        list.push(entry);
      }
      return list.sort((a, b) => a.time - b.time);
    }

    function currentTimeline(q, current) {
      if (!current) return [];
      const list = [];
      if (Array.isArray(q?.recovery?.log)) {
        for (const entry of q.recovery.log) {
          if (entry && (!entry.task || entry.task === current.id)) list.push(entry);
        }
      }
      if (Array.isArray(current.log)) list.push(...current.log);
      return timelineEntries(list);
    }

    function timelineNode(entries, t, open, options = {}) {
      const list = timelineEntries(entries);
      if (!list.length) return null;
      const showAll = Boolean(options.showAll);
      const recentLimit = options.recentLimit || 12;
      const shown = showAll ? (list.length > 40 ? list.slice(-40) : list) : list.slice(-recentLimit);
      const truncated = list.length > shown.length;
      const canToggle = list.length > recentLimit && typeof options.onToggleAll === 'function';
      return h(
        'div',
        { className: 'fq-timelineWrap' },
        h(
          'div',
          { className: 'fq-timelineHead' },
          h('span', { className: 'fq-subTitle' }, t('timelineTitle')),
          h(
            'span',
            { className: 'fq-formRow', style: { gap: '8px' } },
            truncated && (!canToggle || showAll)
              ? h('span', { className: 'fq-fieldHint' }, t('timelineTruncated').replace('{n}', String(shown.length)))
              : null,
            canToggle
              ? h(
                  'button',
                  { type: 'button', className: 'fq-link', onClick: options.onToggleAll },
                  showAll ? t('showRecentEvents') : t('viewRecentEvents'),
                )
              : null,
          ),
        ),
        h(
          'ol',
          { className: 'fq-timeline' },
          ...shown.map((entry, index) => {
            const meta = timelineKindMeta(entry.kind, t);
            return h(
              'li',
              { key: index, className: 'fq-timelineItem', 'data-kind': entry.kind || undefined },
              h(
                'time',
                { className: 'fq-timelineTime', dateTime: isoTime(entry.time) || undefined },
                formatClock(entry.time),
              ),
              meta
                ? h('span', { className: 'fq-tlTag fq-tlTag--' + meta.tone }, meta.label)
                : h('span', { className: 'fq-tlTag fq-tlTag--none', 'aria-hidden': true }),
              h('span', { className: 'fq-timelineText' }, entry.action),
              entry.session
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'fq-link fq-timelineSession',
                      title: entry.session,
                      onClick: () => open(entry.session),
                    },
                    shortenSession(entry.session),
                  )
                : h('span', { className: 'fq-timelineSession' }),
            );
          }),
        ),
      );
    }

    function retryPlanFor(q, current, now, t) {
      if (!q || q.phase !== 'retry_wait') return null;
      if (!q.enabled) return { paused: true };
      if (!Number.isFinite(now)) return null;
      let at = null;
      let attemptText = null;
      if (q.recovery && Number.isFinite(q.recovery.at)) {
        at = q.recovery.at;
        attemptText = t('retryAttemptsLabel')
          .replace('{used}', String(q.recovery.attempts ?? 0))
          .replace('{total}', String(q.recovery.maxAttempts ?? 0));
      } else if (current && Number.isFinite(current.waitUntil)) {
        at = current.waitUntil;
        const stage = current.plan?.stage;
        if (stage) {
          attemptText =
            stage.label +
            ' · ' +
            t('retryStageAttempts')
              .replace('{used}', String(stage.attemptsUsed || 0))
              .replace('{total}', String(stage.attempts ?? 0));
        }
      }
      if (!Number.isFinite(at)) return null;
      const remainingMs = at - now;
      const strategyLabel = q.recovery?.strategy
        ? t(
            {
              replace: 'replaceSession',
              resume: 'recovering',
              inspect: 'inspect',
              create: 'create',
            }[q.recovery.strategy] || 'recovering',
          )
        : null;
      const countText =
        remainingMs > 0
          ? t('nextRetry') +
            ' ' +
            formatClock(at) +
            ' · ' +
            t('retryCountdown').replace('{left}', formatCountdown(remainingMs))
          : t('retryDueNow');
      return { paused: false, at, remainingMs, attemptText, strategyLabel, countText };
    }

    function efficiencyFor(q, summary, current, now) {
      if (!q || !summary || !(summary.done > 0)) return null;
      const entries = (Array.isArray(q.history) ? q.history : []).filter((item) => item && typeof item.id === 'string');
      const validDurations = entries
        .map((item) => item.durationMs)
        .filter((value) => typeof value === 'number' && Number.isFinite(value) && value > 0);
      const avgMs = validDurations.length
        ? validDurations.reduce((total, value) => total + value, 0) / validDurations.length
        : null;

      const validFinished = entries.filter(
        (item) => typeof item.finished === 'number' && Number.isFinite(item.finished),
      );
      const missingFinished = Math.max(0, summary.done - validFinished.length);
      let recentHour = null;
      if (Number.isFinite(now) && missingFinished === 0) {
        recentHour = validFinished.filter((item) => item.finished <= now && now - item.finished <= 3600000).length;
      }

      const reliableDone = entries.filter(
        (item) =>
          Number.isInteger(item.generation) &&
          Number.isInteger(item.takeovers) &&
          typeof item.remote === 'boolean' &&
          typeof item.finished === 'number' &&
          Number.isFinite(item.finished),
      );
      let rates = null;
      if (summary.done > 0 && reliableDone.length === summary.done) {
        const n = reliableDone.length;
        const firstPass = reliableDone.filter(
          (item) => (item.generation || 0) <= 1 && (item.takeovers || 0) === 0,
        ).length;
        const retried = reliableDone.filter((item) => (item.generation || 0) > 1 || (item.takeovers || 0) > 0).length;
        const local = reliableDone.filter((item) => item.remote === false).length;
        rates = { n, firstPass, retried, local };
      }

      const remaining = Math.max(0, summary.total - summary.done);
      let estimate = null;
      if (avgMs !== null && validDurations.length >= 3 && remaining > 0) {
        const elapsedCurrent =
          current && ['running', 'confirming', 'recovering'].includes(current.state)
            ? Math.max(0, Number(current.elapsedMs) || 0)
            : 0;
        const ms = Math.max(0, remaining * avgMs - elapsedCurrent);
        estimate = { ms, remaining, samples: validDurations.length, avgMs };
      }

      if (avgMs === null && recentHour === null && rates === null && estimate === null) return null;
      return { avgMs, avgSamples: validDurations.length, recentHour, rates, estimate };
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

    function formatArchiveDate(ms) {
      if (!ms) return '';
      try {
        return new Date(ms).toLocaleString([], {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
      } catch {
        return '';
      }
    }

    function archiveWorkspaceName(archive, t) {
      if (archive.workspaceTitle) return archive.workspaceTitle;
      const value = String(archive.workspacePath || '').replace(/[\\/]+$/, '');
      const base = value.slice(Math.max(value.lastIndexOf('/'), value.lastIndexOf('\\')) + 1);
      return base || t('archivesUnknownWorkspace');
    }

    function archiveMatchesWorkspace(archive, workspace) {
      return Boolean(
        workspace &&
          (archive.workspaceId === workspace.id || (archive.workspacePath && archive.workspacePath === workspace.path)),
      );
    }

    function useFallbackWorkspaces(selector) {
      return selector({ archivedSessionIds: [] });
    }

    function formatDuration(ms) {
      if (!Number.isFinite(ms) || ms <= 0) return '0s';
      const total = Math.round(ms / 1000);
      if (total < 60) return total + 's';
      const minutes = Math.floor(total / 60);
      const seconds = total % 60;
      if (minutes < 60) return minutes + 'm' + (seconds ? ' ' + seconds + 's' : '');
      const hours = Math.floor(minutes / 60);
      const mins = minutes % 60;
      if (hours < 24) return hours + 'h ' + mins + 'm';
      const days = Math.floor(hours / 24);
      const remHours = hours % 24;
      return days + 'd ' + (remHours ? remHours + 'h ' : '') + mins + 'm';
    }

    function formatCountdown(ms) {
      if (!Number.isFinite(ms)) return '';
      const total = Math.max(0, Math.ceil(ms / 1000));
      const minutes = Math.floor(total / 60);
      const seconds = total % 60;
      if (minutes >= 60) {
        const hours = Math.floor(minutes / 60);
        return hours + 'h ' + String(minutes % 60) + 'm';
      }
      return minutes + 'm ' + String(seconds).padStart(2, '0') + 's';
    }

    function shortenSession(id) {
      const value = String(id || '');
      if (value.length <= 12) return value;
      return value.slice(0, 8) + '…' + value.slice(-4);
    }

    function shortModelName(selection) {
      const value = String(selection?.model || selection || '');
      if (!value) return '';
      const tail = value.split('/').pop().trim();
      return tail.length > 26 ? tail.slice(0, 24) + '…' : tail;
    }

    function resolveDefaultModel(task, q) {
      if (task?.modelSelection) return { selection: task.modelSelection, sourceKey: 'modelSourceTask' };
      if (task?.plan?.stage?.modelSelection)
        return { selection: task.plan.stage.modelSelection, sourceKey: 'modelSourceStage' };
      if (q?.modelSelection) return { selection: q.modelSelection, sourceKey: 'modelSourceQueue' };
      return { selection: null, sourceKey: 'modelSourceDsh' };
    }

    function modelTextOf(selection) {
      return selection ? selection.provider + ' / ' + selection.model : '';
    }

    function workspaceStateClass(workspace) {
      if (workspace.isExternal) return 'fq-ws--external';
      if (!workspace.queue) return 'fq-ws--empty';
      const tone = phaseTone(workspace);
      if (tone === 'brand') return 'fq-ws--running';
      if (tone === 'success') return 'fq-ws--done';
      if (tone === 'error') return 'fq-ws--error';
      if (tone === 'warn') return 'fq-ws--paused';
      return 'fq-ws--idle';
    }

    function interventionsFor(q, summary, t) {
      const list = [];
      if (q.phase === 'blocked') {
        if (q.pause?.kind === 'safety') list.push(t('intSafety'));
        else if (q.pause?.kind !== 'system') list.push(t('intBlocked'));
      }
      if (q.phase === 'halted') list.push(t('intHalted'));
      if (q.waiting) list.push(t('intWaiting'));
      if (summary && summary.deferred > 0) list.push(t('intDeferred').replace('{n}', String(summary.deferred)));
      return list;
    }

    function taskStateMeta(stateName, t) {
      const info = {
        done: ['taskStateDone', 'done'],
        running: ['taskStateRunning', 'active'],
        confirming: ['taskStateConfirming', 'active'],
        recovering: ['taskStateRecovering', 'active'],
        deferred: ['taskStateDeferred', 'deferred'],
        waiting_dependency: ['taskStateWaiting', 'waiting'],
        pending: ['taskStatePending', 'upcoming'],
      }[stateName] || ['taskStatePending', 'upcoming'];
      return { label: t(info[0]), rowState: info[1] };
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
      const { variant, icon, children, className, ...rest } = props;
      const tone = variant === 'primary' ? ' fq-btn--primary' : variant === 'quiet' ? ' fq-btn--quiet' : '';
      return h(
        'button',
        { type: 'button', className: 'fq-btn' + tone + (className ? ' ' + className : ''), ...rest },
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
      stateDraft,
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
      const [stateTarget, setStateTarget] = useState('');
      const [stateConfirm, setStateConfirm] = useState(false);
      const [stateSaving, setStateSaving] = useState(false);
      const [stateError, setStateError] = useState(null);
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

      const taskState = task.state || (history ? 'done' : 'pending');
      const stateOptions = [];
      if (taskState === 'done') {
        if (history?.manual) stateOptions.push(['pending', t('undoDone')]);
      } else if (taskState === 'deferred') {
        stateOptions.push(['done', t('markDone')]);
        stateOptions.push(['pending', t('markPending')]);
      } else if (!['running', 'confirming', 'recovering'].includes(taskState)) {
        stateOptions.push(['done', t('markDone')]);
        stateOptions.push(['deferred', t('markDeferred')]);
      }
      const selectedState = stateOptions.some(([value]) => value === stateTarget)
        ? stateTarget
        : stateOptions[0]?.[0] || '';
      const needsStateConfirm = selectedState === 'done' || (selectedState === 'pending' && taskState === 'done');

      useEffect(() => {
        if (!stateDraft) return;
        setStateTarget(stateDraft);
        setStateConfirm(true);
        setStateError(null);
      }, [stateDraft]);

      async function applyState() {
        if (!selectedState || stateSaving) return;
        setStateSaving(true);
        setStateError(null);
        try {
          await requestJson(apiPath('task-state'), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ workspaceId, id: task.id, state: selectedState }),
          });
          setStateConfirm(false);
          setStateTarget('');
          if (onChanged) onChanged(t('stateChanged'));
        } catch (error) {
          setStateError(String(error && error.message ? error.message : error));
        } finally {
          setStateSaving(false);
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
        task.plan?.stage || task.actualModel || task.elapsedMs || task.nextAction || task.takeovers
          ? h(
              'dl',
              { className: 'fq-currentMetaGrid', style: { gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))' } },
              task.plan?.stage
                ? h(
                    'div',
                    { className: 'fq-currentCell' },
                    h('dt', null, t('stageLabel')),
                    h(
                      'dd',
                      null,
                      task.plan.stage.label +
                        ' ' +
                        (task.plan.stage.attemptsUsed || 0) +
                        '/' +
                        (task.plan.stage.attempts ?? '—') +
                        (task.plan.stage.modelSelection ? ' · ' + modelTextOf(task.plan.stage.modelSelection) : ''),
                    ),
                  )
                : null,
              task.actualModel
                ? h(
                    'div',
                    { className: 'fq-currentCell' },
                    h('dt', null, t('actualModelLabel')),
                    h('dd', null, modelTextOf(task.actualModel)),
                  )
                : null,
              task.elapsedMs
                ? h(
                    'div',
                    { className: 'fq-currentCell' },
                    h('dt', { title: t('elapsedHint') }, t('elapsedLabel')),
                    h('dd', { title: t('elapsedHint') }, formatDuration(task.elapsedMs)),
                  )
                : null,
              task.nextAction
                ? h(
                    'div',
                    { className: 'fq-currentCell' },
                    h('dt', null, t('nextActionLabel')),
                    h('dd', null, task.nextAction),
                  )
                : null,
              task.takeovers
                ? h(
                    'div',
                    { className: 'fq-currentCell' },
                    h('dt', null, t('takeoversLabel')),
                    h('dd', null, String(task.takeovers)),
                  )
                : null,
            )
          : null,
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
        !history && task.log?.length
          ? h(
              'div',
              { className: 'fq-taskTimeline' },
              timelineNode(task.log, t, onOpenSession),
              recoveryLog(task.log, t, onOpenSession),
            )
          : null,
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
        !q?.legacy && stateOptions.length
          ? h(
              'div',
              { className: 'fq-confirm fq-stateBox', role: 'group', 'aria-label': t('manualStateTitle') },
              h('h4', null, t('manualStateTitle')),
              h('p', null, t('manualStateHint')),
              h(
                'div',
                { className: 'fq-formRow' },
                h(
                  'select',
                  {
                    className: 'fq-select',
                    style: { maxWidth: '240px' },
                    value: selectedState,
                    disabled: stateSaving,
                    onChange: (event) => {
                      setStateTarget(event.target.value);
                      setStateConfirm(false);
                      setStateError(null);
                    },
                  },
                  ...stateOptions.map(([value, label]) => h('option', { key: value, value }, label)),
                ),
                !stateConfirm
                  ? h(
                      Button,
                      {
                        disabled: stateSaving,
                        onClick: () => {
                          if (needsStateConfirm) {
                            setStateConfirm(true);
                            setStateError(null);
                          } else applyState();
                        },
                      },
                      t('applyState'),
                    )
                  : null,
              ),
              stateConfirm
                ? h(
                    'div',
                    { className: 'fq-confirm', role: 'alertdialog', 'aria-label': t('confirmStateTitle') },
                    h('h4', null, t('confirmStateTitle')),
                    h('p', null, selectedState === 'done' ? t('confirmStateDone') : t('confirmStateUndo')),
                    stateError ? h('p', { className: 'fq-errorText' }, stateError) : null,
                    h(
                      'div',
                      { className: 'fq-formRow' },
                      h(
                        Button,
                        { variant: 'primary', disabled: stateSaving, onClick: applyState },
                        stateSaving ? t('needing') : t('applyState'),
                      ),
                      h(
                        Button,
                        {
                          disabled: stateSaving,
                          onClick: () => {
                            setStateConfirm(false);
                            setStateError(null);
                          },
                        },
                        t('cancel'),
                      ),
                    ),
                  )
                : stateError
                  ? h('p', { className: 'fq-errorText' }, stateError)
                  : null,
            )
          : !q?.legacy && ['running', 'confirming', 'recovering'].includes(taskState)
            ? h('p', { className: 'fq-muted' }, t('stateRunningHint'))
            : !q?.legacy && taskState === 'done' && !history?.manual
              ? h('p', { className: 'fq-muted' }, t('stateImmutableHint'))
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

    function QueueSettings({
      q,
      t,
      pending,
      run,
      modelChoices = [],
      capabilities,
      onClose,
      queueModelValue = '',
      queueModelChoices = [],
      onQueueModelChange,
      notice,
      onDismissNotice,
    }) {
      const [draft, setDraft] = useState(() => JSON.parse(JSON.stringify(q.retry)));
      const [conf, setConf] = useState(() => JSON.parse(JSON.stringify(q.confirmation || q.confirmationDefaults)));
      const [un, setUn] = useState(() => JSON.parse(JSON.stringify(q.unattended || q.unattendedDefaults)));
      const [rules, setRules] = useState(q.rules);
      const [confirmClose, setConfirmClose] = useState(false);
      const update = (key, value) => setDraft((old) => ({ ...old, [key]: value }));
      const updateConf = (key, value) => setConf((old) => ({ ...old, [key]: value }));
      const updateUn = (key, value) => setUn((old) => ({ ...old, [key]: value }));
      const toggle = (key, label) =>
        h(
          'label',
          { key, className: 'fq-formRow' },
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

      const dirty =
        JSON.stringify(draft) !== JSON.stringify(q.retry) ||
        JSON.stringify(conf) !== JSON.stringify(q.confirmation || q.confirmationDefaults) ||
        JSON.stringify(un) !== JSON.stringify(q.unattended || q.unattendedDefaults) ||
        rules !== q.rules;
      function requestClose() {
        if (pending) return;
        if (dirty) setConfirmClose(true);
        else if (onClose) onClose();
      }
      function discardAndClose() {
        setConfirmClose(false);
        if (onClose) onClose();
      }
      useEffect(() => {
        if (!onClose || typeof window === 'undefined') return undefined;
        function onKey(event) {
          if (event.key !== 'Escape') return;
          if (confirmClose) setConfirmClose(false);
          else if (dirty) setConfirmClose(true);
          else onClose();
        }
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, [dirty, confirmClose, onClose]);

      async function save(e) {
        e.preventDefault();
        if (pending) return;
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
        const ok = await run('settings', undefined, t('settingsSaved'), {
          settings: { retry, rules, confirmation, unattended },
        });
        if (ok) {
          setConfirmClose(false);
          if (onClose) onClose();
        }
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

      const groups = [
        ['execution', 'groupExecution'],
        ['model', 'groupModel'],
        ['retry', 'groupRetry'],
        ['unattended', 'groupUnattended'],
        ['takeover', 'groupTakeover'],
        ['limits', 'groupLimits'],
      ];
      function jumpTo(id) {
        try {
          const target = document.getElementById('fq-set-' + id);
          if (target && typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'start' });
        } catch {}
      }
      const group = (id, titleKey, children) =>
        h(
          'section',
          { key: id, id: 'fq-set-' + id, className: 'fq-setGroup' },
          h('h4', { className: 'fq-setGroupTitle' }, t(titleKey)),
          ...children,
        );
      const executionSection = group('execution', 'groupExecution', [
        h(
          'label',
          { key: 'rules', className: 'fq-field' },
          h('span', { className: 'fq-fieldLabel' }, t('rulesTitle')),
          h('textarea', {
            className: 'fq-textarea',
            maxLength: 8000,
            value: rules,
            onChange: (e) => setRules(e.target.value),
            placeholder: t('rulesHint'),
          }),
        ),
        h('hr', { key: 'sep-conf', className: 'fq-sep' }),
        h('strong', { key: 'conf-title', className: 'fq-subTitle' }, t('confirmationTitle')),
        h(
          'label',
          { key: 'conf-enabled', className: 'fq-formRow' },
          h('input', {
            type: 'checkbox',
            checked: Boolean(conf.enabled),
            onChange: (e) => updateConf('enabled', e.target.checked),
          }),
          t('confirmationEnabled'),
        ),
        h(
          'label',
          { key: 'conf-tolerance', className: 'fq-formRow' },
          h('input', {
            type: 'checkbox',
            checked: Boolean(conf.formatTolerance),
            onChange: (e) => updateConf('formatTolerance', e.target.checked),
          }),
          t('formatToleranceLabel'),
        ),
        h(
          'div',
          { key: 'conf-numbers', className: 'fq-fields' },
          number(t('confirmationTimeout'), conf.timeoutSeconds, 0, 3600, (v) => updateConf('timeoutSeconds', v)),
          number(t('confirmationMaxAttempts'), conf.maxAttempts, 0, 1, (v) => updateConf('maxAttempts', v)),
        ),
        h('span', { key: 'conf-max-hint', className: 'fq-fieldHint' }, t('confirmationMaxHint')),
        h('span', { key: 'conf-frozen-hint', className: 'fq-fieldHint' }, t('confirmationFrozenHint')),
        q.confirm?.status
          ? h(
              'div',
              { key: 'conf-status', className: 'fq-notice fq-notice--info' },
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
          ? h('span', { key: 'conf-prompt-only', className: 'fq-fieldHint' }, t('confirmationPromptOnly'))
          : null,
      ]);
      const modelSection = group('model', 'groupModel', [
        h(
          'label',
          { key: 'queue-model-label', className: 'fq-field', htmlFor: 'fq-queue-default-model' },
          h('span', { className: 'fq-fieldLabel' }, t('queueDefaultModel')),
          h('span', { className: 'fq-fieldHint' }, t('queueModelHint')),
        ),
        onQueueModelChange
          ? h(
              'select',
              {
                key: 'queue-model-select',
                id: 'fq-queue-default-model',
                className: 'fq-select',
                value: queueModelValue,
                disabled: Boolean(pending),
                onChange: (event) => onQueueModelChange(event.target.value),
              },
              h('option', { value: '' }, t('queueModelDefaultOption')),
              ...queueModelChoices.map((choice) => h('option', { key: choice.key, value: choice.key }, choice.label)),
            )
          : h(
              'div',
              { key: 'queue-model-static', className: 'fq-muted' },
              q.modelSelection
                ? q.modelSelection.provider + ' / ' + q.modelSelection.model
                : t('queueModelDefaultOption'),
            ),
        h('span', { key: 'queue-model-immediate', className: 'fq-fieldHint' }, t('queueModelImmediateHint')),
      ]);
      const retrySection = group('retry', 'groupRetry', [
        toggle('enabled', 'autoRetryLabel'),
        draft.enabled
          ? h(
              'div',
              { key: 'retry-fields', className: 'fq-form' },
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
        h('span', { key: 'settings-hint', className: 'fq-fieldHint' }, t('settingsHint')),
      ]);
      const unattendedSection = group('unattended', 'groupUnattended', [
        h(
          'label',
          { key: 'un-enabled', className: 'fq-formRow' },
          h('input', {
            type: 'checkbox',
            checked: Boolean(un.enabled),
            onChange: (e) => updateUn('enabled', e.target.checked),
          }),
          t('unattendedEnabled'),
        ),
        h('span', { key: 'un-exclusive', className: 'fq-fieldHint' }, t('policyExclusive')),
        un.enabled
          ? h(
              'div',
              { key: 'un-body', className: 'fq-form' },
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
              h('strong', { className: 'fq-subTitle' }, t('primaryTitle')),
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
            )
          : null,
      ]);
      const takeoverSection = group(
        'takeover',
        'groupTakeover',
        un.enabled
          ? [
              h('strong', { key: 'fb-title', className: 'fq-subTitle' }, t('fallbacksTitle')),
              ...fallbackRows,
              (un.fallbacks || []).length
                ? null
                : h('span', { key: 'fb-empty', className: 'fq-fieldHint' }, t('fallbackEmpty')),
              h(
                Button,
                { key: 'add-fallback', icon: 'plus', disabled: !!pending, onClick: addFallback },
                t('addFallback'),
              ),
              h(
                'label',
                { key: 'allow-cloud', className: 'fq-formRow' },
                h('input', {
                  type: 'checkbox',
                  checked: Boolean(un.allowCloud),
                  onChange: (e) => updateUn('allowCloud', e.target.checked),
                }),
                t('allowCloudLabel'),
              ),
              h('span', { key: 'allow-cloud-hint', className: 'fq-fieldHint' }, t('allowCloudHint')),
              h(
                'div',
                { key: 'daily-cloud', className: 'fq-fields' },
                number(t('dailyCloudLimit'), un.dailyCloudLimit, 0, 100000, (v) => updateUn('dailyCloudLimit', v)),
              ),
              h('span', { key: 'daily-cloud-hint', className: 'fq-fieldHint' }, t('dailyCloudLimitHint')),
            ]
          : [h('span', { key: 'takeover-inactive', className: 'fq-fieldHint' }, t('takeoverInactiveHint'))],
      );
      const limitsSection = group(
        'limits',
        'groupLimits',
        un.enabled
          ? [
              h(
                'div',
                { key: 'limit-fields', className: 'fq-fields' },
                number(t('sessionMinutes'), un.sessionMinutes, 0, 10080, (v) => updateUn('sessionMinutes', v)),
                number(t('taskMinutes'), un.taskMinutes, 0, 10080, (v) => updateUn('taskMinutes', v)),
                number(t('inputMinutes'), un.inputMinutes, 0, 10080, (v) => updateUn('inputMinutes', v)),
                number(t('sameErrorLimit'), un.sameErrorLimit, 1, 50, (v) => updateUn('sameErrorLimit', v)),
                number(t('consecutiveFailures'), un.consecutiveFailures, 1, 100, (v) =>
                  updateUn('consecutiveFailures', v),
                ),
              ),
            ]
          : [h('span', { key: 'limits-inactive', className: 'fq-fieldHint' }, t('limitsInactiveHint'))],
      );

      return h(
        'div',
        { className: 'fq-drawerLayer' },
        h('div', { className: 'fq-drawerBackdrop', 'aria-hidden': true, onClick: requestClose }),
        h(
          'aside',
          {
            className: 'fq-drawer',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': t('settingsTitle'),
            tabIndex: -1,
          },
          h(
            'header',
            { className: 'fq-drawerHead' },
            h(
              'div',
              null,
              h('h2', { className: 'fq-drawerTitle' }, t('settingsTitle')),
              h('p', { className: 'fq-drawerSub' }, t('settingsDrawerHint')),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'fq-btn fq-btn--quiet fq-btn--icon',
                onClick: requestClose,
                disabled: Boolean(pending),
                autoFocus: true,
                'aria-label': t('closeSettings'),
                title: t('closeSettings'),
              },
              h(Icon, { name: 'x', size: 16 }),
            ),
          ),
          h(
            'nav',
            { className: 'fq-setNav', 'aria-label': t('settingsNavLabel') },
            ...groups.map(([id, key]) =>
              h(
                'button',
                {
                  key: id,
                  type: 'button',
                  className: 'fq-setNavBtn',
                  onClick: () => jumpTo(id),
                },
                t(key),
              ),
            ),
          ),
          h(
            'form',
            { className: 'fq-drawerForm', onSubmit: save },
            h(
              'div',
              { className: 'fq-drawerBody' },
              notice
                ? h(Notice, {
                    kind: notice.kind,
                    text: notice.text,
                    detail: notice.detail,
                    t,
                    onDismiss: onDismissNotice,
                  })
                : null,
              executionSection,
              modelSection,
              retrySection,
              unattendedSection,
              takeoverSection,
              limitsSection,
              h(
                'div',
                { className: 'fq-scope' },
                h('strong', null, t('effectiveScopeTitle')),
                ...previewLines.map((line, i) => h('div', { key: i, className: 'fq-fieldHint' }, line)),
                capLine ? h('div', { className: 'fq-fieldHint' }, capLine) : null,
              ),
            ),
            h(
              'footer',
              { className: 'fq-drawerFoot' },
              h(
                Button,
                { type: 'submit', variant: 'primary', disabled: Boolean(pending) },
                pending === 'settings' ? t('needing') : t('saveSettings'),
              ),
              h(
                Button,
                {
                  disabled: Boolean(pending),
                  onClick: () => setDraft(JSON.parse(JSON.stringify(q.retryDefaults))),
                },
                t('resetRetry'),
              ),
              h(
                Button,
                {
                  variant: 'quiet',
                  disabled: Boolean(pending),
                  onClick: () => {
                    setDraft(JSON.parse(JSON.stringify(q.retry)));
                    setConf(JSON.parse(JSON.stringify(q.confirmation || q.confirmationDefaults)));
                    setUn(JSON.parse(JSON.stringify(q.unattended || q.unattendedDefaults)));
                    setRules(q.rules);
                  },
                },
                t('undoSettings'),
              ),
              dirty ? h('span', { className: 'fq-dirtyHint' }, t('unsavedTitle')) : null,
            ),
          ),
        ),
        confirmClose
          ? h(
              'div',
              { className: 'fq-confirmLayer' },
              h(
                'div',
                {
                  className: 'fq-confirmBox',
                  role: 'alertdialog',
                  'aria-modal': 'true',
                  'aria-label': t('unsavedTitle'),
                },
                h('h4', null, t('unsavedTitle')),
                h('p', null, t('unsavedBody')),
                h(
                  'div',
                  { className: 'fq-formRow' },
                  h(
                    Button,
                    { variant: 'primary', autoFocus: true, onClick: () => setConfirmClose(false) },
                    t('unsavedKeep'),
                  ),
                  h(Button, { onClick: discardAndClose }, t('unsavedDiscard')),
                ),
              ),
            )
          : null,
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
        afterId
          ? h(
              'div',
              { className: 'fq-insertPosition' },
              h(Icon, { name: 'plus', size: 13 }),
              t('insertPosition').replace('{id}', afterId),
            )
          : null,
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
      onMarkDone,
      stateDraft,
      located,
    }) {
      const stateName = task.state || state || (history ? 'done' : 'pending');
      const { label, rowState } = taskStateMeta(stateName, t);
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
      const metaParts = [];
      if (task.elapsedMs) metaParts.push(formatDuration(task.elapsedMs));
      if (task.actualModel) metaParts.push(shortModelName(task.actualModel));
      if (stateName === 'deferred' && task.suspend?.reason) metaParts.push(task.suspend.reason);
      const metaLine = metaParts.join(' · ');
      const canSelect = stateName === 'deferred' && Boolean(onSelectRetry);
      const canMarkDone =
        Boolean(onMarkDone) &&
        !q.legacy &&
        stateName !== 'done' &&
        !['running', 'confirming', 'recovering'].includes(stateName);
      const isCurrent = index === q.cursor;
      return h(
        'li',
        {
          className:
            'fq-task fq-task--' +
            rowState +
            (isCurrent ? ' fq-task--current' : '') +
            (located ? ' fq-task--located' : ''),
          'data-fq-current': isCurrent ? 'true' : undefined,
          'data-fq-task-id': task.id,
        },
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
              { className: 'fq-taskIndex', 'aria-hidden': true, title: t('taskIndexLabel') + ' ' + (index + 1) },
              String(index + 1).padStart(2, '0'),
            ),
            h(
              'span',
              { className: 'fq-taskText' },
              h(
                'span',
                { className: 'fq-taskTitleLine' },
                task.title && task.title !== task.id
                  ? h('code', { className: 'fq-taskId', title: task.id }, task.id)
                  : null,
                h('span', { className: 'fq-taskTitle', title: task.title || task.id }, task.title || task.id),
                isCurrent ? h('span', { className: 'fq-taskCurrentTag' }, t('taskCurrent')) : null,
              ),
              metaLine ? h('span', { className: 'fq-taskSub' }, metaLine) : null,
              task.suspend?.question
                ? h(
                    'span',
                    { className: 'fq-taskSub fq-taskNote' },
                    t('suspendQuestionLabel') + ': ' + task.suspend.question,
                  )
                : null,
              task.conflict ? h('span', { className: 'fq-taskSub fq-errorText' }, t('taskConflictLabel')) : null,
            ),
            h('span', { className: 'fq-taskState fq-taskState--' + rowState }, label),
            h(Icon, { name: 'chevron', size: 14, className: 'fq-chev' }),
          ),
          onInsert
            ? h(
                Button,
                {
                  icon: 'plus',
                  variant: 'quiet',
                  className: 'fq-taskAction',
                  title: t('insertTask'),
                  onClick: onInsert,
                  'aria-label': t('insertAfter') + ' ' + task.id,
                },
                t('insertTask'),
              )
            : null,
          canMarkDone
            ? h(
                Button,
                {
                  icon: 'check',
                  variant: 'quiet',
                  className: 'fq-taskAction fq-taskAction--done',
                  title: t('markDone'),
                  onClick: () => onMarkDone(task.id),
                  'aria-label': t('markDone') + ' ' + task.id,
                },
                t('markDone'),
              )
            : null,
        ),
        insertForm,
        expanded && history && history.log?.length
          ? h(
              'div',
              { className: 'fq-taskTimeline' },
              timelineNode(history.log, t, onOpenSession),
              recoveryLog(history.log, t, onOpenSession),
            )
          : null,
        expanded
          ? h(TaskDetail, {
              key: task.id,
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
              stateDraft,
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
      const [taskFilter, setTaskFilter] = useState(null);
      const [planText, setPlanText] = useState('');
      const [insertId, setInsertId] = useState(null);
      const [expandedTask, setExpandedTask] = useState(null);
      const [modelCatalog, setModelCatalog] = useState(null);
      const [permissionCatalog, setPermissionCatalog] = useState(null);
      const [settingsOpen, setSettingsOpen] = useState(false);
      const [helpOpen, setHelpOpen] = useState(false);
      const [sideSearch, setSideSearch] = useState('');
      const [copiedSession, setCopiedSession] = useState(null);
      const [locatedFor, setLocatedFor] = useState(null);
      const [nameExpanded, setNameExpanded] = useState(false); // 保留历史 hook 顺序
      const [manualStateDraft, setManualStateDraft] = useState(null);
      const [uiPrefs, setUiPrefs] = useState(loadUiPrefs);
      const [locatedTaskId, setLocatedTaskId] = useState(null);
      const [taskSearch, setTaskSearch] = useState('');
      const [taskAddOpen, setTaskAddOpen] = useState(false);
      const [archiveOpen, setArchiveOpen] = useState(false);
      const [archiveScope, setArchiveScope] = useState('all');
      const [archiveSelected, setArchiveSelected] = useState(null);
      const [archiveDetail, setArchiveDetail] = useState(null);
      const [archiveError, setArchiveError] = useState(null);
      const [archiveLoading, setArchiveLoading] = useState(null);
      const [archiveTaskSearch, setArchiveTaskSearch] = useState('');
      const [archiveListScroll, setArchiveListScroll] = useState(0);
      const [archiveReturnId, setArchiveReturnId] = useState(null);

      const activeTab = uiPrefs.activeTab === 'plan' ? 'plan' : 'overview';
      const sideCollapsed = Boolean(uiPrefs.sideCollapsed);
      const workspacePrefs = (id) => (uiPrefs.workspaces && uiPrefs.workspaces[id]) || {};
      function updateUiPrefs(updater) {
        setUiPrefs((old) => {
          const next = typeof updater === 'function' ? updater(old) : { ...old, ...updater };
          persistUiPrefs(next);
          return next;
        });
      }
      function saveWorkspacePrefs(id, patch) {
        if (!id) return;
        updateUiPrefs((old) => ({
          ...old,
          workspaces: {
            ...(old.workspaces || {}),
            [id]: { ...((old.workspaces || {})[id] || {}), ...patch },
          },
        }));
      }
      function saveScrollTop(id, top) {
        if (!id) return;
        persistUiPrefs({
          ...uiPrefs,
          workspaces: {
            ...(uiPrefs.workspaces || {}),
            [id]: { ...workspacePrefs(id), scrollTop: top },
          },
        });
      }
      function switchTab(tab) {
        if (tab === activeTab) return;
        const list = typeof document === 'undefined' ? null : document.querySelector('.fq-taskList');
        const scrollTop = list ? list.scrollTop : 0;
        const id = selected && selected.id;
        updateUiPrefs((old) => {
          const ws = id ? (old.workspaces || {})[id] || {} : null;
          return {
            ...old,
            activeTab: tab,
            workspaces:
              id && ws
                ? {
                    ...(old.workspaces || {}),
                    [id]: { ...ws, scrollTop, filter: taskFilter || null, search: taskSearch, expanded: expandedTask },
                  }
                : old.workspaces,
          };
        });
      }
      function toggleSidebar() {
        updateUiPrefs((old) => ({ ...old, sideCollapsed: !old.sideCollapsed }));
      }
      function chooseFilter(value) {
        setTaskFilter(value);
        saveWorkspacePrefs(selected && selected.id, { filter: value });
      }
      function toggleExpanded(id) {
        setExpandedTask((value) => {
          const next = value === id ? null : id;
          saveWorkspacePrefs(selected && selected.id, { expanded: next });
          return next;
        });
        setManualStateDraft(null);
      }
      function dismissMigration(key) {
        updateUiPrefs((old) => ({
          ...old,
          dismissals: { ...(old.dismissals || {}), [key]: true },
        }));
      }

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
      const archives = snapshot && Array.isArray(snapshot.archives) ? snapshot.archives : [];
      const currentWorkspaceArchives = selected
        ? archives.filter((archive) => archiveMatchesWorkspace(archive, selected))
        : [];
      // The standard main-slot prop is absent in lightweight component tests, so use a pure
      // fallback there. In the running Client the slot passes its stable standard hook.
      const useWorkspaces = props.useWorkspaces || useFallbackWorkspaces;
      const dshArchivedSessionIds = useWorkspaces((state) => state.archivedSessionIds);
      const dshArchivedSessionSet = new Set(Array.isArray(dshArchivedSessionIds) ? dshArchivedSessionIds : []);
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
        const prefs = workspacePrefs(selected && selected.id);
        setNotice(null);
        setConfirm(null);
        setExpandedTask(prefs.expanded || null);
        setEntryTab('add');
        setInsertId(null);
        setPlanText('');
        setTaskFilter(prefs.filter ?? null);
        setTaskSearch(prefs.search || '');
        setTaskAddOpen(false);
        setArchiveOpen(false);
        setArchiveSelected(null);
        setArchiveDetail(null);
        setArchiveError(null);
        setArchiveLoading(null);
        setArchiveTaskSearch('');
        setArchiveListScroll(0);
        setArchiveReturnId(null);
        setManualStateDraft(null);
        setSelectedRetry([]);
        setSettingsOpen(false);
        setNameExpanded(false);
        setCopiedSession(null);
        setLocatedTaskId(null);
      }, [selected && selected.id]);

      useEffect(() => {
        if (!copiedSession) return undefined;
        const timer = setTimeout(() => setCopiedSession(null), 1500);
        return () => clearTimeout(timer);
      }, [copiedSession]);

      useEffect(() => {
        if (activeTab !== 'plan' || !selected || typeof document === 'undefined') return;
        const list = document.querySelector('.fq-taskList');
        if (!list) return;
        const saved = Number(workspacePrefs(selected.id).scrollTop);
        if (Number.isFinite(saved) && saved > 0) list.scrollTop = saved;
      }, [activeTab, selected && selected.id]);

      useEffect(() => () => clearTimeout(locateTimer), []);

      useEffect(() => {
        if (!helpOpen || typeof window === 'undefined') return undefined;
        function onKey(event) {
          if (event.key === 'Escape') setHelpOpen(false);
        }
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, [helpOpen]);

      useEffect(() => {
        if (!archiveOpen || typeof window === 'undefined') return undefined;
        function onKey(event) {
          if (event.key === 'Escape') closeArchiveList();
        }
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, [archiveOpen]);

      useEffect(() => {
        if (!archiveOpen || archiveSelected || typeof document === 'undefined') return;
        const body = document.querySelector('.fq-archiveBody');
        if (body) body.scrollTop = archiveListScroll;
        if (!archiveReturnId) return;
        const item = [...document.querySelectorAll('.fq-archiveItem')].find(
          (node) => node.getAttribute('data-fq-archive-id') === archiveReturnId,
        );
        setArchiveReturnId(null);
        if (item) item.focus();
      }, [archiveOpen, archiveSelected, archiveListScroll, archiveReturnId]);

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
        if (!selected || pending) return false;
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
          if (key === 'add') chooseFilter('all');
          if (key === 'reset') setInsertId(null);
          setConfirm(null);
          return true;
        } catch (error) {
          setNotice({ kind: 'error', text: String(error && error.message ? error.message : error) });
          return false;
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
        const list = typeof document === 'undefined' ? null : document.querySelector('.fq-taskList');
        if (list && selected) saveScrollTop(selected.id, list.scrollTop);
        setSelectedId(id);
        try {
          window.localStorage.setItem(STORAGE_KEY, id);
        } catch {}
      }

      function showArchiveList(scope) {
        setArchiveScope(scope === 'workspace' && selected ? 'workspace' : 'all');
        setArchiveSelected(null);
        setArchiveDetail(null);
        setArchiveError(null);
        setArchiveLoading(null);
        setArchiveTaskSearch('');
        setArchiveListScroll(0);
        setArchiveReturnId(null);
        setArchiveOpen(true);
      }

      function closeArchiveList() {
        setArchiveOpen(false);
        setArchiveSelected(null);
        setArchiveDetail(null);
        setArchiveError(null);
        setArchiveLoading(null);
        setArchiveTaskSearch('');
        setArchiveListScroll(0);
        setArchiveReturnId(null);
      }

      async function openArchive(id) {
        if (typeof document !== 'undefined') {
          const body = document.querySelector('.fq-archiveBody');
          if (body) setArchiveListScroll(body.scrollTop);
        }
        setArchiveSelected(id);
        setArchiveDetail(null);
        setArchiveError(null);
        setArchiveLoading(id);
        setArchiveTaskSearch('');
        setArchiveReturnId(id);
        try {
          const body = await requestJson(apiPath('archive') + '?id=' + encodeURIComponent(id));
          setArchiveDetail({ id, archive: body.archive });
        } catch (error) {
          setArchiveError({ id, message: String(error && error.message ? error.message : error) });
        } finally {
          setArchiveLoading((current) => (current === id ? null : current));
        }
      }

      function backToArchiveList() {
        setArchiveSelected(null);
        setArchiveDetail(null);
        setArchiveError(null);
        setArchiveLoading(null);
      }

      function locateCurrent(rows) {
        const target = q && q.cursor < q.total ? q.tasks[q.cursor] : null;
        if (!target) {
          setNotice({ kind: 'info', text: t('noCurrentToLocate') });
          return;
        }
        const visible = (rows || []).some((entry) => entry.index === q.cursor);
        if (!visible) {
          const nextFilter = target.state === 'done' ? 'done' : 'all';
          chooseFilter(nextFilter);
          setTaskSearch('');
          saveWorkspacePrefs(selected.id, { filter: nextFilter, search: '' });
          setNotice({ kind: 'info', text: t('currentFilteredOut') });
        }
        if (activeTab !== 'plan') switchTab('plan');
        setLocatedTaskId(target.id);
        if (typeof clearTimeout === 'function') clearTimeout(locateTimer);
        if (typeof setTimeout !== 'function') return;
        locateTimer = setTimeout(() => {
          const list = typeof document === 'undefined' ? null : document.querySelector('.fq-taskList');
          const node = list ? list.querySelector('[data-fq-current="true"]') : null;
          if (list && node) {
            const listRect = list.getBoundingClientRect();
            const nodeRect = node.getBoundingClientRect();
            const targetScroll =
              list.scrollTop + (nodeRect.top - listRect.top) - (list.clientHeight - nodeRect.height) / 2;
            list.scrollTop = Math.max(0, targetScroll);
          }
          setLocatedTaskId(target.id);
          if (typeof clearTimeout === 'function') clearTimeout(locateTimer);
          locateTimer = setTimeout(() => setLocatedTaskId(null), 1600);
        }, 30);
      }

      function tryOpenSession(sessionId) {
        if (!sessionId) return;
        if (dshArchivedSessionSet.has(sessionId)) {
          setNotice({ kind: 'info', text: t('archivesTaskSessionArchived') });
          return;
        }
        let opened = false;
        try {
          opened = props.openSession(sessionId);
        } catch {
          opened = false;
        }
        if (!opened) setNotice({ kind: 'error', text: t('openSessionFailed') });
      }

      async function copySession(sessionId) {
        try {
          if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(sessionId);
          } else if (typeof document !== 'undefined') {
            const area = document.createElement('textarea');
            area.value = sessionId;
            area.setAttribute('readonly', '');
            area.style.position = 'fixed';
            area.style.opacity = '0';
            document.body.appendChild(area);
            area.select();
            const ok = document.execCommand('copy');
            document.body.removeChild(area);
            if (!ok) throw new Error('copy failed');
          } else {
            throw new Error('copy unavailable');
          }
          setCopiedSession(sessionId);
          return true;
        } catch {
          setNotice({ kind: 'error', text: t('copyFailed') });
          return false;
        }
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
      const failureText = failure ? String(failure) : '';
      const stale = Boolean(failureText && snapshot);
      const offline = stale && /failed to fetch|networkerror|load failed|fetch failed|network/i.test(failureText);
      const staleExpired = Boolean(stale && snapshot.now && Date.now() - snapshot.now > 10000);
      const searchTerm = sideSearch.trim().toLowerCase();
      const visibleWorkspaces = workspaces.filter((workspace) => {
        if (!searchTerm) return true;
        return [workspace.title, workspace.path, workspace.id].some((value) =>
          String(value || '')
            .toLowerCase()
            .includes(searchTerm),
        );
      });
      const sideItems = visibleWorkspaces.map((workspace) => {
        const isActive = Boolean(selected && workspace.id === selected.id);
        const qq = workspace.queue;
        const stateText = phaseLabel(workspace, t);
        const meta = !workspace.isExternal && qq ? qq.completed + '/' + qq.total : null;
        const pct = qq && qq.total ? Math.round((qq.completed / qq.total) * 100) : 0;
        const tone = phaseTone(workspace);
        const name = workspace.title || workspace.path;
        return h(
          'button',
          {
            key: workspace.id,
            type: 'button',
            className: 'fq-ws ' + workspaceStateClass(workspace),
            'aria-current': isActive ? 'page' : undefined,
            'aria-label': name + ' — ' + stateText + (workspace.path ? ' — ' + workspace.path : ''),
            disabled: Boolean(pending),
            title: workspace.path || name,
            onClick: () => chooseWorkspace(workspace.id),
          },
          h('span', { className: 'fq-wsDot', 'data-tone': tone, 'aria-hidden': true }),
          h(
            'span',
            { className: 'fq-wsCopy' },
            h(
              'span',
              { className: 'fq-wsTop' },
              h('span', { className: 'fq-wsTitle' }, name),
              meta ? h('span', { className: 'fq-wsMeta' }, meta) : null,
            ),
            h(
              'span',
              { className: 'fq-wsStateRow' },
              h('span', { className: 'fq-wsState', title: stateText }, stateText),
              meta
                ? h(
                    'span',
                    { className: 'fq-wsBar', 'aria-hidden': true },
                    h('span', { className: 'fq-wsBarFill', 'data-tone': tone, style: { width: pct + '%' } }),
                  )
                : null,
            ),
          ),
        );
      });

      let mainContent = null;
      if (!snapshot) {
        mainContent = failureText
          ? h(
              'section',
              { className: 'fq-panel fq-emptyPanel' },
              h(
                'div',
                { className: 'fq-badges' },
                h('span', { className: 'fq-badge fq-badge--error' }, t('loadErrorTitle')),
              ),
              h('pre', { className: 'fq-errorText' }, failureText),
              h(
                'div',
                { className: 'fq-formRow' },
                h(Button, { icon: 'refresh', onClick: () => setRefreshTick((value) => value + 1) }, t('retryLoad')),
              ),
            )
          : h(
              'section',
              { className: 'fq-panel fq-loadingState', role: 'status' },
              h(Icon, { name: 'refresh', size: 16, className: 'fq-spin' }),
              h('span', null, t('loadingState')),
            );
      } else if (!selected) {
        mainContent = h('section', { className: 'fq-card fq-workspaceEmpty' }, h('p', null, t('noWorkspaces')));
      } else if (selected.isExternal) {
        const ext = selected.external || {};
        mainContent = h(
          'section',
          { className: 'fq-panel' },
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
          { className: 'fq-panel fq-emptyPanel' },
          h('h2', { className: 'fq-headline' }, t('readErrorTitle')),
          h('pre', { className: 'fq-errorText' }, selected.readError),
          h('p', { className: 'fq-muted' }, '~/.dsh/flow-queue'),
        );
      } else if (!q) {
        mainContent = h(
          'section',
          { className: 'fq-panel fq-emptyPanel' },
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
              t('tabImport'),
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
          currentWorkspaceArchives.length
            ? h(
                'div',
                { key: 'archives', className: 'fq-archiveCallout' },
                h(
                  'div',
                  { className: 'fq-archiveCalloutText' },
                  h(
                    'span',
                    { className: 'fq-archiveCalloutTitle' },
                    t('archivesWorkspaceHint').replace('{n}', String(currentWorkspaceArchives.length)),
                  ),
                ),
                h(Button, { icon: 'archive', onClick: () => showArchiveList('workspace') }, t('archivesOpenWorkspace')),
              )
            : null,
        );
      }

      if (selected && q) {
        const workStarted = q.tasks.some((task) => !['pending', 'done', 'waiting_dependency'].includes(task.state));
        const actions = [];
        if (q.enabled) {
          actions.push(
            h(
              Button,
              {
                key: 'pause',
                icon: 'pause',
                disabled: Boolean(pending),
                title: t('pauseHint'),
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
                    q.completed === 0 && q.phase !== 'halted' && !workStarted ? t('startSuccess') : t('resumeSuccess'),
                  ),
              },
              pending === 'start'
                ? t('needing')
                : q.completed === 0 && q.phase !== 'halted' && q.phase !== 'retry_wait' && !workStarted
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
        if (!q.legacy) {
          actions.push(
            h(
              Button,
              {
                key: 'settings',
                icon: 'settings',
                disabled: Boolean(pending),
                onClick: () => setSettingsOpen(true),
              },
              t('settingsTitle'),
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
        const taskEntries = q.tasks.map((task, index) => ({
          task,
          index,
          state:
            task.state ||
            (history.has(task.id) ? 'done' : index === q.cursor && q.phase !== 'done' ? 'active' : 'upcoming'),
          history: history.get(task.id),
        }));
        const filterCounts = {
          all: taskEntries.length,
          open: taskEntries.filter((entry) => entry.state !== 'done').length,
          done: taskEntries.filter((entry) => entry.state === 'done').length,
          deferred: taskEntries.filter((entry) => entry.state === 'deferred').length,
        };
        const effectiveFilter = taskFilter || (filterCounts.deferred > 0 ? 'deferred' : 'open');
        const matchesFilter = (entry) => {
          if (effectiveFilter === 'open') return entry.state !== 'done';
          if (effectiveFilter === 'done') return entry.state === 'done';
          if (effectiveFilter === 'deferred') return entry.state === 'deferred';
          return true;
        };
        const taskSearchTerm = taskSearch.trim().toLowerCase();
        const matchesSearch = (entry) =>
          !taskSearchTerm ||
          [entry.task.id, entry.task.title, entry.task.evidence, entry.state].some((value) =>
            String(value || '')
              .toLowerCase()
              .includes(taskSearchTerm),
          );
        const visibleEntries = taskEntries.filter(matchesFilter).filter(matchesSearch);
        const currentVisible = visibleEntries.some((entry) => entry.index === q.cursor);
        const taskRows = visibleEntries.map(({ task, index, state, history: taskHistory }) =>
          h(TaskRow, {
            key: selected.id + ':' + task.id,
            onInsert: canAdd ? () => setInsertId(insertId === task.id ? null : task.id) : null,
            insertForm:
              insertId === task.id
                ? h(TaskForm, { ...taskFormProps, afterId: task.id, onClose: () => setInsertId(null) })
                : null,
            task,
            index,
            state,
            history: taskHistory,
            q,
            workspaceId: selected.id,
            t,
            expanded: expandedTask === task.id,
            onToggle: toggleExpanded,
            onMarkDone: (id) => {
              setExpandedTask(id);
              saveWorkspacePrefs(selected.id, { expanded: id });
              setManualStateDraft({ id, target: 'done' });
            },
            stateDraft: expandedTask === task.id && manualStateDraft?.id === task.id ? manualStateDraft.target : null,
            onOpenSession: tryOpenSession,
            modelChoices,
            permissionOptions,
            selectedForRetry: selectedRetry.includes(task.id),
            onSelectRetry: (id, checked) =>
              setSelectedRetry((old) => (checked ? [...new Set([...old, id])] : old.filter((item) => item !== id))),
            onRetry: (id, selection) => retrySelected([id], selection),
            retryPending: pending === 'retry-batch',
            located: locatedTaskId === task.id,
            onChanged: (message) => {
              setNotice(message ? { kind: 'success', text: message } : null);
              setRefreshTick((value) => value + 1);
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
        const interventions = interventionsFor(q, summary, t);
        const defaultModel = resolveDefaultModel(current, q);
        const currentFullName = current ? current.title || current.id : '';
        const currentState = taskStateMeta(current?.state || 'pending', t);
        const currentBadgeTone =
          { active: 'brand', done: 'success', deferred: 'warn', waiting: 'idle', upcoming: 'idle' }[
            currentState.rowState
          ] || 'idle';
        const modelText = (selection) => selection.provider + ' / ' + selection.model;
        const sameModel = Boolean(
          current?.actualModel &&
            defaultModel.selection &&
            modelText(current.actualModel) === modelText(defaultModel.selection),
        );
        const nowMs = Number.isFinite(snapshot?.now) ? snapshot.now : null;
        const retryPlan = retryPlanFor(q, current, nowMs, t);
        const efficiency = efficiencyFor(q, summary, current, nowMs);
        const timelineList = currentTimeline(q, current);
        const latestEvent = timelineList.length ? timelineList[timelineList.length - 1] : null;

        const efficiencyItems = [];
        if (efficiency) {
          if (efficiency.avgMs !== null) {
            efficiencyItems.push({
              key: 'avg',
              label: t('effAvg'),
              value: formatDuration(efficiency.avgMs),
              sub: t('effAvgSample').replace('{n}', String(efficiency.avgSamples)),
              title: t('effAvgHint'),
            });
          }
          if (efficiency.recentHour !== null) {
            efficiencyItems.push({
              key: 'hour',
              label: t('effRecentHour'),
              value: t('effRecentHourValue').replace('{n}', String(efficiency.recentHour)),
              title: t('effRecentHourHint'),
            });
          }
          if (efficiency.rates) {
            const { n, firstPass, retried, local } = efficiency.rates;
            const pct = (ok) => (n ? Math.round((ok / n) * 100) + '%' : '—');
            for (const [key, label, ok] of [
              ['first', t('effFirstPass'), firstPass],
              ['retry', t('effRetryRate'), retried],
              ['local', t('effLocalRate'), local],
            ]) {
              efficiencyItems.push({
                key,
                label,
                value: pct(ok),
                sub: t('effRateSample').replace('{ok}', String(ok)).replace('{n}', String(n)),
                title: t('effRatesHint'),
              });
            }
          }
          if (efficiency.estimate) {
            efficiencyItems.push({
              key: 'eta',
              label: t('effEstimate'),
              value: t('effEstimateValue').replace(
                '{value}',
                efficiency.estimate.ms > 0 ? formatDuration(efficiency.estimate.ms) : t('effEstimateSoon'),
              ),
              sub: t('effEstimateSample').replace('{n}', String(efficiency.estimate.samples)),
              title: t('effEstimateHint').replace('{remaining}', String(efficiency.estimate.remaining)),
            });
          }
        }
        const efficiencyNode = efficiencyItems.length
          ? h(
              'div',
              { className: 'fq-efficiency' },
              h('div', { className: 'fq-effTitle' }, h('span', null, t('efficiencyTitle'))),
              h(
                'dl',
                { className: 'fq-effList' },
                ...efficiencyItems.map((item) =>
                  h(
                    'div',
                    { key: item.key, className: 'fq-eff', title: item.title },
                    h('dt', null, item.label),
                    h('dd', null, item.value, item.sub ? h('span', { className: 'fq-effSub' }, item.sub) : null),
                  ),
                ),
              ),
              h(
                'details',
                { className: 'fq-effDetails' },
                h('summary', null, t('efficiencyDetails')),
                h('p', null, t('efficiencyHint')),
                ...efficiencyItems.map((item) => h('p', { key: item.key }, item.label + '：' + item.title)),
              ),
            )
          : null;

        const metric = (label, value, sub, primary) =>
          h(
            'div',
            { className: 'fq-metric' + (primary ? ' fq-metric--primary' : ''), key: label + ':' + value },
            h('dt', null, label),
            h(
              'dd',
              null,
              value,
              ...(Array.isArray(sub) ? sub : sub ? [sub] : []).map((line, index) =>
                h('span', { key: index, className: 'fq-metricSub' }, line),
              ),
            ),
          );
        const headPanel = h(
          'section',
          { key: 'head', className: 'fq-panel fq-headPanel' },
          h(
            'div',
            { className: 'fq-headRow' },
            h(
              'div',
              { className: 'fq-headMain' },
              h(
                'div',
                { className: 'fq-titleLine' },
                h(
                  'h2',
                  { className: 'fq-wsHeading', title: selected.path || selected.title },
                  selected.title || selected.path,
                ),
                h('span', { className: 'fq-badge fq-badge--' + statusTone }, phaseLabel(selected, t)),
                selected.path
                  ? h(
                      'span',
                      { className: 'fq-wsPathLine', title: t('workspacePath') + '：' + selected.path },
                      t('pathAux') + ' · ' + selected.path,
                    )
                  : null,
              ),
              h('p', { className: 'fq-headline' }, headlineFor(selected, t)),
              sub ? h('p', { className: 'fq-sub' }, sub) : null,
              interventions.length
                ? h(
                    'div',
                    { className: 'fq-needHuman', role: 'status' },
                    h(Icon, { name: 'alert', size: 14 }),
                    h('span', null, t('needHumanLabel') + '：' + interventions.join('；')),
                  )
                : null,
            ),
            h('div', { className: 'fq-actions' }, ...actions),
          ),
        );

        const progressNode = h(
          'div',
          { className: 'fq-progressBlock' },
          h(
            'div',
            { className: 'fq-progressTop' },
            h(
              'div',
              { className: 'fq-progressNums' },
              h('strong', { className: 'fq-bigNum' }, String(q.completed)),
              h('span', { className: 'fq-bigDenom' }, '/ ' + q.total + ' ' + t('completedSuffix')),
              h('strong', { className: 'fq-bigPct' }, pct + '%'),
            ),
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
            h('div', { className: 'fq-progressFill fq-progressFill--' + statusTone, style: { width: pct + '%' } }),
          ),
        );
        const summaryNode = summary
          ? h(
              'div',
              { key: 'summary', className: 'fq-summaryBlock' },
              h('h3', { className: 'fq-h3' }, t('queueOverviewTitle')),
              h(
                'dl',
                { className: 'fq-metrics' },
                metric(
                  t('summaryDone'),
                  String(summary.done),
                  [t('summaryLocal') + ' ' + summary.doneLocal, t('summaryRemote') + ' ' + summary.doneRemote],
                  true,
                ),
                metric(t('summaryRunning'), String(summary.running), null, true),
                metric(t('summaryTotal'), String(summary.total), null, true),
                metric(t('summaryPending'), String(summary.pending)),
                metric(t('summaryDeferred'), String(summary.deferred)),
                metric(t('summaryWaitingDependency'), String(summary.waitingDependency)),
                metric(t('summaryElapsed'), formatDuration(summary.elapsedMs)),
                metric(t('summaryTakeovers'), String(summary.takeovers)),
                selected.budget
                  ? metric(
                      t('dailyCloudLimit'),
                      selected.budget.used + ' / ' + selected.budget.limit,
                      selected.budget.limit > 0
                        ? selected.budget.day
                        : selected.budget.day + ' · ' + t('budgetDisabled'),
                    )
                  : null,
              ),
              efficiencyNode,
            )
          : null;
        const migrationInfo = q.migratedFrom || q.upgradedFrom;
        const migrationKey =
          (selected.id || '') + ':' + (migrationInfo ? migrationInfo.completed + '/' + migrationInfo.total : q.total);
        const migrationNode =
          migrationInfo && !uiPrefs.dismissals?.[migrationKey]
            ? h(
                'div',
                { className: 'fq-migrated', role: 'status' },
                h(
                  'span',
                  { className: 'fq-migratedText' },
                  t('migratedNotice')
                    .replace('{completed}', String(migrationInfo.completed ?? q.completed))
                    .replace('{total}', String(migrationInfo.total ?? q.total)),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'fq-btn fq-btn--quiet fq-btn--icon',
                    'aria-label': t('dismissMigration'),
                    title: t('dismissMigration'),
                    onClick: () => dismissMigration(migrationKey),
                  },
                  h(Icon, { name: 'x', size: 14 }),
                ),
              )
            : null;
        const statusBand = [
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
        ].filter(Boolean);
        const overviewContent = [
          progressNode,
          summaryNode,
          migrationNode,
          h(
            'section',
            { key: 'current', className: 'fq-panel fq-currentPanel' },
            h(
              'div',
              { className: 'fq-panelHead' },
              h('h3', { className: 'fq-h3' }, t('currentTask')),
              current ? h('span', { className: 'fq-badge fq-badge--' + currentBadgeTone }, currentState.label) : null,
            ),
            current
              ? h(
                  'div',
                  { className: 'fq-currentTitleBlock' },
                  h('div', { className: 'fq-currentIdLine' }, h('code', { className: 'fq-currentId' }, current.id)),
                  h('div', { className: 'fq-currentName', title: currentFullName }, currentFullName),
                  current.nextAction
                    ? h('span', { className: 'fq-muted' }, t('nextActionLabel') + ' · ' + current.nextAction)
                    : null,
                )
              : h('div', { className: 'fq-currentName fq-currentEmpty' }, t('noCurrentTask')),
            current
              ? h(
                  'div',
                  { className: 'fq-currentMetaBlock' },
                  h(
                    'dl',
                    { className: 'fq-currentMetaGrid' },
                    h(
                      'div',
                      { className: 'fq-currentCell' },
                      h('dt', { title: t('elapsedHint') }, t('currentElapsed')),
                      h('dd', { title: t('elapsedHint') }, formatDuration(current.elapsedMs || 0)),
                    ),
                    sameModel
                      ? h(
                          'div',
                          { className: 'fq-currentCell fq-currentCell--wide' },
                          h('dt', null, t('modelLabel')),
                          h(
                            'dd',
                            {
                              title:
                                modelText(current.actualModel) +
                                ' · ' +
                                t(defaultModel.sourceKey) +
                                ' · ' +
                                t('modelCombinedHint'),
                            },
                            shortModelName(current.actualModel) +
                              ' · ' +
                              t(defaultModel.sourceKey) +
                              ' · ' +
                              t('modelCombinedHint'),
                          ),
                        )
                      : [
                          current.actualModel
                            ? h(
                                'div',
                                { key: 'actual', className: 'fq-currentCell' },
                                h('dt', null, t('actualModelLabel')),
                                h('dd', { title: modelText(current.actualModel) }, shortModelName(current.actualModel)),
                              )
                            : null,
                          h(
                            'div',
                            { key: 'default', className: 'fq-currentCell' },
                            h('dt', null, t('defaultModelLabel')),
                            h(
                              'dd',
                              {
                                title: defaultModel.selection
                                  ? modelText(defaultModel.selection) + ' · ' + t(defaultModel.sourceKey)
                                  : t(defaultModel.sourceKey),
                              },
                              defaultModel.selection
                                ? shortModelName(defaultModel.selection) + ' · ' + t(defaultModel.sourceKey)
                                : t(defaultModel.sourceKey),
                            ),
                          ),
                        ],
                    h(
                      'div',
                      { className: 'fq-currentCell' },
                      h('dt', null, t('currentRecoveries')),
                      h('dd', null, q.recovery ? q.recovery.attempts + ' / ' + q.recovery.maxAttempts : '0'),
                    ),
                    h(
                      'div',
                      { className: 'fq-currentCell' },
                      h('dt', { title: t('queueFileHint') }, t('stateUpdatedAt')),
                      h('dd', { title: t('queueFileHint') }, selected.updatedAt ? formatDate(selected.updatedAt) : '—'),
                    ),
                    h(
                      'div',
                      { className: 'fq-currentCell' },
                      h('dt', { title: t('lastEventHint') }, t('currentLastEvent')),
                      h(
                        'dd',
                        { title: t('lastEventHint') },
                        latestEvent
                          ? formatDate(latestEvent.time) + ' · ' + latestEvent.action
                          : h('span', { className: 'fq-fieldHint' }, t('noEventData') + ' · ' + t('noEventHint')),
                      ),
                    ),
                    h(
                      'div',
                      { className: 'fq-currentCell fq-currentCell--wide' },
                      h('dt', null, t('currentSession')),
                      h(
                        'dd',
                        null,
                        activeSession
                          ? h(
                              'span',
                              { className: 'fq-sessionRow' },
                              h(
                                'code',
                                { className: 'fq-sessionId', title: activeSession },
                                shortenSession(activeSession),
                              ),
                              h(
                                'button',
                                {
                                  type: 'button',
                                  className: 'fq-btn fq-btn--quiet fq-btn--icon fq-copyBtn',
                                  onClick: () => copySession(activeSession),
                                  'aria-label': t('copySession'),
                                  title: t('copySession'),
                                },
                                h(Icon, { name: copiedSession === activeSession ? 'check' : 'copy', size: 13 }),
                              ),
                              copiedSession === activeSession
                                ? h('span', { className: 'fq-copied', role: 'status' }, t('copied'))
                                : null,
                              h(
                                'button',
                                { type: 'button', className: 'fq-link', onClick: () => tryOpenSession(activeSession) },
                                t('openSession'),
                              ),
                            )
                          : t('noSession'),
                      ),
                    ),
                  ),
                  h('p', { className: 'fq-currentHint' }, t('elapsedHint')),
                )
              : null,
            current && (current.conflict || current.suspend)
              ? h(
                  'div',
                  {
                    className: 'fq-currentIssue' + (current.conflict ? ' fq-currentIssue--error' : ''),
                    role: 'alert',
                  },
                  h(
                    'strong',
                    null,
                    current.conflict
                      ? t('taskConflictLabel')
                      : t('suspendReasonLabel') + ' · ' + (current.suspend?.reason || '—'),
                  ),
                  current.conflict ? h('pre', { className: 'fq-errorText' }, current.conflict) : null,
                  current.suspend?.message ? h('p', { className: 'fq-pre' }, current.suspend.message) : null,
                  current.suspend?.question
                    ? h(
                        'div',
                        null,
                        h('div', { className: 'fq-detailLabel' }, t('suspendQuestionLabel')),
                        h('pre', { className: 'fq-pre' }, current.suspend.question),
                      )
                    : null,
                  current.suspend?.files?.length
                    ? h('p', { className: 'fq-muted' }, t('residueFiles') + '：' + current.suspend.files.join(', '))
                    : null,
                )
              : null,
            retryPlan
              ? h(
                  'div',
                  { className: 'fq-retryPlan', role: 'status', 'aria-label': t('retryPlanTitle') },
                  h('strong', null, t('retryPlanTitle')),
                  retryPlan.paused
                    ? h('span', null, t('retryPlanPaused'))
                    : h(
                        'span',
                        null,
                        [retryPlan.strategyLabel, retryPlan.attemptText, retryPlan.countText]
                          .filter(Boolean)
                          .join(' · '),
                      ),
                )
              : null,
            q.recovery || q.recovery?.log?.length
              ? h(
                  'div',
                  { className: 'fq-recoveryBlock' },
                  h(
                    'strong',
                    { className: 'fq-recoveryHead' },
                    t('recoveryLog') + (q.recovery ? ' · ' + q.recovery.attempts + ' / ' + q.recovery.maxAttempts : ''),
                  ),
                  !q.recovery?.log?.length ? h('span', { className: 'fq-muted' }, t('noRecovery')) : null,
                  q.phase === 'retry_wait'
                    ? h(
                        'p',
                        { className: 'fq-muted' },
                        t(
                          { replace: 'replaceSession', resume: 'recovering', inspect: 'inspect', create: 'create' }[
                            q.recovery.strategy
                          ] || 'recovering',
                        ),
                      )
                    : null,
                  q.phase === 'retry_wait' ? h('pre', { className: 'fq-errorText' }, q.error) : null,
                )
              : null,
            timelineList.length || q.recovery?.log?.length
              ? h(
                  'div',
                  { className: 'fq-timelineSection' },
                  timelineNode(timelineList, t, tryOpenSession, {
                    showAll: Boolean(uiPrefs.timelineAll),
                    onToggleAll: () => updateUiPrefs((old) => ({ ...old, timelineAll: !old.timelineAll })),
                  }),
                  recoveryLog(timelineList.length ? timelineList : q.recovery?.log, t, tryOpenSession),
                )
              : null,
          ),
        ];
        const planContent = [
          h(
            'div',
            { key: 'toolbar', className: 'fq-taskToolbar' },
            h(
              'div',
              { className: 'fq-taskToolbarLeft' },
              h('h3', { className: 'fq-h3' }, t('tasksTitle')),
              h('span', { className: 'fq-count' }, q.completed + '/' + q.total),
              current
                ? h(
                    'span',
                    { className: 'fq-count' },
                    t('currentBrief')
                      .replace('{name}', currentFullName)
                      .replace('{id}', current.id)
                      .replace('{state}', currentState.label),
                  )
                : null,
              current && !currentVisible ? h('span', { className: 'fq-taskHint' }, t('currentFilteredOut')) : null,
            ),
            h(
              'div',
              { className: 'fq-taskToolbarRight' },
              h(
                'div',
                { className: 'fq-taskSearchWrap' },
                h(Icon, { name: 'search', size: 14, className: 'fq-searchIcon' }),
                h('input', {
                  type: 'search',
                  className: 'fq-taskSearch',
                  value: taskSearch,
                  placeholder: t('taskSearch'),
                  'aria-label': t('taskSearch'),
                  onChange: (event) => {
                    const value = event.target.value;
                    setTaskSearch(value);
                    saveWorkspacePrefs(selected.id, { search: value });
                  },
                  onKeyDown: (event) => {
                    if (event.key === 'Escape' && taskSearch) {
                      event.stopPropagation();
                      setTaskSearch('');
                      saveWorkspacePrefs(selected.id, { search: '' });
                    }
                  },
                }),
                taskSearch
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'fq-searchClear',
                        'aria-label': t('clearTaskSearch'),
                        title: t('clearTaskSearch'),
                        onClick: () => {
                          setTaskSearch('');
                          saveWorkspacePrefs(selected.id, { search: '' });
                        },
                      },
                      h(Icon, { name: 'x', size: 12 }),
                    )
                  : null,
              ),
              canAdd
                ? h(
                    Button,
                    {
                      icon: 'plus',
                      disabled: Boolean(pending),
                      'aria-expanded': taskAddOpen ? 'true' : 'false',
                      onClick: () => {
                        setTaskAddOpen((value) => {
                          saveWorkspacePrefs(selected.id, { addOpen: !value });
                          return !value;
                        });
                      },
                    },
                    taskAddOpen ? t('hideAddForm') : t('addTaskTop'),
                  )
                : null,
              h(
                Button,
                {
                  icon: 'crosshair',
                  disabled: Boolean(pending) || !current,
                  onClick: () => locateCurrent(visibleEntries),
                },
                t('locateCurrent'),
              ),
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
            ),
          ),
          taskAddOpen && canAdd
            ? h(
                'div',
                { key: 'addForm', className: 'fq-taskAddForm' },
                h(TaskForm, { ...taskFormProps, key: selected.id + ':top' }),
              )
            : null,
          h(
            'div',
            { key: 'filter', className: 'fq-filterRow', role: 'group', 'aria-label': t('tasksTitle') },
            ...[
              ['all', 'filterAll'],
              ['open', 'filterOpen'],
              ['done', 'filterDone'],
              ['deferred', 'filterDeferred'],
            ].map(([value, key]) =>
              h(
                'button',
                {
                  key: value,
                  type: 'button',
                  className: 'fq-filter',
                  'aria-pressed': effectiveFilter === value ? 'true' : 'false',
                  onClick: () => chooseFilter(value),
                },
                t(key),
                h('span', { className: 'fq-filterCount' }, ' ' + filterCounts[value]),
              ),
            ),
          ),
          h(
            'section',
            { key: 'tasks', className: 'fq-panel fq-queuePanel' },
            q.tasks.length
              ? taskRows.length
                ? h(
                    'ol',
                    {
                      className: 'fq-taskList',
                      onScroll: (event) => saveScrollTop(selected.id, event.target.scrollTop),
                    },
                    ...taskRows,
                  )
                : h('p', { className: 'fq-muted' }, taskSearchTerm ? t('noTaskMatch') : t('noFilteredTasks'))
              : h('p', { className: 'fq-muted' }, t('noTasks')),
          ),
          !q.legacy &&
            h(
              'section',
              { key: 'add', className: 'fq-panel fq-fold' },
              h(
                'details',
                null,
                h(
                  'summary',
                  { className: 'fq-summary fq-foldHead' },
                  h(
                    'span',
                    { className: 'fq-inline', style: { display: 'inline-flex', alignItems: 'center', gap: '8px' } },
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
        const tabs = h(
          'nav',
          { className: 'fq-tabs', role: 'tablist', 'aria-label': t('pageTitle') },
          h(
            'button',
            {
              key: 'overview',
              type: 'button',
              role: 'tab',
              className: 'fq-mainTab',
              'aria-selected': activeTab === 'overview' ? 'true' : 'false',
              onClick: () => switchTab('overview'),
            },
            t('tabOverview'),
          ),
          h(
            'button',
            {
              key: 'plan',
              type: 'button',
              role: 'tab',
              className: 'fq-mainTab',
              'aria-selected': activeTab === 'plan' ? 'true' : 'false',
              onClick: () => switchTab('plan'),
            },
            t('tabPlan'),
            h('span', { className: 'fq-tabCount' }, q.completed + '/' + q.total),
            interventions.length ? h('span', { className: 'fq-tabDot', title: t('tabAttention') }) : null,
          ),
        );
        mainContent = [
          headPanel,
          tabs,
          statusBand.length ? h('div', { key: 'status', className: 'fq-statusBand' }, ...statusBand) : null,
          h(
            'section',
            {
              key: 'overview',
              className: 'fq-tabPanel fq-tabPanel--overview',
              'data-fq-tab': 'overview',
              style: { display: activeTab === 'overview' ? undefined : 'none' },
              'aria-hidden': activeTab === 'overview' ? undefined : true,
            },
            ...overviewContent,
          ),
          h(
            'section',
            {
              key: 'plan',
              className: 'fq-tabPanel fq-tabPanel--plan',
              'data-fq-tab': 'plan',
              style: { display: activeTab === 'plan' ? undefined : 'none' },
              'aria-hidden': activeTab === 'plan' ? undefined : true,
            },
            ...planContent,
          ),
        ];
      }

      const header = h(
        'header',
        { className: 'fq-topbar' },
        h(
          'div',
          { className: 'fq-topbarLeft' },
          h(
            'button',
            {
              type: 'button',
              className: 'fq-btn fq-btn--quiet fq-btn--icon',
              'aria-label': sideCollapsed ? t('expandSidebar') : t('collapseSidebar'),
              'aria-expanded': sideCollapsed ? 'false' : 'true',
              title: sideCollapsed ? t('expandSidebar') : t('collapseSidebar'),
              onClick: toggleSidebar,
            },
            h(Icon, { name: 'sidebar', size: 16 }),
          ),
          h('div', { className: 'fq-titleGroup' }, h('h1', { className: 'fq-title' }, t('pageTitle'))),
        ),
        h(
          'div',
          { className: 'fq-topbarRight' },
          h(
            'span',
            { className: 'fq-statusText' + (stale ? ' fq-statusText--warn' : '') },
            loading
              ? t('refreshing')
              : stale
                ? t('updatedAtFailed').replace('{time}', formatClock(snapshot.now))
                : snapshot && snapshot.now
                  ? t('refreshedAt') + ' ' + formatClock(snapshot.now)
                  : '',
          ),
          h(
            Button,
            {
              icon: 'archive',
              className: 'fq-archiveTrigger',
              onClick: () => showArchiveList('all'),
              'aria-haspopup': 'dialog',
            },
            t('archivesButton'),
            archives.length ? ' ' : null,
            archives.length ? h('span', { className: 'fq-archiveBtnCount' }, String(archives.length)) : null,
          ),
          h(
            Button,
            { icon: 'info', variant: 'quiet', onClick: () => setHelpOpen(true), 'aria-haspopup': 'dialog' },
            t('helpTitle'),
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
          h(
            'span',
            { className: 'fq-sideCount' },
            searchTerm ? visibleWorkspaces.length + '/' + workspaces.length : String(workspaces.length),
          ),
        ),
        h(
          'div',
          { className: 'fq-searchWrap' },
          h(Icon, { name: 'search', size: 14, className: 'fq-searchIcon' }),
          h('input', {
            type: 'search',
            className: 'fq-searchInput',
            value: sideSearch,
            placeholder: t('workspaceSearch'),
            'aria-label': t('workspaceSearch'),
            onChange: (event) => setSideSearch(event.target.value),
            onKeyDown: (event) => {
              if (event.key === 'Escape' && sideSearch) {
                event.stopPropagation();
                setSideSearch('');
              }
            },
          }),
          sideSearch
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'fq-searchClear',
                  'aria-label': t('clearSearch'),
                  title: t('clearSearch'),
                  onClick: () => setSideSearch(''),
                },
                h(Icon, { name: 'x', size: 12 }),
              )
            : null,
        ),
        visibleWorkspaces.length
          ? h('div', { className: 'fq-workspaceList', role: 'navigation', 'aria-label': t('workspaces') }, ...sideItems)
          : h('p', { className: 'fq-sideEmpty', role: 'status' }, t('workspaceNoMatch')),
        h('p', { className: 'fq-sideNote' }, t('workspaceNote')),
        h('div', { className: 'fq-footer' }, t('footer')),
      );

      const settingsDrawer =
        settingsOpen && selected && q && !selected.isExternal && !selected.readError && !q.legacy
          ? h(QueueSettings, {
              key: selected.id + JSON.stringify([q.retry, q.confirmation, q.unattended, q.rules]),
              q,
              t,
              run,
              pending,
              modelChoices,
              capabilities: snapshot?.capabilities,
              onClose: () => setSettingsOpen(false),
              queueModelValue,
              queueModelChoices,
              onQueueModelChange: changeQueueModel,
              notice,
              onDismissNotice: () => setNotice(null),
            })
          : null;

      const helpDialog = helpOpen
        ? h(
            'div',
            { className: 'fq-drawerLayer' },
            h('div', { className: 'fq-drawerBackdrop', 'aria-hidden': true, onClick: () => setHelpOpen(false) }),
            h(
              'aside',
              {
                className: 'fq-drawer fq-helpDrawer',
                role: 'dialog',
                'aria-modal': 'true',
                'aria-label': t('helpTitle'),
                id: 'fq-help',
                tabIndex: -1,
              },
              h(
                'header',
                { className: 'fq-drawerHead' },
                h('h2', { className: 'fq-drawerTitle' }, t('helpTitle')),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'fq-btn fq-btn--quiet fq-btn--icon',
                    onClick: () => setHelpOpen(false),
                    autoFocus: true,
                    'aria-label': t('closeHelp'),
                    title: t('closeHelp'),
                  },
                  h(Icon, { name: 'x', size: 16 }),
                ),
              ),
              h(
                'div',
                { className: 'fq-drawerBody fq-helpBody' },
                h('p', null, t('pageLead')),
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
          )
        : null;

      const archiveListScope = archiveScope === 'workspace' && selected ? 'workspace' : 'all';
      const visibleArchives = archiveListScope === 'workspace' ? currentWorkspaceArchives : archives;
      const archiveDetailCurrent =
        archiveDetail && archiveSelected && archiveDetail.id === archiveSelected ? archiveDetail.archive : null;
      const archiveTaskTerm = archiveTaskSearch.trim().toLowerCase();
      const archiveTasks = archiveDetailCurrent
        ? (archiveDetailCurrent.tasks || []).filter(
            (task) =>
              !archiveTaskTerm ||
              [task.id, task.title, task.prompt, task.evidence].some((value) =>
                String(value || '')
                  .toLowerCase()
                  .includes(archiveTaskTerm),
              ),
          )
        : [];
      const archiveErrorCurrent =
        archiveError && archiveSelected && archiveError.id === archiveSelected ? archiveError.message : null;
      const archiveLoadingCurrent = Boolean(archiveSelected && archiveLoading === archiveSelected);
      const archiveEmptyText = !snapshot
        ? failure
          ? t('archivesLoadFailed') + failure
          : t('loadingState')
        : archiveListScope === 'workspace' && archives.length
          ? t('archivesWorkspaceEmpty')
          : t('archivesEmpty');

      const archiveListPanel = [
        selected
          ? h(
              'div',
              {
                key: 'filters',
                className: 'fq-filterRow fq-archiveFilters',
                role: 'group',
                'aria-label': t('archivesTitle'),
              },
              h(
                'button',
                {
                  type: 'button',
                  className: 'fq-filter',
                  'aria-pressed': archiveListScope === 'all' ? 'true' : 'false',
                  onClick: () => {
                    setArchiveScope('all');
                    setArchiveListScroll(0);
                  },
                },
                t('archivesFilterAll'),
                h('span', { className: 'fq-filterCount' }, String(archives.length)),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'fq-filter',
                  'aria-pressed': archiveListScope === 'workspace' ? 'true' : 'false',
                  onClick: () => {
                    setArchiveScope('workspace');
                    setArchiveListScroll(0);
                  },
                },
                t('archivesFilterWorkspace'),
                h('span', { className: 'fq-filterCount' }, String(currentWorkspaceArchives.length)),
              ),
            )
          : null,
        visibleArchives.length
          ? h(
              'ul',
              { key: 'list', className: 'fq-archiveList' },
              visibleArchives.map((archive) => {
                const tone = badgeTone(archive.phase, archive.enabled, false);
                const phaseText = phaseLabel({ queue: archive, isExternal: false, waiting: false }, t);
                return h(
                  'li',
                  { key: archive.id },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'fq-archiveItem',
                      'data-fq-archive-id': archive.id,
                      disabled: Boolean(archive.error),
                      onClick: () => openArchive(archive.id),
                      title: archive.workspacePath || undefined,
                    },
                    h(
                      'span',
                      { className: 'fq-archiveItemMain' },
                      h(
                        'span',
                        { className: 'fq-archiveItemTop' },
                        h('strong', { className: 'fq-archiveWorkspace' }, archiveWorkspaceName(archive, t)),
                        archive.error
                          ? h('span', { className: 'fq-badge fq-badge--error' }, t('archivesUnreadable'))
                          : h(
                              'span',
                              {
                                className: 'fq-badge fq-badge--' + tone,
                                title: t('archivesPhaseAt') + ' · ' + phaseText,
                              },
                              phaseText,
                            ),
                      ),
                      archive.workspacePath ? h('span', { className: 'fq-archivePath' }, archive.workspacePath) : null,
                      archive.error
                        ? h('span', { className: 'fq-errorText' }, archive.error)
                        : h(
                            'span',
                            { className: 'fq-archiveMeta' },
                            h('span', null, t('archivesArchivedAt') + ' ' + formatArchiveDate(archive.archivedAt)),
                            h(
                              'span',
                              null,
                              t('archivesProgress')
                                .replace('{done}', String(archive.completed))
                                .replace('{total}', String(archive.total)),
                            ),
                          ),
                    ),
                    h(Icon, { name: 'chevron', size: 14, className: 'fq-chev' }),
                  ),
                );
              }),
            )
          : h('p', { key: 'empty', className: 'fq-archiveEmpty' }, archiveEmptyText),
      ].filter(Boolean);

      const archiveDetailPanel = archiveDetailCurrent
        ? h(
            'div',
            { className: 'fq-archiveDetail' },
            h(
              'div',
              { className: 'fq-archiveDetailHead' },
              h(
                'h3',
                { className: 'fq-archiveDetailTitle' },
                h('span', null, archiveWorkspaceName(archiveDetailCurrent, t)),
                h(
                  'span',
                  {
                    className:
                      'fq-badge fq-badge--' +
                      badgeTone(archiveDetailCurrent.phase, archiveDetailCurrent.enabled, false),
                    title:
                      t('archivesPhaseAt') +
                      ' · ' +
                      phaseLabel({ queue: archiveDetailCurrent, isExternal: false, waiting: false }, t),
                  },
                  phaseLabel({ queue: archiveDetailCurrent, isExternal: false, waiting: false }, t),
                ),
              ),
              archiveDetailCurrent.workspacePath
                ? h('p', { className: 'fq-muted' }, archiveDetailCurrent.workspacePath)
                : null,
              h(
                'div',
                { className: 'fq-archiveDetailStats' },
                h('span', null, t('archivesArchivedAt') + ' ' + formatArchiveDate(archiveDetailCurrent.archivedAt)),
                h(
                  'span',
                  null,
                  t('archivesProgress')
                    .replace('{done}', String(archiveDetailCurrent.completed))
                    .replace('{total}', String(archiveDetailCurrent.total)),
                ),
                h(
                  'span',
                  null,
                  t('archivesPhaseAt') +
                    ' · ' +
                    phaseLabel({ queue: archiveDetailCurrent, isExternal: false, waiting: false }, t),
                ),
              ),
            ),
            archiveDetailCurrent.rules
              ? h(
                  'details',
                  { className: 'fq-archiveRules' },
                  h('summary', null, t('rulesTitle')),
                  h('pre', { className: 'fq-pre' }, archiveDetailCurrent.rules),
                )
              : null,
            h(
              'div',
              { className: 'fq-archiveSearchRow' },
              h(
                'div',
                { className: 'fq-taskSearchWrap' },
                h(Icon, { name: 'search', size: 14, className: 'fq-searchIcon' }),
                h('input', {
                  type: 'search',
                  className: 'fq-taskSearch fq-archiveTaskSearch',
                  value: archiveTaskSearch,
                  placeholder: t('archivesTaskSearch'),
                  'aria-label': t('archivesTaskSearch'),
                  onChange: (event) => setArchiveTaskSearch(event.target.value),
                  onKeyDown: (event) => {
                    if (event.key === 'Escape' && archiveTaskSearch) {
                      event.stopPropagation();
                      setArchiveTaskSearch('');
                    }
                  },
                }),
                archiveTaskSearch
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'fq-searchClear',
                        'aria-label': t('clearTaskSearch'),
                        title: t('clearTaskSearch'),
                        onClick: () => setArchiveTaskSearch(''),
                      },
                      h(Icon, { name: 'x', size: 12 }),
                    )
                  : null,
              ),
              h(
                'span',
                { className: 'fq-count' },
                t('archivesSearchSummary')
                  .replace('{shown}', String(archiveTasks.length))
                  .replace('{total}', String(archiveDetailCurrent.tasks?.length || 0)),
              ),
            ),
            archiveTasks.length
              ? h(
                  'ol',
                  { className: 'fq-archiveTasks' },
                  archiveTasks.map((task, index) => {
                    const stateInfo = taskStateMeta(task.state, t);
                    const duration = task.durationMs ?? task.elapsedMs;
                    return h(
                      'li',
                      { key: task.id + ':' + index },
                      h(
                        'details',
                        { className: 'fq-archiveTask' },
                        h(
                          'summary',
                          { className: 'fq-archiveTaskHead' },
                          h(
                            'span',
                            { className: 'fq-taskIndex', 'aria-hidden': true },
                            String(index + 1).padStart(2, '0'),
                          ),
                          task.title && task.title !== task.id
                            ? h('code', { className: 'fq-taskId', title: task.id }, task.id)
                            : null,
                          h('span', { className: 'fq-archiveTaskTitle' }, task.title || task.id),
                          h('span', { className: 'fq-taskState fq-taskState--' + stateInfo.rowState }, stateInfo.label),
                          h(Icon, { name: 'chevron', size: 14, className: 'fq-chev' }),
                        ),
                        h(
                          'div',
                          { className: 'fq-archiveTaskBody' },
                          task.prompt
                            ? h(
                                'div',
                                { className: 'fq-archivePromptBlock' },
                                h('span', { className: 'fq-detailLabel' }, t('archivesTaskPrompt')),
                                h('pre', { className: 'fq-pre fq-archiveTaskPrompt' }, task.prompt),
                              )
                            : null,
                          task.evidence || task.dependsOn?.length || task.actualModel
                            ? h(
                                'div',
                                { className: 'fq-taskFoot' },
                                task.dependsOn?.length
                                  ? h('span', null, t('dependsLabel') + ': ' + task.dependsOn.join(', '))
                                  : null,
                                task.evidence ? h('span', null, t('evidence') + ': ' + task.evidence) : null,
                                task.actualModel
                                  ? h(
                                      'span',
                                      null,
                                      t('modelLabel') +
                                        ': ' +
                                        task.actualModel.provider +
                                        ' / ' +
                                        task.actualModel.model,
                                    )
                                  : null,
                              )
                            : null,
                          h(
                            'div',
                            { className: 'fq-taskFoot' },
                            task.finished
                              ? h('span', null, t('finishedAt') + ' ' + formatArchiveDate(task.finished))
                              : null,
                            duration > 0 ? h('span', null, formatDuration(duration)) : null,
                            task.remote ? h('span', { className: 'fq-badge' }, t('archivesTaskRemote')) : null,
                            task.manual ? h('span', { className: 'fq-badge' }, t('archivesTaskManual')) : null,
                            task.session
                              ? h(
                                  'span',
                                  { className: 'fq-sessionRow' },
                                  h('span', { className: 'fq-muted' }, t('archivesTaskSession')),
                                  h(
                                    'code',
                                    { className: 'fq-sessionId', title: task.session },
                                    shortenSession(task.session),
                                  ),
                                  h(
                                    'button',
                                    {
                                      type: 'button',
                                      className: 'fq-btn fq-btn--quiet fq-btn--icon fq-copyBtn',
                                      onClick: () => copySession(task.session),
                                      'aria-label': t('copySession'),
                                      title: t('copySession'),
                                    },
                                    h(Icon, {
                                      name: copiedSession === task.session ? 'check' : 'copy',
                                      size: 13,
                                    }),
                                  ),
                                  copiedSession === task.session
                                    ? h('span', { className: 'fq-copied', role: 'status' }, t('copied'))
                                    : null,
                                  dshArchivedSessionSet.has(task.session)
                                    ? h('span', { className: 'fq-muted' }, t('archivesTaskSessionArchived'))
                                    : h(
                                        'button',
                                        {
                                          type: 'button',
                                          className: 'fq-link',
                                          onClick: () => tryOpenSession(task.session),
                                        },
                                        t('openSession'),
                                      ),
                                )
                              : h('span', { className: 'fq-muted' }, t('archivesTaskNoSession')),
                          ),
                        ),
                      ),
                    );
                  }),
                )
              : h('p', { className: 'fq-archiveEmpty' }, archiveTaskTerm ? t('noTaskMatch') : t('noTasks')),
          )
        : null;

      const archiveDrawer = archiveOpen
        ? h(
            'div',
            { className: 'fq-drawerLayer' },
            h('div', { className: 'fq-drawerBackdrop', 'aria-hidden': true, onClick: closeArchiveList }),
            h(
              'aside',
              {
                className: 'fq-drawer fq-archiveDrawer',
                role: 'dialog',
                'aria-modal': 'true',
                'aria-label': t('archivesTitle'),
                id: 'fq-archives',
                tabIndex: -1,
              },
              h(
                'header',
                { className: 'fq-drawerHead' },
                h(
                  'div',
                  { className: 'fq-archiveHeadTitle' },
                  archiveSelected
                    ? h(
                        'button',
                        {
                          type: 'button',
                          className: 'fq-btn fq-btn--quiet fq-archiveBack',
                          onClick: backToArchiveList,
                          autoFocus: true,
                        },
                        h(Icon, { name: 'chevron', size: 14 }),
                        t('archivesBack'),
                      )
                    : null,
                  h('h2', { className: 'fq-drawerTitle' }, t('archivesTitle')),
                  archiveSelected ? null : h('p', { className: 'fq-drawerSub' }, t('archivesHint')),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'fq-btn fq-btn--quiet fq-btn--icon',
                    onClick: closeArchiveList,
                    'aria-label': t('archivesClose'),
                    title: t('archivesClose'),
                    autoFocus: !archiveSelected,
                  },
                  h(Icon, { name: 'x', size: 16 }),
                ),
              ),
              h(
                'div',
                { className: 'fq-drawerBody fq-archiveBody' },
                archiveSelected
                  ? [
                      archiveLoadingCurrent
                        ? h(
                            'div',
                            { key: 'loading', className: 'fq-loadingState', role: 'status' },
                            h(Icon, { name: 'refresh', size: 16, className: 'fq-spin' }),
                            h('span', null, t('archivesLoading')),
                          )
                        : archiveErrorCurrent
                          ? h(
                              'div',
                              { key: 'error', className: 'fq-emptyPanel' },
                              h('p', { className: 'fq-errorText' }, t('archivesLoadFailed') + archiveErrorCurrent),
                              h(
                                Button,
                                { icon: 'refresh', onClick: () => openArchive(archiveSelected) },
                                t('retryLoad'),
                              ),
                            )
                          : archiveDetailPanel ||
                            h('p', { key: 'empty', className: 'fq-archiveEmpty' }, t('archivesEmpty')),
                    ]
                  : archiveListPanel,
              ),
            ),
          )
        : null;

      const mainNode = h(
        'main',
        { className: 'fq-main' },
        failure && snapshot
          ? h(
              Notice,
              {
                kind: 'error',
                text: (offline ? t('offlineBanner') : t('staleBanner'))
                  .replace('{time}', formatClock(snapshot.now))
                  .replace('{error}', failureText),
                t,
              },
              h(
                'div',
                { className: 'fq-formRow' },
                h(Button, { icon: 'refresh', onClick: () => setRefreshTick((value) => value + 1) }, t('retryLoad')),
                staleExpired ? h('span', { className: 'fq-fieldHint' }, t('staleExpired')) : null,
              ),
            )
          : null,
        notice && !settingsOpen
          ? h(Notice, {
              kind: notice.kind,
              text: notice.text,
              detail: notice.detail,
              t,
              onDismiss: () => setNotice(null),
            })
          : null,
        Array.isArray(mainContent) ? mainContent : mainContent,
      );

      return h(
        'div',
        { className: 'fq-page' },
        h('style', null, CSS),
        header,
        h(
          'div',
          { className: 'fq-shell' },
          h(
            'div',
            { className: 'fq-grid' + (sideCollapsed ? ' fq-grid--collapsed' : '') },
            sideCollapsed ? null : sidebar,
            mainNode,
          ),
        ),
        settingsDrawer,
        archiveDrawer,
        helpDialog,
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
