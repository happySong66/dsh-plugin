@echo off
setlocal
set "bridge=%~dp0..\bin\codex-dsh-bridge.exe"
if not exist "%bridge%" (
    echo Missing bridge executable: "%bridge%"
    pause
    exit /b 1
)
"%bridge%" switch-dsh --project "%~dp0.."
if errorlevel 1 pause
