#!/bin/sh
set -eu

if [ "$(uname -s)" != Darwin ]; then
  printf '%s\n' '请在 macOS 上运行这个安装脚本。' >&2
  exit 1
fi

package_dir=$(CDPATH='' cd "$(dirname "$0")" && pwd)
expected_arch=$(cat "$package_dir/ARCH")
if [ "$(uname -m)" != "$expected_arch" ]; then
  printf '这个包需要 %s 架构的终端。\n' "$expected_arch" >&2
  exit 1
fi

codex_command=$(command -v codex || true)
case "$codex_command" in
  /*) ;;
  *) printf '%s\n' '当前终端找不到 Codex CLI，请先配置好 codex 命令再运行安装。' >&2; exit 1 ;;
esac
node_command=$(command -v node || true)

user_bin="$HOME/.local/bin"
bridge_home="$HOME/.local/share/codex-dsh-bridge"
bridge_bin="$bridge_home/bin"
plugins="$bridge_home/plugins"
install -d -m 755 "$user_bin" "$bridge_bin" "$plugins"
install -m 755 "$package_dir/bin/codex-dsh-bridge" "$bridge_bin/codex-dsh-bridge"
cp -R "$package_dir/plugin/." "$plugins"
ln -sfn "$codex_command" "$bridge_bin/codex"
case "$node_command" in
  /*) ln -sfn "$node_command" "$bridge_bin/node" ;;
esac

cat > "$user_bin/codex-dsh-bridge" <<'LAUNCHER'
#!/bin/sh
set -eu
bridge_bin="$HOME/.local/share/codex-dsh-bridge/bin"
PATH="$bridge_bin:$PATH"
export PATH
exec "$bridge_bin/codex-dsh-bridge" "$@"
LAUNCHER
chmod 755 "$user_bin/codex-dsh-bridge"

"$codex_command" plugin marketplace add "$plugins/codex"
"$codex_command" plugin add codex-dsh-bridge@codex-dsh-bridge-local
printf '桥接程序和 Codex 插件已安装。请在 Codex 中审核并信任交接插件的 hook。\n'
printf '在 DSH 的插件管理中安装这个本地插件：\nfile:%s/dsh\n' "$plugins"
printf '如需在 WorkBuddy 里发送「切到 DSH」或「切回 Codex」，请在 WorkBuddy 插件管理中安装本地插件目录：\n%s/workbuddy\n' "$plugins"
