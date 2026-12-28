@echo off
setlocal
set "SOURCE=%~dp0BeatBuddy.vst3"
set "TARGET=%ProgramFiles%\Common Files\VST3\BeatBuddy.vst3"

if not exist "%SOURCE%\Contents\x86_64-win\BeatBuddy.vst3" (
    echo BeatBuddy.vst3 was not found beside this installer.
    echo Extract the full Beat Buddy package before running the installer.
    pause
    exit /b 1
)

if not exist "%SOURCE%\Contents\x86_64-win\BeatBuddyEditor.exe" goto incomplete
if not exist "%SOURCE%\Contents\x86_64-win\WebView2Loader.dll" goto incomplete
if not exist "%SOURCE%\Contents\Resources\Studio\public\host.mjs" goto incomplete
for %%F in (tones.mjs sampler.mjs library.mjs essentials.json) do if not exist "%SOURCE%\Contents\Resources\Studio\public\%%F" goto incomplete
if not exist "%SOURCE%\Contents\Resources\Studio\budget.mjs" goto incomplete
if not exist "%SOURCE%\Contents\Resources\Studio\public\pack-ui.mjs" goto incomplete
if not exist "%SOURCE%\Contents\Resources\Studio\public\breaks.mjs" goto incomplete
if not exist "%SOURCE%\Contents\Resources\Studio\public\kits.mjs" goto incomplete
if not exist "%SOURCE%\Contents\Resources\Studio\public\sleeve.css" goto incomplete
if not exist "%ProgramFiles%\nodejs\node.exe" goto neednode
"%ProgramFiles%\nodejs\node.exe" -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
if errorlevel 1 goto neednode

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

echo Beat Buddy v1.5.0 instrument installed.
echo Restart FL Studio, then scan installed plug-ins in the Plugin Manager.
echo Add Beat Buddy from the Channel Rack. No start.cmd required.
pause
exit /b 0

:incomplete
echo Missing instrument resources. Extract the entire release ZIP first.
pause
exit /b 1

:neednode
echo Install 64-bit Node.js 22 or newer in Program Files\nodejs and retry.
pause
exit /b 1
