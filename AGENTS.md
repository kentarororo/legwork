# Legwork: notes for AI agents

Legwork is a World of Warcraft: Forever addon plus a local MCP server (the "connector"). If a player asks you to install or update Legwork ("update Legwork from github.com/kentarororo/legwork" is what the game tells them to say), do this. You don't need the Legwork MCP tools: the install line below does both.

## Before you start

The player needs three addons from CurseForge, installed in the game's `_forever_/Interface/AddOns` folder: **Polestar**, **Questie** and **OneForAll - Forever**. If any is missing, tell the player to install it with the CurseForge app (you can't do that for them). A player can set Polestar or OneForAll to **Not used** in game (Legwork's Settings tab): then it isn't needed, and you shouldn't ask for it.

## Install or update

Run the installer for the player's system. It needs no MCP tools, only a shell and internet access to GitHub.

- Mac or Linux:
  ```sh
  curl -fsSL https://raw.githubusercontent.com/kentarororo/legwork/main/install.sh | sh
  ```
  Game in an unusual folder: `curl -fsSL .../install.sh | sh -s -- --wow "/path/to/World of Warcraft"`
- Windows (PowerShell):
  ```powershell
  irm https://raw.githubusercontent.com/kentarororo/legwork/main/install.ps1 | iex
  ```
  Game in an unusual folder: set `$env:LEGWORK_WOW_PATH` first.

The same line installs and updates. It downloads `dist/legwork.mcpb`, checks it against the SHA-256 in `dist/latest.json`, unpacks it into Legwork's folder, copies the addon into AddOns, installs Dungeon Maps Navigation, LFG Forever and PathLab next to it when the player doesn't have them (their authors' own releases, included with permission; a copy the player installed is never touched), and adds a `legwork` MCP server to Codex, Gemini CLI, Cursor, VS Code, Windsurf and LM Studio if they are installed (each config is backed up first).

Read its output and pass on anything it asks the player to do. It prints the Command and Argument for apps it can't configure (ChatGPT desktop) and a `claude mcp add` line for Claude Code.

After installing or updating, tell the player to:

1. restart their AI app,
2. quit and restart the game once (WoW only loads new addon files at startup),
3. in game, press **Sync** in the Legwork window (`/lw`).

Claude desktop users can skip all of this: they drag `legwork.mcpb` onto Settings > Extensions.

## When the connector is already running

If you have the Legwork tools, `update_legwork` updates in place; then the same restarts apply. `doctor` checks the whole setup. The connector's own instructions explain the planning tools.

## Don't

- Don't edit the player's `WTF` or `SavedVariables` files, or the `Legwork_Inbox` folder: plans live there.
- Don't copy files from Polestar, Questie, OneForAll or RestedXP into this repository.
- Don't change, unpack or re-zip the zips in `dist/companions/` (Dungeon Maps Navigation, LFG Forever, PathLab): each is its author's release, carried unchanged with permission (see THIRD_PARTY.md). PathLab's is over GitHub's 100 MB file limit, so it is kept as three byte ranges (`.part1` to `.part3`) that join back into the author's zip; a new release is split the same way (`split -b 40M`), with `parts` and the whole file's checksum in the list. A newer release goes in only as the author's own zip, with its checksum in `connector/companions.json`.
