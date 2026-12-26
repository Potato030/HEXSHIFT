#ifndef AppVersion
  #error AppVersion is required
#endif
#define Bundle "..\release\HEXSHIFT-" + AppVersion

[Setup]
AppId=HEXSHIFT
AppName=HEXSHIFT
AppVersion={#AppVersion}
AppPublisher=HEXSHIFT
VersionInfoProductName=HEXSHIFT
VersionInfoDescription=HEXSHIFT Setup
VersionInfoVersion={#AppVersion}.0
VersionInfoProductVersion={#AppVersion}.0
VersionInfoProductTextVersion={#AppVersion}
DefaultDirName={localappdata}\Programs\HEXSHIFT
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\release
OutputBaseFilename=HEXSHIFT-Setup
SetupIconFile=..\..\resources\icons\hexshift.ico
UninstallDisplayIcon={app}\HEXSHIFT.exe
WizardStyle=modern dark hidebevels
WizardBackColor=#131a20
WizardBackImageFile=..\..\build\installer-art\wizard.png
WizardImageFile=
WizardSmallImageFile=
WizardSizePercent=125
WizardResizable=no
DisableReadyPage=yes
DisableWelcomePage=yes
DisableProgramGroupPage=yes
UsePreviousTasks=yes
ShowLanguageDialog=no
CloseApplications=no
RestartApplications=no
AlwaysRestart=no
Compression=lzma2/fast
SolidCompression=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "korean"; MessagesFile: "compiler:Languages\Korean.isl"

[Messages]
english.WizardSelectDir=Installation folder
english.SelectDirLabel3=Choose where to install HEXSHIFT.
english.WizardSelectTasks=Shortcuts
english.SelectTasksLabel2=HEXSHIFT will be available in the Start menu.
english.WizardInstalling=Installing HEXSHIFT
english.FinishedHeadingLabel=Installation complete
english.FinishedLabel=Open HEXSHIFT from the Start menu.
english.ClickFinish=
english.ButtonNext=&Next
english.ButtonBack=&Back
korean.WizardSelectDir=설치 위치
korean.SelectDirLabel3=HEXSHIFT를 설치할 폴더를 선택하세요.
korean.DiskSpaceMBLabel=필요한 저장 공간   [mb] MB
korean.DiskSpaceGBLabel=필요한 저장 공간   [gb] GB
korean.WizardSelectTasks=바로가기
korean.SelectTasksLabel2=시작 메뉴에 HEXSHIFT가 추가됩니다.
korean.WizardPreparing=설치 준비 중
korean.WizardInstalling=HEXSHIFT 설치 중
korean.StatusExtractFiles=파일을 설치하고 있습니다.
korean.StatusRunProgram=설치를 마무리하고 있습니다.
korean.FinishedHeadingLabel=설치 완료
korean.FinishedLabel=시작 메뉴에서 HEXSHIFT를 실행할 수 있습니다.
korean.ClickFinish=
korean.ButtonNext=다음(&N)
korean.ButtonBack=이전(&B)
korean.ButtonWizardBrowse=찾아보기(&R)

[CustomMessages]
english.DesktopShortcut=Create a &desktop shortcut
korean.DesktopShortcut=바탕화면에 바로가기 만들기(&D)

[Tasks]
Name: "desktopicon"; Description: "{cm:DesktopShortcut}"

[Files]
Source: "{#Bundle}\electron-{#AppVersion}\*"; DestDir: "{app}\electron-{#AppVersion}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Bundle}\HEXSHIFT.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Bundle}\README.txt"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist
; Let Inno track this file for rollback and uninstall. Same-version repairs retain the old backup.
Source: "{app}\current.version"; DestDir: "{app}"; DestName: "current.version.previous"; Flags: external ignoreversion skipifsourcedoesntexist; Check: IsUpgrade
; Switch the launcher only after installing the complete new runtime.
Source: "{#Bundle}\current.version"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{userdesktop}\HEXSHIFT"; Filename: "{app}\HEXSHIFT.exe"; WorkingDir: "{app}"; Tasks: desktopicon
Name: "{userprograms}\HEXSHIFT"; Filename: "{app}\HEXSHIFT.exe"; WorkingDir: "{app}"

[Run]
Filename: "{app}\HEXSHIFT.exe"; WorkingDir: "{app}"; Flags: nowait runascurrentuser; Check: RestartUpdatedApp

[Code]
var
  Upgrade: Boolean;

#include "installer-theme.iss"

function RestartUpdatedApp: Boolean;
begin
  Result := Upgrade and (StrToIntDef(ExpandConstant('{param:WAITPID|0}'), 0) > 0);
end;

function IsUpgrade: Boolean;
begin
  Result := Upgrade;
end;

function OpenProcess(Access, InheritHandles, ProcessId: Integer): THandle;
  external 'OpenProcess@kernel32.dll stdcall';
function WaitForSingleObject(Handle: THandle; Timeout: Integer): Integer;
  external 'WaitForSingleObject@kernel32.dll stdcall';
function CloseHandle(Handle: THandle): Integer;
  external 'CloseHandle@kernel32.dll stdcall';

{ The high bit of a packed Int64 is part of the unsigned major version. }
function CompareVersionsByPart(Left, Right: Int64): Integer;
var
  MajorA, MinorA, PatchA, BuildA, MajorB, MinorB, PatchB, BuildB: Word;
begin
  UnpackVersionComponents(Left, MajorA, MinorA, PatchA, BuildA);
  UnpackVersionComponents(Right, MajorB, MinorB, PatchB, BuildB);
  Result := Integer(MajorA) - Integer(MajorB);
  if Result = 0 then Result := Integer(MinorA) - Integer(MinorB);
  if Result = 0 then Result := Integer(PatchA) - Integer(PatchB);
  if Result = 0 then Result := Integer(BuildA) - Integer(BuildB);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Pid, Comparison: Integer;
  ProcessHandle: THandle;
  Marker, OldVersion: String;
  Contents: AnsiString;
  Installed, Incoming: Int64;
begin
  Result := '';
  Upgrade := False;
  Pid := StrToIntDef(ExpandConstant('{param:WAITPID|0}'), -1);
  if Pid < 0 then begin
    Result := 'Invalid process ID.';
    Exit;
  end;
  if Pid > 0 then begin
    { SYNCHRONIZE only. A process which already exited needs no wait. }
    ProcessHandle := OpenProcess($00100000, 0, Pid);
    if ProcessHandle <> 0 then begin
      try
        if WaitForSingleObject(ProcessHandle, 30000) <> 0 then begin
          Result := 'Close HEXSHIFT before updating.';
          Exit;
        end;
      finally
        CloseHandle(ProcessHandle);
      end;
    end;
  end;

  Marker := ExpandConstant('{app}\current.version');
  if not FileExists(Marker) then begin
    if (Pid > 0) or FileExists(ExpandConstant('{app}\HEXSHIFT.exe')) then
      Result := 'Missing current.version. Check the installation folder.';
    Exit;
  end;
  Result := 'Cannot verify the installed HEXSHIFT version.';
  if not LoadStringFromFile(Marker, Contents) then Exit;
  OldVersion := Trim(String(Contents));
  if Copy(OldVersion, 1, 9) <> 'electron-' then Exit;
  if not StrToVersion(Copy(OldVersion, 10, Length(OldVersion)), Installed) then Exit;
  if 'electron-' + VersionToStr(Installed) <> OldVersion + '.0' then Exit;
  if not StrToVersion('{#AppVersion}', Incoming) then Exit;
  Comparison := CompareVersionsByPart(Installed, Incoming);
  Log('HEXSHIFT version check: ' + OldVersion + ' vs {#AppVersion} = ' + IntToStr(Comparison));
  if Comparison > 0 then begin
    Result := 'A newer HEXSHIFT version is already installed.';
    Exit;
  end;
  Upgrade := Comparison < 0;
  Result := '';
end;
