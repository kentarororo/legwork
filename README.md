# Legwork: ask your AI, get the steps in game

![Legwork](docs/img/hero.png)

A World of Warcraft: Forever addon plus an AI connector (works with Claude, ChatGPT and any app that runs MCP servers). You ask for a goal ("what do I need before Blackmaw Hold?", "get me attuned to Onyxia", "hand in my finished quests") and it answers from your character's real progress, starting from where you stand. One Sync puts the plan in game: a tracker card with the current step and its objective counts, a checklist that ticks itself as you play, and a TomTom arrow to the next stop.

Built with Claude (Dec 2026). Zero hand-written code.

![How it works](docs/img/how.png)

## Install (about 5 minutes)

### Step 1. Install Questie (required) and TomTom (optional)

| Addon | Needed? | Why |
| --- | --- | --- |
| [**Questie**](https://www.curseforge.com/wow/addons/questie) (installs **QuestieDB** with it) | **Required** | Legwork reads QuestieDB's quest, NPC and drop data from your AddOns folder. Questie itself can stay switched off in game. |
| [**TomTom**](https://www.curseforge.com/wow/addons/tomtom) | Optional | Draws the arrow to each step. Without it you get the game's own map pin. |

### Step 2. Download two files

- [**Legwork-addon.zip**](https://github.com/kentarororo/legwork/raw/main/dist/Legwork-addon.zip): the in-game addon
- [**legwork.mcpb**](https://github.com/kentarororo/legwork/raw/main/dist/legwork.mcpb): the connector your AI app talks to

### Step 3. Put the addon in WoW

Unzip `Legwork-addon.zip`. Move the `Legwork` folder into your Forever AddOns folder (next to `Questie`):

- **Windows:** `C:\Program Files (x86)\World of Warcraft\_forever_\Interface\AddOns\`
- **Mac:** `/Applications/World of Warcraft/_forever_/Interface/AddOns/`

### Step 4. Add the connector to your AI app

**Claude desktop (Windows or Mac):**

1. Open Claude desktop and go to **Settings > Extensions**.
   No Extensions row? Go to **Settings > Desktop app** and click **Manage** next to **Extensions**.
2. **Drag `legwork.mcpb` from your Downloads folder onto that page.**
3. Click **Install**, then confirm.

> **Windows: don't double-click the file.** Windows usually doesn't know to open `.mcpb` files with Claude, so nothing happens. Drag it onto the Extensions page instead. If your browser saved it as `legwork.mcpb.zip`, rename it to `legwork.mcpb` first.

It finds the game by itself in the usual install folder. Only fill in the **World of Warcraft folder** setting if you installed the game somewhere else.

**ChatGPT, Codex, Gemini, Cursor or any other MCP app:** follow [these steps](#use-it-with-chatgpt-codex-gemini-or-any-mcp-app) instead.

### Step 5. First run

1. **Restart the game** (WoW only finds new addon folders at startup). Check Legwork is ticked in the AddOns list.
2. Log in and click the **refresh icon** on the Legwork card (or type `/lw sync`). This saves your character for the AI.
3. **Ask your AI:** *"Use Legwork. My character wants to run Blackmaw Hold. What do I need first?"* It answers and saves the plan.
4. Click **refresh** again. The plan appears on the card, with the arrow on the first step.

Something missing? Legwork says so in chat at login, and `/lw check` shows what it found. Stuck? Ask your AI to *"run the Legwork doctor"*, or see the [full guide with troubleshooting](docs/GUIDE.md).

**Updating:** replace the `Legwork` folder, then `/reload` (or restart the game if the update says so). Your plans live in `Legwork_Inbox`, which the zip never touches, and a backup is kept in `WTF/Legwork-plans.json`. If plans ever go missing, the extension puts them back.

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

**What to say.** Claude desktop has built-in Replan and What next buttons; in other apps just type it:

- *"Use Legwork. My character wants to run Blackmaw Hold. What do I need first? Save the plan."*
- *"Use Legwork: what should I do next?"*
- *"Use Legwork to replan my current goal from where I am now."* (after pressing Replan in game)
- *"Run the Legwork doctor."* if anything fails.

The connector sends the AI its own instructions when it connects. If your app ignores them (it answers without calling the Legwork tools, or doesn't save the plan), paste [docs/AGENT-INSTRUCTIONS.md](docs/AGENT-INSTRUCTIONS.md) into its custom instructions, system prompt or `AGENTS.md`. Then press **Sync** in game to get the plan. Models that handle tool calls well (GPT-5 class, Gemini Pro, Claude) do best; small local models can lose track of long quest chains.

Full walkthrough with troubleshooting: [docs/GUIDE.md](docs/GUIDE.md).

## Use

![The card](docs/img/card.png)

- In your AI app: "My hunter wants to run Blackmaw Hold. What do I need first?" It lists the steps and saves the plan.
- In game: press **Sync**. Click the card for the full list, right-click to skip ahead, click a step to point the arrow there, shift-click to tick a step by hand.
- **Off track?** Press **Replan** in the list (or `/lw replan`), then tell your AI "replan". It works the plan out again from where you are now.
- **Closer step:** when a step you could do now is much nearer than the current one, the card offers it. Shift-right-click the card to switch.
- `/lw check` says whether QuestieDB and TomTom were found. `/lw lfg` puts a group line in your chat box (not sent; you pick the channel). `/lw goal <name>` switches plans, `/lw skip` skips a step, `/lw` opens the list.
- In Claude desktop, the **Replan**, **What next** and **Send feedback** prompts do the asking for you.

### Getting around: flights, Hearthstone, boats

Legwork adds travel steps only where they beat going over land: **"Fly from Crossroads to Splintertree Post"**, **"Use your Hearthstone"**, or **"Travel to Kalimdor (boat or zeppelin)"**. The arrow points at the flight master you leave from, and the step ticks when you land.

- **Open any flight map once** after installing (talk to a flight master), then Sync. That records every flight point and which ones you know. Until then, flights are estimated from Questie's flight masters where it can tell them apart.
- **Flight times get real as you fly:** each flight you take is timed and used next time. If you have **RestedXP Guides** installed, Legwork also reads its flight times from your install.
- It compares flying, riding (your Riding skill sets the speed) and your Hearthstone (only when it's off cooldown and lands near the next stop), and picks the quickest. Times are estimates.

### Target button

When a step has an NPC to talk to or mobs to kill, a small target icon appears next to the card. Click it, or bind a key (**Options > Keybindings > AddOns > Legwork: Target this step's NPC or mob**), and it targets them; mobs to kill also get a skull. Legwork also tells you in chat when one comes into view. Addons can't target on their own: the button works because you press it.

### Help improve Legwork

Legwork keeps a small play log on your computer: which steps ticked themselves, which you ticked by hand or skipped, and how long each took. Nothing is sent anywhere.

- Something wrong with a step? Type **`/lw note <what went wrong>`** in game, e.g. `/lw note the NPC isn't here`.
- When you want to send it, ask your AI for a **"Legwork feedback report"** (Claude desktop: the **Send feedback** prompt). It shows the steps worth a look, saves the report to `WTF/Legwork-feedback.md` and gives you a link to [open a feedback issue](https://github.com/kentarororo/legwork/issues/new?template=plan-feedback.yml). The report leaves out your character's name and realm; read it before you post it.

## How it works

Addons can't use the internet or read files while the game runs, so Legwork uses the two moments WoW touches the disk:

- **Your snapshot is written** to `WTF/Account/<account>/SavedVariables/Legwork.lua` on every reload and logout: level, position, completed quests, quest log, bags, reputations, skills, known flight points and the world map's geometry. The addon refreshes it after hand-ins, level-ups and zone changes, so it's never older than your last logout.
- **Plans are read** from `Interface/AddOns/Legwork_Inbox/Inbox.lua`, an addon file the game loads fresh on each reload. Plans never go into SavedVariables, because the game overwrites those on reload.

The planner follows prerequisite chains, starts the route where you stand and keeps each zone together, uses the flight points you know, puts quests you can't take yet in a "Come back at level N" leg, folds finished quests whose hand-in is on the way into the route, uses Questie's drop rates and its per-faction corrections, and leaves out quests your reputation still blocks.

Everything stays on your computer. The extension never goes online.

## What's here

| Folder | What it is |
| --- | --- |
| `addon/Legwork` | The in-game addon (Lua): snapshot, plan checklist, tracker card, TomTom arrow |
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
node ../scripts/build.mjs     # dist/Legwork-addon.zip and dist/legwork.mcpb
```

The version lives in `connector/src/version.mjs`; the build refuses to run if `manifest.json`, `package.json` or `Legwork.toc` disagree.

## Known gaps

- Bank items are only known after you open your bank once; flight points after you open a flight map once.
- Until your first Sync with 0.3.0 or later, zone order across zones is a guess (the world map geometry comes from the game at Sync).
- Travel times are estimates until you've flown a route. Boats and zeppelins aren't routed: the step just says which continent to get to.
- The route order is chosen by distance; flights are then added where they help. It doesn't yet reorder stops around flight paths.
- Routes are a good order, not a provably shortest one.
- Questie has no giver for a few quests; those show as an optional "look out for it" step.

## License

MIT. Quest data is not included: Legwork reads your own Questie install at runtime.

## Changelog

- **0.4.0** (18 Dec 2026): travel steps (fly between known flight points, Hearthstone, boat or zeppelin) chosen by real flight network, learned flight times (and RestedXP's, if installed), Riding speed and Hearthstone cooldown; target button with a bindable key and a heads-up when a target is in view; local play log, `/lw note`, and a shareable feedback report (`feedback_report` tool, Send feedback prompt, GitHub issue form).
- **0.3.1** (18 Dec 2026): install by dragging the `.mcpb` onto Claude's Extensions page (double-click doesn't work on every Windows install); direct download links and the full Sync, ask, Sync loop in the README; a wrong game-folder setting no longer picks up another install next to it; README covers setup for any MCP app (ChatGPT, Codex, Gemini, Cursor...) and what to type; paste-in agent instructions in `docs/AGENT-INSTRUCTIONS.md`; required and optional addons stated upfront (QuestieDB required, TomTom optional); Legwork warns in chat at login if QuestieDB is missing and tips TomTom once a day; `/lw check`.
- **0.3.0** (18 Dec 2026): plans start where you stand; "Come back at level N" leg for quests you can't take yet; finished quests on the way are added, the rest listed; "hand in my finished quests" goal; repeat quests, item-started quests and quests with no giver handled; drop rates, reputation gates and per-faction corrections from Questie; flight-point travel hints and real zone distances; objective counts and Sync on the card; dungeon entrance ticks itself; closer-step hint; Replan (button, tool and prompts); `/lw lfg`; snapshot refreshes after hand-ins, level-ups and zone changes; a new plan becomes active after Sync; the extension finds the game by itself, creates the inbox, keeps a plan backup and restores it; one version number with a mismatch check; real tests.
- **0.2.0** (18 Dec 2026): tracker card redesign, arrow follows each step automatically and re-points after loading screens, map-pin fallback.
- **0.1.1**: fixed an empty snapshot written during reload.
- **0.1.0** (17 Dec 2026): first build.
