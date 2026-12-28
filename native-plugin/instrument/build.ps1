param([Parameter(Mandatory=$true)][string]$ToolRoot)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $ToolRoot).Path
$cc = "$root\llvm-mingw-20261215-ucrt-x86_64\bin\clang++.exe"
$flags = @('-std=c++17','-DUNICODE','-D_UNICODE','-DNOMINMAX','-DWIN32_LEAN_AND_MEAN',
    '-I.',"-I$root","-I$root\build\native\include",'-Wno-pragma-pack','-static','-O2')
Push-Location $PSScriptRoot
try {
    $project = (Resolve-Path '..\..').Path
    $contents = "$project\BeatBuddy.vst3\Contents"
    $bin = "$contents\x86_64-win"
    $studio = "$contents\Resources\Studio"
    New-Item -ItemType Directory -Force -Path $bin,$studio | Out-Null
    & $cc @flags -shared Instrument.cpp -o "$bin\BeatBuddy.vst3" -lole32 -luser32 -lgdi32 -lcomdlg32
    if ($LASTEXITCODE) {throw 'Instrument build failed'}
    & $cc @flags -municode -mwindows Editor.cpp -o "$bin\BeatBuddyEditor.exe" -lshell32 -lole32 -luuid -luser32 -lgdi32
    if ($LASTEXITCODE) {throw 'Editor build failed'}
    Copy-Item -LiteralPath "$root\build\native\x64\WebView2Loader.dll" -Destination $bin
    Copy-Item -LiteralPath "$root\LICENSE.txt" -Destination "$contents\Resources\WebView2-LICENSE.txt"
    Copy-Item -LiteralPath "$root\pluginterfaces\LICENSE.txt" -Destination "$contents\Resources\VST3-LICENSE.txt"
    Copy-Item -LiteralPath "$root\llvm-mingw-20261215-ucrt-x86_64\LICENSE.TXT" -Destination "$contents\Resources\LLVM-LICENSE.txt"
    Copy-Item -LiteralPath "$project\public" -Destination $studio -Recurse -Force
    Copy-Item -LiteralPath "$project\server.mjs","$project\ai-client.mjs","$project\budget.mjs","$project\package.json" -Destination $studio -Force
    & $cc @flags Check.cpp -o "$root\BeatBuddyCheck.exe" -lole32 -luser32 -lcomdlg32
    if ($LASTEXITCODE) {throw 'Test host build failed'}
    & "$root\BeatBuddyCheck.exe" "$bin\BeatBuddy.vst3"
    if ($LASTEXITCODE) {throw "Test host failed ($LASTEXITCODE)"}
    & node "$project\tools\check-tones.mjs" "$root\BeatBuddyCheck.exe" "$bin\BeatBuddy.vst3"
    if ($LASTEXITCODE) {throw 'Sound bank test failed'}
} finally {
    Pop-Location
}
