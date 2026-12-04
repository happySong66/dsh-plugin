window.__ModuleLoader__.load({
  id: '@local/dsh-bridge-host',
  factory(require) {
    const React = require('react');
    const route = 'codex-dsh-bridge/switch';
    const activeSession = (ctx) => Object.values(ctx.sessions.list.getSnapshot().byId)
      .find((row) => (row.retainedBy?.mainView ?? 0) > 0)?.id;

    async function post(data) {
      const response = await fetch(route, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
    }

    function trackNavigation(ctx) {
      const abort = new AbortController();
      let handled;
      let timer;
      const tick = async () => {
        try {
          const response = await fetch(route, { signal: abort.signal });
          if (!response.ok) return;
          const target = await response.json();
          if (!target || abort.signal.aborted) return;
          if (target.pending) {
            if (activeSession(ctx) === target.sessionId) ctx.uiWorkspace.clearMain();
            return;
          }
          if (handled !== target.token) {
            ctx.uiWorkspace.openSession(target.sessionId);
            handled = target.token;
          }
          await post({ action: 'finishNavigation', token: target.token });
        } catch (error) {
          if (!abort.signal.aborted) console.warn('Codex × DSH Bridge:', error);
        } finally {
          if (!abort.signal.aborted) timer = setTimeout(tick, 1200);
        }
      };
      timer = setTimeout(tick, 0);
      return () => {
        abort.abort();
        clearTimeout(timer);
      };
    }

    return {
      inject: ['slots', 'sessions', 'uiWorkspace'],
      apply(ctx) {
        const Switch = () => {
          const [busy, setBusy] = React.useState(false);
          const [error, setError] = React.useState('');
          const switchApp = async () => {
            const sessionId = activeSession(ctx);
            if (busy || !sessionId) return;
            setBusy(true);
            setError('');
            try {
              await post({ action: 'openCodex', sessionId });
              if (activeSession(ctx) === sessionId) ctx.uiWorkspace.clearMain();
            } catch (cause) {
              setError(cause.message);
            } finally {
              setBusy(false);
            }
          };
          return React.createElement('div', { style: { padding: '3px 0' } },
            React.createElement('button', {
              type: 'button', disabled: busy, onClick: switchApp,
              style: { font: 'inherit', color: 'inherit', cursor: 'pointer' },
            }, busy ? '正在切换…' : '切回 Codex'),
            error && React.createElement('div', { role: 'alert' }, error));
        };
        ctx.effect(() => trackNavigation(ctx));
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock', id: 'codex-dsh-bridge-switch', order: 5,
        }, Switch));
      },
    };
  },
});
