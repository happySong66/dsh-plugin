@echo off
setlocal EnableExtensions

rem One-click switch with a chat picker. Pure ASCII: cmd.exe misreads UTF-8.
set "root=%~dp0.."
set "log=%root%\switch-button.log"
echo button started > "%log%"

where python >nul 2>&1
if errorlevel 1 (
    echo ERROR: python not found in PATH >> "%log%"
    echo ERROR: python not found in PATH
    pause
    exit /b 1
)

python "%~dp0pick-chat.py"
set "rc=%errorlevel%"
echo [exit=%rc%] >> "%log%"
if not "%rc%"=="0" (
    echo.
    echo FAILED. See log: %log%
    pause
    exit /b 1
)
