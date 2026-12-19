# Legwork: pick a goal, get every step in game

![Legwork](docs/img/hero.png)

A World of Warcraft: Forever addon plus an AI connector (works with Claude, ChatGPT and any app that runs MCP servers). Pick a goal and Legwork puts every step on a card in game, worked out from your character's real progress and starting from where you stand. The card ticks itself as you play, and an arrow points at each stop.

There are two ways to pick a goal:

- **Guide me, in game:** type "Onyxia attunement", "Scholomance key" or "Rhok'delar" on the Guide tab. The steps come straight from **OneForAll**'s guides (the curated chain for your faction and class), or from Questie, with no AI.
- **Ask your AI app:** "what do I need before Blackmaw Hold?", "hand in my finished quests", "what gear should I chase?", "review my rotation on that last boss". It answers from your real gear, quests, auction prices and combat log, and saves the plan.

Legwork's code is written with AI (Claude, Dec 2026), and your AI app does the planning when you ask it something. Guides picked in game need no AI: they come straight from OneForAll and Questie data.

Legwork is a fan project. It is not made or endorsed by Blizzard Entertainment, or by the authors of Polestar, OneForAll or Questie.

> **Privacy.** Legwork sends nothing anywhere by itself. But when your AI app calls a Legwork tool, the answer goes to that app's AI provider (Anthropic, if you use Claude): your character's name, realm, level, class, gold, quests, bags and reputations, plus whatever else that tool needs. The only thing Legwork fetches is its own version number from GitHub, once a day.

> **Blizzard's rules and your risk.** Legwork never plays for you: it doesn't move your character, cast, or pick targets in combat, and it never deletes items. The target button works because you press it, and the game only reloads when you click Sync. The connector reads the files the game writes (your saved snapshot) and writes one addon file for your plans, the same way other companion apps work. Blizzard hasn't reviewed Legwork, so use it at your own risk.

![How it works](docs/img/how.png)

## Install (about 5 minutes, three steps)

![Install in three steps](docs/img/install.png)

### 1. Get Questie and OneForAll - Forever

