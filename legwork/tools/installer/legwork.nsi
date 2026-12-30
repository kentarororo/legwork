; Install-Legwork.exe: one page (which AI apps, which game folder), then everything by itself.
; It brings Node.js, so nothing has to be installed first, and downloads the newest Legwork, so this file rarely
; changes. Built by tools/scripts/build-installer.mjs. No administrator rights: all of it is the player's own.
Unicode true
!include MUI2.nsh
!include nsDialogs.nsh
!include LogicLib.nsh
!include FileFunc.nsh
!include WinMessages.nsh

Name "Legwork"
OutFile "${OUT}"
RequestExecutionLevel user
InstallDir "$APPDATA\Legwork"
SetCompressor /SOLID lzma
BrandingText "Legwork for WoW Forever"
ShowInstDetails show
ShowUninstDetails show
VIProductVersion "${INSTALLER}.0.0"
VIAddVersionKey ProductName "Legwork"
VIAddVersionKey FileDescription "Legwork installer"
VIAddVersionKey FileVersion "${INSTALLER}"
VIAddVersionKey LegalCopyright "Legwork, GPL-3.0-only"

Var Todo
Var Wow
Var Apps     ; the ticked ones, as "claude,chatgpt,"
Var Found    ; the ones on this computer, in the same form
Var Tools
Var WowBox
Var ToolsBox
Var Box0
Var Box1
Var Box2
Var Box3
Var Box4
Var Box5
Var Box6
Var Box7

!define UNINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\Legwork"
!define MUI_ICON "${ART}/legwork.ico"
!define MUI_UNICON "${ART}/legwork.ico"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "${ART}/header.bmp"
!define MUI_WELCOMEFINISHPAGE_BITMAP "${ART}/side.bmp"
!define MUI_ABORTWARNING
!define MUI_ABORTWARNING_TEXT "Stop installing Legwork?"

Page custom Choose ChooseLeave
!define MUI_PAGE_HEADER_TEXT "Installing Legwork"
!define MUI_PAGE_HEADER_SUBTEXT "The first time takes a few minutes: the addons are about 250 MB."
!define MUI_INSTFILESPAGE_FINISHHEADER_TEXT "Legwork is installed"
!define MUI_INSTFILESPAGE_FINISHHEADER_SUBTEXT "One more page: what to do now."
!define MUI_INSTFILESPAGE_ABORTHEADER_TEXT "Not installed"
!define MUI_INSTFILESPAGE_ABORTHEADER_SUBTEXT "The last line below says why."
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "Legwork is installed"
!define MUI_FINISHPAGE_TEXT_LARGE
!define MUI_FINISHPAGE_TEXT "$Todo"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

!macro FoundIf PATH ID
  ${If} ${FileExists} "${PATH}"
    ${Has} $R9 "$Found" "${ID}"
    ${If} $R9 == 0
      StrCpy $Found "$Found${ID},"
    ${EndIf}
  ${EndIf}
!macroend

; $R9 = 1 when the list holds the id
!macro HasCall OUT LIST ID
  Push "${LIST}"
  Push "${ID},"
  Call HasIt
  Pop ${OUT}
!macroend
!define Has "!insertmacro HasCall"
Function HasIt
  Exch $0 ; what to look for
  Exch
  Exch $1 ; the list
  Push $2
  Push $3
  Push $4
  Push $5
  StrCpy $1 ",$1"
  StrCpy $0 ",$0"
  StrLen $2 $0
  StrCpy $3 0
  StrCpy $5 0
  look:
    StrCpy $4 $1 $2 $3
    StrCmp $4 "" end
    StrCmp $4 $0 yes
    IntOp $3 $3 + 1
    Goto look
  yes:
    StrCpy $5 1
  end:
  StrCpy $0 $5
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Exch $0
FunctionEnd

; The game: where Battle.net wrote it down, else the usual places. $Wow is the World of Warcraft folder.
!macro WowIf PATH
  ${If} $Wow == ""
  ${AndIf} ${FileExists} "${PATH}\_forever_\*.*"
    StrCpy $Wow "${PATH}"
  ${EndIf}
