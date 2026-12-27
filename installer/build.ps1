param(
    [Parameter(Mandatory)][string]$Compiler,
    [Parameter(Mandatory)][string]$Checker,
    [string]$Destination = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'BeatBuddyZips')
)
$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot
$version = (Get-Content "$project\package.json" -Raw | ConvertFrom-Json).version
$name = "Beat-Buddy-v$version-Windows-Setup.exe"
$work = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
$target = Join-Path $work 'Test Install\BeatBuddy.vst3'
New-Item -ItemType Directory -Path $work | Out-Null
if (Test-Path -LiteralPath "$Destination\$name") { throw 'Release file already exists' }
foreach ($flag in @('/DSandboxTest','/DReleaseBuild')) {
    & $Compiler /Q "/DVersion=$version" $flag "/O$work" "$PSScriptRoot\BeatBuddy.iss"
    if ($LASTEXITCODE) { throw 'Installer compilation failed' }
}
function Invoke-SetupCheck([string]$File, [string]$Extra) {
    $run = Start-Process -FilePath $File -ArgumentList ("/VERYSILENT /SUPPRESSMSGBOXES /NORESTART " + $Extra) -WindowStyle Hidden -Wait -PassThru
    if ($run.ExitCode) { throw "Setup check failed $($run.ExitCode) in $work" }
}
Invoke-SetupCheck "$work\SetupTest.exe" ('/DIR="' + $target + '" /LOG="' + $work + '\setup.log"')
Rename-Item -LiteralPath "$work\SetupTest.exe" -NewName 'SetupTest.unavailable'
$source = "$project\BeatBuddy.vst3"
foreach ($item in Get-ChildItem -LiteralPath "$source\Contents" -Recurse -File) {
    $copy = $target + $item.FullName.Substring($source.Length)
    if ((Get-FileHash -LiteralPath $copy).Hash -ne (Get-FileHash -LiteralPath $item.FullName).Hash) { throw $copy }
}
$link = (New-Object -ComObject WScript.Shell).CreateShortcut("$target\Beat Buddy.lnk")
if ($link.TargetPath -ne "$env:ProgramFiles\nodejs\node.exe" -or $link.Arguments.Trim('"') -ne "$target\Contents\Resources\Studio\server.mjs") { throw 'Standalone shortcut mismatch' }
& $link.TargetPath --input-type=module -e "import {spawn} from 'node:child_process'; const child=spawn(process.execPath,[process.argv[1],'--no-browser'],{env:{...process.env,PORT:'0'}}); const timeout=setTimeout(()=>child.kill(),10000); child.stdout.once('data',async data=>{try {const page=await fetch(String(data).match(/http:\/\/127\.0\.0\.1:\d+\//)[0]); if(!(await page.text()).includes('Beat Buddy'))throw Error('Missing Studio'); console.log('PASS standalone');process.exitCode=0}finally{clearTimeout(timeout);child.kill()}});process.exitCode=1" $link.Arguments.Trim('"')
if ($LASTEXITCODE) { throw 'Standalone check failed' }
& $Checker "$target\Contents\x86_64-win\BeatBuddy.vst3" --editor
if ($LASTEXITCODE) { throw 'Installed VST3 check failed' }
Invoke-SetupCheck "$target\Contents\Resources\Uninstall\unins000.exe" ''
if (Test-Path "$target\Contents\Resources\Studio\server.mjs") { throw 'Uninstall failed' }
[IO.File]::Copy("$work\$name", "$Destination\$name", $false)
Get-FileHash -LiteralPath "$Destination\$name" | Format-List
