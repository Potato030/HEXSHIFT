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
SetupMutex=HEXSHIFT-Setup-Transaction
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
english.LayoutBusy=Close HEXSHIFT and check the installation folder before trying again.
korean.LayoutBusy=HEXSHIFT를 종료하고 설치 폴더를 확인한 뒤 다시 시도하세요.
english.LayoutInvalid=The installed files did not pass verification. Setup will undo these changes.
korean.LayoutInvalid=설치 파일을 확인하지 못해 이전 상태로 되돌립니다.

[Tasks]
Name: "desktopicon"; Description: "{cm:DesktopShortcut}"

[Files]
Source: "..\..\build\installer-art\InstallLayout.exe"; Flags: dontcopy
Source: "{#Bundle}\resources\BUILD-MANIFEST.json"; DestName: "incoming.json"; Flags: dontcopy
Source: "{#Bundle}\current.version"; Flags: dontcopy
Source: "{#Bundle}\*"; Excludes: "HEXSHIFT.exe,current.version,README.txt"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Bundle}\locales\*"; DestDir: "{app}\locales"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Bundle}\resources\*"; DestDir: "{app}\resources"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Bundle}\README.txt"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist
Source: "{#Bundle}\HEXSHIFT.exe"; DestDir: "{app}"; Flags: ignoreversion; AfterInstall: VerifyInstallation
; A required source that exists only after verification. A failed scripted event
; alone would not abort file processing in silent installations.
Source: "{tmp}\current.version"; DestDir: "{app}"; ExternalSize: 20; Flags: external ignoreversion; Hash: {#GetSHA256OfFile(Bundle + "\current.version")}; AfterInstall: ConfirmVersion

[Icons]
Name: "{userdesktop}\HEXSHIFT"; Filename: "{app}\HEXSHIFT.exe"; WorkingDir: "{app}"; Tasks: desktopicon
Name: "{userprograms}\HEXSHIFT"; Filename: "{app}\HEXSHIFT.exe"; WorkingDir: "{app}"

[Run]
Filename: "{app}\HEXSHIFT.exe"; WorkingDir: "{app}"; Flags: nowait runascurrentuser; Check: RestartUpdatedApp

[Code]
var
  Upgrade, TransactionOpen, HelperReady, CandidateReady: Boolean;

#include "installer-theme.iss"

function RestartUpdatedApp: Boolean;
begin
  Result := CandidateReady and Upgrade and (StrToIntDef(ExpandConstant('{param:WAITPID|0}'), 0) > 0);
end;

function RunLayout(Phase: String): Boolean;
var
  Code: Integer;
begin
  Result := Exec(ExpandConstant('{tmp}\InstallLayout.exe'),
    Phase + ' "' + ExpandConstant('{app}') + '" {#AppVersion}',
    ExpandConstant('{tmp}'), SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0);
  Log('HEXSHIFT layout ' + Phase + ' result ' + IntToStr(Code));
end;

procedure VerifyInstallation;
begin
  if RunLayout('verify') then ExtractTemporaryFile('current.version')
  else SuppressibleMsgBox(CustomMessage('LayoutInvalid'), mbError, MB_OK, IDOK);
end;

procedure ConfirmVersion;
var
  Contents: AnsiString;
begin
  CandidateReady := LoadStringFromFile(ExpandConstant('{app}\current.version'), Contents)
    and (Trim(String(Contents)) = '{#AppVersion}');
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if (CurStep = ssPostInstall) and TransactionOpen and CandidateReady then begin
    TransactionOpen := False;
    if not RunLayout('commit') then Log('Could not finish installation cleanup.');
  end;
end;

function GetCustomSetupExitCode: Integer;
begin
  if CandidateReady then Result := 0 else Result := 8;
end;

procedure DeinitializeSetup;
begin
  if TransactionOpen and not RunLayout('rollback') then
    Log('HEXSHIFT recovery files were retained for manual recovery.');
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

function CheckInstalledVersion: String;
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
  if Copy(OldVersion, 1, 9) = 'electron-' then
    OldVersion := Copy(OldVersion, 10, Length(OldVersion));
  if not StrToVersion(OldVersion, Installed) then Exit;
  if VersionToStr(Installed) <> OldVersion + '.0' then Exit;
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

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := CheckInstalledVersion;
  if Result <> '' then Exit;
  if not HelperReady then begin
    ExtractTemporaryFile('InstallLayout.exe');
    ExtractTemporaryFile('incoming.json');
    HelperReady := True;
  end;
  TransactionOpen := RunLayout('begin');
  if not TransactionOpen then Result := CustomMessage('LayoutBusy');
end;