!macroend
!macro WowOn DRIVE
  !insertmacro WowIf "${DRIVE}:\Program Files (x86)\World of Warcraft"
  !insertmacro WowIf "${DRIVE}:\Program Files\World of Warcraft"
  !insertmacro WowIf "${DRIVE}:\World of Warcraft"
  !insertmacro WowIf "${DRIVE}:\Games\World of Warcraft"
  !insertmacro WowIf "${DRIVE}:\Battle.net\World of Warcraft"
  !insertmacro WowIf "${DRIVE}:\Blizzard\World of Warcraft"
!macroend

; Battle.net notes the folder of the edition (...\World of Warcraft\_forever_\); a player may pick that one too.
Function CleanWow
  StrCpy $0 $Wow 1 -1
  ${If} $0 == "\"
    StrCpy $Wow $Wow -1
  ${EndIf}
  ${GetFileName} "$Wow" $0
  StrCpy $1 $0 1
  StrCpy $2 $0 1 -1
  ${If} $1 == "_"
  ${AndIf} $2 == "_"
    ${GetParent} "$Wow" $Wow
  ${EndIf}
FunctionEnd

Function .onInit
  SetRegView 32
  StrCpy $Found ""
  !insertmacro FoundIf "$APPDATA\Claude\*.*" "claude"
  !insertmacro FoundIf "$LOCALAPPDATA\AnthropicClaude\*.*" "claude"
  !insertmacro FoundIf "$LOCALAPPDATA\Packages\Claude_*" "claude"
  !insertmacro FoundIf "$PROFILE\.codex\*.*" "chatgpt"
  !insertmacro FoundIf "$LOCALAPPDATA\Packages\OpenAI.*" "chatgpt"
  !insertmacro FoundIf "$PROFILE\.gemini\*.*" "gemini"
  !insertmacro FoundIf "$PROFILE\.local\bin\claude.exe" "claude-code"
  !insertmacro FoundIf "$APPDATA\npm\claude.cmd" "claude-code"
  !insertmacro FoundIf "$PROFILE\.cursor\*.*" "cursor"
  !insertmacro FoundIf "$APPDATA\Code\User\*.*" "vscode"
  !insertmacro FoundIf "$APPDATA\devin\*.*" "devin"
  !insertmacro FoundIf "$PROFILE\.codeium\*.*" "devin"
  !insertmacro FoundIf "$PROFILE\.lmstudio\*.*" "lmstudio"

  StrCpy $Wow ""
  ReadRegStr $0 HKLM "SOFTWARE\Blizzard Entertainment\World of Warcraft" "InstallPath"
  ${If} $0 != ""
    StrCpy $Wow $0
    Call CleanWow
    ${IfNot} ${FileExists} "$Wow\_forever_\*.*"
      StrCpy $Wow ""
    ${EndIf}
  ${EndIf}
  !insertmacro WowOn "C"
  !insertmacro WowOn "D"
  !insertmacro WowOn "E"
  !insertmacro WowOn "F"
  !insertmacro WowOn "G"

  ; For testing, and for anyone who sets up many computers: /S /WOW=<folder> /APPS=claude,chatgpt [/TOOLS=1]
  StrCpy $Apps $Found
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/WOW=" $0
  ${IfNot} ${Errors}
    StrCpy $Wow $0
    Call CleanWow
  ${EndIf}
  ClearErrors
  ${GetOptions} $R0 "/APPS=" $0
  ${IfNot} ${Errors}
    StrCpy $Apps "$0,"
    StrCpy $Found "$0,"
  ${EndIf}
  ClearErrors
  ${GetOptions} $R0 "/TOOLS=" $0
  ${IfNot} ${Errors}
    StrCpy $Tools $0
  ${EndIf}
  ClearErrors
FunctionEnd

!macro Tick N X Y ID LABEL
  ${NSD_CreateCheckbox} ${X} ${Y} 48% 11u "${LABEL}"
  Pop $Box${N}
  ${Has} $R9 "$Apps" "${ID}"
  ${If} $R9 == 1
    ${NSD_Check} $Box${N}
  ${EndIf}
