# Legwork setup guide, step by step

About 10 minutes. You need **World of Warcraft: Forever** and one AI app from step 3 (it does the setup and runs in the background), plus:

> **Before you start, you need these addons in WoW: Forever**
>
> | Addon | Needed? | Why |
> | --- | --- | --- |
> | [Polestar](https://www.curseforge.com/wow/addons/polestar) | **Required** | Every Legwork guide plays in Polestar: its step list, arrow, map pins and ticking. Keep it switched on in game. |
> | [Questie](https://www.curseforge.com/wow/addons/questie) (installs **QuestieDB** with it) | **Required** | Legwork's connector reads QuestieDB's quest, NPC and drop data from your AddOns folder. Without it no plan can be made. Questie itself can stay switched off in game. |
> | [OneForAll - Forever](https://www.curseforge.com/wow/addons/oneforall-forever) (by Smoergi) | **Required** | Its hand-checked guides (dungeon keys, attunements, class quests, quest chains) are what **Guide me** builds from. It can stay switched off in game. |
> | [Auctionator](https://www.curseforge.com/wow/addons/auctionator) | Optional, needed for gold plans | Your own auction prices (do a Full Scan now and then). |
> | [RestedXP Guides](https://www.curseforge.com/wow/addons/restedxp-guide) | Optional | Real flight times for travel steps. |
> | [BigWigs](https://www.curseforge.com/wow/addons/big-wigs) or [DBM](https://www.curseforge.com/wow/addons/deadly-boss-mods) | Recommended | Boss fight warnings (Legwork plans the dungeon route, not the fight). |
>
> Until all three required addons are installed (and Polestar is switched on), Legwork tells you in chat at every login and its window shows what's missing. Without OneForAll or Questie, Guide me won't run; without Polestar, guides can't play. Type `/lw check` any time to see what it found.


![How it works](img/how.png)

![Install in three steps](img/install.png)

## 1. Download

Download [**legwork.mcpb**](https://github.com/kentarororo/legwork/raw/main/dist/legwork.mcpb) (also in [`dist/`](../dist)). It's the connector your AI app talks to, and it carries the in-game addon.

## 2. The addon goes in by itself

When your AI app starts Legwork (right after you install it in step 3), Legwork finds your Forever folder and puts the `Legwork` addon into its AddOns folder, plus `Legwork_Inbox`, where your plans live. It does that again with every update. Nothing to unzip.

Only if your game is somewhere unusual and you'd rather not set the folder in step 3: download [Legwork-addon.zip](https://github.com/kentarororo/legwork/raw/main/dist/Legwork-addon.zip), unzip it and move the `Legwork` folder into `_forever_/Interface/AddOns/`, next to `Questie`.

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

1. **Start the game with your AI app open** (if WoW was running, quit and start it again: it only notices new addon folders at startup). Check Legwork and Polestar are ticked in the AddOns list on the character screen.
2. Log in. Click the Legwork **minimap button** (or type `/lw`) to open the Legwork window.
3. Press **Sync** in the window (or type `/lw sync`, or right-click the minimap button). The screen reloads once. Your character is now saved for the connector.

## 5. Get your first guide

![The Guide tab](img/window.png)

**In game (Guide me, no AI).** Keys, attunements, class quests and quest chains:

1. Click the Legwork minimap button (or type `/lw`). The window opens on the **Guide** tab.
2. Type what you want, e.g. "Onyxia attunement", "scholo key", "Rhok'delar", and press **Enter** (or type `/lw guide Onyxia attunement` in chat). One loading screen.
3. Wait a few seconds while the connector builds it from OneForAll, then Questie. Press **Sync**. The guide opens in Polestar.

If it isn't found, the tab says so: ask your AI app instead.

**In your AI app.** Anything else, in your own words:

- "My hunter wants to run Blackmaw Hold. What do I need first?"
- "What should I do next?"
- "Where does Black Lotus drop?"
- "Hand in my finished quests."
- "Follow my RestedXP guide from here."
- "What gear upgrades can I get?", "Brief me on Scarlet Monastery.", "How should I make gold right now?", "Review my rotation on that last boss."

It answers from where your character is and saves the plan. Then press **Sync** in game and it opens in Polestar. In Claude desktop, the **What next**, **Replan**, **Gear**, **Gold**, **Dungeon** and **Review my rotation** prompts ask for you.

Legwork doesn't answer questions inside the game: questions go to your AI app, then one Sync.

## 6. Play in Polestar

Every Legwork guide plays in Polestar, like Polestar's own guides. Legwork has no tracker or arrow of its own.

- **Show or hide it** with `/polestar`. Legwork guides are in Polestar's guide list under **Legwork**, named after your goal. Click a plan on Legwork's Guide tab to play it in Polestar.
- **Steps tick in Polestar** as you pick up, complete and hand in quests, loot, kill, level, open a vendor or trainer, and fly. A step Polestar can't check by itself shows as a task you tick there by hand.
- **The arrow and map pins** are Polestar's. They work on the four maps Forever redrew too.
- **Change or redo a plan:** tell your AI app ("redo my plan from where I am"), then press Sync. It sees where you are and rebuilds it.
- **Guides keep working with your AI app closed.** It only needs to be open to make a new plan.
- **When a plan is done,** the next plan you asked for starts in Polestar by itself.

More:

- **Flights:** open any flight map once (talk to a flight master), then Sync. After that, plans say when to fly and from where, and when your Hearthstone is quicker. Every flight you take is timed, so estimates turn into real times.
- **Settings tab:** switch any feature off (flight steps, loot and recipe recording, the minimap button and more) and set your role for gear.
- **Gold plans** need Auctionator prices: do a Full Scan at the auction house, then Sync. Every gold answer says how old the prices are. Open each profession window once so Legwork knows your recipes.
- **Rotation review:** after a dungeon or raid fight, ask your AI "review my rotation". Legwork turns the combat log on by itself inside instances; elsewhere type `/combatlog` first.
- `/lw lfg` puts a group message in your chat box, `/lw play <name>` plays one of your plans in Polestar, `/lw check` lists the addons Legwork found.
- **Updates:** Legwork tells you at login when a newer version is out. Drag the new `legwork.mcpb` onto Claude's Extensions page (or switch on **Download updates by itself** in Settings). The connector installs the matching addon, and the Legwork window says **Legwork updated: quit and restart the game** when a full restart is needed.
- **Something wrong?** Type `/lw note <what went wrong>`. Later, ask your AI for a "Legwork feedback report" and share it with the [feedback form](https://github.com/kentarororo/legwork/issues/new?template=plan-feedback.yml) if you like. Nothing is sent unless you post it.

## If something's off

Ask your AI to **"run Legwork doctor"**. It checks the game folder, Polestar, Questie, the addon, versions and your plans, fixes what it safely can (it restores lost plans and recreates the inbox folder) and tells you what's left.

| Problem | Fix |
| --- | --- |
| Double-clicking `legwork.mcpb` does nothing, or Windows asks which app to open it with | Drag it onto Claude's **Extensions** page instead (step 3). If your browser saved it as `legwork.zip` or `legwork.mcpb.zip`, rename it back to `legwork.mcpb` first. |
| "Couldn't find Questie's Forever database" | Set the World of Warcraft folder (Claude: extension settings; others: `LEGWORK_WOW_PATH`). Make sure Questie is installed: the `QuestieDB` folder must be in your Forever AddOns folder. |
| In game: "Questie is missing" | Install Questie from CurseForge (it brings QuestieDB), then restart the game. |
| The plan never says to fly | Open any flight map once (talk to a flight master), then Sync. Flights are only suggested when they save at least a minute. |
| "Legwork needs Polestar to show guides" | Install Polestar from CurseForge, then quit and start the game. |
| "Polestar is switched off or too old for Legwork" | Tick Polestar in the AddOns list on the character screen (or update it in CurseForge), then restart the game. |
| Polestar shows nothing | Type `/polestar` to show it, or click your plan on Legwork's Guide tab. |
| No arrow | The arrow is Polestar's: check Polestar's own settings, and note that addons get no position inside dungeons. |
| Guide tab says "Legwork needs OneForAll - Forever" (or Questie) | Install it from CurseForge (links above), then quit and start the game. It can stay switched off in game. |
| Guide me says it can't find the goal | Try other words ("ony attune", "scholo key") or ask your AI app, which can search online. |
| Guide me saved, but no guide in Polestar | Your AI app must be open in the background. Wait a few seconds, then press Sync. |
| Window says "Legwork updated: quit and restart the game" | Quit WoW fully and start it again; a /reload isn't enough for new addon files. |
| No minimap button or `/lw` does nothing | Restart the game fully, and tick Legwork in the AddOns list. |
| Plan doesn't show | Press Sync. If doctor says the inbox folder was just created, restart the game once. |
| "Versions don't match" | Install the addon and connector from the same release. |
| Old snapshot | Press Sync. Legwork also saves after hand-ins, level-ups and zone changes, written to disk at your next reload or logout. |
