@echo off
setlocal
cd /d "%~dp0..\.."
powershell.exe -NoProfile -Command "$node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source; if (!$node) { $runtime = Get-AppxPackage 'OpenAI.CodexPrimaryRuntime*' | Sort-Object Version -Descending | Select-Object -First 1; if ($runtime) { $node = Join-Path $runtime.InstallLocation 'dependencies\node\bin\node.exe' } }; if (!$node) { throw 'Install Node.js 24' }; & $node src/demo.mjs; exit $LASTEXITCODE"
pause
