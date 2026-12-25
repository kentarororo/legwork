# Legwork installer for Windows. Installs or updates Legwork and adds it to your AI apps
# (Codex, ChatGPT desktop, Antigravity, Gemini CLI, Cursor, VS Code, Devin, LM Studio). Run it again to update.
#
#   irm https://raw.githubusercontent.com/kentarororo/legwork/main/install.ps1 | iex
#
# Game somewhere unusual? Set it first:  $env:LEGWORK_WOW_PATH = "D:\Games\World of Warcraft"
# Claude desktop users don't need this: drag legwork.mcpb onto Settings > Extensions instead.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$raw = if ($env:LEGWORK_RAW) { $env:LEGWORK_RAW } else { 'https://raw.githubusercontent.com/kentarororo/legwork/main' }

function Fail($msg) { Write-Host "Legwork: $msg" -ForegroundColor Red; throw "Legwork install stopped." }

# 1. Node.js 18 or newer (the AI app runs Legwork with it).
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) {
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    Write-Host 'Legwork needs Node.js. Installing it with winget (answer its questions if it asks)...'
    winget install -e --id OpenJS.NodeJS.LTS
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    $node = (Get-Command node -ErrorAction SilentlyContinue).Source
    if (-not $node -and (Test-Path "$env:ProgramFiles\nodejs\node.exe")) { $node = "$env:ProgramFiles\nodejs\node.exe" }
  }
  if (-not $node) { Fail 'Legwork needs Node.js 18 or newer. Install the LTS version from https://nodejs.org, then run this line again.' }
}
$major = [int](& $node -p "process.versions.node.split('.')[0]")
if ($major -lt 18) { Fail "Node.js $(& $node -v) is too old. Install the LTS version from https://nodejs.org, then run this again." }

# 2. Where Legwork lives (the same folder its self-update uses).
$home_ = Join-Path $env:APPDATA 'Legwork'
New-Item -ItemType Directory -Force -Path $home_ | Out-Null
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("legwork-" + [Guid]::NewGuid())
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
try {
  # 3. Download the newest release and check it against the checksum GitHub lists for it.
  Write-Host 'Downloading Legwork...'
  # GitHub sometimes answers "too many requests" for a moment: try again before giving up.
  function Again([scriptblock]$get) { for ($i = 1; ; $i++) { try { return & $get } catch { if ($i -ge 5) { throw }; Start-Sleep -Seconds (3 * $i) } } }
  $latest = Again { Invoke-RestMethod "$raw/dist/latest.json" }
  $zip = Join-Path $tmp 'legwork.zip'
  Again { Invoke-WebRequest "$raw/dist/legwork.mcpb" -OutFile $zip -UseBasicParsing }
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

  # 6. Put the addon into the game and add Legwork to the AI apps found on this computer.
  $setupArgs = @((Join-Path $app 'start.mjs'), 'setup', '--node', $node)
  if ($env:LEGWORK_WOW_PATH) { $setupArgs += @('--wow', $env:LEGWORK_WOW_PATH) }
  if ($allow) { $setupArgs += '--allow-tools' }
  & $node @setupArgs
} finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
