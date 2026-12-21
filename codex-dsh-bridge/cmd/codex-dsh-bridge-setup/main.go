//go:build windows

// Command codex-dsh-bridge-setup 是 Codex DSH Bridge 的 Windows 安装程序。
// 安装到用户目录、写 HKCU 的卸载注册表项，因此会出现在「设置 → 应用」中，
// 全程不需要管理员权限。
package main

import (
	"embed"
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"golang.org/x/sys/windows/registry"
)

// assets 在构建安装包时由 scripts/build-installer.ps1 放入主程序 exe。
//
//go:embed all:assets
var assets embed.FS

const (
	productName = "Codex DSH Bridge"
	productVer  = "0.3.0"
	publisher   = "Local"

	appExeName       = "CodexDSHBridge.exe"
	cliExeName       = "codex-dsh-bridge.exe"
	uninstallerName  = "CodexDSHBridge-Uninstall.exe"
	desktopShortcut  = "Codex DSH Bridge.lnk"
	startMenuFolder  = "Codex DSH Bridge"
	uninstallKeyPath = `SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\CodexDSHBridge`
	appPathKeyPath   = `SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\CodexDSHBridge.exe`
)

func main() {
	uninstall := flag.Bool("uninstall", false, "卸载已安装的程序")
	flag.Parse()

	if runtime.GOOS != "windows" {
		fmt.Fprintln(os.Stderr, "此安装程序仅支持 Windows")
		os.Exit(1)
	}

	var err error
	if *uninstall {
		err = uninstallApp()
	} else {
		err = installApp()
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "失败:", err)
		os.Exit(1)
	}
}

func installRoot() (string, error) {
	local := os.Getenv("LOCALAPPDATA")
	if local == "" {
		return "", errors.New("读取 LOCALAPPDATA 失败")
	}
	return filepath.Join(local, "Programs", "CodexDSHBridge"), nil
}

func installApp() error {
	root, err := installRoot()
	if err != nil {
		return err
	}
	appPath, size, err := installFiles(root)
	if err != nil {
		return err
	}
	if err := writeUninstallRegistry(root, size); err != nil {
		return err
	}
	if err := writeAppPathRegistry(appPath, root); err != nil {
		return err
	}
	if err := installShortcuts(root, appPath); err != nil {
		return err
	}

	fmt.Println("安装完成:", appPath)
	fmt.Println("可在「设置 → 应用 → 安装的应用」中看到 " + productName + " 并卸载")
	fmt.Println("Win+R 输入 CodexDSHBridge 可快速打开")
	return nil
}

// installFiles 写入主程序和卸载程序，返回主程序路径和占用字节数。
func installFiles(root string) (string, int, error) {
	if err := os.MkdirAll(root, 0o755); err != nil {
		return "", 0, fmt.Errorf("创建安装目录: %w", err)
	}
	appData, err := assets.ReadFile("assets/" + appExeName)
	if err != nil {
		return "", 0, fmt.Errorf("安装包缺少主程序（请用 scripts/build-installer.ps1 构建）: %w", err)
	}
	appPath := filepath.Join(root, appExeName)
	if err := writeIfChanged(appPath, appData); err != nil {
		return "", 0, fmt.Errorf("写入主程序: %w", err)
	}

	self, err := os.Executable()
	if err != nil {
		return "", 0, fmt.Errorf("读取安装程序路径: %w", err)
	}
	selfData, err := os.ReadFile(self)
	if err != nil {
		return "", 0, fmt.Errorf("读取安装程序自身: %w", err)
	}
	cliData, err := assets.ReadFile("assets/" + cliExeName)
	if err != nil {
		return "", 0, fmt.Errorf("安装包缺少桥接命令行程序（请用 scripts/build-installer.ps1 构建）: %w", err)
	}
	cliPath := filepath.Join(root, cliExeName)
	if err := writeIfChanged(cliPath, cliData); err != nil {
		return "", 0, fmt.Errorf("写入桥接命令行程序: %w", err)
	}
	if err := setBridgeCommandEnv(cliPath); err != nil {
		return "", 0, err
	}

	uninstaller := filepath.Join(root, uninstallerName)
	if !samePath(self, uninstaller) {
		if err := writeIfChanged(uninstaller, selfData); err != nil {
			return "", 0, fmt.Errorf("写入卸载程序: %w", err)
		}
	}
	return appPath, len(appData) + len(cliData) + len(selfData), nil
}

