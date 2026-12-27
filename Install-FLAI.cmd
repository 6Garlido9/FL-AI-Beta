@echo off
setlocal
set "SOURCE=%~dp0FLAIAssistant.vst3"
set "TARGET=%ProgramFiles%\Common Files\VST3\FLAIAssistant.vst3"

if not exist "%SOURCE%\Contents\x86_64-win\FLAIAssistant.vst3" (
    echo FLAIAssistant.vst3 was not found beside this installer.
    echo Extract the full FL-AI package before running the installer.
    pause
    exit /b 1
)

if not exist "%ProgramFiles%\Common Files\VST3" mkdir "%ProgramFiles%\Common Files\VST3"
if errorlevel 1 (
    echo Could not create the shared VST3 folder. Run this file as administrator.
    pause
    exit /b 1
)

robocopy "%SOURCE%" "%TARGET%" /E /COPY:DAT /R:2 /W:1 >nul
if errorlevel 8 (
    echo Plug-in copy failed. Right-click Install-FLAI.cmd and choose Run as administrator.
    pause
    exit /b 1
)

echo FL//AI VST3 installed.
echo Restart FL Studio, then scan installed plug-ins in the Plugin Manager.
pause
