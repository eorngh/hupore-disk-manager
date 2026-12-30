@echo off
setlocal
title Hupore Disk Manager (local)
pushd "%~dp0" || (
  echo [ERROR] Cannot open the program folder.
  pause
  exit /b 1
)
where node.exe >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Existing Node.js runtime not found. No installation has been attempted.
  echo Install or configure Node.js only after reviewing the official source.
  popd
  pause
  exit /b 1
)
if not exist "server.cjs" (
  echo [ERROR] server.cjs is missing. Check the package contents.
  popd
  pause
  exit /b 1
)
echo Hupore Disk Manager - local only
echo Open the exact loopback URL printed by the server.
echo Press Ctrl+C to stop. Do not open a publicly exposed address.
node "%CD%\launch.cjs"
set "EXITCODE=%ERRORLEVEL%"
popd
echo Server exited with code %EXITCODE%.
pause
exit /b %EXITCODE%
