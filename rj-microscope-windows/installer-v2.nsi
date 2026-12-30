; RJ Microscope Camera - Proper Windows Installer (NSIS MUI2 Wizard)
; RJ Mobile Repairing
Unicode True
RequestExecutionLevel user
SetCompressor /SOLID lzma

!include "MUI2.nsh"
!include "LogicLib.nsh"

Name "RJ Microscope Camera"
OutFile "RJ-Microscope-Camera-Setup.exe"
InstallDir "$LOCALAPPDATA\RJ Microscope Camera"
InstallDirRegKey HKCU "Software\RJ Microscope Camera" "InstallDir"
BrandingText "RJ MOBILE REPAIRING"
ShowInstDetails show
ShowUninstDetails show

VIProductVersion "2.0.0.0"
VIAddVersionKey "ProductName" "RJ Microscope Camera"
VIAddVersionKey "CompanyName" "RJ Mobile Repairing"
VIAddVersionKey "FileDescription" "RJ Microscope Camera Setup"
VIAddVersionKey "FileVersion" "2.0.0.0"
VIAddVersionKey "LegalCopyright" "RJ Mobile Repairing"

!define MUI_ICON "app.ico"
!define MUI_UNICON "app.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "RJ Microscope Camera Setup"
!define MUI_WELCOMEPAGE_TEXT "Ye Setup aapke laptop me RJ Microscope Camera install karega.$\r$\n$\r$\nMechanic MOS 4K camera USB/Type-C se lagate hi live video, recording aur photo milega.$\r$\n$\r$\nInstall hone ke baad Desktop par RJ logo wala shortcut ban jayega - double-click karke app chalaiye.$\r$\n$\r$\nAage badhne ke liye Next dabaiye."
!define MUI_FINISHPAGE_TITLE "Install ho gaya!"
!define MUI_FINISHPAGE_TEXT "RJ Microscope Camera install ho gaya hai.$\r$\n$\r$\nDesktop par 'RJ Microscope Camera' ka logo shortcut ban gaya hai.$\r$\n$\r$\nFinish dabate hi app khul jayega."
!define MUI_FINISHPAGE_RUN "$INSTDIR\RJ-Microscope-Camera.exe"
!define MUI_FINISHPAGE_RUN_TEXT "RJ Microscope Camera abhi chalaiye"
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

Section "RJ Microscope Camera (required)" SecMain
  SectionIn RO
  SetOverwrite on
  DetailPrint "Purani app band kar raha hoon (agar chal rahi ho)..."
  nsExec::ExecToLog 'taskkill /IM RJ-Microscope-Camera.exe /F'
  Sleep 500
  DetailPrint "Files install ho rahi hain: $INSTDIR"
  SetOutPath "$INSTDIR"
  File "final\RJ-Microscope-Camera.exe"
  File "final\resources.neu"
  File "final\README-HINDI.txt"
  File "app.ico"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\RJ Microscope Camera" "InstallDir" "$INSTDIR"
  DetailPrint "Desktop par logo shortcut bana raha hoon..."
  CreateShortcut "$DESKTOP\RJ Microscope Camera.lnk" "$INSTDIR\RJ-Microscope-Camera.exe" "" "$INSTDIR\app.ico" 0 SW_SHOWNORMAL "" "RJ Microscope Camera - RJ Mobile Repairing"
  DetailPrint "Start Menu me shortcut bana raha hoon..."
  CreateDirectory "$SMPROGRAMS\RJ Microscope Camera"
  CreateShortcut "$SMPROGRAMS\RJ Microscope Camera\RJ Microscope Camera.lnk" "$INSTDIR\RJ-Microscope-Camera.exe" "" "$INSTDIR\app.ico" 0 SW_SHOWNORMAL "" "RJ Microscope Camera - RJ Mobile Repairing"
  CreateShortcut "$SMPROGRAMS\RJ Microscope Camera\Uninstall RJ Microscope Camera.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\app.ico" 0
  DetailPrint "Windows Apps list me entry bana raha hoon..."
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJMicroscopeCamera" "DisplayName" "RJ Microscope Camera"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJMicroscopeCamera" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJMicroscopeCamera" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJMicroscopeCamera" "DisplayIcon" "$INSTDIR\app.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJMicroscopeCamera" "Publisher" "RJ Mobile Repairing"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJMicroscopeCamera" "DisplayVersion" "2.0"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJMicroscopeCamera" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJMicroscopeCamera" "URLInfoAbout" "https://rjmobilestore.pages.dev"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJMicroscopeCamera" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJMicroscopeCamera" "NoRepair" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJMicroscopeCamera" "EstimatedSize" 2700
  DetailPrint "Install pura ho gaya."
SectionEnd

Section "Uninstall"
  DetailPrint "RJ Microscope Camera hata raha hoon..."
  nsExec::ExecToLog 'taskkill /IM RJ-Microscope-Camera.exe /F'
  Sleep 500
  Delete "$DESKTOP\RJ Microscope Camera.lnk"
  RMDir /r "$SMPROGRAMS\RJ Microscope Camera"
  Delete "$INSTDIR\RJ-Microscope-Camera.exe"
  Delete "$INSTDIR\resources.neu"
  Delete "$INSTDIR\README-HINDI.txt"
  Delete "$INSTDIR\app.ico"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJMicroscopeCamera"
  DeleteRegKey HKCU "Software\RJ Microscope Camera"
  DetailPrint "Uninstall pura ho gaya. Aapke photo/video Pictures folder me surakshit hain."
SectionEnd
