# Legwork setup guide, step by step

About 10 minutes. You need **World of Warcraft: Forever** and one AI app from step 3, plus:

> **Before you start, you need these addons in WoW: Forever**
>
> | Addon | Needed? | Why |
> | --- | --- | --- |
> | [Questie](https://www.curseforge.com/wow/addons/questie) (installs **QuestieDB** with it) | **Required** | Legwork's connector reads QuestieDB's quest, NPC and drop data from your AddOns folder. Without it no plan can be made. Questie itself can stay switched off in game. |
> | [Auctionator](https://www.curseforge.com/wow/addons/auctionator) | Optional, needed for gold plans | Your own auction prices (do a Full Scan now and then). |
> | [Polestar](https://www.curseforge.com/wow/addons/polestar) | Optional | Item stats, so gear upgrades are complete straight away. |
> | [RestedXP Guides](https://www.curseforge.com/wow/addons/restedxp-guide) | Optional | Real flight times for travel steps. |
> | [BigWigs](https://www.curseforge.com/wow/addons/big-wigs) or [DBM](https://www.curseforge.com/wow/addons/deadly-boss-mods) | Recommended | Boss fight warnings (Legwork plans the dungeon route, not the fight). |
>
> Legwork checks at login and tells you in chat if one is missing. Type `/lw check` any time to see what it found.


![How it works](img/how.png)

## 1. Download

Click to download (both files are also in [`dist/`](../dist)):

- [**Legwork-addon.zip**](https://github.com/kentarororo/legwork/raw/main/dist/Legwork-addon.zip): the in-game addon
- [**legwork.mcpb**](https://github.com/kentarororo/legwork/raw/main/dist/legwork.mcpb): the connector your AI app talks to

## 2. Install the addon

1. Unzip `Legwork-addon.zip`. You get a folder called `Legwork`.
2. Move it into your Forever AddOns folder, next to `Questie` and `QuestieDB`:
   - **Mac:** `/Applications/World of Warcraft/_forever_/Interface/AddOns/`
   - **Windows:** `C:\Program Files (x86)\World of Warcraft\_forever_\Interface\AddOns\`
3. Updating? Replace the old `Legwork` folder. Leave `Legwork_Inbox` alone: that's where your plans live (there's a backup too).

## 3. Connect your AI app

Legwork's connector is a standard [MCP](https://modelcontextprotocol.io) server, so it works with any app that can run local MCP servers. Pick one.

### Claude desktop (easiest)

Works the same on Mac and Windows.

1. Open Claude desktop, go to **Settings > Extensions**. If there's no Extensions row, go to **Settings > Desktop app** and select **Manage** next to **Extensions**.
2. **Drag `legwork.mcpb` onto that page**, then select **Install** and confirm. (Or **Advanced settings > Install Extension…** and pick the file.) Double-clicking the file works on some computers but often not on Windows, so drag it instead.
3. That's it. It finds the game in the usual install folder. Only fill in the **World of Warcraft folder** setting if you installed the game somewhere else.

### Any other app (ChatGPT desktop, Codex, Gemini CLI, Cursor, VS Code, LM Studio...)

These need [Node.js](https://nodejs.org) 18 or newer.

1. Rename `legwork.mcpb` to `legwork.zip` and unzip it somewhere you'll keep it, for example `~/legwork`. Everything it needs is inside.
2. Add a local (stdio) MCP server that runs:

   ```
   node /full/path/to/legwork/server.mjs
   ```

   If the game isn't in the usual folder, also set the environment variable `LEGWORK_WOW_PATH` to your World of Warcraft folder.

Where to put that, by app:

| App | How |
| --- | --- |
| **ChatGPT desktop** | Settings > MCP servers > Add server > **STDIO**. Command `node`, argument `/full/path/to/legwork/server.mjs`. Save, then Restart. |
| **Codex CLI** | `codex mcp add legwork -- node /full/path/to/legwork/server.mjs` |
| **Gemini CLI** | Add to `~/.gemini/settings.json` (block below) |
| **Cursor, VS Code, LM Studio** | Add to the app's `mcp.json` (block below) |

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

(`env` is optional when the game is in the usual folder.) If the app answers without calling the Legwork tools, paste [AGENT-INSTRUCTIONS.md](AGENT-INSTRUCTIONS.md) into its custom instructions or system prompt. With LM Studio and a local model, everything runs on your computer with no account at all, but smaller models are worse at following long quest chains.

## 4. First Sync

1. **Restart the game** (WoW only notices new addon folders at startup). Check Legwork is ticked in the AddOns list on the character screen.
2. Log in. You'll see the Legwork card near the top of the screen.
3. Click the **refresh icon** on the card (or type `/lw sync`). The screen reloads once. Your character is now saved for the AI.

## 5. Ask

In your AI app, ask in your own words:

- "My hunter wants to run Blackmaw Hold. What do I need first?"
- "Get me attuned to Onyxia."
- "Where does Black Lotus drop?"
- "Hand in my finished quests."
- "What gear upgrades can I get?"
- "Brief me on Scarlet Monastery."
- "How should I make gold right now?"
- "Review my rotation on that last boss."

It answers with the steps and saves the plan. In Claude desktop, the **What next**, **Replan**, **Gear**, **Gold** and **Dungeon** prompts ask for you.

## 6. Play

Press **Sync** again. The plan appears on the card:

![The card](img/card.png)

- **Click** the card for the full list. **Right-click** to skip a step. **Shift-click** a row to tick it by hand. Each step's tooltip says how it ticks.
- Steps tick themselves as you pick up, finish and hand in quests.
- **Change or redo a plan:** tell your AI app ("redo my plan from where I am"). There's no replan button in game: the AI sees where you are and rebuilds it.
- **Guide me:** on the **Guide** tab, type what you want ("Onyxia attunement", "scholo key") and press Enter, or type `/lw guide Onyxia attunement`. With your AI app open, the connector builds the steps from OneForAll's guides (install OneForAll for the best ones), then Questie, with no AI, and the plan is on your card after one loading screen. If neither knows it, the tab says to ask your AI app, which can search online.
- **Every step ticks itself where it can:** vendor stops ("Sell your junk", "Repair") tick when you close the vendor, "Train" steps when you close the trainer, flights the moment you take off. The arrow shows on every step; a step with no place of its own points at the next one.
- **The arrow:** Legwork's own arrow points from where you stand with the yards to go. Drag it to move it, right-click it for the next spawn spot.
- `/lw lfg` puts a group message in your chat box, `/lw goal <name>` switches plans.
- **Flights:** open any flight map once (talk to a flight master), then Sync. After that, plans say when to fly and from where, and when your Hearthstone is quicker. Every flight you take is timed, so estimates turn into real times.
- **Target button:** the small icon next to the card targets the step's NPC or mobs, even when you already have something else targeted. Bind a key in **Options > Keybindings > AddOns > Legwork**.
- **The Legwork window:** press **Menu** on the card (or the minimap button, or `/lw menu`). Tabs: Guide (your plans and Guide me), Ask, Settings.
- **Ask from the game:** type a question on the **Ask** tab and press Enter. While your AI app is open, it syncs, the connector answers it by itself through Claude Code (your Claude plan) or an API key, and the reply loads in about a minute (in a dungeon it goes out by itself when you leave; with the app closed, it's saved and nothing reloads). Until it's set up, the Ask tab shows the one-time setup: install Claude Code and sign in with your Claude plan (no extra cost), or add an Anthropic API key (billed per question). See "One-time setup" in the README.
- **Settings tab:** switch any feature off (card, arrow, target button, flight steps, loot and recipe recording and more) and set your role for gear.
- **Gold plans** need Auctionator prices: do a Full Scan at the auction house, then Sync. Every gold answer says how old the prices are. Open each profession window once so Legwork knows your recipes.
- **Rotation review:** after a dungeon or raid fight, ask your AI "review my rotation". It works for healers, tanks and damage dealers. Legwork turns the combat log (and Advanced Combat Logging, for energy, rage and mana) on by itself inside instances; elsewhere type `/combatlog` first.
- **Updates:** Legwork tells you at login (and in the window) when a newer version is out. From 0.8.0 you only replace the connector (`legwork.mcpb`): it installs the matching addon into your AddOns folder when it starts. Then quit and start the game once.
- **Something wrong?** Type `/lw note <what went wrong>`. Later, ask your AI for a "Legwork feedback report" and share it with the [feedback form](https://github.com/kentarororo/legwork/issues/new?template=plan-feedback.yml) if you like. Nothing is sent unless you post it.

## If something's off

Ask your AI to **"run Legwork doctor"**. It checks the game folder, Questie, the addon, versions and your plans, fixes what it safely can (it restores lost plans and recreates the inbox folder) and tells you what's left.

| Problem | Fix |
| --- | --- |
| Double-clicking `legwork.mcpb` does nothing, or Windows asks which app to open it with | Drag it onto Claude's **Extensions** page instead (step 3). If your browser saved it as `legwork.zip` or `legwork.mcpb.zip`, rename it back to `legwork.mcpb` first. |
| "Couldn't find Questie's Forever database" | Set the World of Warcraft folder (Claude: extension settings; others: `LEGWORK_WOW_PATH`). Make sure Questie is installed: the `QuestieDB` folder must be in your Forever AddOns folder. |
| In game: "QuestieDB is missing" | Install Questie from CurseForge (it brings QuestieDB), then restart the game. |
| The plan never says to fly | Open any flight map once (talk to a flight master), then Sync. Flights are only suggested when they save at least a minute. |
| The target icon doesn't appear | The current step has no NPC or mob to target (travel and "reach level" steps don't). It also can't change during combat; it updates when combat ends. |
| No arrow | The arrow is off on the Settings tab, the step has no place, or you're in a dungeon (addons get no position there). |
| No card in game | Restart the game fully, and tick Legwork in the AddOns list. |
| Plan doesn't show | Press Sync. If doctor says the inbox folder was just created, restart the game once. |
| "Versions don't match" | Install the addon and connector from the same release. |
| Old snapshot | Press Sync. Legwork also saves after hand-ins, level-ups and zone changes, written to disk at your next reload or logout. |
