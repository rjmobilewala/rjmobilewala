; RJ AI Assistant - NSIS script (makensis mile to proper .exe installer banega;
; abhi RJ-AI-Assistant-Setup.bat + install.ps1 wizard hi bhejna hai)
Unicode True
RequestExecutionLevel user
Name "RJ AI Assistant"
OutFile "RJ-AI-Assistant-Setup.exe"
InstallDir "$LOCALAPPDATA\RJ AI Assistant"
BrandingText "RJ MOBILE REPAIRING"
!include "MUI2.nsh"
!define MUI_ICON "app.ico"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_LANGUAGE "English"
Section "RJ AI Assistant"
  SetOutPath "$INSTDIR"
  File /r "app"
  File "launcher.ps1" "server.ps1" "app.ico" "README-HINDI.txt"
  CreateShortcut "$DESKTOP\RJ AI Assistant.lnk" "powershell.exe" \
    '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "$INSTDIR\launcher.ps1"' "$INSTDIR\app.ico"
  CreateShortcut "$SMPROGRAMS\RJ AI Assistant.lnk" "powershell.exe" \
    '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "$INSTDIR\launcher.ps1"' "$INSTDIR\app.ico"
SectionEnd
