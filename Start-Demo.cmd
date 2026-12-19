@echo off
cd /d "%~dp0"
where node >nul 2>&1 || (echo Install Node.js 24 from https://nodejs.org/ first & pause & exit /b 1)
echo Open http://127.0.0.1:8787 in your browser. Press Ctrl+C to stop.
node server.js --demo
if errorlevel 1 pause
