@echo off
setlocal
title E-Serbisyo Setup, Diagnostics and Startup
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js 24 LTS or newer is required. Install it and reopen this terminal.
  exit /b 1
)
node scripts\launch.js %*
set "RESULT=%ERRORLEVEL%"
if not "%RESULT%"=="0" echo [ERROR] Startup did not complete. Review the messages above.
exit /b %RESULT%