!macroend
!macro Ticked N ID
  ${NSD_GetState} $Box${N} $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $Apps "$Apps${ID},"
  ${EndIf}
!macroend

Function Choose
  !insertmacro MUI_HEADER_TEXT "Which AI do you use?" "Legwork connects it to World of Warcraft: Forever. What is on this computer is ticked."
  nsDialogs::Create 1018
  Pop $0
  !insertmacro Tick 0 0 0u "claude" "Claude"
  !insertmacro Tick 1 0 13u "chatgpt" "ChatGPT and Codex"
  !insertmacro Tick 2 0 26u "gemini" "Gemini (Antigravity)"
  !insertmacro Tick 3 0 39u "claude-code" "Claude Code"
  !insertmacro Tick 4 50% 0u "cursor" "Cursor"
  !insertmacro Tick 5 50% 13u "vscode" "VS Code"
  !insertmacro Tick 6 50% 26u "devin" "Devin (was Windsurf)"
  !insertmacro Tick 7 50% 39u "lmstudio" "LM Studio"

  ${NSD_CreateLabel} 0 58u 100% 9u "Your World of Warcraft folder:"
  Pop $0
  ${NSD_CreateText} 0 68u 80% 13u "$Wow"
  Pop $WowBox
  ${NSD_CreateButton} 82% 67.5u 18% 14u "Browse..."
  Pop $0
  ${NSD_OnClick} $0 Browse

  ${NSD_CreateCheckbox} 0 90u 100% 11u "Don't ask me before each step Legwork takes in ChatGPT and Codex"
  Pop $ToolsBox
  ${If} $Tools == 1
    ${NSD_Check} $ToolsBox
  ${EndIf}
  ${NSD_CreateLabel} 11u 102u 95% 27u "Only for Legwork's own tools: they read your character and save guides in the game folder. Not ticked, they ask you each time. Other apps ask you themselves: say always allow."
  Pop $0
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:Install"
  nsDialogs::Show
FunctionEnd

Function Browse
  ${NSD_GetText} $WowBox $0
  nsDialogs::SelectFolderDialog "Pick your World of Warcraft folder (the one with _forever_ in it)" "$0"
  Pop $0
  ${If} $0 != error
    ${NSD_SetText} $WowBox $0
  ${EndIf}
FunctionEnd

Function ChooseLeave
  StrCpy $Apps ""
  !insertmacro Ticked 0 "claude"
  !insertmacro Ticked 1 "chatgpt"
  !insertmacro Ticked 2 "gemini"
  !insertmacro Ticked 3 "claude-code"
  !insertmacro Ticked 4 "cursor"
  !insertmacro Ticked 5 "vscode"
  !insertmacro Ticked 6 "devin"
  !insertmacro Ticked 7 "lmstudio"
  ${NSD_GetState} $ToolsBox $0
  StrCpy $Tools 0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $Tools 1
  ${EndIf}
  ${NSD_GetText} $WowBox $Wow
  Call CleanWow
  ${If} $Apps == ""
    MessageBox MB_OK|MB_ICONINFORMATION "Tick at least one AI app. Legwork is the link between it and the game."
    Abort
  ${EndIf}
  ${IfNot} ${FileExists} "$Wow\_forever_\*.*"
    MessageBox MB_OK|MB_ICONINFORMATION "WoW Forever isn't in that folder. Pick the World of Warcraft folder: the one that has a folder named _forever_ in it. In Battle.net: the cog next to Play, then Show in Explorer."
    Abort
  ${EndIf}
  ; Claude writes its settings file while it is open, which could undo what is added here.
  ${Has} $R9 "$Apps" "claude"
  ${If} $R9 == 1
    again:
    FindWindow $0 "Chrome_WidgetWin_1" "Claude"
    ${If} $0 != 0
      MessageBox MB_RETRYCANCEL|MB_ICONINFORMATION "Claude is still open. Quit it first: right-click its icon by the clock and choose Quit. Then press Retry." IDRETRY again
      Abort
    ${EndIf}
  ${EndIf}