Both are required, and both can stay switched off in game. In the CurseForge app, search for each and click **Install**, or download them here: [**Questie**](https://www.curseforge.com/wow/addons/questie) and [**OneForAll - Forever**](https://www.curseforge.com/wow/addons/oneforall-forever).

### 2. Add Legwork to Claude

1. Download [**legwork.mcpb**](https://github.com/kentarororo/legwork/raw/main/dist/legwork.mcpb). It's the only file you need.
2. In Claude desktop (Windows or Mac), open **Settings > Extensions**. (No Extensions row? **Settings > Desktop app**, then **Manage** next to **Extensions**.)
3. **Drag `legwork.mcpb` onto that page** and click **Install**. On Windows, don't double-click the file: Windows doesn't know to open it with Claude. If your browser saved it as `legwork.mcpb.zip`, rename it to `legwork.mcpb` first.
4. The first time Claude uses a Legwork tool it asks for permission: choose **Always allow**.

That's the whole install. Legwork finds the game in the usual folder and puts its addon into your AddOns folder by itself. Only fill in the **World of Warcraft folder** setting if you installed the game somewhere else.

Using ChatGPT, Codex, Gemini, Cursor or another MCP app? Follow [these steps](#use-it-with-chatgpt-codex-gemini-or-any-mcp-app) instead; the addon goes in by itself there too.

### 3. Start WoW and press Sync

1. Start the game with Claude open (if WoW was already running, quit and start it again: it only finds new addons at startup).
2. Log in. The Legwork card is near the top of the screen. Click its **round arrow** (Sync) once so Legwork can see your character.
3. Get your first guide: press **Menu** on the card, type a goal on the **Guide** tab ("Onyxia attunement") and press Enter. A few seconds later, click the round arrow again. Or ask Claude *"Use Legwork: what should I do next?"* and then click the round arrow.

Something missing? The card says what to install, Legwork says so in chat at login, and `/lw check` lists what it found. Stuck? Ask Claude to *"run the Legwork doctor"*: it checks the whole setup and fixes what it safely can. More help: the [full guide with troubleshooting](docs/GUIDE.md).

**Updating:** Legwork tells you in game when a new version is out. Drag the new `legwork.mcpb` onto Claude's Extensions page as before (or switch on **Download updates by itself** in Settings), then restart the game once. Your plans stay where they are, with a backup in `WTF/Legwork-plans.json`.

### Other addons Legwork works with

| Addon | Needed? | What Legwork uses it for |
| --- | --- | --- |
| [**Questie**](https://www.curseforge.com/wow/addons/questie) (installs **QuestieDB** with it) | **Required** | Quest, NPC, item and drop data for every plan, read from your AddOns folder. |
| [**OneForAll - Forever**](https://www.curseforge.com/wow/addons/oneforall-forever) (by Smoergi) | **Required** | Its hand-checked guides (dungeon keys, attunements, class quests, quest chains) are what **Guide me** builds from. |
| [**Auctionator**](https://www.curseforge.com/wow/addons/auctionator) | Optional, needed for gold plans | Your own auction house prices (from its Full Scan) for what to sell, gather, farm and craft. |
| [**Polestar**](https://www.curseforge.com/wow/addons/polestar) | Optional | Item stats and drop chances from its item database, so gear upgrades are complete straight away (without it, Legwork asks the game at your next Sync). Legwork works alongside Polestar's own guides: while you follow one of them, Polestar's arrow leads. |
| [**RestedXP Guides**](https://www.curseforge.com/wow/addons/restedxp-guide) | Optional | Real flight times for travel steps. Without it, flight times are learned as you fly. |
| [**BigWigs**](https://www.curseforge.com/wow/addons/big-wigs) or [**DBM**](https://www.curseforge.com/wow/addons/deadly-boss-mods) | Recommended | Boss fight warnings. Legwork plans the route through a dungeon, not the fight. |


Legwork only reads these addons' files from your own install. Nothing of theirs is copied into Legwork.

<details><summary>Installing the addon by hand (only if the extension can't reach your AddOns folder)</summary>

Download [**Legwork-addon.zip**](https://github.com/kentarororo/legwork/raw/main/dist/Legwork-addon.zip), unzip it and move the `Legwork` folder into your Forever AddOns folder, next to `Questie`:

- **Windows:** `C:\Program Files (x86)\World of Warcraft\_forever_\Interface\AddOns\`
- **Mac:** `/Applications/World of Warcraft/_forever_/Interface/AddOns/`

</details>

## Use it with ChatGPT, Codex, Gemini or any MCP app

Legwork's connector is a standard [MCP](https://modelcontextprotocol.io) server. Any AI app that can run a **local (stdio) MCP server** can use it, with the same tools as in Claude. No Claude account or paid plan needed.

**You need:** [Node.js](https://nodejs.org) 18 or newer.

1. Download [legwork.mcpb](https://github.com/kentarororo/legwork/raw/main/dist/legwork.mcpb), rename it to `legwork.zip` and unzip it to a folder you'll keep, e.g. `~/legwork`. Everything it needs is inside (no `npm install`).
2. In your AI app, add a local MCP server:
   - **Command:** `node`
   - **Argument:** `/full/path/to/legwork/server.mjs`
   - **Environment (only if the game isn't in the usual folder):** `LEGWORK_WOW_PATH=/path/to/World of Warcraft`
3. Restart the app and check it lists the Legwork tools (`get_character`, `resolve_goal`, `save_plan`, ...).

| App | Where to add it |
| --- | --- |
| ChatGPT desktop | Settings > MCP servers > Add server > **STDIO**. Command `node`, argument the `server.mjs` path. |
| Codex CLI | `codex mcp add legwork -- node /full/path/to/legwork/server.mjs` |
| Gemini CLI | `~/.gemini/settings.json`, block below |
| Cursor, VS Code, Windsurf, LM Studio, Claude Code, others | the app's MCP config (`mcp.json` or similar), block below |

```json
{
  "mcpServers": {
    "legwork": {
      "command": "node",
      "args": ["/full/path/to/legwork/server.mjs"],
      "env": { "LEGWORK_WOW_PATH": "/Applications/World of Warcraft" }
    }
  }
}
```

**What to say.** Claude desktop has built-in Replan and What next prompts; in other apps just type it:

- *"Use Legwork. My character wants to run Blackmaw Hold. What do I need first? Save the plan."*
- *"Use Legwork: what should I do next?"*
- *"Use Legwork: my plan is off, redo it from where I am now."*
- *"Run the Legwork doctor."* if anything fails.

The connector sends the AI its own instructions when it connects. If your app ignores them (it answers without calling the Legwork tools, or doesn't save the plan), paste [docs/AGENT-INSTRUCTIONS.md](docs/AGENT-INSTRUCTIONS.md) into its custom instructions, system prompt or `AGENTS.md`. Then press **Sync** in game to get the plan. Models that handle tool calls well (GPT-5 class, Gemini Pro, Claude) do best; small local models can lose track of long quest chains.

Full walkthrough with troubleshooting: [docs/GUIDE.md](docs/GUIDE.md).

## Use

### Get a guide

There are two ways, and both end on the same card.

![The Guide tab](docs/img/window.png)

**Guide me, in game, no AI.** Press **Menu** on the card (or the minimap button, or `/lw menu`). On the **Guide** tab, type what you want, such as "Onyxia attunement", "scholo key" or "Rhok'delar", and press Enter. You can also type `/lw guide Onyxia attunement` in chat.

1. The game saves your goal with one loading screen.
2. The connector builds the guide from **OneForAll** first, then **Questie**: the chain in order, for your faction, class and race. Your AI app only has to be open in the background; no AI is used.
3. A few seconds later, press **Sync**. The guide is on your card.

If neither knows the goal, the tab says so. Ask your AI app instead: it can look it up online. In a dungeon or a fight the goal waits, with no loading screen, until you're out and press Sync.

**Ask your AI app.** For anything else ("what should I do next?", "where does Black Lotus drop?", "follow my RestedXP guide"):

1. Press **Sync** in game so the app sees where you are.
2. Ask in your own words. Every answer starts from where your character is: the connector checks your place, quest log and finished quests on each call. The app saves the plan.
3. Press **Sync** again. The plan is on your card.

In Claude desktop, the **What next**, **Replan**, **Gear**, **Gold**, **Dungeon**, **Review my rotation** and **Send feedback** prompts do the asking for you. "Guide me to the Onyxia attunement" in any AI app uses the same OneForAll guide as the game.

Your plans are listed on the Guide tab. Click one to follow it. A plan you asked for that's waiting behind the current one starts by itself when that one is done, and a side question ("where does X drop?") waits there instead of replacing your plan.

### The card

![The card](docs/img/card.png)

- **Click** the card for the full list of steps, **right-click** to skip a step, **shift-click** a step in the list to tick it by hand. Each step's tooltip says how it ticks.
- **Nearby:** when a step you could do now is much nearer than the current one, the card offers it. Shift-right-click the card to switch.
- **Change or redo a plan:** tell your AI app ("my plan is off, redo it from here", "skip the Timbermaw part"). There's no replan button in game.
- **Guides keep working with your AI app closed.** The card, the ticking, the arrow and the target button all run in the game. The app only needs to be open to make a new plan, Guide me included.

### Steps tick themselves

![How each step ticks](docs/img/ticks.png)

- Vendor and trainer steps tick for the step on your card when you open the window, once. When the plan only guessed the nearest vendor, any vendor counts. One flight ticks one flight step.
- **Following a guide or your own order:** ask your AI to follow your RestedXP guide (or any list of quests). It builds the plan with `plan_from_quests`, and every step gets its target, its arrow and the check that ticks it. "Delete Elixir of X" ticks once the item is gone (the target button picks it up so you can drop it; Legwork never deletes anything itself). Plans saved by older versions tick the same way.
- **Reputation:** NPCs from factions like Timbermaw Hold won't talk to you below Neutral. Plans put a "Get to Neutral" step first, with how much rep is missing and the quickest quests for it.
- **Steps tick in order:** a "be somewhere" step only ticks when it's the step you're on, and when a later step finishes by itself, the click-to-tick and travel steps before it are passed so the card moves on. Shift-click a passed step to bring it back.

### The arrow

Legwork's own arrow points from where you stand and turns as you turn, with the distance in yards. Drag it anywhere; right-click it to skip to the next spot.

- For kill and loot steps it goes to the nearest camp, moves on to the next when you get there, and drops an objective's camps once that objective is done.
- Every step has it. A step with no place of its own ("Reach level 30", a flight) points at the next step that has one, marked "Next:".
- It hides in dungeons (addons get no position there) and says so when the stop is on another continent.
- Forever redrew four maps (Mulgore, Eastern Plaguelands, Redridge Mountains, Stormwind City). Until Legwork converts them, steps there show no arrow rather than a wrong one.
- **With Polestar:** while you follow a Polestar guide you started after your Legwork plan, Polestar's arrow leads and Legwork's arrow and map pin step aside, so two arrows never point different ways. Pick your Legwork plan again and its arrow comes back.

### Target button

A small target icon sits next to the card (greyed out when the step has nothing to target). When a step has an NPC to talk to or mobs to kill, it lights up. Click it, or bind a key (**Options > Keybindings > AddOns > Legwork: Target this step's NPC or mob**), and it targets them. Mobs to kill also get a skull when you're solo or leading the group; in a party it only marks a mob nobody has marked yet, and in a raid it leaves marks to the leader and assists. Legwork also tells you in chat when one comes into view. Turn on enemy nameplates (V) for the heads-up. Addons can't target on their own: the button works because you press it.

**Mobs with several camps:** the arrow goes to the nearest spot where they spawn, and when you get there it moves on to the next one you haven't checked. The step says when it's a rare or a patrol.

### Questions

Legwork doesn't answer questions inside the game. Ask in your AI app ("what gear should I chase?", "brief me on Scholomance"), then press **Sync** to load any plan it saved.

### Commands

`/lw` opens the list, `/lw menu` the window, `/lw guide <goal>` runs Guide me, `/lw goal <name>` switches plans, `/lw skip` skips a step, `/lw check` says which addons Legwork found, and `/lw lfg` puts a group line in your chat box (not sent; you pick the channel).

### Gear upgrades

Ask your AI app "what gear upgrades can I get?". It compares items against what you wear, using stat weights for your role, and lists the best ones you can get soon with the easiest way to get each: a quest reward, a vendor, a world drop with its chance, or a dungeon boss. Save them as a plan and each one ticks when it's in your bags or on you.

- **Role:** worked out from your class and where your talent points are. Change it in **Settings > Role** (Tank, Healer, Melee Strength, Melee Agility, Ranged, Caster).
- **Item stats** come from the game itself (Legwork looks up the items your AI asks about, a few at a time) or from Polestar if you have it. The first time, without Polestar, the list fills in after one more Sync.
- Weights are sensible defaults for levelling, not a theorycraft sim.

### Dungeon brief and route

Ask your AI app "brief me on Scarlet Monastery". You get:

- whether your level fits, and the dungeon quests to pick up first (with their chains);
- the route inside as the bosses in order, with each quest objective placed right after the boss it needs;
- which drops are upgrades for you, per boss;
- hand-ins after, and a "Come back at level N" leg for quests you can't take yet.

Inside the dungeon each boss step ticks itself when that boss dies. Addons get no distances inside dungeons, so there's no arrow in there: the card just shows the next boss. Boss order comes from the game client's own tables (as listed by ForeverDB) for the dungeons it knows; for the newest Forever dungeons it falls back to the elites your quests need, and says the order may differ.

### Gold, farming and professions

Ask your AI app "how should I make gold?". From your own **Auctionator** prices it lists:

- **Sell:** items in your bags worth more at the auction house than at a vendor (and flags thin markets);
- **Gather:** the best nodes for your Mining or Herbalism skill, the zone with the most of them, and gold per hour, saved as a route with the arrow on the thickest spot;
- **Farm:** the mobs you've killed that paid best per kill (Legwork records loot as you play);
- **Craft:** recipes that make a profit after the 5% auction cut, and the cheapest skill-ups (Legwork reads your recipes when you open a profession window).

**How prices stay up to date:** Legwork doesn't fetch prices from anywhere, so they're exactly as fresh as your last Auctionator scan. Every answer says when that was, and anything older than three days gets a "do a Full Scan" warning. Do a Full Scan at the auction house now and then (it takes a minute), then Sync. Quest and item data update when you update Questie and Polestar through CurseForge; your recipes update each time you open a profession window; your gathering and farming pace is learned from your own play.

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

- **Missing addons:** at every login Legwork warns in chat if Questie or OneForAll - Forever is missing, and the card says what to install; `/lw check` lists every addon it uses and whether you have it; "run the Legwork doctor" in your AI app checks the whole setup.
- **New versions:** once a day the connector asks GitHub for Legwork's newest version number, and Legwork tells you in game when there's a newer one. From 0.14.1 it only tells you: download the new `legwork.mcpb` and drag it onto Claude's Extensions page as before. Switch on **Download updates by itself** in Settings and the connector downloads it for you instead, checks it against the SHA-256 in [`dist/latest.json`](dist/latest.json), unpacks it into Legwork's own folder (`~/Library/Application Support/Legwork` on a Mac, `%APPDATA%\Legwork` on Windows) and runs it the next time your AI app starts; if a new version fails to start twice, the one you installed runs again. **Tell me when a new Legwork is out** in Settings (or `LEGWORK_NO_UPDATE_CHECK=1`) stops the daily check.
- **Addon updates come with the connector:** the connector installs the addon that matches it into your AddOns folder when it starts (it never touches `Legwork_Inbox`, where your plans live). Quit and start the game once afterwards; the card says "Legwork updated: quit and restart the game" until you do. If you installed Legwork through CurseForge, Wago or WoWInterface, the connector leaves the addon folder to that app. Set `LEGWORK_NO_ADDON_INSTALL` to turn this off.
- **Mismatched versions:** if the addon and the connector still differ, Legwork says so in game and in the doctor.

### Settings

Every feature can be switched off on the Settings tab: the card, the arrow, the target button and its heads-up, flight and Hearthstone steps, flight recording, item stat lookups, loot and recipe recording, boss ticking, the play log, combat logging in instances, the update check, downloading updates by itself (off unless you switch it on) and the minimap button. The warning about a missing required addon can't be switched off. Settings are shared by all your characters; the gear role is per character.

### Getting around: flights, Hearthstone, boats

Legwork adds travel steps only where they beat going over land: **"Fly from Crossroads to Splintertree Post"**, **"Use your Hearthstone"**, or **"Travel to Kalimdor (boat or zeppelin)"**. The arrow points at the flight master you leave from, and the step ticks when you take off.

- **Open any flight map once** after installing (talk to a flight master), then Sync. That records every flight point and which ones you know. Until then, flights are estimated from Questie's flight masters where it can tell them apart.
- **Flight times get real as you fly:** each flight you take is timed and used next time. If you have **RestedXP Guides** installed, Legwork also reads its flight times from your install.
- It compares flying, riding (your Riding skill sets the speed) and your Hearthstone (only when it's off cooldown and lands near the next stop), and picks the quickest. Times are estimates.

### Help improve Legwork

Legwork keeps a small play log on your computer: which steps ticked themselves, which you ticked by hand or skipped, and how long each took. Nothing is sent anywhere.

- Something wrong with a step? Type **`/lw note <what went wrong>`** in game, e.g. `/lw note the NPC isn't here`.
- When you want to send it, ask your AI for a **"Legwork feedback report"** (Claude desktop: the **Send feedback** prompt). It shows the steps worth a look, saves the report to `WTF/Legwork-feedback.md` and gives you a link to [open a feedback issue](https://github.com/kentarororo/legwork/issues/new?template=plan-feedback.yml). The report leaves out your character's name and realm; read it before you post it.

## How it works

Addons can't use the internet or read files while the game runs, so Legwork uses the two moments WoW touches the disk:

- **Your snapshot is written** to `WTF/Account/<account>/SavedVariables/Legwork.lua` on every reload and logout: level, position, completed quests, quest log, bags, gear, talents, reputations, skills, known flight points, the world map's geometry, and what you've recorded for gold plans (loot per mob, recipes) and dungeon plans (boss kills). The addon refreshes it after hand-ins, level-ups and zone changes, so it's never older than your last logout.
- **Plans are read** from `Interface/AddOns/Legwork_Inbox/Inbox.lua`, an addon file the game loads fresh on each reload. Plans never go into SavedVariables, because the game overwrites those on reload.

The planner follows prerequisite chains, starts the route where you stand and keeps each zone together, uses the flight points you know, puts quests you can't take yet in a "Come back at level N" leg, folds finished quests whose hand-in is on the way into the route, uses Questie's drop rates and its per-faction corrections, and leaves out quests your reputation still blocks.

Legwork sends nothing anywhere by itself; the only thing it fetches is its own version number from GitHub, once a day (**Settings > Tell me when a new Legwork is out** or `LEGWORK_NO_UPDATE_CHECK=1` turns that off). What your AI app sees, it sends to its AI provider: see the privacy note at the top.

OneForAll's guides are read from your own install in a locked-down Lua sandbox: only plain table code runs (no files, no programs, no network), and a file that runs too long is stopped.

## What's here

| Folder | What it is |
| --- | --- |
| `addon/Legwork` | The in-game addon (Lua): snapshot, plan checklist, tracker card, arrow, the Legwork window and settings, loot/recipe/boss recording |
| `addon/Legwork_Inbox` | Where plans live. The extension creates it for you; it's here for reference |
| `connector/` | The connector: a Node MCP server, packaged for Claude desktop as `legwork.mcpb` and runnable by any MCP app. Reads Questie's Forever database and your snapshot, writes plans |
| `harness/` | Lua 5.1 mock of the WoW API, and the addon's tests |
| `scripts/build.mjs` | Builds `dist/` |

## Build and test

```sh
cd connector && npm install
npm test                      # planner, install and version tests (invented data, no Questie rows)
npm run test:lua              # the addon against a mocked game (needs lua5.1)
LEGWORK_TEST_WOW="/Applications/World of Warcraft" npm test   # also end-to-end on your real Questie data
LEGWORK_TEST_POLESTAR=".../AddOns/Polestar_ItemDB" LEGWORK_TEST_WOW=... npm test   # and with Polestar item stats
node ../scripts/build.mjs     # dist/Legwork-addon.zip and dist/legwork.mcpb
```

The version lives in `connector/src/version.mjs`; the build refuses to run if `manifest.json`, `package.json` or `Legwork.toc` disagree.

## Known gaps

- Forever redrew four maps (Mulgore, Eastern Plaguelands, Redridge Mountains, Stormwind City), and Questie's points there use the old Classic map. Until those maps are converted, steps there show no arrow or map pin, and vendor or trainer steps there tick on any vendor or trainer you open.
- Bank items are only known after you open your bank once; flight points after you open a flight map once.
- Until your first Sync with 0.3.0 or later, zone order across zones is a guess (the world map geometry comes from the game at Sync).
- Travel times are estimates until you've flown a route. Boats and zeppelins aren't routed: the step just says which continent to get to.
- The route order is chosen by distance; flights are then added where they help. It doesn't yet reorder stops around flight paths.
- Routes are a good order, not a provably shortest one.
- Questie has no giver for a few quests; those show as an optional "look out for it" step.
- Gear stat weights are levelling defaults per role; set bonuses, enchants and procs aren't counted.
- Gold per hour is an estimate from node counts and your prices until Legwork has seen you gather or farm for a while.
- Rotation review hasn't been checked against a real Forever combat log yet; the line layouts come from Classic's documented format. Without Advanced Combat Logging the log has no energy, rage or mana numbers, so waiting for resources can't be split from idle time (the review says so). Energy regeneration is taken as 10 a second. Moving still counts as idle.
- Boss order for the newest Forever dungeons (Blackmaw Hold and others not in the client tables ForeverDB lists) is a guess from quest targets.

## License

GPL-3.0-only (see LICENSE). Legwork 0.14.0 and earlier were MIT, and those copies stay MIT; from 0.14.1 on, Legwork is GPL-3.0-only. Quest data is not included: Legwork reads your own Questie and OneForAll installs at runtime (see THIRD_PARTY.md). Legwork is not made by or endorsed by Polestar, OneForAll or Questie.

## Changelog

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