// setBridgeCommandEnv 告诉 DSH 插件桥接命令的绝对路径，避免依赖 PATH。
func setBridgeCommandEnv(cliPath string) error {
	key, _, err := registry.CreateKey(registry.CURRENT_USER, `Environment`, registry.ALL_ACCESS)
	if err != nil {
		return fmt.Errorf("打开用户环境变量: %w", err)
	}
	defer key.Close()
	if err := key.SetStringValue("CODEX_DSH_BRIDGE_COMMAND", cliPath); err != nil {
		return fmt.Errorf("写入桥接命令环境变量: %w", err)
	}
	return nil
}

// installShortcuts 在开始菜单和桌面创建指向主程序的快捷方式。
func installShortcuts(root, appPath string) error {
	startMenu := filepath.Join(os.Getenv("APPDATA"), "Microsoft", "Windows", "Start Menu", "Programs", startMenuFolder)
	if err := os.MkdirAll(startMenu, 0o755); err != nil {
		return fmt.Errorf("创建开始菜单目录: %w", err)
	}
	links := []string{
		filepath.Join(startMenu, desktopShortcut),
		filepath.Join(desktopDir(), desktopShortcut),
	}
	for _, link := range links {
		shortcut := Shortcut{Link: link, Target: appPath, WorkDir: root, Icon: appPath,
			Description: productName + " — Codex 与 DSH 聊天桥"}
		if err := createShortcut(shortcut); err != nil {
			return fmt.Errorf("创建快捷方式 %s: %w", link, err)
		}
	}
	return nil
}

func uninstallApp() error {
	root, err := installRoot()
	if err != nil {
		return err
	}
	if err := removeShortcuts(); err != nil {
		return err
	}
	if err := removeRegistry(); err != nil {
		return err
	}

	if err := removeBridgeCommandEnv(); err != nil {
		return err
	}

	self, selfErr := os.Executable()
	for _, name := range []string{appExeName, cliExeName, uninstallerName} {
		path := filepath.Join(root, name)
		if selfErr == nil && samePath(self, path) {
			continue // 正在运行的就是卸载程序本身，留给进程退出后清理
		}
		if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("删除 %s: %w", path, err)
		}
	}
	if err := removeIfExists(filepath.Join(root, "desktop.ini")); err != nil {
		return fmt.Errorf("清理 desktop.ini: %w", err)
	}
	if selfErr == nil && samePath(self, filepath.Join(root, uninstallerName)) {
		if err := scheduleSelfDelete(self, root); err != nil {
			fmt.Fprintln(os.Stderr, "提示: 自动清理失败，请手动删除安装目录:", err)
		}
	} else if err := os.Remove(root); err != nil && !errors.Is(err, os.ErrNotExist) {
		// 目录非空说明用户放过文件进去，保留目录是预期行为
	}

	fmt.Println("卸载完成")
	return nil
}

// removeShortcuts 删除开始菜单和桌面的快捷方式。
func removeShortcuts() error {
	startMenu := filepath.Join(os.Getenv("APPDATA"), "Microsoft", "Windows", "Start Menu", "Programs", startMenuFolder)
	for _, link := range []string{
		filepath.Join(startMenu, desktopShortcut),
		filepath.Join(desktopDir(), desktopShortcut),
	} {
		if err := os.Remove(link); err != nil && !errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("删除快捷方式 %s: %w", link, err)
		}
	}
	if err := removeIfExists(filepath.Join(startMenu, "Codex DSH Bridge")); err != nil { // 兼容旧名
		return fmt.Errorf("清理旧快捷方式: %w", err)
	}
	return nil
}

