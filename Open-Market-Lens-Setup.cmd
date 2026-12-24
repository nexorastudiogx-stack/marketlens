@echo off
setlocal
cd /d "%~dp0"
set "MARKET_OPEN_SETUP=1"
set "PORT=4187"
where.exe node.exe >nul 2>nul
if not errorlevel 1 (
  node.exe "%~dp0server.cjs"
) else if exist "%LOCALAPPDATA%\pi-node\current\node.exe" (
  "%LOCALAPPDATA%\pi-node\current\node.exe" "%~dp0server.cjs"
) else (
  echo Node.js 22 or later is required to start Market Lens.
)
pause
