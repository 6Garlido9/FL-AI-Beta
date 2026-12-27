@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
    echo Node.js 22 or newer was not found.
    echo Install Node.js from https://nodejs.org/ and start Beat Buddy again.
    pause
    exit /b 1
)

node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
if errorlevel 1 (
    echo Beat Buddy needs Node.js 22 or newer. Update Node.js from https://nodejs.org/.
    pause
    exit /b 1
)

echo Starting Beat Buddy. Your browser will open when the local app is ready.
echo Keep this window open while you use the app. Press Ctrl+C here to stop it.
node server.mjs
if errorlevel 1 (
    echo.
    echo Beat Buddy stopped with an error. Read the message above.
    pause
)
