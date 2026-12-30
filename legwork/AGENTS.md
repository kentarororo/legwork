# Legwork: notes for AI agents

**Working on Legwork's code?** Read [CONTRIBUTING.md](../.github/CONTRIBUTING.md) for how changes get in, then "Fixing a report" and "Don't" below. Everything else here is for installing Legwork for a player.

Paths on this page start at the folder this file is in (`legwork/` in the repository), where all of Legwork is.

Legwork is a World of Warcraft: Forever addon plus a local MCP server (the "connector"). If a player asks you to install or update Legwork ("update Legwork from github.com/kentarororo/legwork" is what the game tells them to say), do this. You don't need the Legwork MCP tools: the install line below does both.

## What Legwork is for

Legwork turns the player's AI app into an assistant for WoW Forever: it gives you their character as it stands, the game's data, and a way to put a plan into their game as a guide that ticks itself off. It never plays for the player.

## Before you start

Ask the player for the two yeses up front, in one message, before you run anything:

1. Running the install line below. It downloads from GitHub and writes to Legwork's folder, the World of Warcraft folder and the AI apps' MCP settings, so your sandbox may need their approval for each.
2. Letting Legwork's own tools run without a question each time. Only if they say yes, add `--allow-tools` (Mac or Linux: `| sh -s -- --allow-tools`; Windows: `$env:LEGWORK_ALLOW_TOOLS = '1'` before the line); it sets this for Codex, ChatGPT desktop and Gemini CLI. Never answer that question or add the flag for them.

Don't ask for screen control ("computer use"): nothing here needs it.

Nothing has to be installed first. The install line brings every addon Legwork works with (QuestieDB, OneForAll - Forever, Polestar, Dungeon Maps Navigation, LFG Forever, PathLab, TacoTip) and installs the ones the player doesn't have. A player can set any of them except QuestieDB to **Not used** in game (Setup, then Settings) or by asking you (the `settings` tool): then it isn't needed, and you shouldn't ask for it.

## Install or update

Run the installer for the player's system. It needs no MCP tools, only a shell and internet access to GitHub.

- Mac or Linux:
  ```sh
  curl -fsSL https://raw.githubusercontent.com/kentarororo/legwork/main/legwork/install.sh | sh
  ```
  Game in an unusual folder: `curl -fsSL .../install.sh | sh -s -- --wow "/path/to/World of Warcraft"`
- Windows (PowerShell):
  ```powershell
  irm https://raw.githubusercontent.com/kentarororo/legwork/main/legwork/install.ps1 | iex
  ```
  Game in an unusual folder: set `$env:LEGWORK_WOW_PATH` first.

No Node.js needed: without one, it puts its own copy in Legwork's folder.