FunctionEnd

Section
  DetailPrint "Getting ready..."
  SetDetailsPrint none
  SetOutPath "$INSTDIR\runtime"
  SetOverwrite try ; an AI app may be running this very file: then the one that is there stays
  File "${NODE}"
  File "/oname=node-LICENSE.txt" "${NODELICENSE}"
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\setup"
  SetOverwrite on
  File "${SRC}/install.mjs"
  File "${SRC}/../../connector/src/selfupdate.mjs"
  File "${SRC}/../../connector/src/version.mjs"
  SetOutPath "$INSTDIR"
  SetDetailsPrint both

  StrCpy $1 ""
  ${If} $Tools == 1
    StrCpy $1 "--allow-tools"
  ${EndIf}
  nsExec::ExecToLog '"$INSTDIR\runtime\node.exe" "$PLUGINSDIR\setup\install.mjs" --wow "$Wow" --apps "$Apps" $1'
  Pop $0

  StrCpy $Todo "1.  Open your AI app. If it is open now, quit it completely first (also by the clock).$\r$\n$\r$\n2.  Start WoW Forever. If it is running, quit it first: it only finds new addons when it starts.$\r$\n$\r$\n3.  Tick what you want in the list that opens in the game. Then click the orc by your minimap and ask it anything.$\r$\n$\r$\nLegwork keeps itself up to date from here."
  ${If} $0 != 0
    StrCpy $2 "Something went wrong. Everything that happened is in $INSTDIR\install.log"
    ClearErrors
    FileOpen $3 "$INSTDIR\installer-message.txt" r
    ${IfNot} ${Errors}
      StrCpy $2 ""
      ${Do}
        ClearErrors
        FileReadUTF16LE $3 $4
        ${If} ${Errors}
          ${ExitDo}
        ${EndIf}
        StrCpy $2 "$2$4"
      ${Loop}
      FileClose $3
    ${EndIf}
    ${If} $0 == 3
      StrCpy $Todo "$2$\r$\n$\r$\nAfter that: open your AI app, start the game, and click the orc by your minimap."
    ${Else}
      SetErrorLevel 1
      MessageBox MB_OK|MB_ICONEXCLAMATION "$2" /SD IDOK
      Abort "$2"
    ${EndIf}
  ${EndIf}

  WriteUninstaller "$INSTDIR\Uninstall Legwork.exe"
  WriteRegStr HKCU "${UNINST}" "DisplayName" "Legwork for WoW Forever"
  WriteRegStr HKCU "${UNINST}" "DisplayIcon" "$INSTDIR\Uninstall Legwork.exe"
  WriteRegStr HKCU "${UNINST}" "UninstallString" '"$INSTDIR\Uninstall Legwork.exe"'
  WriteRegStr HKCU "${UNINST}" "QuietUninstallString" '"$INSTDIR\Uninstall Legwork.exe" /S'
  WriteRegStr HKCU "${UNINST}" "URLInfoAbout" "https://github.com/kentarororo/legwork"
  WriteRegDWORD HKCU "${UNINST}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST}" "NoRepair" 1
SectionEnd

; Takes the program and its entry in the AI apps away. Chats, notes and the addons in the game stay: those are the player's.
Section Uninstall
  nsExec::ExecToLog '"$INSTDIR\runtime\node.exe" "$INSTDIR\app\start.mjs" setup --remove'
  Pop $0
  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\app.old"
  RMDir /r "$INSTDIR\app.new"
  RMDir /r "$INSTDIR\connector"
  RMDir /r "$INSTDIR\runtime"
  RMDir /r "$INSTDIR\old-claude-extension"
  Delete "$INSTDIR\install.log"
  Delete "$INSTDIR\installer-message.txt"
  Delete "$INSTDIR\legwork-mcp.json"
  Delete "$INSTDIR\Uninstall Legwork.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNINST}"
  DetailPrint "Your chats and the addons in the game are still there. Delete the addons in the game's AddOns folder if you don't want them."
SectionEnd
