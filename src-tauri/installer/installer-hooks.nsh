; Waveformer installer hooks. The installer offers English and Korean.
; The chosen language is kept in $INSTDIR\installer-language as an LCID (1033 English, 1042 Korean)
; so the setup window and the uninstall window open in the same language later.

!macro NSIS_HOOK_POSTINSTALL
  FileOpen $0 "$INSTDIR\installer-language" w
  FileWrite $0 "$LANGUAGE"
  FileClose $0
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Delete "$INSTDIR\installer-language"
!macroend
