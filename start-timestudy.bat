@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed or not on PATH.
  echo You can use TimeStudy directly in Chrome/Edge without installing anything at:
  echo   https://sgsmcfe.github.io/TimeStudy/
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Installing dependencies (first run only)...
  call npm install
  if errorlevel 1 exit /b 1
)

if not exist "dist\index.html" (
  echo Building TimeStudy...
  call npm run build
  if errorlevel 1 exit /b 1
)

echo Starting TimeStudy at http://localhost:4173 ...
start "" "http://localhost:4173"
call npm run preview
