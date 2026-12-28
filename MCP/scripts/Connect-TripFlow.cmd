@echo off
setlocal
cd /d "%~dp0.."
where node.exe >nul 2>&1 || (echo Install Node.js 24 LTS first. & goto finish)
if not exist node_modules\@modelcontextprotocol\sdk\package.json (
  call npm.cmd ci --omit=dev --ignore-scripts --no-audit --no-fund
  if errorlevel 1 goto finish
)
node src/login.mjs
if errorlevel 1 goto finish
node src/check-live.mjs
if errorlevel 1 goto finish
where codex >nul 2>&1
if errorlevel 1 (
  echo See ../docs/mcp/TEACHER.md for manual MCP configuration.
  goto finish
)
choice /m "Register tripflow-live in Codex"
if errorlevel 2 goto finish
call codex mcp add tripflow-live -- node "%~dp0..\src\server.ts" --live
:finish
pause
