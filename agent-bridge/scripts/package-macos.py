"""交叉构建 macOS 桥接器，并分别打包两个架构及同一份插件。"""

import io
import os
from pathlib import Path
import struct
import subprocess
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parent.parent
ARCHITECTURES = {
    "arm64": ("arm64", 0x0100000C),
    "amd64": ("x86_64", 0x01000007),
}


def add_file(archive, name, data, mode=0o644):
    info = tarfile.TarInfo(name)
    info.size = len(data)
    info.mode = mode
    archive.addfile(info, io.BytesIO(data))


def build(architecture, expected_cpu, directory):
    executable = directory / architecture / "codex-dsh-bridge"
    environment = {
        **os.environ,
        "GOOS": "darwin",
        "GOARCH": architecture,
        "CGO_ENABLED": "0",
    }
    subprocess.run(
        ["go", "build", "-trimpath", "-o", str(executable), "./cmd/codex-dsh-bridge"],
        cwd=ROOT,
        env=environment,
        check=True,
    )
    data = executable.read_bytes()
    magic, cpu = struct.unpack("<II", data[:8])
    if magic != 0xFEEDFACF or cpu != expected_cpu:
        raise ValueError(f"{architecture} 构建产物的 Mach-O 架构不符")
    return data


def package(architecture, mac_arch, binary, directory):
    name = f"codex-dsh-bridge-macos-{architecture}"
    temporary = directory / f"{name}.tar.gz"
    with tarfile.open(temporary, "w:gz") as archive:
        add_file(archive, f"{name}/bin/codex-dsh-bridge", binary, 0o755)
        add_file(archive, f"{name}/ARCH", f"{mac_arch}\n".encode())
        installer = (
            (ROOT / "scripts" / "install-macos.sh").read_bytes().replace(b"\r\n", b"\n")
        )
        add_file(archive, f"{name}/install.sh", installer, 0o755)
        add_file(archive, f"{name}/Install.command", installer, 0o755)
        add_file(archive, f"{name}/README.md", (ROOT / "README.md").read_bytes())
        for source in sorted((ROOT / "plugin").rglob("*")):
            if source.is_file() and source.suffix in {".json", ".md", ".js", ".mjs", ".cjs", ".yml"}:
                add_file(
                    archive,
                    f"{name}/{source.relative_to(ROOT).as_posix()}",
                    source.read_bytes(),
                )
    output = ROOT / "dist" / temporary.name
    os.replace(temporary, output)
    print(output)


def main():
    dist = ROOT / "dist"
    dist.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".macos-", dir=dist) as scratch:
        directory = Path(scratch)
        for architecture, (mac_arch, cpu) in ARCHITECTURES.items():
            package(
                architecture, mac_arch, build(architecture, cpu, directory), directory
            )


if __name__ == "__main__":
    main()
