; Instalátor (npm run dist:setup) si zapamatuje svou složku: czek-ai pak najde složku pro třídu czek-ai-cache
; vedle czek-ai-X.Y.Z-setup.exe (sdílený disk, flashka), i když sama běží z %LOCALAPPDATA%\Programs\czek-ai.
; UTF-16LE s BOM, ať projdou i cesty s diakritikou (src/main.js setupClassDir).
!macro customInstall
  FileOpen $0 "$INSTDIR\setup-dir.txt" w
  FileWriteWord $0 0xFEFF
  FileWriteUTF16LE $0 "$EXEDIR"
  FileClose $0
  CreateShortCut "$SMPROGRAMS\${SHORTCUT_NAME}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0 "" "" "${APP_DESCRIPTION}"
  WinShell::SetLnkAUMI "$SMPROGRAMS\${SHORTCUT_NAME}.lnk" "${APP_ID}"
!macroend

; Spuštění po přihlášení (src/background.js) po odinstalování uklidit; při aktualizaci zůstává.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "czek-ai"
  ${endIf}
!macroend

!macro customWelcomePage
  !insertmacro MUI_PAGE_WELCOME
!macroend
