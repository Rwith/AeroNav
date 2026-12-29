; AeroNav for Windows: installs for this user only, so it needs no administrator rights.
; makensis -DVERSION=… -DSRC=<win-unpacked> -DOUT=<Setup.exe> -DICON=<icon.ico> installer.nsi
Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"
!define NAME "AeroNav"
; Up to 0.1.x the app was called "AeroNav GCS": an update keeps its folder and replaces its program, shortcuts and entry
!define OLD "AeroNav GCS"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\AeroNavGCS"
Name "${NAME}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\AeroNav"
InstallDirRegKey HKCU "Software\AeroNavGCS" "dir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ManifestDPIAware true
VIProductVersion "${VERSION}"
VIAddVersionKey "ProductName" "${NAME}"
VIAddVersionKey "FileDescription" "${NAME} Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "AeroNav"
!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_FINISHPAGE_RUN "$INSTDIR\AeroNav.exe"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; The app must be closed first: its files can't be replaced while it runs
!macro FREE file
  ${If} ${FileExists} "$INSTDIR\${file}"
    ClearErrors
    FileOpen $0 "$INSTDIR\${file}" a
    ${If} ${Errors}
      StrCpy $1 1
    ${Else}
      FileClose $0
    ${EndIf}
  ${EndIf}
!macroend
!macro WAITCLOSED un
Function ${un}WaitClosed
  again:
  StrCpy $1 0
  !insertmacro FREE "AeroNav.exe"
  !insertmacro FREE "${OLD}.exe"
  StrCmp $1 0 ok
  MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Close AeroNav first, then press Retry." IDRETRY again
  Abort
  ok:
FunctionEnd
!macroend
!insertmacro WAITCLOSED ""
!insertmacro WAITCLOSED "un."

!macro OLDFILES un
Function ${un}Old
  Delete "$INSTDIR\${OLD}.exe"
  Delete "$INSTDIR\Uninstall ${OLD}.exe"
  Delete "$SMPROGRAMS\${OLD}.lnk"
  Delete "$DESKTOP\${OLD}.lnk"
FunctionEnd
!macroend
!insertmacro OLDFILES ""
!insertmacro OLDFILES "un."

Section
  Call WaitClosed
  ; only ever the app's own files: a folder the person picked may hold other things
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\locales"
  Call Old
  SetOutPath "$INSTDIR"
  File /r "${SRC}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall AeroNav.exe"
  CreateShortcut "$SMPROGRAMS\AeroNav.lnk" "$INSTDIR\AeroNav.exe"
  CreateShortcut "$DESKTOP\AeroNav.lnk" "$INSTDIR\AeroNav.exe"
  WriteRegStr HKCU "Software\AeroNavGCS" "dir" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "DisplayName" "${NAME}"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "Publisher" "AeroNav"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\AeroNav.exe"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall AeroNav.exe"'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${KEY}" "EstimatedSize" ${SIZEKB}
SectionEnd

Section "Uninstall"
  Call un.WaitClosed
  Call un.Old
  Delete "$SMPROGRAMS\AeroNav.lnk"
  Delete "$DESKTOP\AeroNav.lnk"
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\locales"
!include "${LIST}"
  Delete "$INSTDIR\Uninstall AeroNav.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${KEY}"
  DeleteRegKey HKCU "Software\AeroNavGCS"
SectionEnd
