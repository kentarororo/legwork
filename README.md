# Legwork: turns your AI into a smart assistant for WoW Forever

![Legwork](docs/img/hero.png)

A World of Warcraft: Forever addon plus an AI connector, in one file. Works with Claude, ChatGPT and any app that runs MCP servers.

**Your AI knows a lot about WoW and nothing about your character. Legwork fixes that, and gives it hands.** With Legwork connected, your AI app can:

- **See your character as it stands.** Level, class, where you're standing, the quests you've done and the ones in your log, your bags, gear, gold, professions, reputations and flight points. Press Load my plan and it is up to date.
- **Research from the game's data, not from memory.** QuestieDB's quests, NPCs and drop rates, OneForAll's ready-made chains for keys, attunements and class quests, your own auction prices and combat log. For bigger goals (pre-BiS gear, a reputation, a profession) Legwork hands the AI a research brief: what it already knows for your character, the questions that goal needs answered, and the tool that answers each one.
- **Put the plan in your game.** A plan the AI saves shows up after you press **Load my plan** as a guide: steps, an arrow, map pins, and steps that tick themselves as you play.
- **Check the plan before you get it.** Every plan is checked against the game's data (does the quest exist for your faction, is the level right, is the NPC where the step says) and against the addon that will play it for you, so steps tick by themselves instead of waiting for a click. A plan that fails is sent back to the AI with what to fix.
- **Set up and tune your addons.** One file installs Legwork and the addons it works with, and out of the box each job in game has one owner: one guide, one arrow, one route line. Your screen starts calm: the extras wait behind one button. Want it different? Say so: *"too much on my screen"*, *"sell my greys for me"*, *"I don't want Polestar"*, *"hide the minimap button"*.

Legwork never plays for you. It doesn't move your character, cast, or pick targets, and it never deletes items. You play; your AI does the legwork.

It builds on the addons players already trust instead of replacing them: **QuestieDB**'s data, **OneForAll**'s chains, **Polestar**'s guide player, **PathLab**'s pathfinding, **Dungeon Maps Navigation**, **LFG Forever**, **TacoTip**'s gear score, **Auctionator**'s prices. Each one gets better when it is joined to your character's real state.

Two ways to pick a goal:

- **Ask your AI app:** "what do I need before Blackmaw Hold?", "hand in my finished quests", "what gear should I chase?", "review my rotation on that last boss". It answers from your real gear, quests, auction prices and combat log, and saves the plan.
- **Guide me, in game, no AI:** type "Onyxia attunement", "Scholomance key" or "Rhok'delar" on Legwork's Home. The steps come straight from OneForAll's guides (the curated chain for your faction and class), or from QuestieDB.