// removeRegistry 删除卸载信息和 Win+R 唤起注册。
func removeRegistry() error {
	for _, path := range []string{uninstallKeyPath, appPathKeyPath} {
		if err := registry.DeleteKey(registry.CURRENT_USER, path); err != nil && !errors.Is(err, registry.ErrNotExist) {
			return fmt.Errorf("删除注册表项 %s: %w", path, err)
		}
	}
	return nil
}

// removeBridgeCommandEnv 只清理本安装程序写入的环境变量。
func removeBridgeCommandEnv() error {
	key, err := registry.OpenKey(registry.CURRENT_USER, `Environment`, registry.SET_VALUE)
	if errors.Is(err, registry.ErrNotExist) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("打开用户环境变量: %w", err)
	}
	defer key.Close()
	if err := key.DeleteValue("CODEX_DSH_BRIDGE_COMMAND"); err != nil && !errors.Is(err, registry.ErrNotExist) {
		return fmt.Errorf("删除桥接命令环境变量: %w", err)
	}
	return nil
}

func writeUninstallRegistry(root string, size int) error {
	key, _, err := registry.CreateKey(registry.CURRENT_USER, uninstallKeyPath, registry.ALL_ACCESS)
	if err != nil {
		return fmt.Errorf("打开卸载注册表项: %w", err)
	}
	defer key.Close()

	values := map[string]string{
		"DisplayName":          productName,
		"DisplayVersion":       productVer,
		"Publisher":            publisher,
		"InstallLocation":      root,
		"InstallDate":          time.Now().Format("20060102"),
		"UninstallString":      quote(filepath.Join(root, uninstallerName)) + " -uninstall",
		"QuietUninstallString": quote(filepath.Join(root, uninstallerName)) + " -uninstall",
		"DisplayIcon":          quote(filepath.Join(root, appExeName)) + ",0",
	}
	for name, value := range values {
		if err := key.SetStringValue(name, value); err != nil {
			return fmt.Errorf("写入卸载信息 %s: %w", name, err)
		}
	}
	for name, value := range map[string]uint32{
		"EstimatedSize": uint32(size / 1024),
		"NoModify":      1,
		"NoRepair":      1,
	} {
		if err := key.SetDWordValue(name, value); err != nil {
			return fmt.Errorf("写入卸载信息 %s: %w", name, err)
		}
	}
	return nil
}

func writeAppPathRegistry(exe, root string) error {
	key, _, err := registry.CreateKey(registry.CURRENT_USER, appPathKeyPath, registry.ALL_ACCESS)
	if err != nil {
		return fmt.Errorf("打开 App Paths 注册表项: %w", err)
	}
	defer key.Close()
	if err := key.SetStringValue("", exe); err != nil {
		return fmt.Errorf("写入程序路径: %w", err)
	}
	return key.SetStringValue("Path", root)
}

// removeIfExists 删除文件，文件不存在时不算错误。
func removeIfExists(path string) error {
	if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return nil
}

// writeIfChanged 只在内容变化时写文件，避免覆盖正在运行的程序。
func writeIfChanged(path string, data []byte) error {
	if existing, err := os.ReadFile(path); err == nil && string(existing) == string(data) {
		return nil
	}
	return os.WriteFile(path, data, 0o755)
}

func samePath(a, b string) bool {
	absA, errA := filepath.Abs(a)
	absB, errB := filepath.Abs(b)
	if errA != nil || errB != nil {
		return strings.EqualFold(a, b)
	}
	return strings.EqualFold(absA, absB)
}

func quote(path string) string {
	return `"` + path + `"`
}

func desktopDir() string {
	if desktop := filepath.Join(os.Getenv("USERPROFILE"), "Desktop"); dirExists(desktop) {
		return desktop
	}
	if oneDrive := os.Getenv("OneDrive"); oneDrive != "" {
		if desktop := filepath.Join(oneDrive, "Desktop"); dirExists(desktop) {
			return desktop
		}
	}
	return filepath.Join(os.Getenv("USERPROFILE"), "Desktop")
}

func dirExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}
