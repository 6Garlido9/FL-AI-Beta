#ifndef Version
  #error Pass /DVersion from package.json
#endif
#define Bundle "BeatBuddy.vst3"
#define Studio "Contents\Resources\Studio"

[Setup]
AppId=com.garlido.beatbuddy
AppName=Beat Buddy
AppVersion={#Version}
AppPublisher=Garlido
AppPublisherURL=https://garlido.com/
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
#ifdef SandboxTest
PrivilegesRequired=lowest
DefaultDirName={localappdata}\BeatBuddyInstallerTest
CreateUninstallRegKey=no
OutputBaseFilename=SetupTest
#else
PrivilegesRequired=admin
DefaultDirName={commoncf64}\VST3\{#Bundle}
OutputBaseFilename=Beat-Buddy-v{#Version}-Windows-Setup
#endif
UsePreviousAppDir=no
DisableDirPage=yes
DisableProgramGroupPage=yes
UninstallFilesDir={app}\Contents\Resources\Uninstall
UninstallDisplayName=Beat Buddy (VST3 and standalone)
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
DisableWelcomePage=no
CloseApplications=no
RestartApplications=no
SetupLogging=no

[Files]
Source: "..\{#Bundle}\Contents\*"; DestDir: "{app}\Contents"; Flags: ignoreversion recursesubdirs
Source: "..\THIRD-PARTY-NOTICES.txt"; DestDir: "{app}\Contents\Resources"; Flags: ignoreversion

[Icons]
#ifdef SandboxTest
Name: "{app}\Beat Buddy"; Filename: "{pf64}\nodejs\node.exe"; Parameters: """{app}\{#Studio}\server.mjs"""; WorkingDir: "{app}\{#Studio}"
#else
Name: "{commonprograms}\Beat Buddy"; Filename: "{pf64}\nodejs\node.exe"; Parameters: """{app}\{#Studio}\server.mjs"""; WorkingDir: "{app}\{#Studio}"
#endif

[Messages]
WelcomeLabel2=Close FL Studio and other audio hosts before installing.%n%nSetup will install the Beat Buddy VST3 instrument and add Beat Buddy to the Start menu for standalone use.%n%nYou need 64-bit Node.js 22 or newer and Microsoft Edge WebView2 Runtime.
FinishedLabel=You can delete the setup file now.%n%nIn FL Studio, open Options > Manage plugins > Find installed plugins. Add Beat Buddy from the Channel Rack.%n%nFor standalone use, open Beat Buddy from your Start menu. Keep the console open while you work.

[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  VersionMS, VersionLS: Cardinal;
begin
  Result := '';
  if not GetVersionNumbers(ExpandConstant('{pf64}\nodejs\node.exe'), VersionMS, VersionLS)
     or ((VersionMS shr 16) < 22) then
    Result := 'Install 64-bit Node.js 22 or newer from nodejs.org in its default Program Files folder, then retry.';
end;