**Get it:** with Claude, [download one file and drag it in](#install-one-file-two-steps). With ChatGPT, Codex, Gemini, Antigravity, Cursor, VS Code, Devin or LM Studio, tell an agent that can run commands *"Install Legwork from github.com/kentarororo/legwork"* ([AGENTS.md](AGENTS.md)), or use the [one-line installer](#use-it-with-chatgpt-codex-gemini-or-any-mcp-app).

Legwork's code is written with AI (Claude, Dec 2026), and your AI app does the planning when you ask it something. Guides picked in game need no AI.

Legwork is a fan project. It is not made or endorsed by Blizzard Entertainment, or by the authors of the addons it works with. It talks to Polestar and PathLab only through their public APIs.

> **Privacy.** Legwork sends nothing anywhere by itself. But when your AI app calls a Legwork tool, the answer goes to that app's AI provider (Anthropic, if you use Claude): your character's name, realm, level, class, gold, quests, bags and reputations, plus whatever else that tool needs. From the internet Legwork fetches only its own files from this repository on GitHub: its version number once a day, its updates, and the addons it comes with.

> **Blizzard's rules and your risk.** Legwork never plays for you: it doesn't move your character, cast, or pick targets in combat, and it never deletes items. Its quiet helpers (selling grey items to a vendor, repairing, accepting and handing in your guide's quests) do nothing until you switch them on, or ask your AI to. The game only reloads when you click Load my plan. The connector reads the files the game writes (your saved snapshot) and writes one addon file for your plans and settings, the same way other companion apps work. Blizzard hasn't reviewed Legwork, so use it at your own risk.

![How it works](docs/img/how.png)

## Install (one file, two steps)

![Install in two steps](docs/img/install.png)

### 1. Add Legwork to Claude

Not using Claude? Run the [one-line installer](#use-it-with-chatgpt-codex-gemini-or-any-mcp-app) instead and skip to step 2.

1. Download [**legwork.mcpb**](https://github.com/kentarororo/legwork/raw/main/dist/legwork.mcpb). It's the only file you need.
2. In Claude desktop (Windows or Mac), open **Settings > Extensions**. (No Extensions row? **Settings > Desktop app**, then **Manage** next to **Extensions**.)
3. **Drag `legwork.mcpb` onto that page** and click **Install**. On Windows, don't double-click the file: Windows doesn't know to open it with Claude. If your browser saved it as `legwork.mcpb.zip`, rename it to `legwork.mcpb` first.
4. Claude shows a box for **your World of Warcraft folder**. Leave it empty if the game is in the usual place; pick the folder if it isn't (usually `C:\Program Files (x86)\World of Warcraft`, or `/Applications/World of Warcraft` on a Mac). Legwork reads your character there and saves its addons and your plans into it.
5. Ask Claude **"Connect Legwork to my game"**. The first time it uses a Legwork tool it asks for permission: choose **Always allow**, not Allow once. If your computer keeps Legwork out of the folder, Claude tells you exactly what to switch on.

That's the whole install. Legwork puts its own addon into your AddOns folder, then **every addon it works with that you don't have yet**: QuestieDB, OneForAll - Forever, Polestar, Dungeon Maps Navigation, LFG Forever, PathLab and TacoTip. TacoTip and LFG Forever are inside the Legwork file; the others download from this repository the first time (about 250 MB, a few minutes on a slow line; Legwork's first answer waits for it). An addon you already have is never touched.

**The two things Legwork asks you to allow, in any AI app:** its own tools, and saving in your World of Warcraft folder. It tests the folder itself when it starts, and until both work the first thing your AI tells you is what to switch on, for your app and your computer. Nothing has to be reinstalled afterwards: say "done" and it carries on. It never needs screen control ("computer use"), and it never changes a permission for you.

### 2. Start WoW and press Load my plan

1. Start the game with Claude open (if WoW was already running, quit and start it again: it only finds new addons at startup).
2. Log in. Tick what you want on in the list that opens, then press **My guides** and **Load my plan** once so Legwork can see your character.
3. Ask Claude *"Use Legwork: what should I do next?"*, then press **Load my plan** and the guide opens in Polestar. Or type a goal ("Onyxia attunement") into **Guide me** on Legwork's Home and press Enter; a few seconds later, press **Load my plan**.

Something missing? Legwork says so in chat at login, and `/lw check` lists what it found and who does each job. Stuck? Ask Claude to *"run the Legwork doctor"*: it checks the whole setup and fixes what it safely can. More help: the [full guide with troubleshooting](docs/GUIDE.md).

**Updating:** new versions download by themselves while your AI app is open; the game then says to restart the app and the game once. With **Download updates by itself** switched off, Legwork tells you in chat at every login instead: *ask your AI app to "update Legwork from github.com/kentarororo/legwork"*. With Legwork connected, your AI app uses its `update_legwork` tool. An agent without Legwork's tools that can run commands (Codex, Cursor, Claude Code...) reads [AGENTS.md](AGENTS.md) and runs the install line. Then restart the app and the game once. Or run the install line again, or drag the new `legwork.mcpb` onto Claude's Extensions page. Your plans stay where they are, with a backup in `WTF/Legwork-plans.json`.

### What is on out of the box

The first time you log in, Legwork asks one thing: **what do you want on?**

![What do you want on? One list, one tick each](docs/img/choose.png)

Pick **Just my guide** or **My guide and helpers**, or tick single lines. PathLab is on either way until you untick it. Close it and nothing changes. **The kick icon by the minimap opens the same list any time**; there is nothing to type.

| Line | Off means |
| --- | --- |
| Guide window and arrow (Polestar) | Legwork's own small step card and arrow show your guide instead. |
| Dungeon tracker and loot feed (OneForAll) | The whole addon rests for this character. Its quest chains still feed **Guide me**. |
| Gear score on tooltips (TacoTip) | The addon is off for this character. |
| Group finder (LFG Forever) | **Find a group** puts a line in your chat box instead. |
| Map on screen inside dungeons (Dungeon Maps) | Your map key (M) still opens the full map; Shift+M shows the overlay when you want it. |
| Polestar's extras | Polestar runs in its own Lite Mode: guide, arrow, routes, dungeons and attunements. |
| Travel buttons (PathLab) | PathLab's services panel is closed. It still draws the way when you click a place. |
| Other addons' minimap buttons | Polestar's, LFG Forever's, Dungeon Maps' and TacoTip's hide; their tiles on Legwork's Home open them. No such line when OneForAll gathers minimap buttons into its own bar. |
| Kick icon on my screen | Only the one by the minimap. |
| Sell my grey items, Repair my gear, Take and hand in my guide's quests | You do it yourself. The three buttons on top never touch these. |

Every addon Legwork comes with keeps its line. If one isn't in the game yet, the line says why: on its way, restart the game, or download failed.

Most ticks work at once. Switching a whole addon on or off needs one loading screen, which **Done** makes. Nothing changes in a fight. TacoTip starts without its portrait, bars, pop-ups and sounds for a player who never had it.

And every job in game has one owner, so nothing is done twice:

| Job | Who does it | Change it |
| --- | --- | --- |
| Guide steps, the arrow, map pins, ticking | **Polestar** | Set Polestar to Not used and Legwork's own step card and arrow take over. |
| The route line on your map | **Polestar**. PathLab keeps to its own click keys. | **Sets > Use PathLab's**, or ask your AI. |
| The way to any other spot you click | **PathLab** | |
| Maps inside dungeons | **Dungeon Maps Navigation**: your map key (M) opens the full map with bosses and loot; Shift+M shows and hides its see-through overlay map. One chat line at your first dungeon names both. | The kick icon's list, or ask your AI. |
| The run inside a dungeon: time, bosses, the dungeon's quests | **OneForAll**'s Dungeon tracker (a small window that opens when you walk in) | OneForAll's own settings. |
| Finding a group | **LFG Forever**, opened by **Find a group** on a dungeon step | Without it, a looking-for-group line goes into your chat box. |
| Ready-made chains for keys, attunements, class quests | **OneForAll - Forever** (Guide me builds from them) | |
| Gear score and item level when you point at a player | **TacoTip**. In the character window **OneForAll** shows the same score. | `/tacotip`, or set TacoTip to Not used. |
| Flight times | **OneForAll** shows them, so Legwork's own line stays quiet | |
| Selling grey items, repairing, accepting and handing in your guide's quests | **Nobody**, until you switch it on | Tick it in the kick icon's list, or ask your AI. Polestar's extras include some of these. |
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

The change takes effect the next time you press Load my plan, and the game says in chat what changed. Everything can be changed back on the **Settings** page (under More) in game. The AI changes Legwork's own switches and which addons Legwork uses; other addons' own options stay theirs (`/polestar`, `/pathlab`, `/lfg`, `/ofa`, `/tacotip`).

### The addons Legwork comes with

| Addon | By | What it does for you |
| --- | --- | --- |
| [**QuestieDB**](https://www.curseforge.com/wow/addons/questiedb) | The Questie team | Quest, NPC, item and drop data for every plan. Data only: nothing shows in game. If you use **Questie** itself you have it already, and Legwork reads yours. |
| [**OneForAll - Forever**](https://www.curseforge.com/wow/addons/oneforall-forever) | Smoergi | Its ready-made guides (dungeon keys, attunements, class quests, quest chains) are what **Guide me** builds from. |
| [**Polestar**](https://www.curseforge.com/wow/addons/polestar) | The Polestar authors | Plays every Legwork guide: the steps, the arrow, the map pins and the ticking. Its item database gives gear plans full item stats and drop chances. |
| [**Dungeon Maps Navigation**](https://www.curseforge.com/wow/addons/dungeon-maps-navigation) | Stiven_RS, maps of the new dungeons by Santiago Reyes | A map of every dungeon with its bosses and loot; inside a dungeon it opens with M. |
| [**LFG Forever**](https://www.curseforge.com/wow/addons/lfg-forever) | Artefius | Finds dungeon and raid groups: filters by role, class and level on the game's own Group Finder, and a raid manager. `/lfg` opens it. |
| [**PathLab**](https://www.curseforge.com/wow/addons/pathlab) | JomDarbert | Finds the way to where you're going and draws it on your map and minimap. `/pathlab` opens it. |
| [**TacoTip**](https://www.curseforge.com/wow/addons/tacotip-gearscore) | AcidBomb, based on kebabstorm's TacoTip | Gear score, item level and talents in the tooltip when you point at a player. `/tacotip` opens its settings. |

Optional, not included: [**Auctionator**](https://www.curseforge.com/wow/addons/auctionator) (your own auction prices, needed for gold plans), [**RestedXP Guides**](https://www.curseforge.com/wow/addons/restedxp-guide) (real flight times for travel steps; without it they are learned as you fly), and [**BigWigs**](https://www.curseforge.com/wow/addons/big-wigs) or [**DBM**](https://www.curseforge.com/wow/addons/deadly-boss-mods) for boss fights. Legwork plans the route through a dungeon, not the fight.

**Each one is its author's own release, unchanged.** Legwork carries the zips exactly as their authors published them, licence files included (`dist/companions/`, with versions and checksums in `connector/companions.json`). When your AI app starts and one isn't in your AddOns folder, the connector downloads its zip from this repository, checks it against its checksum, and unpacks it next to Legwork; the game then tells you to restart once. A copy you installed yourself (CurseForge or by hand) is never touched, never updated and never replaced. **If one goes missing, Legwork puts it back**: while your AI app is open it keeps checking, repairs a copy of its own that lost files, and tries a failed download again. To do without one, set it to Not used (below); deleting its folder isn't enough. **Settings > Install the addons Legwork comes with** switches all of it off.

All seven are their authors' work, not Legwork's, and none of their code is inside Legwork's own files: Legwork reads their data from your AddOns folder and talks to Polestar and PathLab through their public APIs. Polestar is GPL-3.0, OneForAll - Forever is GPL-3.0-or-later, and LFG Forever is GPL-3.0. TacoTip is MIT. QuestieDB is included under the GPL-3.0 terms its licence file gives for copying. Dungeon Maps Navigation and PathLab are all rights reserved and are included with their authors' permission; they are not under Legwork's licence. Thank you to the Questie team, Smoergi, the Polestar authors, Stiven_RS, Santiago Reyes (Atlas de Azeroth Forever), Artefius, JomDarbert, AcidBomb and kebabstorm. Details: [THIRD_PARTY.md](THIRD_PARTY.md).

Legwork's copies are the versions it was tested with, and they update when a new Legwork carries newer ones. For an author's newest release, install that addon from CurseForge: from then on that copy is yours and Legwork leaves it alone.

### PathLab and Polestar: one route, not two

Polestar draws route lines to your guide's step. PathLab, left to itself, follows the same guide and draws its own, so the way would be drawn twice. Legwork settles it with one default:

- **Polestar plays your guide (the default): Polestar draws the way, and PathLab doesn't follow the guide.** Neither addon has a command for this, so Legwork switches PathLab's own option **Follow guides** off, once, and says so in chat. PathLab still goes where you send it (its click keys on the map, `/pathlab`), but no longer follows map pins or other guide addons. It only does it while you have never touched that option yourself: tick **Follow guides** in PathLab and Legwork leaves it. **Settings > One route with Polestar and PathLab** switches the default off and puts the option back.
- **Rather have PathLab draw it?** The **Sets** tab has the line **One route: Polestar draws the way to your step**, with **Use PathLab's**. One click puts PathLab's **Follow guides** back and opens Polestar's settings on **Route lines** for you to untick (Legwork never writes Polestar's settings). Until you have, Sets says both draw, with a click to go back.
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

Download [**Legwork-addon.zip**](https://github.com/kentarororo/legwork/raw/main/dist/Legwork-addon.zip), unzip it and move the `Legwork` folder into your Forever AddOns folder:

- **Windows:** `C:\Program Files (x86)\World of Warcraft\_forever_\Interface\AddOns\`
- **Mac:** `/Applications/World of Warcraft/_forever_/Interface/AddOns/`

</details>

### Don't want one of them? Set it to Not used

Every addon on Legwork's Home is your choice. **Right-click its tile** (or click its line under **Settings > Addons Legwork uses**) and Legwork stops using it: the tile leaves Home, Legwork stops reminding you about it, and the connector neither installs it nor builds from it. Nothing is deleted, and the addon itself isn't switched off (**Sets** (under More) does that). A click on the same Settings line brings it back.

| Set to Not used | What Legwork does instead |
| --- | --- |
| **Polestar** | Your guides show on **Legwork's own step card**: the step you're on, where it is, **Done**, **Skip** and **Find a group**, with Legwork's own arrow next to it. The Guides tab lists every step; click one to tick it. Polestar is no longer asked for. |
| **OneForAll - Forever** | Guide me builds from QuestieDB's quest chains alone. OneForAll is no longer asked for or installed. |
| **Dungeon Maps**, **LFG Forever**, **PathLab**, **TacoTip** | Legwork doesn't install or update it. Find a group puts a looking-for-group line in your chat box instead of opening LFG Forever, and no steps are handed to PathLab. |
| **QuestieDB** | Can't be set to Not used: every plan is built from its data. It shows nothing in game. |
| Any other addon | Its tile is hidden from Home. |

### Find a group

When the next steps of your guide need other players (a dungeon, a boss, a group quest), a **Find a group** button appears on Home's guide card, and on Legwork's step card if you use it. It opens **LFG Forever** and tells you which dungeon to look for there. `/lw group` does the same.

## Use it with ChatGPT, Codex, Gemini or any MCP app

Legwork's connector is a standard [MCP](https://modelcontextprotocol.io) server. Any AI app that can run a **local (stdio) MCP server** can use it, with the same tools as in Claude. No Claude account or paid plan needed.

**One line installs it**, with the addons Legwork works with. Paste this into a terminal:

- **Mac or Linux** (Terminal):
  ```sh
  curl -fsSL https://raw.githubusercontent.com/kentarororo/legwork/main/install.sh | sh
  ```
- **Windows** (PowerShell, from the Start menu):
  ```powershell
  irm https://raw.githubusercontent.com/kentarororo/legwork/main/install.ps1 | iex
  ```

It installs Node.js if you don't have it (Homebrew on a Mac, winget on Windows), downloads Legwork from this page and checks it against the SHA-256 in [`dist/latest.json`](dist/latest.json), puts the Legwork addon into your AddOns folder, and adds Legwork to every AI app it finds: **Codex, ChatGPT desktop, Antigravity, Gemini CLI, Cursor, VS Code, Devin and LM Studio**. It backs up each config file before it changes it, and only adds or updates the `legwork` entry. Restart your AI app afterwards.

The installer also asks for what Legwork needs, there and then. If the game folder can't be written to, it says what to switch on. For Codex, ChatGPT desktop and Gemini CLI it asks whether Legwork's own tools may run without a question each time (the default is no); for the other apps it says which answer to pick when they ask. Choices you made for Legwork in those apps are kept when you update.

Game somewhere unusual? Run it with the folder: Mac/Linux `... | sh -s -- --wow "/path/to/World of Warcraft"`, Windows `$env:LEGWORK_WOW_PATH="D:\Games\World of Warcraft"` before the line.

Or just ask your AI agent (Codex, Cursor, Claude Code and others that can run commands): *"Install Legwork from github.com/kentarororo/legwork"*. It follows [AGENTS.md](AGENTS.md).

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

1. Download [legwork.mcpb](https://github.com/kentarororo/legwork/raw/main/dist/legwork.mcpb), rename it to `legwork.zip` and unzip it to a folder you'll keep, e.g. `~/legwork`. Everything it needs is inside (no `npm install`).
2. In your AI app, add a local MCP server: command `node`, argument `/full/path/to/legwork/start.mjs`. Only if the game isn't in the usual folder, add the environment variable `LEGWORK_WOW_PATH=/path/to/World of Warcraft`.
3. Restart the app and check it lists the Legwork tools (`get_character`, `resolve_goal`, `save_plan`, ...).

Or run `node /full/path/to/legwork/start.mjs setup` once: it does the AddOns folder and the app configs like the installer does.

</details>

**What to say.** Claude desktop has built-in Replan and What next prompts; in other apps just type it:

- *"Use Legwork. My character wants to run Blackmaw Hold. What do I need first? Save the plan."*
- *"Use Legwork: what should I do next?"*
- *"Use Legwork: my plan is off, redo it from where I am now."*
- *"Run the Legwork doctor."* if anything fails.

The connector sends the AI its own instructions when it connects. If your app ignores them (it answers without calling the Legwork tools, or doesn't save the plan), paste [docs/AGENT-INSTRUCTIONS.md](docs/AGENT-INSTRUCTIONS.md) into its custom instructions, system prompt or `AGENTS.md`. Then press **Load my plan** in game and the plan opens in Polestar. Models that handle tool calls well (GPT-5 class, Gemini Pro, Claude) do best; small local models can lose track of long quest chains.

Full walkthrough with troubleshooting: [docs/GUIDE.md](docs/GUIDE.md).

## Use

### Get a guide

There are two ways, and both end in Polestar.

![Home: your guide, What next?, Hand in, Guide me and every addon as a button](docs/img/home.png)

**Home** is the first thing the Legwork window shows: where you are, the guide you're on with a **Play in Polestar** button, **What next?** and **Hand in** buttons, a Guide me box, and a button for every addon you use. Click an addon's button to open it; if it's switched off, one click switches it on (one loading screen); the ones Legwork comes with but can't find say how they come back. Those come first, then any other addon that sits in the game's addon menu under the minimap.

**Guide me, in game, no AI.** Click the kick icon, then **My guides**. On **Home**, type what you want, such as "Onyxia attunement", "scholo key" or "Rhok'delar", and press Enter. You can also type `/lw guide Onyxia attunement` in chat.

1. The game saves your goal with one loading screen.
2. The connector builds the guide from **OneForAll** first, then **Questie**: the chain in order, for your faction, class and race. Your AI app only has to be open in the background; no AI is used.
3. A few seconds later, press **Load my plan**. The guide opens in Polestar.

If neither knows the goal, the tab says so. Ask your AI app instead: it can look it up online. In a dungeon or a fight the goal waits, with no loading screen, until you're out and press Load my plan.

**Ask your AI app.** For anything else ("what should I do next?", "where does Black Lotus drop?", "follow my RestedXP guide"):

1. Ask in your own words. Every answer starts from your last save: place, quest log, finished quests, gear and bags. The app saves the plan.
2. Press **Load my plan** in game. The plan opens in Polestar.

**It remembers how you play.** Say "I only have an hour in the evening" or "I'm after Rhok'delar", and your AI keeps it as one line in a plain text file on your computer (`memory.md` in Legwork's folder). Every new chat, in any AI app, starts from it, together with what you did the last few days. Read it, change it, or say "forget that".

**Without a loading screen (new, on trial).** **Load my plan** first looks for the plan in one of five tiny helper addons (Legwork live slot 1 to 5), which the game can load while you play. If there is nothing new there, you get the usual short loading screen, which also saves your character. Ask your AI to *"test live delivery"* to see whether it works on your computer.

In Claude desktop, the **What next**, **Research a bigger goal**, **Replan**, **Gear**, **Gold**, **Dungeon**, **Review my rotation** and **Send feedback** prompts do the asking for you. "Guide me to the Onyxia attunement" in any AI app uses the same OneForAll guide as the game.

**Bigger goals are researched first.** For pre-BiS gear, a reputation, a profession or several goals in one trip, the AI has no ready-made guide, so the connector makes it do the homework. It first asks for a **research brief**: what Legwork already knows about the goal for your character, the questions that kind of goal needs answered, and which tool answers each. When it saves the plan, the connector **reviews it against the game's data** and refuses a plan that wouldn't play: a quest your character can't take, a quest whose earlier quest isn't done or in the plan, an NPC who won't talk to you yet, steps that would all wait for a click, or a plan that doesn't say where its steps came from. The AI gets the fix for each problem and tries again. See [How Legwork keeps the AI honest](docs/HARNESS.md).

Your plans are listed on the **Guides** tab. Click one to play it in Polestar. A plan you asked for that's waiting behind the current one starts by itself when that one is done, and a side question ("where does X drop?") waits there instead of replacing your plan.

### Playing a guide in Polestar

![Legwork hands the guide to Polestar](docs/img/how.png)

Out of the box every guide plays in Polestar, the same way Polestar's own guides do, and Legwork shows no tracker or arrow of its own next to it (its own step card and arrow only appear when you set Polestar to Not used). Type `/polestar` to show or hide it.

- **Where it is:** Legwork guides sit in Polestar's guide list under **Legwork**, named after your goal. Your 16 newest plans are there each time you log in; clicking a plan on Legwork's Guides tab (or Play in Polestar on Home) plays it, and picking a Legwork guide in Polestar makes it Legwork's current plan too.
- **Ticking:** Polestar ticks each step as you pick up, complete and hand in quests, loot, kill, reach a level, skill or reputation, set your Hearthstone, open a vendor or trainer, and fly. A step Polestar can't check by itself (a plain instruction like "Talk to the guard") shows as a task you tick in Polestar.
- **Arrow and map pins:** Polestar's arrow points at each stop and its pins mark them on the map. The points come from Questie's Forever data, so they are also right on the four maps Forever redrew.
- **Reputation and order:** plans put a "Get to Neutral" step first when a faction's NPCs won't talk to you yet, with the quickest quests for it, and follow your RestedXP guide or any list of quests in the order you gave (`plan_from_quests`).
- **Change or redo a plan:** tell your AI app ("my plan is off, redo it from here", "skip the Timbermaw part"), then press Load my plan.
- **Guides keep working with your AI app closed.** The app only needs to be open to make a new plan, Guide me included.
- **Without Polestar** (not installed, switched off, or too old), Legwork says so in chat and in its window and keeps your plans for when it's back.

Something wrong with a Legwork guide in Polestar? Tell us on [Legwork's GitHub](https://github.com/kentarororo/legwork/issues), not Polestar's: Legwork builds those guides.

### Questions

Legwork doesn't answer questions inside the game. Ask in your AI app ("what gear should I chase?", "brief me on Scholomance"), then press **Load my plan** to load any plan it saved.

### The window

The Legwork window has three tabs: **Home** (your guide, What next?, Hand in, Guide me and a button for every addon), **Guides** (all your plans) and **More** (What's on, **Sets**: which addons are on and your saved combinations, and **Settings**). Two ways in: the **kick icon by the minimap** opens the list of what's on, with **My guides** at the bottom (right-click loads your plan), and the **Legwork button on top of the Escape menu** opens the window straight away. The kick icon is also in the game's addon menu under the minimap, even if another addon hides minimap buttons, and on your screen if you tick it (drag it anywhere; it glows when there's an update). In the window, **What's on** goes back to the list.

You never need a chat command. If you like them: `/lw` opens the Legwork window, `/lw guide <goal>` runs Guide me, `/lw next` builds a **What next?** guide (your finished hand-ins, the quests in your log and a few you can pick up nearby, with no AI), `/lw play <name>` plays one of your plans, `/lw group` finds a group for the dungeon your guide is heading to, `/lw calm` and `/lw full` set how much is on your screen, `/lw sync` saves and loads, `/lw check` says which addons Legwork found, `/lw note <text>` adds a note to your play log, and `/lw lfg` puts a group line in your chat box (not sent; you pick the channel). Skipping and ticking steps by hand happen in Polestar (or, with Polestar set to Not used, on Legwork's step card and with `/lw skip`).

### Gear upgrades

Ask your AI app "what gear upgrades can I get?". It compares items against what you wear, using stat weights for your role, and lists the best ones you can get soon with the easiest way to get each: a quest reward, a vendor, a world drop with its chance, or a dungeon boss. Better pieces already in your bags or bank come first. Save them as a plan and each one ticks when it's in your bags or on you.

- **Role:** worked out from your class and where your talent points are. Change it in **Settings > Role** (Tank, Healer, Melee Strength, Melee Agility, Ranged, Caster).
- **Item stats** come from the game itself (Legwork looks up the items your AI asks about, a few at a time) or from Polestar if you have it. The first time, without Polestar, the list fills in after one more loading screen.
- Weights are sensible defaults for levelling, not a theorycraft sim.

### Dungeon brief and route

Ask your AI app "brief me on Scarlet Monastery", or name the part you're running: "Stratholme undead", "SM library", "Dire Maul north". You get:

- whether your level fits, and the dungeon quests to pick up first (with their chains);
- the route inside as the bosses in order, with each quest objective placed right after the boss it needs;
- which drops are upgrades for you, per boss, leaving out what you already own;
- hand-ins after, and a "Come back at level N" leg for quests you can't take yet.

Inside the dungeon Polestar ticks each boss step when that boss dies and shows the next one. Boss order comes from the game client's own tables (as listed by ForeverDB) for the dungeons it knows; for the newest Forever dungeons it falls back to the elites your quests need, and says the order may differ.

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
- **New versions:** once a day the connector asks GitHub for Legwork's newest version number. When there's a newer one, the connector downloads it by itself (**Download updates by itself** in Settings, on unless you switch it off) and the game says at login: restart your AI app, then the game. With the switch off, Legwork says so in chat at every login instead: ask your AI app to **"update Legwork from github.com/kentarororo/legwork"**. Either way the `update_legwork` tool (or the same code running by itself) downloads `dist/legwork.mcpb` from GitHub, checks it against the SHA-256 in [`dist/latest.json`](dist/latest.json) and unpacks it into Legwork's own folder (`~/Library/Application Support/Legwork` on a Mac, `%APPDATA%\Legwork` on Windows); restart your AI app and the game once and the new version runs. If a new version fails to start twice, the one you installed runs again. No AI app to hand? Run the install line again (it works without any MCP tools), or drag the new `legwork.mcpb` onto Claude's Extensions page. **Tell me when a new Legwork is out** in Settings (or `LEGWORK_NO_UPDATE_CHECK=1`) stops the daily check.
- **Addon updates come with the connector:** the connector installs the addon that matches it into your AddOns folder when it starts (it never touches `Legwork_Inbox`, where your plans live). Quit and start the game once afterwards; the Legwork window says "Legwork updated: quit and restart the game" until you do. If you installed Legwork through CurseForge, Wago or WoWInterface, the connector leaves the addon folder to that app. Set `LEGWORK_NO_ADDON_INSTALL` to turn this off.
- **Mismatched versions:** if the addon and the connector still differ, Legwork says so in game and in the doctor.

### Quiet helpers

Small chores that the big quality-of-life addons made popular, written from scratch for Legwork. Each is one switch at the top of **Settings** (under More), says what it did in one chat line at most, and opens no window.

| Helper | What it does | Starts |
| --- | --- | --- |
| Sell grey items at vendors | Sells the grey items in your bags when you open a vendor, and says what you got. Only grey items, only to a vendor. | Off |
| Repair at vendors | Repairs with your own coin (never the guild bank's) and says what it cost. | Off |
| Accept and hand in my guide's quests | At a quest giver, accepts and hands in the quests of the guide you're playing, and no others. A reward with a choice is always yours to pick. | Off |
| Say how long a flight takes | One line when you take off, from the time your own last flight on that route took. | On |
| Tell me when loot is on my gear list | One line when an item from your Gear upgrades list drops or comes up for a roll. Legwork never rolls for you. | On |

Hold **Shift** while you open a vendor or talk to a quest giver to skip the helper that once. None of them moves your character, casts, picks a target or deletes anything.

### Settings

Every feature can be switched off on **Settings** (under More): the quiet helpers above, stepping aside for other addons, flight and Hearthstone steps, flight recording, item stat lookups, loot and recipe recording, the play log, combat logging in instances, the update check, downloading updates by itself, the calm screen and what follows it, installing the addons Legwork comes with, and the Legwork buttons (screen, Escape menu, minimap). The warning about a missing required addon can't be switched off. Settings are shared by all your characters; the gear role is per character.

### Getting around: flights, Hearthstone, boats

Legwork adds travel steps only where they beat going over land: **"Fly from Crossroads to Splintertree Post"**, **"Use your Hearthstone"**, or **"Travel to Kalimdor (boat or zeppelin)"**. Polestar's arrow points at the flight master you leave from, and Polestar ticks the step once you've flown.

- **Open any flight map once** after installing (talk to a flight master), then press Load my plan. That records every flight point and which ones you know. Until then, flights are estimated from Questie's flight masters where it can tell them apart.
- **Flight times get real as you fly:** each flight you take is timed and used next time. If you have **RestedXP Guides** installed, Legwork also reads its flight times from your install.
- It compares flying, riding (your Riding skill sets the speed) and your Hearthstone (only when it's off cooldown and lands near the next stop), and picks the quickest. Times are estimates.

### Help improve Legwork

Legwork keeps a small play log on your computer: which steps of your plan ticked and how long each took, your syncs and your notes. Nothing is sent anywhere.

- Something wrong with a step? Type **`/lw note <what went wrong>`** in game, e.g. `/lw note the NPC isn't here`.
- When you want to send it, ask your AI for a **"Legwork feedback report"** (Claude desktop: the **Send feedback** prompt). It shows the steps worth a look, saves the report to `WTF/Legwork-feedback.md` and gives you a link to [open a feedback issue](https://github.com/kentarororo/legwork/issues/new?template=plan-feedback.yml). The report leaves out your character's name and realm; read it before you post it.

## How it works

Addons can't use the internet or read files while the game runs, so Legwork uses the two moments WoW touches the disk:

- **Your snapshot is written** to `WTF/Account/<account>/SavedVariables/Legwork.lua` on every reload and logout: level, position, completed quests, quest log, bags, gear, talents, reputations, skills, known flight points, the world map's geometry, and what you've recorded for gold plans (loot per mob, recipes) and dungeon plans (boss kills). The addon refreshes it after hand-ins, level-ups and zone changes, so it's never older than your last logout.
- **Plans are read** from `Interface/AddOns/Legwork_Inbox/Inbox.lua`, an addon file the game loads fresh on each reload. Plans never go into SavedVariables, because the game overwrites those on reload. Settings you asked your AI to change travel the same way and are applied once.

Before a plan is written there it passes two checks. The **review** holds a plan the AI wrote against the game's data. The **fit check** holds every plan, Legwork's own included, against the tool that will play it for you (Polestar, or Legwork's step card): which steps that tool can tick by itself, which would wait for a click, and what it needs filled in to tick them. [docs/HARNESS.md](docs/HARNESS.md) explains both.

The planner follows prerequisite chains, starts the route where you stand and keeps each zone together, uses the flight points you know, puts quests you can't take yet in a "Come back at level N" leg, folds finished quests whose hand-in is on the way into the route, uses Questie's drop rates and its per-faction corrections, and leaves out quests your reputation still blocks.

Legwork sends nothing anywhere by itself. It fetches only its own files from this repository on GitHub: its version number once a day, its updates, and the addons it comes with (**Settings > Tell me when a new Legwork is out**, **Install the addons Legwork comes with**, or `LEGWORK_NO_UPDATE_CHECK=1` turn that off). What your AI app sees, it sends to its AI provider: see the privacy note at the top.

OneForAll's guides are read from your own install in a locked-down Lua sandbox: only plain table code runs (no files, no programs, no network), and a file that runs too long is stopped.

## What's here

| Folder | What it is |
| --- | --- |
| `addon/Legwork` | The in-game addon (Lua): snapshot, plan state, the hand-off to Polestar (`Polestar.lua`), the Legwork window and settings, loot/recipe/boss recording, the quiet helpers (`Helpers.lua`), the overlap check (`Overlap.lua`), who does each job and the settings your AI asked for (`Setup.lua`), the calm screen (`Screen.lua`) |
| `addon/Legwork_Inbox` | Where plans live. The extension creates it for you; it's here for reference |
| `connector/` | The connector: a Node MCP server, packaged for Claude desktop as `legwork.mcpb` and runnable by any MCP app. Reads Questie's Forever database and your snapshot, writes plans. `src/harness.mjs` holds the research brief and the review of AI-written plans, `src/fit.mjs` the fit check every plan passes ([docs/HARNESS.md](docs/HARNESS.md)) |
| `harness/` | Lua 5.1 mock of the WoW API, and the addon's tests |
| `scripts/build.mjs` | Builds `dist/` |
| `install.sh`, `install.ps1` | The one-line installers for Mac/Linux and Windows; they download `dist/legwork.mcpb` and run `start.mjs setup` (`connector/src/setup.mjs`) |
| `connector/companions.json`, `dist/companions/` | The addons Legwork comes with, each its author's own release, unchanged (QuestieDB, OneForAll - Forever, Polestar, Dungeon Maps Navigation, LFG Forever, PathLab, TacoTip), and the list with their versions, licences and checksums |
| `AGENTS.md` | Install and update steps for AI agents |

## Build and test

```sh
cd connector && npm install
npm test                      # planner, install and version tests (invented data, no Questie rows)
npm run test:lua              # the addon against a mocked game and a stand-in for Polestar's API (needs lua5.1)
LEGWORK_TEST_POLESTAR_SRC=".../AddOns/Polestar" npm run test:lua   # also check every guide with Polestar's own validator
LEGWORK_TEST_WOW="/Applications/World of Warcraft" npm test   # also end-to-end on your real Questie data
LEGWORK_TEST_POLESTAR=".../AddOns/Polestar_ItemDB" LEGWORK_TEST_WOW=... npm test   # and with Polestar item stats
node ../scripts/build.mjs     # dist/Legwork-addon.zip and dist/legwork.mcpb
```

The version lives in `connector/src/version.mjs`; the build refuses to run if `manifest.json`, `package.json` or `Legwork.toc` disagree.

## Known gaps

- Almost nothing from 0.20.0 on has been played in the real game yet (one dungeon run on 22 Dec 2026): the step card, the helpers, the overlap check, the fit check, the calm screen, the list of what's on and the first-run install of the seven addons are tested against a mocked game and the addons' real files only.
- The addons Legwork comes with are pinned to the versions it was tested with. An author's newer release reaches you when a new Legwork carries it, or straight away from CurseForge.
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

- **Asked through the addon's own chat command**, the same as you typing it, when you tick its line or once when Legwork starts small: `/polestar lite` and `/polestar full`, `/pathlab services`, and `/dnav overlay` (only when you tick or untick the map inside dungeons).
- **PathLab's Follow guides**, once, and only if you never set it ([why](#pathlab-and-polestar-one-route-not-two)).
- **Whole addons on or off** for this character, only from your click: the same tick as the game's own AddOns list.
- **TacoTip's starting settings**, only for a player who has never run TacoTip: gear score, item level and talents on, the rest of its extras off. A player who has used TacoTip keeps every setting.
- **Minimap buttons** of four addons are hidden until you tick them. Nothing is saved for it.

## Changelog

- **0.29.1** (25 Dec 2026): **Legwork uses the game folder you name.** On a first install, a QuestieDB copy in another folder (a second game install, or an old download) could win, and the addons landed there without a word. The live-loading folders are now made by the installer too, so one game restart is enough, and its last line says what to do next.
- **0.29.0** (25 Dec 2026): **what exists now works, and a first try at plans without a loading screen.** (1) **Dungeon guides you can finish.** About 25 of them had a step that couldn't be done yet, such as a quest that only opens after the run (Stratholme, step 2). Those now wait in a "Next run" part, wings stay apart, and the five newest dungeons and Hyjal Summit get the right bosses. (2) **Your AI sees more:** gear by slot, bags by name, talents, XP and reputations, instead of counts. (3) **It remembers how you play**, in one plain text file on your computer that every AI app with Legwork reads, plus what you did the last few days. Say "forget that" and it's gone. (4) **Load my plan** replaces Sync, everywhere. It first looks for your plan in five tiny helper addons, which needs no loading screen; if there's nothing new there, you get the usual short one. This part is on trial: "test live delivery" tells you if it works for you. (5) **PathLab is on for everyone** until you untick it, and the first list has two buttons: Just my guide, My guide and helpers. (6) **Updates can't get stuck:** they no longer need QuestieDB to be there, survive slow lines and a wrong clock, keep the last good version, and never put an older addon over a newer one. Hotfix versions with a fourth number arrive too. (7) **Ready for patch 1.60.2.** If the game calls an addon out of date after a patch, Legwork names it and says which box to tick. (8) The installer also finds Antigravity and Devin (Windsurf's new name), and Claude no longer insists on a folder when the game is in the usual place. (9) Gone: tiles for addons you never asked for, promises of tabs that don't exist, and a rule book so long that some AI apps cut it off; the advice for each tool now comes with its answer. Tested outside the game; the real-game check is next.
- **0.28.1** (24 Dec 2026): **TacoTip and LFG Forever come inside the Legwork file**, so they need no download. The bigger addons do, and GitHub sometimes refuses downloads for a while ("too many requests"): Legwork now tries GitHub's second route and then again after a pause, instead of leaving the addon out until later.
- **0.28.0** (24 Dec 2026): **every addon is there, and stays there.** Players missed TacoTip and other addons with no word why. (1) Legwork checks its seven addons when your AI app starts, after every Sync and while the app is open, and **installs what's missing without asking**. A deleted folder, a cleared AddOns folder or a new game folder no longer counts as "the player doesn't want it": only **Not used** does. (2) A copy of Legwork's own that lost files is repaired, and an addon only appears once it is complete. Half a copy left by an older version is moved aside as `<name>.old`, not deleted. (3) The addons Legwork needs come first, then the smallest first, so TacoTip no longer waits behind PathLab's 115 MB. A failed download is tried again after 1, 5, 15 and then every 30 minutes, and your AI tells you. (4) In the kick icon's list, every addon keeps its line and says where it stands. Your own copies are still never touched.
- **0.27.0** (24 Dec 2026): **Legwork asks for what it needs, right away.** Players who hadn't allowed the game folder or Legwork's tools got half an assistant and no word why. (1) Claude's install screen now asks for your World of Warcraft folder. (2) When it starts, Legwork tests that it can save in that folder. If it can't, the first thing your AI says is what to switch on, for your app and for Windows or Mac; say "done" and everything that waited goes in, with no restart. (3) New tool `connect_game` ("connect Legwork to my game"); you can also just tell your AI where the game is, and it remembers. (4) The first answer in each app says how to stop it asking before every step, and the one-line installer asks you too. (5) Every tool now says whether it only reads, so apps that look at that ask less. (6) Legwork looks for the game on more drives, and updating no longer wipes the "always allow" you gave it in Codex.
- **0.26.0** (24 Dec 2026): **tick what you want, nothing to type.** Players shouldn't have to know commands. (1) The first time you log in, one small list asks **What do you want on?**: three buttons (Just my guide, A few helpers, Everything) and twelve plain lines with a tick each. It opens once, never in a fight or a dungeon. (2) **The kick icon opens the same list** (by the minimap, in the addon menu, and on your screen if you tick it); **My guides** at the bottom opens the Legwork window. (3) What **Calm screen** did in one go now has a tick for each part: Polestar's extras, PathLab's travel buttons, the other addons' minimap buttons, the dungeon overlay. OneForAll, TacoTip, LFG Forever and Polestar's guide window go on or off there too, with one loading screen from **Done**. (4) Chat lines and help texts point at the kick icon instead of commands. The old commands still work. None of this has run in the real game yet.
- **0.25.0** (24 Dec 2026): **a calm screen, and gear score.** (1) **Calm screen**, on by default: players said the kit put too much on screen, so it now starts with your guide, its arrow and one Legwork button. Polestar is asked for its own Lite Mode, PathLab's services panel closes, four minimap buttons hide, Dungeon Maps' overlay waits for Shift+M (0.24.1 switched it on by itself; that is undone, once), and Legwork's own boot button leaves the screen unless you had placed it. `/lw full` brings everything back. The Sets tab has a line that switches OneForAll's extras off in game while its guides keep working. (2) **TacoTip** by AcidBomb (after kebabstorm's; MIT) comes with Legwork: gear score, item level and talents when you point at a player, with its other extras off for a first-time player. (3) **Arrows on the four redrawn maps** (Mulgore, Eastern Plaguelands, Redridge, Stormwind) point at the right spot: QuestieDB's points were already on Forever's maps and were being moved a second time. (4) **Combat logs from Forever** (#4): names with more than one part, the longer unit block, glancing blows, summoned creatures kept apart from your pet, mana by spell, and buttons you could have pressed more often. (5) **From play sessions** (#5): Auctionator's prices in its newer split format, Stratholme by side, weekly quests and their items inside a dungeon, "In Dreams" handed in at the tower, gear you already own listed first, a two-hander weighed against both hands, weapon skills and talents in the snapshot, and a guide's next stop no longer called far away when you stand in the same place. None of this has run in the real game yet.
- **0.24.1** (23 Dec 2026): **the dungeon map shows up by itself.** First report from the real game: a player walked into Stratholme and saw nothing new, because Dungeon Maps Navigation keeps its overlay map off until you find its key. Now, the first time you walk into a dungeon or raid it has a map for, Legwork asks it for the overlay (with the addon's own `/dnav overlay`) and one chat line names the keys: Shift+M hides and shows the overlay, your map key opens the full map with bosses and loot. It happens once, never in combat, and Dungeon Maps remembers how you leave it. Where the game gives addons no position inside dungeons, the line only names the map key. New switch: **Show the dungeon map at my first dungeon**. `/lw check` now names the keys under **Who does what**, and your AI knows which window is which inside a dungeon (Dungeon Maps' map, OneForAll's Dungeon tracker with the dungeon's quests, your guide).
- **0.24.0** (22 Dec 2026): **one file, one setup, and an AI that can tune it.** (1) The one `legwork.mcpb` (or the one install line) now installs every addon Legwork works with when you don't have it: QuestieDB 1.1.16, OneForAll - Forever 6.19.1 and Polestar 0.5.1 join Dungeon Maps Navigation, LFG Forever and PathLab. Each is its author's own release, unchanged, checked against its checksum; a copy you installed yourself is never touched. The first start downloads about 250 MB, and Legwork's first answer waits for it. Questie itself is no longer asked for: Legwork only ever read QuestieDB. (2) **Every plan is fitted to the tool that plays it for you.** Plans Legwork builds itself and plans your AI writes both pass a fit check: Polestar, or Legwork's own step card if you set Polestar to Not used. A step that is one line of a quest ("kill 8 furbolgs") now carries what that line is about, so Polestar ticks it instead of waiting for a click; a reputation step carries the faction's name. Each saved plan says where it plays, how many steps tick by themselves there and which wait for a click, and a hand-written plan where a third of the steps would stall in your tool is sent back to the AI. (3) **Who does what.** Out of the box each job has one owner (table above), OneForAll's own switches are read so Legwork's helpers step aside for the ones you use, `/lw check` prints the list, and the snapshot carries it so your AI can see it. (4) **Ask your AI to change it:** the new `settings` tool lists every switch and changes Legwork's switches, which addons it uses and your gear role; the change lands at your next Sync and the game says what changed. The README now leads with what Legwork is for. Nothing in this version has run in the real game yet.
- **0.23.1** (22 Dec 2026): **one route by default.** With Polestar playing your guide, Legwork now switches PathLab's own **Follow guides** option off, once, so the way to a step is drawn once (by Polestar) instead of twice. It is the only setting of another addon that Legwork changes, it is never set against a choice you made in PathLab, and it has its own switch (**Settings > One route with Polestar and PathLab**). The Sets tab turns it round in one click (**Use PathLab's**), and its **Keep Polestar's lines** line now does the switching for you.
- **0.23.0** (22 Dec 2026): **PathLab by JomDarbert comes with Legwork** (the connector installs the author's own 2.17.0 release if you don't have it, with his permission; it is a 110 MB download) and has a tile on Home. One route, not two: when Polestar plays your guide, PathLab follows it by itself and Legwork hands it nothing, and because Polestar draws route lines too, Legwork says so once and the Sets tab opens either addon's own switch. With Polestar set to Not used, Legwork hands the place of each step to PathLab through its public API and takes it back when the step changes, and Legwork's arrow hides while PathLab shows its own. New Settings switch **PathLab draws the way to my step**. Another pathfinder next to PathLab is listed on Sets as a job done twice. Legwork reads PathLab's options (0.23.1 adds the one it sets).
- **0.22.0** (22 Dec 2026): **one job, one addon.** Legwork's helpers pause themselves when another addon already does the same job (flight times, selling greys, repairing, quest automation, gear call-outs), and the Sets tab lists every job two or more addons do, with one click to pause an extra one and Resume to bring it back. One Settings switch turns it off. **A stronger harness for the AI:** a new `research_brief` tool tells it what to find out, and with which tool, before it writes a plan for a bigger goal (pre-BiS, reputation, profession, several goals in one trip), and every plan an AI writes is now reviewed against the game's data when it is saved. A plan that wouldn't play (wrong faction's quest, a missing earlier quest, an NPC who won't talk yet, steps that all wait for a click, no sources) is sent back with the fix for each problem instead of reaching the game. [How it works](docs/HARNESS.md).
- **0.21.0** (22 Dec 2026): **quiet helpers** on the Settings tab, each one switch and one chat line, no windows: sell grey items at vendors, repair at vendors, and accept and hand in the quests of the guide you're playing (these three start off; hold Shift to skip one once; a reward with a choice is always left to you), plus a line that says how long a flight takes and a line when loot is on your Gear upgrades list (these two start on). All of it is Legwork's own code: nothing was copied from another addon.
- **0.20.0** (22 Dec 2026): any addon can be set to **Not used** from inside Legwork (right-click its tile on Home, or Settings): its tile goes, Legwork stops asking for it, and the connector neither installs it nor builds from it. With Polestar not used, guides show on Legwork's own step card and arrow, and the Guides tab lists the steps. With OneForAll not used, Guide me builds from Questie alone. New **Find a group** button on guide steps that need a dungeon or a group: it opens LFG Forever and names the dungeon.
- **0.19.0** (22 Dec 2026): LFG Forever by Artefius, the dungeon and raid group finder, comes with Legwork too (the connector installs the author's own 4.0.0 release if you don't have it, with his permission) and has a tile on Home.
- **0.18.0** (22 Dec 2026): Dungeon Maps Navigation by Stiven_RS comes with Legwork (the connector installs the authors' own release if you don't have it, with their permission) and has a tile on Home. A new Sets tab: switch any addon on or off, save what's on as a named set, switch sets with one loading screen, and let Dungeon Maps take over from other dungeon map addons with one click. Guides an AI writes as plain sentences ("Accept X", "Kill 8 Y", "Turn in X") now get their quest's own check, NPC and arrow, so they move on step by step by themselves; steps that would still need a click are returned to the AI with how to fix them.
- **0.17.2** (20 Dec 2026): a big Legwork button on top of the game menu you get with Escape opens Legwork's Home (switch it off in Settings).
- **0.17.1** (20 Dec 2026): the Legwork button, minimap button and addon-menu entry use the Rogue's Kick icon from the game's own files.
- **0.17.0** (20 Dec 2026): the Legwork window opens on **Home**, one dashboard for everything: where you are, the guide you're on (Play in Polestar), **What next?**, **Hand in** (every finished quest in your log, in the quickest order), a Guide me box, and a big button for every addon you use. One click opens an addon, switches on one that's off, or says where to get one you're missing; any addon in the game's addon menu gets a button too. The Legwork button now shows the Rogue's Kick icon, loaded from the game itself.
- **0.16.0** (20 Dec 2026): an **Addons** tab in the Legwork window opens every addon Legwork works with (Polestar, Questie, OneForAll, Auctionator, RestedXP, BigWigs or DBM) and says which are missing or off. **What next?** (on the Guide tab, the Addons tab or `/lw next`) builds a guide from where you stand with no AI: your finished hand-ins, the quests in your log and a few you can pick up nearby. Updates now download by themselves (switch it off in Settings). GitHub runs the tests and both one-line installers, on real Windows and Mac machines, on every push.
- **0.15.3** (20 Dec 2026): a gold L Legwork button on your screen (drag it anywhere; it glows when a new Legwork is out; switch it off in Settings).
- **0.15.2** (20 Dec 2026): Legwork is easier to find in game. The minimap button has its own gold L logo and sits on the rim of Forever's bigger minimap; Legwork is listed in the game's addon menu under the minimap; and the first login says where both are. Polestar has no public way to add a button to its window, so Legwork doesn't touch it.
- **0.15.1** (20 Dec 2026), from a play session ([issue #3](https://github.com/kentarororo/legwork/issues/3)) and friends installing it: steps in Forever's new zones (Hyjal and the others) get Polestar's arrow again; plain steps with a place lead with a "go here" goal so the arrow points there; "Get the X flight path", "Fly to X", "Hearth to X", sell/restock, "Die and respawn" and "Delete X" steps from RestedXP-style lists tick by themselves (labels like "RXP 54:" or "Vizzie:" no longer hide the step); `plan_from_quests` adds the pick-up for quests that start from an item, an object or the same NPC you hand in to, and no longer stops on an objective Questie doesn't list; Guide me fixes typos ("Altarac Valley") and explains that it builds one goal, not a whole levelling guide. New one-line installers for Mac, Linux and Windows set up Codex, Gemini CLI, Cursor, VS Code, Windsurf and LM Studio. Updating: Legwork reminds you at every login to ask your AI app to "update Legwork", which the new `update_legwork` tool does from GitHub.
- **0.15.0** (19 Dec 2026): every guide plays in **Polestar**, which is now required. Legwork hands each plan to Polestar through its public API, so you get Polestar's step list, arrow, map pins and ticking for Guide me and for plans from your AI app. Legwork's own card, arrow and target button are gone; the Legwork window stays for Guide me, your plans and Sync. Steps on the four redrawn maps get their arrow back, because Polestar places them. Without Polestar, Legwork says what to install and keeps your plans.
- **0.14.2** (19 Dec 2026): OneForAll - Forever is required, like Questie. Until both are installed, Legwork warns in chat at every login (no switch silences it), the card says what to install, and Guide me (in game and in your AI app) asks you to install it instead of building a weaker guide. Plans you already have keep running. Clearer README and guide, with new pictures.
- **0.14.1** (19 Dec 2026), from a ten-reviewer audit: Legwork no longer answers questions inside the game. The Ask tab, the timed reloads (the game only reloads from a click, so they never fired), the heartbeat, the Claude Code runner and the API key are gone; ask your AI app, then press Sync. Guide me stays and needs no AI. Ticking fixes: vendor and trainer steps tick when you open the window, for the step on your card only; one flight ticks one flight step; boss steps tick on the game's encounter events instead of the combat log, which Forever blocks for addons. The target button's macro stays under 255 characters and marks with the game's own /tm (solo or leading: skull; in a party: only an unmarked mob; in a raid: none unless you lead or assist). Quest state is read by quest ID; hidden positions count as unknown. OneForAll's files run in a locked-down sandbox, and Guide me understands more names ("dm key", "dalaran sewer key"), follows one race's chain for class quests, keeps OneForAll's notes and adds "Reach level N" steps. Updates are notify-only unless you switch on downloading. With Polestar, its arrow leads while you follow one of its guides. On the four maps Forever redrew, the arrow stays off instead of pointing at the wrong spot. Licence changed to GPL-3.0-only.
- **0.14.0** (19 Dec 2026), rebuilt around OneForAll after playtesting: one way in, **Guide me**. Type a goal on the Guide tab (or `/lw guide <goal>`, or ask your AI app) and the connector builds the steps from OneForAll's guides (dungeon keys, attunements, class quests, special chains), then Questie, with no AI; if neither knows it, your AI app searches online. The Gear, Gold and Dungeon tabs and Up next are gone from the game (your AI app still answers those). Sell, buy, repair and train steps point at the nearest vendor or your class trainer and tick when you close its window; flight steps tick the moment you take off, including plain "Fly to" steps in plans saved by older versions; the arrow shows on every step, pointing at the next place when a step has none.

- **0.13.1** (19 Dec 2026): in-game answers work inside Claude desktop on Windows (issue #2). Claude Code used to start a second copy of the connector, which needs a real Node; inside Claude desktop there isn't one, so Claude Code ran with no Legwork tools and its "no tools" message was saved as the answer. Now Claude Code connects back to the connector that's already running, over 127.0.0.1 with a one-run token, so no Node is needed. A run that never reaches the tools counts as a failure (tried again, then the game says why), and `doctor` with `test_answers` runs Claude Code once to prove it works.
- **0.13.0** (19 Dec 2026), from playtest feedback: TomTom is gone; Legwork's own arrow and the game's map pin do everything. "Fly to X" steps point at the nearest flight master and tick once you're in the air. "Delete <item>" steps (guides do this for quest items) tick when it's gone, and the target button picks the item up for you to drop (the game confirms; Legwork never deletes anything). Typed questions go through Claude Code first, on your Claude plan at no extra cost; an API key is only for players without one. Until something can answer, the Ask tab shows the setup steps instead of a question box, and the window opens on Plans. Claude Code installed while the app runs is picked up within a minute.
- **0.12.0** (19 Dec 2026), from ten simulated players playing out the game-to-AI loop: a heartbeat so the game knows whether your AI app is open, so no loading screen is spent on a question nothing will answer, none during a dungeon run or a fight, and several questions share one reload; honest card text ("Question sent", "Goes out with your next reload", "Saved for when Claude is open"); Up next plans lined up by the connector near the end of each plan and offered at Done with one click, and a waiting plan you asked for starts by itself; side plans (`switch: false`) wait instead of replacing the plan you're on; **Line up next** on the Plans tab; follow-up questions carry your last three questions and the plan on your card; Gear refills as soon as you equip something; "st" and "Sunken Temple" find the Temple of Atal'Hakkar; old version numbers gone from messages.
- **0.11.0** (19 Dec 2026), from ten simulated play sessions and player feedback: Legwork draws its own arrow (points from where you stand, turns as you turn, yards to go, visits every spawn camp nearest first, drops finished objectives' camps, hides in dungeons); TomTom is now only for map pins; the target key finds the step's own mob even when you have something else targeted and skips finished objectives; the Replan button is gone (your AI redoes plans, and plans from a quest list can be rebuilt); Gear, Gold and Dungeon tabs fill themselves each time the game saves; the Gold tab says to install Auctionator instead of waiting; drop sources near the quest win over better rates far away, and rare elites lose to the common mob; Dun Morogh spawns work; Horde characters get the Horde chain for goals like "Drakefire Amulet" and "onyxia attunement", and an other-faction quest says so; short dungeon names ("sm lib", "ubrs", "dm north") and wings; druid and off-hand weapon rules for gear; travel steps to a town tick in the town; fixes a Lua error at login after a reload from the Plans tab.
- **0.10.0** (19 Dec 2026): Legwork updates itself. The connector downloads newer versions from GitHub, checks their checksum and runs them the next time your AI app starts, so this is the last time you drag in a `.mcpb`; a version that fails to start is dropped for the one you installed.
- **0.9.0** (19 Dec 2026): questions typed in the Legwork window are answered by themselves while your AI app is open, through Claude Code (your Claude plan) or an API key, and the reply loads in game about a minute later; Gear, Gold, Dungeon and Replan buttons fill in by themselves with no AI; the Ask tab says when a question couldn't be answered and why; two new switches in Settings.
- **0.8.0** (19 Dec 2026), fixes from the first long play session ([issue #1](https://github.com/kentarororo/legwork/issues/1)): travel and "be somewhere" steps no longer tick early because you're already in the zone; a step that finishes by itself passes the manual and travel steps before it, so one click-to-tick step can't hold up the plan; NPCs who won't talk to you below Neutral (Timbermaw Hold and others) are no longer listed as available, and plans start with a "Get to Neutral" step that says how much rep is missing and the quickest quests for it; `get_character` shows reputations; new checks for one quest objective, where your Hearthstone is set and a reputation level; `plan_from_quests` builds a plan from a list of quests (for following RestedXP or your own order) with targets, arrows and checks on every step; `save_plan` fills in missing targets and arrows from Questie, moves arrows that point at the wrong place, and warns about hand-ins never picked up and NPCs who won't talk to you; kill steps carry every camp the mob spawns in, and the arrow visits them nearest first (rares and patrols are called out); the target button always shows next to the card; the snapshot saves on every reload, so its age is right; the game and the connector agree on which quests are done; the connector restores lost plans and installs the matching addon when it starts.
- **0.7.0** (18 Dec 2026): Ask tab in the Legwork window (type a question in game, the reply comes back to the same window); every planning answer starts from where you are (the connector checks your place, quest log and finished quests on each call, flags a stale snapshot, and `from_here` gives "what now" in one call); the inbox folder is made when the connector starts, and the card walks you through first setup; plainer text and buttons in game; the card sits under the minimap by default; right-click skips a step; the target button no longer clears your target or puts a skull up in a group; the nearby ping fires once per step and never in dungeons; loading screens no longer move your arrow.
- **0.6.1** (18 Dec 2026): rotation review for every role: healing, overhealing, shields and healing per mana for healers; avoidance, crushing blows, damage taken per second and loose enemies for tanks; idle time split into waiting for energy or rage versus idle with enough; best attempt judged by HPS for healers and damage taken for tanks. Legwork ticks Advanced Combat Logging when it turns the log on.
- **0.6.0** (18 Dec 2026): rotation review from the combat log (`combat_review`, Review my rotation prompt): casts per minute, idle global cooldown, auto attack gaps, debuff and buff uptime, damage by ability, deaths, compared with your last and best attempt; combat logging turns itself on in dungeons and raids; daily update check (Legwork's version number on GitHub) shown in game, in the window and by your AI; in-game warning when the addon and connector versions differ.
- **0.5.0** (18 Dec 2026): the Legwork window (Menu button on the card, minimap button, `/lw menu`, key binding) with Plans, Gear, Dungeon, Gold and Settings tabs and Ask buttons; gear upgrades for your role from your real gear (`gear_upgrades`); dungeon brief with boss order, quests slotted after the boss they need, loot for you and bosses that tick when they die (`dungeon_brief`); gold plans from your own Auctionator prices: sell, gather, farm, craft and skill-ups (`gold_plan`), with price age on every answer; switches for every feature; Legwork now builds on Auctionator, Polestar and RestedXP when they're installed (read from your install, never copied).
- **0.4.0** (18 Dec 2026): travel steps (fly between known flight points, Hearthstone, boat or zeppelin) chosen by real flight network, learned flight times (and RestedXP's, if installed), Riding speed and Hearthstone cooldown; target button with a bindable key and a heads-up when a target is in view; local play log, `/lw note`, and a shareable feedback report (`feedback_report` tool, Send feedback prompt, GitHub issue form).
- **0.3.1** (18 Dec 2026): install by dragging the `.mcpb` onto Claude's Extensions page (double-click doesn't work on every Windows install); direct download links and the full Sync, ask, Sync loop in the README; a wrong game-folder setting no longer picks up another install next to it; README covers setup for any MCP app (ChatGPT, Codex, Gemini, Cursor...) and what to type; paste-in agent instructions in `docs/AGENT-INSTRUCTIONS.md`; required and optional addons stated upfront (QuestieDB required, TomTom optional); Legwork warns in chat at login if QuestieDB is missing and tips TomTom once a day; `/lw check`.
- **0.3.0** (18 Dec 2026): plans start where you stand; "Come back at level N" leg for quests you can't take yet; finished quests on the way are added, the rest listed; "hand in my finished quests" goal; repeat quests, item-started quests and quests with no giver handled; drop rates, reputation gates and per-faction corrections from Questie; flight-point travel hints and real zone distances; objective counts and Sync on the card; dungeon entrance ticks itself; closer-step hint; Replan (button, tool and prompts); `/lw lfg`; snapshot refreshes after hand-ins, level-ups and zone changes; a new plan becomes active after Sync; the extension finds the game by itself, creates the inbox, keeps a plan backup and restores it; one version number with a mismatch check; real tests.
- **0.2.0** (18 Dec 2026): tracker card redesign, arrow follows each step automatically and re-points after loading screens, map-pin fallback.
- **0.1.1**: fixed an empty snapshot written during reload.
- **0.1.0** (17 Dec 2026): first build.
