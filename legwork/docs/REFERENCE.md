<img src="img/logo.png" width="72" align="right" alt="The Legwork orc">

# Legwork: every detail

The [front page](../../README.md) shows what Legwork is and how to install it. This page explains every part. For a walkthrough with troubleshooting, read the [guide](GUIDE.md).

**On this page:** [Install](#install) · [What is on out of the box](#what-is-on-out-of-the-box) · [The addons](#the-addons-legwork-comes-with) · [Sets](#sets-your-own-combinations-of-addons) · [Other AI apps](#use-it-with-chatgpt-codex-gemini-or-any-mcp-app) · [Using it](#use) · [Asking inside the game](#asking-inside-the-game) · [Settings](#settings) · [How it works](#how-it-works) · [Build and test](#build-and-test) · [Known gaps](#known-gaps)

## Install

### The installer

[**Install-Legwork.exe**](https://github.com/kentarororo/legwork/raw/main/legwork/dist/Install-Legwork.exe) for Windows and [**Install-Legwork-Mac.zip**](https://github.com/kentarororo/legwork/raw/main/legwork/dist/Install-Legwork-Mac.zip) for Mac do everything for every AI app: double-click, tick, **Install**. Then go to [step 2](#2-start-wow-and-press-load-my-plan).

- **What it asks:** which AI apps you use (what it finds is ticked), where World of Warcraft is (filled in when it finds it), and whether Legwork's own tools may work without a question each time in ChatGPT and Codex (not ticked).
- **What it does:** downloads the newest Legwork from this page, checks it, puts the addons in the game and adds the one entry `legwork` to each app you ticked. It keeps a copy of each settings file it changes, next to it (`.legwork-backup`). Claude gets it in `claude_desktop_config.json`, Claude Code through its own `claude mcp add`.
- **An older Legwork goes,** in every app, so there is only ever one. In Claude that is the extension (from `legwork.mcpb`): the installer asks you to quit Claude first, then takes it out as Claude's own Uninstall does, moves your game folder setting along, and keeps a copy in `old-claude-extension` in Legwork's folder. In the other apps it is an entry under another name, such as `Legwork` or one that starts an unzipped copy. Other extensions and entries aren't touched. Claude asks for **Always allow** once more afterwards.
- **What it brings:** its own copy of [Node.js](https://nodejs.org) in Legwork's folder, so nothing has to be installed first and nothing else on your computer changes. It needs no administrator rights.
- **The warning:** it isn't signed, so Windows and Mac ask if you trust it. Windows: **More info > Run anyway**. Mac: **System Settings > Privacy & Security > Open Anyway**.
- **Again later:** you don't need it for updates; Legwork does those itself. Run it again to add another AI app or to repair the install.
- **Off again (Windows):** Settings > Apps > Legwork > Uninstall takes the program and its entry in your AI apps away. Your chats and the addons in the game stay.
- **For many computers (Windows):** `Install-Legwork.exe /S "/WOW=D:\Games\World of Warcraft" /APPS=claude,chatgpt`.
- What happened is in `install.log` in Legwork's folder.

### 1. Or add Legwork to Claude yourself

1. Download [**legwork.mcpb**](https://github.com/kentarororo/legwork/raw/main/legwork/dist/legwork.mcpb). It's the only file you need.
2. In Claude desktop (Windows or Mac), open **Settings > Extensions**. (No Extensions row? **Settings > Desktop app**, then **Manage** next to **Extensions**.)
3. **Drag `legwork.mcpb` onto that page** and click **Install**. On Windows, don't double-click the file: Windows doesn't know to open it with Claude. If your browser saved it as `legwork.mcpb.zip`, rename it to `legwork.mcpb` first.
4. Claude shows a box for **your World of Warcraft folder**. Leave it empty if the game is in the usual place; pick the folder if it isn't (usually `C:\Program Files (x86)\World of Warcraft`, or `/Applications/World of Warcraft` on a Mac). Legwork reads your character there and saves its addons and your plans into it.
5. Ask Claude **"Connect Legwork to my game"**. The first time it uses a Legwork tool it asks for permission: choose **Always allow**, not Allow once. If your computer keeps Legwork out of the folder, Claude tells you exactly what to switch on.

That's the whole install. Legwork puts its own addon into your AddOns folder, then **every addon it works with that you don't have yet**: QuestieDB, OneForAll - Forever, Polestar, Dungeon Maps Navigation, LFG Forever, PathLab and TacoTip. TacoTip and LFG Forever are inside the Legwork file; the others download from this repository the first time (about 285 MB, a few minutes on a slow line; Legwork's first answer waits for it). An older copy you already have is brought up to date; a newer one is left alone.

**The two things Legwork asks you to allow, in any AI app:** its own tools, and saving in your World of Warcraft folder. It tests the folder itself when it starts, and until both work the first thing your AI tells you is what to switch on, for your app and your computer. Nothing has to be reinstalled afterwards: say "done" and it carries on. It never needs screen control ("computer use"), and it never changes a permission for you.

### 2. Start WoW and press Load my plan

1. Start the game with Claude open (if WoW was already running, quit and start it again: it only finds new addons at startup).
2. Log in. Tick what you want on in the list that opens, then press **Guides** and **Load my plan** once so Legwork can see your character.
3. Ask Claude *"Use Legwork: what should I do next?"*, then press **Load my plan** and the guide opens in Polestar. Or type a goal ("Onyxia attunement") into **Guide me** on Legwork's Guides tab and press Enter; a few seconds later, press **Load my plan**.

Something missing? Legwork says so in chat at login, and `/lw check` lists what it found and who does each job. Stuck? Ask Claude to *"run the Legwork doctor"*: it checks the whole setup and fixes what it safely can. More help: the [full guide with troubleshooting](GUIDE.md).

**Updating:** new versions download by themselves and take over while your AI app stays open (from 0.32.2; the step to 0.32.2 itself still needs the app restarted once). Quit and start the game once for the new addon; the game says so. With **Download updates by itself** switched off, Legwork tells you in chat at every login instead: *ask your AI app to "update Legwork from github.com/kentarororo/legwork"*. With Legwork connected, your AI app uses its `update_legwork` tool, which brings the addons up to date as well. An agent without Legwork's tools that can run commands (Codex, Cursor, Claude Code...) reads [AGENTS.md](../AGENTS.md) and runs the install line. Then restart the app and the game once. Or run the install line again, or drag the new `legwork.mcpb` onto Claude's Extensions page. Your plans stay where they are, with a backup in `WTF/Legwork-plans.json`.

### What is on out of the box

The first time you log in, Legwork opens its **Setup** tab, once. It is the setup for every addon Legwork comes with.

Pick **Just my guide** or **My guide and helpers**, or tick single lines. PathLab is on either way until you untick it. Close it and nothing changes. **Later it's a tab of the Legwork window**, which the orc icon by the minimap opens; there is nothing to type.

| Line | Off means |
| --- | --- |
| Guide window and arrow (Polestar) | Legwork's own small step card and arrow show your guide instead. |
| Dungeon tracker and loot feed (OneForAll) | The whole addon rests for this character. Its quest chains still feed **Guide me**. |
| Gear score on tooltips (TacoTip) | The addon is off for this character. |
| Group finder (LFG Forever) | **Find a group** puts a line in your chat box instead. |
| Map on screen inside dungeons (Dungeon Maps) | Your map key (M) still opens the full map; Shift+M shows the overlay when you want it. |
| Polestar's extras | Polestar runs in its own Lite Mode: guide, arrow, routes, dungeons and attunements. |
| Routes and travel buttons (PathLab) | The whole addon rests. Polestar still draws its own route. |
| Other addons' minimap buttons | Polestar's, LFG Forever's, Dungeon Maps' and TacoTip's hide; their tiles in My addons (under Setup) open them. No such line when OneForAll gathers minimap buttons into its own bar. |
| Quest list (Questie) | Questie's own list of quests is closed; your guide's window still shows the counts of the ones you're on. Legwork closes it once by itself, and says so, when Polestar's guide window lies on top of it. The two buttons on top never touch it. |
| Orc icon on my screen | Only the one by the minimap. |
| Arrow over the mobs I need, and a ping | No markers over your quests' mobs, and no ping. |
| Target button and key | No button, and its key is free again. |
| Areas on my maps | No circles on the world map and minimap. |
| Sell my grey items, Repair my gear, Take and hand in my guide's quests | You do it yourself. The two buttons on top never touch these. |
| Put away other addons' pop-ups | Every what's new, welcome and setup window opens as its author made it. The two buttons on top never touch this. |

Every addon Legwork comes with keeps its line. If one isn't in the game yet, the line says why: on its way, restart the game, or download failed.

### Other addons' pop-ups

Most addons open a what's new window after every update, a welcome or setup window at their first start, or ask something when you log in. Legwork keeps its addons up to date by itself, so that would be a pile of windows. With **Put away other addons' pop-ups** ticked (it starts ticked):

- **Windows** that Escape closes, that another addon made, and whose name says what they are (what's new, welcome, install, tour, notice) are closed the way Escape closes them.
- **Questions** that other addons ask in the first two minutes after you log in are closed without an answer. Legwork never presses a button in them, so nothing is agreed to or changed; the addon may ask again next time.
- **PathLab's** setup window can't be seen from outside. Legwork marks it as done in PathLab's options, and undoes that when you untick the line. PathLab's settings themselves stay as they are.
- **Never touched:** the game's own windows and questions, a window you opened yourself, and one that opens a second time. A window an addon made without a name, or one Escape doesn't close, can't be recognised and still shows.
- **Want to see one after all?** The Setup tab has a button that opens what was put away since you logged in. OneForAll's windows aren't in it: open them from OneForAll itself.

Most ticks work at once. Switching a whole addon on or off needs one loading screen, which **Done** makes. Nothing changes in a fight. TacoTip starts without its portrait, bars, pop-ups and sounds for a player who never had it.

And every job in game has one owner, so nothing is done twice:

| Job | Who does it | Change it |
| --- | --- | --- |
| Guide steps, the arrow, map pins, ticking | **Polestar** | Set Polestar to Not used and Legwork's own step card and arrow take over. |
| The route lines on your map | **Polestar** draws the proper way to your step, **PathLab** the learned shortcut. | **Setup > Sets > Show one**, or ask your AI. |
| The way to any other spot you click | **PathLab** | |
| Maps inside dungeons | **Dungeon Maps Navigation**: your map key (M) opens the full map with bosses and loot; Shift+M shows and hides its see-through overlay map. One chat line at your first dungeon names both. | The orc icon's list, or ask your AI. |
| The run inside a dungeon: time, bosses, the dungeon's quests | **OneForAll**'s Dungeon tracker (a small window that opens when you walk in) | OneForAll's own settings. |
| Finding a group | **LFG Forever**, opened by **Find a group** on a dungeon step | Without it, a looking-for-group line goes into your chat box. |
| Ready-made chains for keys, attunements, class quests | **OneForAll - Forever** (Guide me builds from them) | |
| Gear score and item level when you point at a player | **TacoTip**. In the character window **OneForAll** shows the same score. | `/tacotip`, or set TacoTip to Not used. |
| Flight times | **OneForAll** shows them, so Legwork's own line stays quiet | |
| Selling grey items, repairing, accepting and handing in your guide's quests | **Nobody**, until you switch it on | Tick it in the orc icon's list, or ask your AI. Polestar's extras include some of these. |
| Quest, NPC and drop data | **QuestieDB** (data only; it shows nothing in game) | |

The helpers that act for you start off on purpose: selling, repairing and taking quests are yours to hand over. If you already run an addon that does one of these jobs (Leatrix Plus, say), Legwork's own helper for it steps aside. `/lw check` in game prints this list as it stands for you, under **Who does what**.

### Ask your AI to change it

Your AI app can read and change Legwork's setup (its `settings` tool). Say what you want:

- *"Sell my greys and repair for me at vendors."*
- *"Accept and hand in my guide's quests for me."*
- *"I don't want Polestar. Show the steps on Legwork's own card."*
- *"Stop using LFG Forever."*
- *"There's too much on my screen."* or *"Show me everything."*
- *"Hide the minimap button."*
- *"Rate gear for me as a tank."*
- *"What is Legwork doing for me right now?"*

The change takes effect the next time you press Load my plan, and the game says in chat what changed. Everything can be changed back on the **Settings** page (under Setup) in game. The AI changes Legwork's own switches and which addons Legwork uses; other addons' own options stay theirs (`/polestar`, `/pathlab`, `/lfg`, `/ofa`, `/tacotip`).

### The addons Legwork comes with

| Addon | By | What it does for you |
| --- | --- | --- |
| [**QuestieDB**](https://www.curseforge.com/wow/addons/questiedb) | The Questie team | Quest, NPC, item and drop data for every plan. Data only: nothing shows in game. If you use **Questie** itself you have it already, and Legwork reads yours. |
| [**OneForAll - Forever**](https://www.curseforge.com/wow/addons/oneforall-forever) | Smoergi | Its ready-made guides (dungeon keys, attunements, class quests, quest chains) are what **Guide me** builds from. |
| [**Polestar**](https://www.curseforge.com/wow/addons/polestar) | The Polestar authors | Plays every Legwork guide: the steps, the arrow, the map pins and the ticking. Its item database gives gear plans full item stats and drop chances. |
| [**Dungeon Maps Navigation**](https://www.curseforge.com/wow/addons/dungeon-maps-navigation) | Stiven_RS, maps of the new dungeons by Santiago Reyes | A map of every dungeon with its bosses and loot; inside a dungeon it opens with M. |
| [**LFG Forever**](https://www.curseforge.com/wow/addons/lfg-forever) | Artefius | Finds dungeon and raid groups: filters by role, class and level on the game's own Group Finder, and a raid manager. `/lfg` opens it. |
| [**PathLab**](https://www.curseforge.com/wow/addons/pathlab) | JomDarbert | Finds the learned shortcut to each step, and the way to any place you click, on your map and minimap. `/pathlab` opens it. |
| [**TacoTip**](https://www.curseforge.com/wow/addons/tacotip-gearscore) | AcidBomb, based on kebabstorm's TacoTip | Gear score, item level and talents in the tooltip when you point at a player. `/tacotip` opens its settings. |

Optional, not included: [**Auctionator**](https://www.curseforge.com/wow/addons/auctionator) (your own auction prices, needed for gold plans), [**RestedXP Guides**](https://www.curseforge.com/wow/addons/restedxp-guide) (real flight times for travel steps; without it they are learned as you fly), and [**BigWigs**](https://www.curseforge.com/wow/addons/big-wigs) or [**DBM**](https://www.curseforge.com/wow/addons/deadly-boss-mods) for boss fights. Legwork plans the route through a dungeon, not the fight.

**Each one is its author's own release, unchanged.** Legwork carries the zips exactly as their authors published them, licence files included (`dist/companions/`, with versions and checksums in `connector/companions.json`). When your AI app starts and one isn't in your AddOns folder, the connector downloads its zip from this repository, checks it against its checksum, and unpacks it next to Legwork; the game then tells you to restart once. **They stay up to date by themselves.** While your AI app is open, Legwork looks at this repository's list every few hours; when one of the seven has a newer release there, it goes in, whether Legwork or you put the old copy there, and the game says to restart once. Your own older copy is kept for two weeks in `Interface/Legwork-old-addons`. A copy newer than Legwork's is left alone, and so is one you work on yourself (a linked folder or one with `.git` in it). Your settings for an addon are not part of its folder and stay as they are. Ask your AI to *"update my addons"* to do it right now. **If one goes missing, Legwork puts it back**: while your AI app is open it keeps checking, repairs a copy of its own that lost files, and tries a failed download again. To do without one, set it to Not used (below); deleting its folder isn't enough. **Settings > Install and update the addons Legwork comes with** switches all of it off.

All seven are their authors' work, not Legwork's, and none of their code is inside Legwork's own files: Legwork reads their data from your AddOns folder and talks to Polestar and PathLab through their public APIs. Polestar is GPL-3.0, OneForAll - Forever is GPL-3.0-or-later, and LFG Forever is GPL-3.0. TacoTip is MIT. QuestieDB is included under the GPL-3.0 terms its licence file gives for copying. Dungeon Maps Navigation and PathLab are all rights reserved and are included with their authors' permission; they are not under Legwork's licence. Thank you to the Questie team, Smoergi, the Polestar authors, Stiven_RS, Santiago Reyes (Atlas de Azeroth Forever), Artefius, JomDarbert, AcidBomb and kebabstorm. Details: [THIRD_PARTY.md](THIRD_PARTY.md).

Legwork looks for an author's newer release every few hours and puts it in by itself; the game picks it up at its next start. An older copy is updated whoever installed it, and a newer one is left alone.

### Two routes: the proper way and the learned shortcut

Your map shows two ways to your guide's step, and both are on:

- **The proper way**, drawn by Polestar: by road unless the road is about 25% longer or more, off steep ground, and out of hostile towns.
- **The learned shortcut**, drawn by PathLab: the fastest way it finds in its 3D model of the world, with ledges to jump, drops you survive, back ways into dungeons, flights, boats and zeppelins.

On some trips the two are the same.

- **Rather have one line?** Open **Setup > Sets** and click **Show one**. Only the proper way stays, and Legwork switches PathLab's own option **Follow guides** off. PathLab still goes where you click on the map. **Show both** puts it back.
- **Your own choice in PathLab stays.** If you tick or untick **Follow guides** in PathLab yourself, Legwork leaves it.
- **Polestar set to Not used.** Legwork's own step card and arrow show your guide, and Legwork hands the place of the step you're on to PathLab through its public API, which draws the way there. It takes the place back when the step changes. If you use PathLab's own on-screen arrow (its **Direction arrow** set to the one you can drag), Legwork's arrow hides, so there is one arrow. **Settings > PathLab draws the way to my step** switches the hand-off off. PathLab's **Follow guides** goes back to how it was.
- **Another pathfinding addon next to PathLab** is listed on Sets like any other job done twice, and PathLab is never the one Legwork offers to pause.

### Sets: your own combinations of addons

The **Sets** tab in the Legwork window lists every addon you have. Click one to switch it on or off for this character; it changes at the next loading screen, and a **Reload now** line appears when something is waiting. Type a name at the bottom and press **Save set** to keep what's on right now as a set (Questing, Dungeon, Raid...). Click a set later and Legwork switches every addon that set knows, with one loading screen. Shift-click deletes a set. Legwork and its inbox always stay on, addons you installed after saving a set are left as they are, and nothing is ever deleted: it is the same tick as the AddOns list on the character screen.

If another dungeon map addon (Atlas, for one) is on next to Dungeon Maps, Sets shows **Let Dungeon Maps take over**: one click switches the other one off for this character, and **Resume** switches it back on.

### One job, one addon

Three addons that each print a flight timer, or two that both sell your grey items, is clutter. Legwork looks at what you have loaded (by each addon's folder name and by what its own title and notes say it does) and does two things:

- **Its own helpers step aside.** If another addon already shows flight times, sells grey items, repairs, accepts quests or calls out gear upgrades, Legwork's switch for the same job pauses itself. Settings shows **Paused** with the other addon's name. Click the line to run Legwork's anyway, click again to switch it off. For Leatrix Plus, Legwork reads which of its options you have on, so it only steps aside for the ones you use.
- **Sets lists jobs done twice.** "3 addons show flight times. Pause Forever Flight Times?" One click switches that one off for this character (at the next loading screen), and **Resume** brings everything paused this way back. The list covers flight times, selling, repairing, quest automation, gear call-outs, group finders, pathfinders, step-by-step guides, flight maps, auction helpers, boss mods, damage meters, gear score, bags and nameplates. Addons that Legwork comes with (Polestar, OneForAll, LFG Forever, PathLab, Dungeon Maps Navigation, TacoTip) are never the one it offers to pause, and neither is a big addon where the job is one option among many: for those the line says to switch the option off in that addon.

Legwork says each overlap once in chat when you log in, and `/lw check` lists them. It never deletes an addon. **Settings > Step aside when another addon does the same** switches all of this off.

<details><summary>Installing the addon by hand (only if the extension can't reach your AddOns folder)</summary>

Download [**Legwork-addon.zip**](https://github.com/kentarororo/legwork/raw/main/legwork/dist/Legwork-addon.zip), unzip it and move the `Legwork` folder into your Forever AddOns folder:

- **Windows:** `C:\Program Files (x86)\World of Warcraft\_forever_\Interface\AddOns\`
- **Mac:** `/Applications/World of Warcraft/_forever_/Interface/AddOns/`

</details>

### Don't want one of them? Set it to Not used

Every addon in **My addons** (under Setup) is your choice. **Right-click its tile** (or click its line under **Settings > Addons Legwork uses**) and Legwork stops using it: the tile goes, Legwork stops reminding you about it, and the connector neither installs it nor builds from it. Nothing is deleted, and the addon itself isn't switched off (**Sets** (under Setup) does that). A click on the same Settings line brings it back.

| Set to Not used | What Legwork does instead |
| --- | --- |
| **Polestar** | Your guides show on **Legwork's own step card**: the step you're on, where it is, **Done**, **Skip** and **Find a group**, with Legwork's own arrow next to it. The Guides tab lists every step; click one to tick it. Polestar is no longer asked for. |
| **OneForAll - Forever** | Guide me builds from QuestieDB's quest chains alone. OneForAll is no longer asked for or installed. |
| **Dungeon Maps**, **LFG Forever**, **PathLab**, **TacoTip** | Legwork doesn't install or update it. Find a group puts a looking-for-group line in your chat box instead of opening LFG Forever, and no steps are handed to PathLab. |
| **QuestieDB** | Can't be set to Not used: every plan is built from its data. It shows nothing in game. |
| Any other addon | Its tile is hidden from My addons. |

### Find a group

When the next steps of your guide need other players (a dungeon, a boss, a group quest), a **Find a group** button appears next to your guide on the Guides tab, and on Legwork's step card if you use it. It opens **LFG Forever** and tells you which dungeon to look for there. `/lw group` does the same.

## Use it with ChatGPT, Codex, Gemini or any MCP app

Legwork's connector is a standard [MCP](https://modelcontextprotocol.io) server. Any AI app that can run a **local (stdio) MCP server** can use it, with the same tools as in Claude. No Claude account or paid plan needed.

The [installer](#the-installer) sets it up with a few clicks. **One line does the same**, with the addons Legwork works with. Paste this into a terminal:

- **Mac or Linux** (Terminal):
  ```sh
  curl -fsSL https://raw.githubusercontent.com/kentarororo/legwork/main/legwork/install.sh | sh
  ```
- **Windows** (PowerShell, from the Start menu):
  ```powershell
  irm https://raw.githubusercontent.com/kentarororo/legwork/main/legwork/install.ps1 | iex
  ```

If you don't have Node.js it brings its own copy, from nodejs.org, in Legwork's folder. It downloads Legwork from this page and checks it against the SHA-256 in [`dist/latest.json`](../dist/latest.json), puts the Legwork addon into your AddOns folder, and adds Legwork to every AI app it finds: **Claude, ChatGPT desktop, Codex, Antigravity, Gemini CLI, Cursor, VS Code, Devin and LM Studio**. It backs up each config file before it changes it, and only adds or updates the `legwork` entry. Restart your AI app afterwards.

An older Legwork in those apps is taken out, so there is only ever one. Claude's old extension goes only while Claude is closed; while Claude is open it stays, keeps updating itself, and nothing is added next to it.

The installer also asks for what Legwork needs, there and then. If the game folder can't be written to, it says what to switch on. For Codex, ChatGPT desktop and Gemini CLI it asks whether Legwork's own tools may run without a question each time (the default is no); for the other apps it says which answer to pick when they ask. Choices you made for Legwork in those apps are kept when you update.

Game somewhere unusual? Run it with the folder: Mac/Linux `... | sh -s -- --wow "/path/to/World of Warcraft"`, Windows `$env:LEGWORK_WOW_PATH="D:\Games\World of Warcraft"` before the line.

Or just ask your AI agent (Codex, Cursor, Claude Code and others that can run commands): *"Install Legwork from github.com/kentarororo/legwork"*. It follows [AGENTS.md](../AGENTS.md).

**Apps it can't set up by itself.** At the end the installer prints two values to paste:

| App | Where to paste them |
| --- | --- |
| ChatGPT desktop | Settings > MCP servers > Add server > **STDIO**: the **Command** and **Argument** the installer printed. |
| Claude Code | Run the `claude mcp add ...` line the installer printed. |
| Any other MCP app | Its MCP config: the block below, with the paths the installer printed (also saved in `legwork-mcp.json` in Legwork's folder). |

```json
{
  "mcpServers": {
    "legwork": {
      "command": "node",
      "args": ["<Legwork folder>/app/start.mjs"]
    }
  }
}
```

Legwork's folder is `~/Library/Application Support/Legwork` on a Mac, `%APPDATA%\Legwork` on Windows and `~/.local/share/legwork` on Linux.

<details><summary>Installing by hand, without the installer</summary>

You need [Node.js](https://nodejs.org) 18 or newer.

1. Download [legwork.mcpb](https://github.com/kentarororo/legwork/raw/main/legwork/dist/legwork.mcpb), rename it to `legwork.zip` and unzip it to a folder you'll keep, e.g. `~/legwork`. Everything it needs is inside (no `npm install`).
2. In your AI app, add a local MCP server: command `node`, argument `/full/path/to/legwork/start.mjs`. Only if the game isn't in the usual folder, add the environment variable `LEGWORK_WOW_PATH=/path/to/World of Warcraft`.
3. Restart the app and check it lists the Legwork tools (`get_character`, `resolve_goal`, `save_plan`, ...).

Or run `node /full/path/to/legwork/start.mjs setup` once: it does the AddOns folder and the app configs like the installer does.

</details>

**What to say.** Claude desktop has built-in Replan and What next prompts; in other apps just type it:

- *"Use Legwork. My character wants to run Blackmaw Hold. What do I need first? Save the plan."*
- *"Use Legwork: what should I do next?"*
- *"Use Legwork: my plan is off, redo it from where I am now."*
- *"Run the Legwork doctor."* if anything fails.

The connector sends the AI its own instructions when it connects. If your app ignores them (it answers without calling the Legwork tools, or doesn't save the plan), paste [docs/AGENT-INSTRUCTIONS.md](AGENT-INSTRUCTIONS.md) into its custom instructions, system prompt or `AGENTS.md`. Then press **Load my plan** in game and the plan opens in Polestar. Models that handle tool calls well (GPT-5 class, Gemini Pro, Claude) do best; small local models can lose track of long quest chains.

Full walkthrough with troubleshooting: [docs/GUIDE.md](GUIDE.md).

## Use

### Get a guide

There are two ways, and both end in Polestar.

The **Guides** tab shows where you are, the guide you're on with a **Play in Polestar** button, **What next?** and **Hand in** buttons, a Guide me box, and every guide you have.

**My addons** (under Setup) has a button for every addon you use. Click an addon's button to open it; if it's switched off, one click switches it on (one loading screen); the ones Legwork comes with but can't find say how they come back. Those come first, then any other addon that sits in the game's addon menu under the minimap.

**Guide me, in game, no AI.** Click the orc icon, then the **Guides** tab. Type what you want, such as "Onyxia attunement", "scholo key" or "Rhok'delar", and press Enter. You can also type `/lw guide Onyxia attunement` in chat.

1. The game saves your goal with one loading screen.
2. The connector builds the guide from **OneForAll** first, then **Questie**: the chain in order, for your faction, class and race. Your AI app only has to be open in the background; no AI is used.
3. A few seconds later, press **Load my plan**. The guide opens in Polestar.

If neither knows the goal, the tab says so. Ask your AI app instead: it can look it up online. In a dungeon or a fight the goal waits, with no loading screen, until you're out and press Load my plan.

**Ask your AI app.** For anything else ("what should I do next?", "where does Black Lotus drop?", "follow my RestedXP guide"):

1. Ask in your own words. Every answer starts from your last save: place, quest log, finished quests, gear and bags. The app saves the plan.
2. Press **Load my plan** in game. The plan opens in Polestar.

### Asking inside the game

*New in 0.31.0. Played in the real game on a Mac (26 Dec 2026): Claude and ChatGPT both answered, in 16 and 20 seconds. Windows and Gemini are tested outside the game so far.*

Click the orc icon (or bind a key under Options > Keybindings > Legwork) and type. Ask anything in your own words: "this" means the last piece of gear you pointed at, and "take me there" turns the last answer into a guide. Shift-click an item to put it in your question. You can walk on while it works; if you closed the window, the answer comes in chat. In a fight it waits until the fight is over.

What you need: your AI app open on the same computer, with Legwork in it, and that AI's own small program:

| Who answers | The program | What it runs on |
| --- | --- | --- |
| **Claude** | Claude Code: comes with the Claude desktop app (click **Code** in it once), or on its own | Your Claude plan |
| **ChatGPT** | Codex: comes with the ChatGPT desktop app, or on its own | Your ChatGPT account; [Codex is part of every plan](https://help.openai.com/en/articles/11369540-using-your-chatgpt-plan-in-other-apps-and-sites), Free included |
| **Gemini** | Google's Antigravity CLI (`agy`). Gemini CLI no longer works with personal accounts | Your Google account |

The button at the top (**AI: Auto**) says who answers. Auto takes the AI whose app is open; click it for the next one. The first question may open that AI's sign-in page in your web browser: finish it there, once. Say *"does asking in the game work?"* to your AI and it checks each part.

- **On your own account:** every question counts toward that plan's limits. Legwork never uses an API key for it, not even when that program is signed in with one, and there is nothing to buy. The AI gets Legwork's tools and web search, and no access to your files.
- **How the question gets out:** an addon can't go online. When you press Ask, Legwork paints the question as a small block of coloured dots in the top left corner, takes one screenshot with the game's own screenshot function, and clears it, in about a tenth of a second. Legwork's connector reads that picture and deletes it. It looks at the newest pictures in the game's Screenshots folder for those dots, and leaves every other picture alone. Your question, and the things on your character it needs (level, place, gear, bags, quest counts, target), are in the dots.
- **How the answer gets back:** the connector writes it into the forty helper addons, and makes a tiny silent sound file play or not, which is how the game notices. That is why the game has to be restarted once after this version arrives, and why it takes a few seconds longer with the game's sound off.
- **If the picture doesn't work on your computer** (some screen filters and capture tools change colours), the window offers one loading screen instead. After two misses it does that by itself.
- **About forty answers per login**, then the button asks for a loading screen, which starts a new forty.
- **Your account:** Legwork uses only functions the game gives every addon, presses no keys for you and reads no game memory. Blizzard hasn't approved this way of talking to an addon and could close it. If that worries you, switch off **Ask Legwork in the game** in Settings: the orc icon then opens the list of what's on.

For the technically minded: `LEGWORK_ANSWER_EFFORT` (low, medium, high) and `LEGWORK_ANSWER_MODEL` change how the AI answers, `LEGWORK_CLAUDE_PATH`, `LEGWORK_CODEX_PATH` and `LEGWORK_AGY_PATH` name the program when it isn't found, and `LEGWORK_TALK=0` keeps the connector from listening at all.

**It remembers how you play.** Say "I only have an hour in the evening" or "I'm after Rhok'delar", and your AI keeps it as one line in a plain text file on your computer (`memory.md` in Legwork's folder). Every new chat, in any AI app, starts from it, together with what you did the last few days. Read it, change it, or say "forget that".

**It looks ahead.** Every quest you have is followed to the ones it opens. What those will ask for is listed in a dungeon brief when it drops there, and what you own already is kept out of the sell list. Keys are saved from your key ring, bags and bank; doors that need one: Scholomance, Upper Blackrock Spire, Dire Maul west and north, Stratholme's service entrance, Scarlet Monastery's armory and cathedral, Blackrock Depths' inner gates, Gnomeregan's back door, Onyxia's Lair. The list is from Classic; if Forever opened one of these, tell us.

**Plans that make room.** The game shows eight plans per character. A ninth pushes out a finished one first; one with steps left goes to `set-aside.json` in Legwork's folder with its ticks, and `archive_plan` with `bring_back` returns it.

**It follows up on its own advice.** What your AI tells you to go for is kept as a short line, and Legwork checks the outcome in your save and your combat log: you wear the item, the quest is done, you use the ability more. The next answer opens with that and with what changed since you last asked. "I lost the roll on that ring" keeps the ring as a target. "That was wrong, it starts in Kargath" is kept too, and comes back whenever that quest does. Ask *"how has your advice worked out?"* to see it all. It sits in `advice.json` in Legwork's folder on your computer, next to `memory.md`; delete it to start over.

**Without a loading screen (new, on trial).** **Load my plan** first looks for the plan in the next of forty tiny helper addons (Legwork live slot 1 to 40), which the game can load while you play. If there is nothing new there, you get the usual short loading screen, which also saves your character. Ask your AI to *"test live delivery"* to see whether it works on your computer.

In Claude desktop, the **What next**, **Research a bigger goal**, **Replan**, **Gear**, **Gold**, **Dungeon**, **Review my rotation** and **Send feedback** prompts do the asking for you. "Guide me to the Onyxia attunement" in any AI app uses the same OneForAll guide as the game.

**Bigger goals are researched first.** For pre-BiS gear, a reputation, a profession or several goals in one trip, the AI has no ready-made guide, so the connector makes it do the homework. It first asks for a **research brief**: what Legwork already knows about the goal for your character, the questions that kind of goal needs answered, and which tool answers each. When it saves the plan, the connector **reviews it against the game's data** and refuses a plan that wouldn't play: a quest your character can't take, a quest whose earlier quest isn't done or in the plan, an NPC who won't talk to you yet, steps that would all wait for a click, or a plan that doesn't say where its steps came from. The AI gets the fix for each problem and tries again. See [How Legwork keeps the AI honest](HARNESS.md).

Your plans are listed on the **Guides** tab. Click one to play it in Polestar. A plan you asked for that's waiting behind the current one starts by itself when that one is done, and a plan you ask for "later" or "on the side" waits there. Any other plan you ask for plays at once; the one you were on stays in the list.

### Playing a guide in Polestar

Out of the box every guide plays in Polestar, the same way Polestar's own guides do, and Legwork shows no tracker or arrow of its own next to it (its own step card and arrow only appear when you set Polestar to Not used). Type `/polestar` to show or hide it.

- **Where it is:** Legwork guides sit in Polestar's guide list under **Legwork**, named after your goal. Your 16 newest plans are there each time you log in; clicking a plan on Legwork's Guides tab (or Play in Polestar above it) plays it, and picking a Legwork guide in Polestar makes it Legwork's current plan too.
- **Ticking:** Polestar ticks each step as you pick up, complete and hand in quests, loot, kill, reach a level, skill or reputation, set your Hearthstone, open a vendor or trainer, and fly. A step Polestar can't check by itself (a plain instruction like "Talk to the guard") shows as a task you tick in Polestar.
- **Arrow and map pins:** Polestar's arrow points at each stop and its pins mark them on the map. The points come from Questie's Forever data, so they are also right on the four maps Forever redrew.
- **Reputation and order:** plans put a "Get to Neutral" step first when a faction's NPCs won't talk to you yet, with the quickest quests for it, and follow your RestedXP guide or any list of quests in the order you gave (`plan_from_quests`).
- **Change or redo a plan:** tell your AI app ("my plan is off, redo it from here", "skip the Timbermaw part"), then press Load my plan.
- **Guides keep working with your AI app closed.** The app only needs to be open to make a new plan, Guide me included.
- **Without Polestar** (not installed, switched off, or too old), Legwork says so in chat and in its window and keeps your plans for when it's back.

Something wrong with a Legwork guide in Polestar? Tell us on [Legwork's GitHub](https://github.com/kentarororo/legwork/issues), not Polestar's: Legwork builds those guides.

### Questions

Type them on the **Ask** tab ([how](#asking-inside-the-game)), or ask in your AI app ("what gear should I chase?", "brief me on Scholomance"), then press **Load my plan** to load any plan it saved.

### The window

The Legwork window has three tabs: **Ask** (type a question, read the answer), **Guides** (your guide, What next?, Hand in, Guide me and all your plans) and **Setup** (what you want on). Setup has three pages most players never need: **My addons** (each one as a button), **Sets** (which addons are on, and your saved combinations) and **Settings** (every switch). Two ways in: the **orc icon by the minimap** opens Ask (the first time, Setup; right-click loads your plan), and the **Legwork button on top of the Escape menu** opens Guides. The orc icon is also in the game's addon menu under the minimap, even if another addon hides minimap buttons, and on your screen if you tick it (drag it anywhere; it glows when there's an update).

You never need a chat command. If you like them: `/lw` opens the Legwork window, `/lw guide <goal>` runs Guide me, `/lw next` builds a **What next?** guide (your finished hand-ins, the quests in your log and a few you can pick up nearby, with no AI), `/lw play <name>` plays one of your plans, `/lw group` finds a group for the dungeon your guide is heading to, `/lw calm` and `/lw full` set how much is on your screen, `/lw sync` saves and loads, `/lw check` says which addons Legwork found, `/lw note <text>` adds a note to your play log, and `/lw lfg` puts a group line in your chat box (not sent; you pick the channel). Skipping and ticking steps by hand happen in Polestar (or, with Polestar set to Not used, on Legwork's step card and with `/lw skip`).

### Gear upgrades

Ask your AI app "what gear upgrades can I get?". It compares items against what you wear, using stat weights for your role, and lists the best ones you can get soon with the easiest way to get each: a quest reward, a vendor, a world drop with its chance, or a dungeon boss. Better pieces already in your bags or bank come first. Save them as a plan and each one ticks when it's in your bags or on you.

- **Which dungeon first:** the answer ranks dungeons by what they hold for you: the best piece per slot, what those add up to, and how often a run drops at least one of them, from the drop chances that are known.
- **This one or that one:** ask "this belt or that belt?", "should I roll on it?" or "how far off was the ring I lost?". You get the verdict with the size of the gap, your hit against what you need, any set bonus you'd lose, and where each item is or comes from. Under 3 points it says the difference is too small to matter. Procs and use effects aren't in the points.
- **Role:** worked out from your class, where your talent points are and, for hunters, whether your combat log shows melee swings or Auto Shots. Change it in **Settings > Role** (Tank, Healer, Melee Strength, Melee Agility, Ranged, Melee hunter for hunters, Caster).
- **Marks and tokens:** open a vendor that asks for its own currency once, and Legwork remembers the prices and what you held. The answer then says what is best to buy first.
- **Item stats** come from the game itself (Legwork looks up the items your AI asks about, a few at a time) or from Polestar if you have it. The first time, without Polestar, the list fills in after one more loading screen.
- **Weights:** at level 60, damage builds use [MythicSim's stat weights](https://mythicsim.com/wow-forever/stat-priority) (CC BY 4.0, simulated against one raid boss with raid buffs), so the DPS numbers are "about", and lower in a dungeon group. While levelling, and for tanks and healers, they are rough defaults that only rank items.
- **Hit:** counted up to what never misses: 8% for attacks and 17% for spells against a raid boss, 5% and 4% against enemies of your level ([measured by Ask Mr. Robot](https://www.askmrrobot.com/forever/mechanics/hit-cap)). Hit past that is worth nothing, or half for a dual wielder's plain swings. Forever's gear shows rating: 10 hit rating is 1%, 14 crit rating is 1%.

### Dungeon brief and route

Ask your AI app "brief me on Scarlet Monastery", or name the part you're running: "Stratholme undead", "SM library", "Dire Maul north". You get:

- whether your level fits, and the dungeon quests to pick up first (with their chains);
- the route inside as the bosses in order, with each quest objective placed right after the boss it needs;
- which drops are upgrades for you, per boss, leaving out what you already own;
- hand-ins after, and a "Come back at level N" leg for quests you can't take yet.

Polestar's guide window normally waits outside a dungeon; Legwork opens it as you walk in, and if you close it there it stays closed for that run. Inside the dungeon Polestar ticks each boss step when that boss dies and shows the next one. Boss order comes from the game client's own tables (as listed by ForeverDB) for the dungeons it knows; for the newest Forever dungeons it falls back to the elites your quests need, and says the order may differ.

### Gold, farming and professions

Ask your AI app "how should I make gold?". From your own **Auctionator** prices it lists:

- **Sell:** items in your bags worth more at the auction house than at a vendor (and flags thin markets);
- **Gather:** the best nodes for your Mining or Herbalism skill, the zone with the most of them, and gold per hour, saved as a route with Polestar's arrow on the thickest spot;
- **Farm:** the mobs you've killed that paid best per kill (Legwork records loot as you play);
- **Craft:** recipes that make a profit after the 5% auction cut, and the cheapest skill-ups (Legwork reads your recipes when you open a profession window).

**How prices stay up to date:** Legwork doesn't fetch prices from anywhere, so they're exactly as fresh as your last Auctionator scan. Every answer says when that was, and anything older than three days gets a "do a Full Scan" warning. Do a Full Scan at the auction house now and then (it takes a minute), then press Load my plan. Quest and item data update when you update Questie and Polestar through CurseForge; your recipes update each time you open a profession window; your gathering and farming pace is learned from your own play.

### Rotation review

After a fight, ask "review my rotation" (Claude desktop: the **Review my rotation** prompt). Legwork reads the game's combat log file and measures, for that fight:

- how often you used each ability, and how much of the fight your global cooldown sat idle;
- auto attack gaps (for hunters, Auto Shot clipping) and the seconds they cost;
- uptime of your debuffs on the main target, and buffs on you that dropped;
- your damage by ability, your pet's share, what hit you hardest and, if you died, what hit you in the last five seconds;
- what changed since your last attempt at the same fight, and against your best one.

**A whole run:** ask "how did that run go?". Fights in one dungeon count as one run, compared with your run of it before: time, DPS, deaths, each boss, where your damage came from, and the buffs you had for most of the fighting then and not now (or the other way round), with who they came from. So a paladin's blessing isn't mistaken for better play. Your last 40 runs are kept in `advice.json`, so the comparison works after the log file is deleted. Buffs you had before logging started show up when they are refreshed or drop.

It reads the fight for your role (from your talents, or the role you pick in Settings):

| Role | What it adds |
|---|---|
| Healer | healing and overhealing by spell, shields, who you healed, healing per mana, your lowest mana. Idle time is normal when nobody needs healing. |
| Tank | damage taken per second; dodges, parries, misses and blocks; crushing blows and crits taken; enemies hitting someone else in your group (the log has no threat, so this is the stand-in for lost threat). |
| Rogue, warrior, feral druid | idle time split into waiting for energy or rage (not your fault) and idle with enough to press a button (the real waste), plus seconds sat on a full bar. |
| Casters | lowest mana, so you can tell running dry from standing still. |

Your AI turns that into the few changes that would help most, each tied to a number. It's a review: Legwork never plays for you. The log can't show where you stood or what your group did, so the review says when that matters.

Legwork turns combat logging on by itself inside dungeons and raids (and off when you leave), so there's a log to read. It also ticks the game's **Advanced Combat Logging** option, which adds energy, rage and mana to the log (it changes nothing in play). Elsewhere, type `/combatlog` before a fight. **Settings > Combat log in dungeons and raids** switches this off.

### Updates and missing addons

- **Missing addons:** the connector installs QuestieDB, OneForAll - Forever and Polestar itself when they aren't in your AddOns folder. If one is still missing at login (your AI app hasn't been opened since, or you switched the installing off), Legwork says so in chat and the Legwork window says what to do; `/lw check` lists every addon it uses, whether you have it, and who does each job; "run the Legwork doctor" in your AI app checks the whole setup.
- **New versions:** once a day the connector asks GitHub for Legwork's newest version number. When there's a newer one, the connector downloads it by itself (**Download updates by itself** in Settings, on unless you switch it off) and the game says at login: restart your AI app, then the game. With the switch off, Legwork says so in chat at every login instead: ask your AI app to **"update Legwork from github.com/kentarororo/legwork"**. Either way the `update_legwork` tool (or the same code running by itself) downloads `dist/legwork.mcpb` from GitHub, checks it against the SHA-256 in [`dist/latest.json`](../dist/latest.json) and unpacks it into Legwork's own folder (`~/Library/Application Support/Legwork` on a Mac, `%APPDATA%\Legwork` on Windows); restart your AI app and the game once and the new version runs. If a new version fails to start twice, the one you installed runs again. No AI app to hand? Run the install line again (it works without any MCP tools), or drag the new `legwork.mcpb` onto Claude's Extensions page. **Tell me when a new Legwork is out** in Settings (or `LEGWORK_NO_UPDATE_CHECK=1`) stops the daily check.
- **Addon updates come with the connector:** the connector installs the addon that matches it into your AddOns folder when it starts (it never touches `Legwork_Inbox`, where your plans live). Quit and start the game once afterwards; the Legwork window says "Legwork updated: quit and restart the game" until you do. If you installed Legwork through CurseForge, Wago or WoWInterface, the connector leaves the addon folder to that app. Set `LEGWORK_NO_ADDON_INSTALL` to turn this off.
- **Mismatched versions:** if the addon and the connector still differ, Legwork says so in game and in the doctor.

### Quiet helpers

Small chores that the big quality-of-life addons made popular, written from scratch for Legwork. Each is one switch at the top of **Settings** (under Setup), says what it did in one chat line at most, and opens no window.

| Helper | What it does | Starts |
| --- | --- | --- |
| Sell grey items at vendors | Sells the grey items in your bags when you open a vendor, and says what you got. Only grey items, only to a vendor. | Off |
| Repair at vendors | Repairs with your own coin (never the guild bank's) and says what it cost. | Off |
| Accept and hand in my guide's quests | At a quest giver, accepts and hands in the quests of the guide you're playing, and no others. A reward with a choice is always yours to pick. | Off |
| Say how long a flight takes | One line when you take off, from the time your own last flight on that route took. | On |
| Tell me when loot is on my gear list | One line when an item from your Gear upgrades list drops or comes up for a roll. Legwork never rolls for you. | On |

Hold **Shift** while you open a vendor or talk to a quest giver to skip the helper that once. None of them moves your character, casts, picks a target or deletes anything.

### Finding your quest's mobs, people and places

On by default, for **every quest in your log**: with a Legwork guide, with one of Polestar's own, or with none. While a Legwork guide plays, its step comes first (gold) and your other quests' mobs get a blue arrow.

| Part | What it does |
| --- | --- |
| Arrow over mobs | A marker and your count (3/10) over every mob a quest still needs, when its nameplate shows. It goes once you have enough. It needs the game's enemy nameplates; if yours are off, one chat line says so, once. |
| Ping | A sound and one chat line when somebody you need comes into view, or a quest giver is near. The same one again after three minutes at the earliest. Never in a fight or a dungeon. |
| Target button and key | Targets the first one in range and puts the game's skull (mob) or star (person) on it. Right-click also pings it for your group. Its key is the first free one of Ctrl+T, Alt+T, Ctrl+G and Alt+G, or the one you pick in **Options > Keybindings > AddOns > Legwork**. The button shows only when somebody you need is near; drag it where you like. In a party it leaves the tank's mark alone, and in a raid you don't lead it marks nothing. |
| Areas | Circles on the world map and minimap where they are. Point at one on the world map to see what it is for. |

Who and where comes from QuestieDB, read live, so a quest you picked up a second ago counts. An addon can't target by itself: the game does it, when you press. The button can't change during a fight (a rule of the game), so it follows right after.

Polestar's Full Mode has its own target button and spawn markers, and Questie its own nameplate icons. Where one of those is on, Legwork's stays away, so nothing shows twice. In Polestar's Lite Mode, which is how Legwork starts it, those are off and Legwork's show.

### Settings

Every feature can be switched off on **Settings** (under Setup): the quiet helpers above, stepping aside for other addons, flight and Hearthstone steps, flight recording, item stat lookups, loot and recipe recording, the play log, combat logging in instances, the update check, downloading updates by itself, the calm screen and what follows it, installing the addons Legwork comes with, and the Legwork buttons (screen, Escape menu, minimap). The warning about a missing required addon can't be switched off. Settings are shared by all your characters; the gear role is per character.

### Getting around: flights, Hearthstone, boats

Legwork adds travel steps only where they beat going over land: **"Fly from Crossroads to Splintertree Post"**, **"Use your Hearthstone"**, or **"Travel to Kalimdor (boat or zeppelin)"**. Polestar's arrow points at the flight master you leave from, and Polestar ticks the step once you've flown.

- **Open any flight map once** after installing (talk to a flight master), then press Load my plan. That records every flight point and which ones you know. Until then, flights are estimated from Questie's flight masters where it can tell them apart.
- **Flight times get real as you fly:** each flight you take is timed and used next time. If you have **RestedXP Guides** installed, Legwork also reads its flight times from your install.
- It compares flying, riding (your Riding skill sets the speed) and your Hearthstone (only when it's off cooldown and lands near the next stop), and picks the quickest. Times are estimates.

### Help improve Legwork

Legwork keeps a small play log on your computer: which steps of your plan ticked and how long each took, your syncs and your notes. When there is a place for play logs, Legwork tells you once in the game and then sends its own play log to its maker, about every 20 minutes when there is something new: your class, race, faction, level and versions, the goals and steps of your guides and how and when they went, bosses killed, which Legwork tools were used, your own notes, and errors, under a random number. Never your character's name or realm, places, chat, questions typed to your AI, gear, bags, gold or combat logs. Nothing goes before you have closed that notice. It lands in a private Google Sheet of Legwork's maker. With **Settings > Keep a play log for feedback** off, the game keeps nothing new; `LEGWORK_NO_LOGBOOK=1` stops the sending.

- Something wrong with a step? Type **`/lw note <what went wrong>`** in game, e.g. `/lw note the NPC isn't here`.
- When you want to send it, ask your AI for a **"Legwork feedback report"** (Claude desktop: the **Send feedback** prompt). It shows the steps worth a look, saves the report to `WTF/Legwork-feedback.md` and gives you a link to [open a feedback issue](https://github.com/kentarororo/legwork/issues/new?template=plan-feedback.yml). The report leaves out your character's name and realm; read it before you post it.

## How it works

Addons can't use the internet or read files while the game runs, so Legwork uses the two moments WoW touches the disk:

- **Your snapshot is written** to `WTF/Account/<account>/SavedVariables/Legwork.lua` on every reload and logout: level, position, completed quests, quest log, bags, gear with its set bonuses, your hit, crit and attack power, talents, reputations, what vendors ask in marks and tokens, skills, known flight points, the world map's geometry, and what you've recorded for gold plans (loot per mob, recipes) and dungeon plans (boss kills). The addon refreshes it after hand-ins, level-ups and zone changes, so it's never older than your last logout.
- **Plans are read** from `Interface/AddOns/Legwork_Inbox/Inbox.lua`, an addon file the game loads fresh on each reload. Plans never go into SavedVariables, because the game overwrites those on reload. Settings you asked your AI to change travel the same way and are applied once.

Before a plan is written there it passes two checks. The **review** holds a plan the AI wrote against the game's data. The **fit check** holds every plan, Legwork's own included, against the tool that will play it for you (Polestar, or Legwork's step card): which steps that tool can tick by itself, which would wait for a click, and what it needs filled in to tick them. [docs/HARNESS.md](HARNESS.md) explains both.

The planner follows prerequisite chains, starts the route where you stand and keeps each zone together, uses the flight points you know, puts quests you can't take yet in a "Come back at level N" leg, folds finished quests whose hand-in is on the way into the route, uses Questie's drop rates and its per-faction corrections, and leaves out quests your reputation still blocks.

Legwork sends one thing by itself: its play log, once the game has told you so (see above). It fetches only its own files from this repository on GitHub: its version number once a day, its updates, the list of addons it comes with every few hours, and those addons (**Settings > Tell me when a new Legwork is out**, **Install and update the addons Legwork comes with**, or `LEGWORK_NO_UPDATE_CHECK=1` turn that off). What your AI app sees, it sends to its AI provider: see the privacy note in the [README](../../README.md#what-it-never-does).

OneForAll's guides are read from your own install in a locked-down Lua sandbox: only plain table code runs (no files, no programs, no network), and a file that runs too long is stopped.

## What's here

| Folder | What it is |
| --- | --- |
| `addon/Legwork` | The in-game addon (Lua): snapshot, plan state, the hand-off to Polestar (`Polestar.lua`), the Legwork window and settings, loot/recipe/boss recording, the quiet helpers (`Helpers.lua`), the overlap check (`Overlap.lua`), who does each job and the settings your AI asked for (`Setup.lua`), the calm screen (`Screen.lua`) |
| `addon/Legwork_Inbox` | Where plans live. The extension creates it for you; it's here for reference |
| `connector/` | The connector: a Node MCP server, packaged for Claude desktop as `legwork.mcpb` and runnable by any MCP app. Reads Questie's Forever database and your snapshot, writes plans. `src/harness.mjs` holds the research brief and the review of AI-written plans, `src/fit.mjs` the fit check every plan passes ([docs/HARNESS.md](HARNESS.md)) |
| `tools/harness/` | Lua 5.1 mock of the WoW API, and the addon's tests |
| `tools/scripts/build.mjs` | Builds `dist/` |
| `tools/installer/` | The double-click installers: `legwork.nsi` and `install.mjs` for Windows, `Install Legwork.command` for Mac. Both download the newest Legwork, so they are only built again when they change themselves |
| `install.sh`, `install.ps1` | The one-line installers for Mac/Linux and Windows; they download `dist/legwork.mcpb` and run `start.mjs setup` (`connector/src/setup.mjs`) |
| `connector/companions.json`, `dist/companions/` | The addons Legwork comes with, each its author's own release, unchanged (QuestieDB, OneForAll - Forever, Polestar, Dungeon Maps Navigation, LFG Forever, PathLab, TacoTip), and the list with their versions, licences and checksums. `tools/scripts/refresh-companions.mjs` brings in new releases; `.github/workflows/addons.yml` runs it four times a day |
| `AGENTS.md` | Install and update steps for AI agents |

## Build and test

```sh
cd connector && npm install
npm test                      # planner, install and version tests (invented data, no Questie rows)
npm run test:lua              # the addon against a mocked game and a stand-in for Polestar's API (needs lua5.1)
LEGWORK_TEST_POLESTAR_SRC=".../AddOns/Polestar" npm run test:lua   # also check every guide with Polestar's own validator
LEGWORK_TEST_WOW="/Applications/World of Warcraft" npm test   # also end-to-end on your real Questie data
LEGWORK_TEST_POLESTAR=".../AddOns/Polestar_ItemDB" LEGWORK_TEST_WOW=... npm test   # and with Polestar item stats
node ../tools/scripts/build.mjs     # dist/Legwork-addon.zip and dist/legwork.mcpb
node ../tools/scripts/build-installer.mjs   # the double-click installers; only after a change in tools/installer/ (needs makensis)
```

The version lives in `connector/src/version.mjs`; the build refuses to run if `manifest.json`, `package.json` or `Legwork.toc` disagree.

## Known gaps

- Asking inside the game has been played on one Mac only (0.32), with Claude and ChatGPT. On Windows it is tested outside the game: the picture as the addon draws it, read back at several screen sizes, dimmed and with colours changed; the way back into a mocked game; and starting the AI's program with a stand-in for its answers. Gemini has not answered a real question yet.
- Almost nothing from 0.20.0 on has been played in the real game yet (one dungeon run on 22 Dec 2026): the step card, the helpers, the overlap check, the fit check, the calm screen, the list of what's on and the first-run install of the seven addons are tested against a mocked game and the addons' real files only.
- An author's newer release goes in by itself, so it can reach you before anyone has played it together with Legwork.
- Legwork's guides use Polestar's goal types. A step that fits none of them (a free-text instruction) shows as a task you tick by hand in Polestar.
- Polestar keeps nothing across a reload, so Legwork registers your 16 newest plans again each time you log in or reload. Older plans stay on Legwork's Guides tab.
- Bank items are only known after you open your bank once; flight points after you open a flight map once.
- Until your first save with 0.3.0 or later, zone order across zones is a guess (the world map geometry comes from the game when it saves).
- Travel times are estimates until you've flown a route. Boats and zeppelins aren't routed: the step just says which continent to get to.
- The route order is chosen by distance; flights are then added where they help. It doesn't yet reorder stops around flight paths.
- Routes are a good order, not a provably shortest one.
- Questie has no giver for a few quests; those show as an optional "look out for it" step.
- Gear stat weights are levelling defaults per role; set bonuses, enchants and procs aren't counted.
- Gold per hour is an estimate from node counts and your prices until Legwork has seen you gather or farm for a while.
- Rotation review reads Forever's own line layout since 0.25.0, worked out from a player's report, not from every kind of fight. The log doesn't say how long a cooldown is, so "could have been pressed more often" is judged from the shortest gap seen in that log. Without Advanced Combat Logging the log has no energy, rage or mana numbers, so waiting for resources can't be split from idle time (the review says so). Energy regeneration is taken as 10 a second. Moving still counts as idle.
- Guide me fixes typos in words of five letters or more ("Altarac Valley" finds Alterac Valley); a typo in a short word ("scholomance kye") still finds nothing.
- The installers configure Codex, ChatGPT desktop, Antigravity, Gemini CLI, Cursor, VS Code, Devin and LM Studio. A config file with comments in it (some VS Code setups) is left alone, and the installer says so.
- Boss order for the newest Forever dungeons (Blackmaw Hold and others not in the client tables ForeverDB lists) is a guess from quest targets.

## License

GPL-3.0-only (see LICENSE). Legwork 0.14.0 and earlier were MIT, and those copies stay MIT; from 0.14.1 on, Legwork is GPL-3.0-only. Quest data is not included: Legwork reads your own Questie and OneForAll installs at runtime (see THIRD_PARTY.md). Legwork is not made by or endorsed by Polestar, OneForAll or Questie. Polestar is a separate addon you install yourself; Legwork contains none of its code or data.

### What Legwork changes in another addon

As little as it can, and this is all of it. It never writes Polestar's, OneForAll's, LFG Forever's or Dungeon Maps' settings.

- **Asked through the addon's own chat command**, the same as you typing it, when you tick its line or once when Legwork starts small: `/polestar lite` and `/polestar full`, `/pathlab services`, and `/dnav overlay` (only when you tick or untick the map inside dungeons). Also `/polestar show`, when you walk into a dungeon or raid with a guide playing (Settings: **Keep my guide on screen in dungeons**).
- **PathLab's Follow guides**, only when you ask for one route line ([how](#two-routes-the-proper-way-and-the-learned-shortcut)).
- **Whole addons on or off** for this character, only from your click: the same tick as the game's own AddOns list.
- **PathLab's note that its setup was done**, while Legwork puts other addons' pop-ups away ([how](#other-addons-pop-ups)).
- **TacoTip's starting settings**, only for a player who has never run TacoTip: gear score, item level and talents on, the rest of its extras off. A player who has used TacoTip keeps every setting.
- **Minimap buttons** of four addons are hidden until you tick them. Nothing is saved for it.
