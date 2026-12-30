# Legwork installer for Windows. Installs or updates Legwork and adds it to your AI apps
# (Claude, ChatGPT desktop, Codex, Antigravity, Gemini CLI, Cursor, VS Code, Devin, LM Studio). Run it again to update.
#
#   irm https://raw.githubusercontent.com/kentarororo/legwork/main/legwork/install.ps1 | iex
#
# Game somewhere unusual? Set it first:  $env:LEGWORK_WOW_PATH = "D:\Games\World of Warcraft"
# Rather click than type? Install-Legwork.exe in dist/ does the same.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$raw = if ($env:LEGWORK_RAW) { $env:LEGWORK_RAW } else { 'https://raw.githubusercontent.com/kentarororo/legwork/main' }

function Fail($msg) { Write-Host "Legwork: $msg" -ForegroundColor Red; throw "Legwork install stopped." }

# 1. Where Legwork lives (the same folder its self-update uses).
$home_ = Join-Path $env:APPDATA 'Legwork'
New-Item -ItemType Directory -Force -Path $home_ | Out-Null

# 2. Node.js 18 or newer (the AI app runs Legwork with it). None here? Then Legwork gets its own copy, from nodejs.org,
#    in its own folder: nothing to install first, and nothing else on this computer changes.
# GitHub sometimes answers "too many requests" for a moment: try again before giving up.
function Again([scriptblock]$get) { for ($i = 1; ; $i++) { try { return & $get } catch { if ($i -ge 5) { throw }; Start-Sleep -Seconds (3 * $i) } } }
function NewEnough($n) { try { return $n -and (Test-Path $n) -and ([int](& $n -p "process.versions.node.split('.')[0]") -ge 18) } catch { return $false } }
$node = if ($env:LEGWORK_OWN_NODE) { $null } else { (Get-Command node -ErrorAction SilentlyContinue).Source }
if (-not (NewEnough $node)) { $node = Join-Path $home_ 'runtime\node.exe' }
if (-not (NewEnough $node)) {
  Write-Host 'Downloading Node.js, which runs Legwork (about 90 MB)...'
  New-Item -ItemType Directory -Force -Path (Split-Path $node) | Out-Null
  Again { Invoke-WebRequest 'https://nodejs.org/dist/v24.24.0/win-x64/node.exe' -OutFile "$node.new" -UseBasicParsing }
  if ((Get-FileHash "$node.new" -Algorithm SHA256).Hash -ne '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e') { Remove-Item "$node.new"; Fail "the Node.js download doesn't match its checksum. Try again." }
  Move-Item -Force "$node.new" $node
  if (-not (NewEnough $node)) { Fail "Node.js doesn't start on this computer. Install the LTS version from https://nodejs.org, then run this line again." }
}

$tmp = Join-Path ([IO.Path]::GetTempPath()) ("legwork-" + [Guid]::NewGuid())
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
try {
  # 3. Download the newest release and check it against the checksum GitHub lists for it.
  Write-Host 'Downloading Legwork...'
  $latest = Again { Invoke-RestMethod "$raw/legwork/dist/latest.json" }
  $zip = Join-Path $tmp 'legwork.zip'
  Again { Invoke-WebRequest "$raw/legwork/dist/legwork.mcpb" -OutFile $zip -UseBasicParsing }
  $got = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
  if ($got -ne "$($latest.sha256)".ToLower()) { Fail "the download doesn't match its checksum. Try again in a minute (GitHub may still be updating)." }

  # 4. Unpack next to the old copy, then swap, so a failed unpack never leaves Legwork broken.
  $new = Join-Path $home_ 'app.new'; $app = Join-Path $home_ 'app'; $old = Join-Path $home_ 'app.old'
  if (Test-Path $new) { Remove-Item -Recurse -Force $new }
  Expand-Archive -Path $zip -DestinationPath $new -Force
  if (-not (Test-Path (Join-Path $new 'start.mjs'))) { Fail 'the download looks incomplete. Try again.' }
  if (Test-Path $old) { Remove-Item -Recurse -Force $old }
  try {
    if (Test-Path $app) { Move-Item $app $old }
    Move-Item $new $app
  } catch { Fail 'an AI app is still using Legwork. Close your AI apps, then run this line again.' }
  if (Test-Path $old) { Remove-Item -Recurse -Force $old -ErrorAction SilentlyContinue }

  # 5. Ask now whether Legwork's tools may run without a question each time, for the apps that have a
  #    setting for it. Only a person at the keyboard can say yes.
  $allow = $env:LEGWORK_ALLOW_TOOLS -eq '1' # an AI agent sets this only after the player said yes
  $said = Join-Path $home_ 'tools-allowed'
  $apps = (Test-Path (Join-Path $env:USERPROFILE '.codex')) -or (Test-Path (Join-Path $env:USERPROFILE '.gemini'))
  if (-not $allow -and $apps -and -not (Test-Path $said) -and -not $env:CI -and [Environment]::UserInteractive -and -not [Console]::IsInputRedirected) {
    Write-Host ''
    Write-Host 'Codex, ChatGPT desktop and Gemini CLI ask before each step a tool takes.'
    $answer = Read-Host "Let Legwork's own tools run without asking each time? They read your character and save plans in the game folder. [y/N]"
    if ($answer -match '^[Yy]') { $allow = $true; New-Item -ItemType File -Force -Path $said | Out-Null }
  }

  # 6. Put the addon into the game and add Legwork to the AI apps found on this computer. An old Legwork extension in
  #    Claude is replaced, but only while Claude is closed (Claude Code is a claude.exe too, so it goes by the folder).
  $setupArgs = @((Join-Path $app 'start.mjs'), 'setup', '--node', $node)
  if ($env:LEGWORK_WOW_PATH) { $setupArgs += @('--wow', $env:LEGWORK_WOW_PATH) }
  if ($allow) { $setupArgs += '--allow-tools' }
  if (-not (Get-Process claude -ErrorAction SilentlyContinue | Where-Object { -not $_.Path -or $_.Path -match 'WindowsApps\\Claude_|AnthropicClaude' })) { $setupArgs += '--claude-closed' }
  & $node @setupArgs
} finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
