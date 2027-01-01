; diskmap NSIS hooks, included by the Tauri installer template.
; InstallDir tells the app it runs installed; any other copy of the exe is portable.
; The Explorer menu entries (HKCU Classes) open folders and drives in diskmap.
; The template's "Delete the application data" checkbox (/DELETEAPPDATA when silent)
; only removes the identifier folders (WebView2 data); the hook below adds the
; diskmap folders, where settings and data live.
; "diskmap.exe --task" removes the scheduled task on uninstall and restores it when
; the kept settings have the schedule on; silent runs never ask for admin rights.

!define MUI_UNCONFIRMPAGE_TEXT_TOP "Diskmap and its scheduled task will be removed. Settings and data (snapshots, timeline, reports, log) are kept unless you tick the box below."

!macro DISKMAP_EXPLORER_ENTRY KEY
  WriteRegStr HKCU "${KEY}" "MUIVerb" "Open in Diskmap"
  WriteRegStr HKCU "${KEY}" "Icon" '"$INSTDIR\diskmap.exe",0'
  WriteRegStr HKCU "${KEY}\command" "" '"$INSTDIR\diskmap.exe" "%V"'
!macroend

!macro DISKMAP_TASK ACTION
  ClearErrors
  ${If} ${Silent}
  ${OrIf} $PassiveMode = 1
    ExecWait '"$INSTDIR\diskmap.exe" --task ${ACTION} --quiet' $0
  ${Else}
    ExecWait '"$INSTDIR\diskmap.exe" --task ${ACTION}' $0
  ${EndIf}
  ${If} ${Errors}
  ${OrIf} $0 <> 0
    DetailPrint "Scheduled task: ${ACTION} failed"
  ${EndIf}
  ClearErrors
!macroend

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr HKCU "Software\diskmap" "InstallDir" "$INSTDIR"
  !insertmacro DISKMAP_EXPLORER_ENTRY "Software\Classes\Directory\shell\diskmap"
  !insertmacro DISKMAP_EXPLORER_ENTRY "Software\Classes\Directory\Background\shell\diskmap"
  !insertmacro DISKMAP_EXPLORER_ENTRY "Software\Classes\Drive\shell\diskmap"
  !insertmacro DISKMAP_TASK restore
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
    !insertmacro DISKMAP_TASK remove
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    DeleteRegKey HKCU "Software\diskmap"
    DeleteRegKey HKCU "Software\Classes\Directory\shell\diskmap"
    DeleteRegKey HKCU "Software\Classes\Directory\Background\shell\diskmap"
    DeleteRegKey HKCU "Software\Classes\Drive\shell\diskmap"
  ${EndIf}
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    SetShellVarContext current
    RmDir /r "$APPDATA\diskmap"
    RmDir /r "$LOCALAPPDATA\diskmap" ; install folder and its data subfolder
  ${EndIf}
!macroend
