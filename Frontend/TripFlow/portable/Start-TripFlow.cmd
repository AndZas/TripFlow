@echo off
setlocal
pushd "%~dp0" || exit /b 1
if exist "node.exe" (
  ".\node.exe" server.mjs %*
) else (
  node server.mjs %*
)
if errorlevel 1 pause
popd
