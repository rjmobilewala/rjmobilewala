; RJ CP Plus Camera - Proper Windows Installer (NSIS MUI2 Wizard)
; RJ Mobile Repairing
Unicode True
RequestExecutionLevel user
SetCompressor /SOLID lzma

!include "MUI2.nsh"
!include "LogicLib.nsh"

Name "RJ CP Plus Camera"
OutFile "RJ-CP-Plus-Camera-Setup.exe"
InstallDir "$LOCALAPPDATA\RJ CP Plus Camera"
InstallDirRegKey HKCU "Software\RJ CP Plus Camera" "InstallDir"
BrandingText "RJ MOBILE REPAIRING"
ShowInstDetails show
ShowUninstDetails show

VIProductVersion "2.0.0.0"
VIAddVersionKey "ProductName" "RJ CP Plus Camera"
VIAddVersionKey "CompanyName" "RJ Mobile Repairing"
VIAddVersionKey "FileDescription" "RJ CP Plus Camera Setup"
VIAddVersionKey "FileVersion" "2.0.0.0"
VIAddVersionKey "LegalCopyright" "RJ Mobile Repairing"

!define MUI_ICON "app.ico"
!define MUI_UNICON "app.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "RJ CP Plus Camera Setup"
!define MUI_WELCOMEPAGE_TEXT "Ye Setup aapke laptop me RJ CP Plus Camera install karega.$\r$\n$\r$\nCP Plus camera / DVR ka live video laptop par network se milega - 1, 4, 9, 16 camera, Playback aur PTZ ke saath. HDMI cable ki jarurat nahi.$\r$\n$\r$\nInstall hone ke baad Desktop par RJ logo wala shortcut ban jayega - double-click karke app chalaiye.$\r$\n$\r$\nAage badhne ke liye Next dabaiye."
!define MUI_FINISHPAGE_TITLE "Install ho gaya!"
!define MUI_FINISHPAGE_TEXT "RJ CP Plus Camera install ho gaya hai.$\r$\n$\r$\nDesktop par 'RJ CP Plus Camera' ka logo shortcut ban gaya hai.$\r$\n$\r$\nFinish dabate hi app khul jayega."
!define MUI_FINISHPAGE_RUN "$INSTDIR\RJ-CP-Plus-Camera.exe"
!define MUI_FINISHPAGE_RUN_TEXT "RJ CP Plus Camera abhi chalaiye"
!define MUI_FINISHPAGE_LINK "RJ Mobile Store website"
!define MUI_FINISHPAGE_LINK_LOCATION "https://rjmobilestore.pages.dev"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_WELCOME
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH

!insertmacro MUI_LANGUAGE "English"

Section "RJ CP Plus Camera (required)" SecMain
  SectionIn RO
  SetOverwrite on
  DetailPrint "Purani app band kar raha hoon (agar chal rahi ho)..."
  nsExec::ExecToLog 'taskkill /IM RJ-CP-Plus-Camera.exe /F'
  nsExec::ExecToLog 'taskkill /IM rj-ffmpeg.exe /F'
  Sleep 500
  DetailPrint "Files install ho rahi hain: $INSTDIR"
  SetOutPath "$INSTDIR"
  File "final\RJ-CP-Plus-Camera.exe"
  File "final\resources.neu"
  File "final\rj-ffmpeg.exe"
  File "final\README-HINDI.txt"
  File "app.ico"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\RJ CP Plus Camera" "InstallDir" "$INSTDIR"
  DetailPrint "Desktop par logo shortcut bana raha hoon..."
  CreateShortcut "$DESKTOP\RJ CP Plus Camera.lnk" "$INSTDIR\RJ-CP-Plus-Camera.exe" "" "$INSTDIR\app.ico" 0 SW_SHOWNORMAL "" "RJ CP Plus Camera - RJ Mobile Repairing"
  DetailPrint "Start Menu me shortcut bana raha hoon..."
  CreateDirectory "$SMPROGRAMS\RJ CP Plus Camera"
  CreateShortcut "$SMPROGRAMS\RJ CP Plus Camera\RJ CP Plus Camera.lnk" "$INSTDIR\RJ-CP-Plus-Camera.exe" "" "$INSTDIR\app.ico" 0 SW_SHOWNORMAL "" "RJ CP Plus Camera - RJ Mobile Repairing"
  CreateShortcut "$SMPROGRAMS\RJ CP Plus Camera\Uninstall RJ CP Plus Camera.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\app.ico" 0
  DetailPrint "Windows Apps list me entry bana raha hoon..."
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJCPPlusCamera" "DisplayName" "RJ CP Plus Camera"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJCPPlusCamera" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJCPPlusCamera" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJCPPlusCamera" "DisplayIcon" "$INSTDIR\app.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJCPPlusCamera" "Publisher" "RJ Mobile Repairing"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJCPPlusCamera" "DisplayVersion" "1.0"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJCPPlusCamera" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJCPPlusCamera" "URLInfoAbout" "https://rjmobilestore.pages.dev"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJCPPlusCamera" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJCPPlusCamera" "NoRepair" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJCPPlusCamera" "EstimatedSize" 95000
  DetailPrint "Install pura ho gaya."
SectionEnd

Section "Uninstall"
  DetailPrint "RJ CP Plus Camera hata raha hoon..."
  nsExec::ExecToLog 'taskkill /IM RJ-CP-Plus-Camera.exe /F'
  nsExec::ExecToLog 'taskkill /IM rj-ffmpeg.exe /F'
  Sleep 500
  Delete "$DESKTOP\RJ CP Plus Camera.lnk"
  RMDir /r "$SMPROGRAMS\RJ CP Plus Camera"
  Delete "$INSTDIR\RJ-CP-Plus-Camera.exe"
  Delete "$INSTDIR\resources.neu"
  Delete "$INSTDIR\rj-ffmpeg.exe"
  Delete "$INSTDIR\README-HINDI.txt"
  Delete "$INSTDIR\app.ico"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJCPPlusCamera"
  DeleteRegKey HKCU "Software\RJ CP Plus Camera"
  DetailPrint "Uninstall pura ho gaya. Aapke photo/video Pictures folder me surakshit hain."
SectionEnd