The same line installs and updates. It downloads `dist/legwork.mcpb`, checks it against the SHA-256 in `dist/latest.json`, unpacks it into Legwork's folder, copies the addon into AddOns, installs QuestieDB, OneForAll - Forever, Polestar, Dungeon Maps Navigation, LFG Forever, PathLab and TacoTip next to it when the player doesn't have them (their authors' own releases, unchanged, about 285 MB the first time; an older copy is updated, whoever installed it; a newer one is left alone), and adds a `legwork` MCP server to Claude, ChatGPT desktop, Codex, Antigravity, Gemini CLI, Cursor, VS Code, Devin and LM Studio if they are installed (each config is backed up first).

An older Legwork is taken out of each app, so there is only ever one. The exception is Claude's own Legwork extension while Claude is open (you may be running in it): it stays, it updates itself with `update_legwork`, and nothing is added next to it. Want it replaced? The player quits Claude completely and runs the installer again, or uninstalls Legwork in Claude's Settings > Extensions first. Never delete Claude's files yourself.

Read its output and pass on anything it asks the player to do, first of all a line that starts with ACTION NEEDED (the game folder is closed to Legwork) and the "Say yes once" lines. It prints the Command and Argument for apps it can't configure (ChatGPT desktop) and a `claude mcp add` line for Claude Code.

After installing or updating, tell the player to:

1. restart their AI app,
2. quit and restart the game once (WoW only loads new addon files at startup),
3. in game, click the orc icon by the minimap, pick a button or tick what they want on, then the **Guides** tab and **Load my plan**. After that first time the orc icon opens the Ask tab; **Setup** is the third tab.

A player who would rather click: `dist/Install-Legwork.exe` (Windows) or `dist/Install-Legwork-Mac.zip` (Mac) does the same, for every AI app they tick, Claude included. It isn't signed, so Windows and Mac ask if they trust it; that is their choice to make, never yours. In Claude, `legwork.mcpb` can also be dragged onto Settings > Extensions.

## When the connector is already running

If you have the Legwork tools, call `connect_game` first with a new player: it checks the game folder and says what to switch on. `update_legwork` updates in place and says what to restart: from 0.32.2 on only the game. `doctor` checks the whole setup, and `settings` shows and changes how Legwork is set up for the player (its switches, which addons it uses, who does each job in game). The connector's own instructions explain the planning tools.

## Fixing a report

A report names one case; fix the kind of mistake. Find what caused it, count how often it happens across every quest, item or screen in the data, fix the cause, and add a check that covers all of them (`connector/test/accuracy.test.mjs` runs over the bundled data). Never add an exception for the one quest that was reported.

## Don't

- Don't switch a permission, sandbox or protection off for the player, or on their behalf. Say what to allow and where; they do it.
- Don't edit the player's `WTF` or `SavedVariables` files, or the `Legwork_Inbox` folder: plans live there.
- Don't copy files from Polestar, Questie, OneForAll or RestedXP into this repository.
- Don't change, unpack or re-zip the zips in `dist/companions/` (QuestieDB, OneForAll - Forever, Polestar, Dungeon Maps Navigation, LFG Forever, PathLab, TacoTip): each is its author's release, carried unchanged (see docs/THIRD_PARTY.md for each one's terms). PathLab's is over GitHub's 100 MB file limit and Polestar's is close to it, so they are kept as byte ranges (`.part1`, `.part2`, ...) that join back into the author's zip; a new release is split the same way (`split -b 40M`), with `parts` and the whole file's checksum in the list. A newer release goes in only as the author's own zip, with its checksum in `connector/companions.json`.
- They are kept up to date for the player, whoever installed them: `freshList` in `connector/src/companions.mjs` reads `connector/companions.json` from `main` every few hours, so a new zip there reaches players without a new Legwork. Bring one in with `node tools/scripts/refresh-companions.mjs` (it checks what the zip holds), then test with the new data: `node tools/scripts/unpack-kit.mjs <folder>`, and `LEGWORK_TEST_WOW=<folder>` and `LEGWORK_TEST_OFA=<folder>/Interface/AddOns/OneForAll` for `npm test`. Programs may only download from CurseForge through its API with a key (`CURSEFORGE_API_KEY`, a repository secret): never read its site or files any other way. An entry that needs a newer Legwork says so in `needs`.
- An addon Legwork comes with is never just gone. `connector/src/companions.mjs` puts a missing or broken one back without asking, unless the player set it to Not used, and the Setup tab keeps a line for each one that says where it stands (`addon/Legwork/Kit.lua`).
- Don't put any of those addons' code or data into Legwork's own files, and never write to their settings. The three exceptions are documented in docs/REFERENCE.md: PathLab's **Follow guides**, PathLab's note that its setup window was done (`addon/Legwork/Quiet.lua`), and the starting settings of TacoTip for a player who never ran it. OneForAll's author asks other addons not to touch its saved settings, frames or functions: don't. Asking an addon for something through its own chat command (`/polestar lite`, `/pathlab services`, `/dnav overlay`) is the same as the player typing it; it happens when the player ticks its line, or once when Legwork starts small.
- Don't put anything new on the player's screen by default. The kit starts calm (`addon/Legwork/Screen.lua`): a new window, button or pop-up starts off, or stays away while the switch `calm` is on, and gets a line on the Setup tab (`addon/Legwork/Choose.lua`). That tab is the one thing that opens by itself, once. The window has three tabs (Ask, Guides, Setup) and keeps to three: a new page goes under Setup.
- Other addons' pop-ups are put away by `addon/Legwork/Quiet.lua`: closed, never answered, and never one the player opened. When a new release of an addon Legwork comes with brings a new self-opening window, add its name to the list in `tools/harness/test.lua` and make sure it's caught.
- Asking inside the game: `ask_in_game` checks it and opens the one sign-in when the player asks for that. The connector starts one kind of program only, the player's own AI (Claude Code, Codex or Antigravity: `connector/src/answerers.mjs`, started by `claude.mjs`), only to answer a question they typed in the game or to open its sign-in, and never on an API key. (The installer also runs `claude mcp add` when the player ticked Claude Code.)
- Finding the quest's mobs, people and places (`Focus.lua`, `Target.lua`, `Areas.lua`) is on by default on purpose: it went missing once when the calm screen put Polestar in Lite Mode, and players called it the key feature. If you switch off a part of another addon, check first what the player loses with it. Everything that points at the world reads `Focus.lua`; a step names its creatures in `tg`, and `connector/test/accuracy.test.mjs` checks that over every quest.
- Don't send players to chat commands. Whatever they need is a click: the Setup tab, the Legwork window, or a button. Text the player sees in game names no commands.
- Don't switch on a helper that acts for the player (sell grey items, repair, accept and hand in quests) unless the player asked for it.
