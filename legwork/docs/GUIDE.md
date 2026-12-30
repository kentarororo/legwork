<img src="img/logo.png" width="72" align="right" alt="The Legwork orc">

# Legwork setup guide, step by step

About 10 minutes, most of it a one-time download. You need **World of Warcraft: Forever** and one AI app from step 3 (it does the setup and runs in the background). You don't need to install any addon yourself.

> **Legwork brings the addons it works with**
>
> | Addon | What it does for you |
> | --- | --- |
> | QuestieDB (the Questie team) | Quest, NPC and drop data for every plan. Data only: nothing shows in game. |
> | OneForAll - Forever (Smoergi) | Its ready-made guides (dungeon keys, attunements, class quests, quest chains) are what **Guide me** builds from. |
> | Polestar | Plays every Legwork guide: its step list, arrow, map pins and ticking. |
> | Dungeon Maps Navigation (Stiven_RS) | Maps inside dungeons: your map key opens the map, Shift+M its overlay. |
> | LFG Forever (Artefius) | Finds groups. |
> | PathLab (JomDarbert) | Finds the learned shortcut to your guide's step, and the way to any spot you click. |
> | TacoTip (AcidBomb, after kebabstorm's) | Gear score, item level and talents when you point at a player. |
>
> The first time your AI app starts Legwork, it downloads the ones you don't have (about 285 MB) and puts them in your AddOns folder. An older copy you already have is brought up to date (it is kept for two weeks in `Interface/Legwork-old-addons`), a newer one is left alone, and one that goes missing is put back. Optional and not included: [Auctionator](https://www.curseforge.com/wow/addons/auctionator) for gold plans, [RestedXP Guides](https://www.curseforge.com/wow/addons/restedxp-guide) for real flight times, [BigWigs](https://www.curseforge.com/wow/addons/big-wigs) or [DBM](https://www.curseforge.com/wow/addons/deadly-boss-mods) for boss fights.
>
> If one is still missing when you log in, Legwork says so in chat and its window says what to do. Type `/lw check` any time to see what it found and who does each job.


![How it works](img/how.jpg)

## 1. Download and install

![The installer](img/installer.jpg)

1. Download the installer for [**Windows**](https://github.com/kentarororo/legwork/raw/main/legwork/dist/Install-Legwork.exe) or [**Mac**](https://github.com/kentarororo/legwork/raw/main/legwork/dist/Install-Legwork-Mac.zip) (unzip that one), and double-click it.
2. **Which AI do you use?** What it finds on your computer is ticked. Check the World of Warcraft folder, then click **Install**. If Claude is open, it asks you to quit it first.
3. When it's done, open your AI app and [start the game](#4-first-start). Quit them first if they were open. In Claude, choose **Always allow** the first time it wants to use a Legwork tool.

Legwork's installer has no paid signature, so your computer doesn't know it yet and asks if you trust it:

- **Windows** may say "Windows protected your PC". To go on, choose **More info**, then **Run anyway**. No such button? Then Windows is set to block every unsigned program: use another way below.
- **Mac** says it can't check the file. To go on, open **System Settings > Privacy & Security**, scroll down and choose **Open Anyway**. The one line for Terminal below does the same without that step.

That's all: go on with [step 4](#4-first-start). Steps 2 and 3 are for the other ways to install.

## 2. The addon goes in by itself

When your AI app starts Legwork (right after you install it in step 3), Legwork finds your Forever folder and puts the `Legwork` addon into its AddOns folder, plus `Legwork_Inbox`, where your plans live, and then the addons in the table above that you don't have yet. It does that again with every update. Nothing to unzip. The first time takes a few minutes, and Legwork's first answer waits for it.

Only if your game is somewhere unusual and you'd rather not set the folder in step 3: download [Legwork-addon.zip](https://github.com/kentarororo/legwork/raw/main/legwork/dist/Legwork-addon.zip), unzip it and move the `Legwork` folder into `_forever_/Interface/AddOns/`.

## 3. Connect your AI app

Legwork's connector is a standard [MCP](https://modelcontextprotocol.io) server, so it works with any app that can run local MCP servers. Pick one.

### Claude desktop, without the installer

Works the same on Mac and Windows.

1. Download [**legwork.mcpb**](https://github.com/kentarororo/legwork/raw/main/legwork/dist/legwork.mcpb). Open Claude desktop, go to **Settings > Extensions**. If there's no Extensions row, go to **Settings > Desktop app** and select **Manage** next to **Extensions**.
2. **Drag `legwork.mcpb` onto that page**, then select **Install** and confirm. (Or **Advanced settings > Install Extension…** and pick the file.) Double-clicking the file works on some computers but often not on Windows, so drag it instead.
3. Claude asks for **your World of Warcraft folder**: pick it. Then ask Claude **"Connect Legwork to my game"** and choose **Always allow** when it asks about Legwork's tools.

### One line for every app (Claude, ChatGPT desktop, Codex, Antigravity, Gemini CLI, Cursor, VS Code, Devin, LM Studio...)

One line does what the installer does. Paste it into a terminal:

- **Mac or Linux** (Terminal): `curl -fsSL https://raw.githubusercontent.com/kentarororo/legwork/main/legwork/install.sh | sh`
- **Windows** (PowerShell): `irm https://raw.githubusercontent.com/kentarororo/legwork/main/legwork/install.ps1 | iex`

It brings its own Node.js if yours is missing, downloads Legwork and checks its checksum, puts the addon into your AddOns folder, and adds Legwork to **Claude, ChatGPT desktop, Codex, Antigravity, Gemini CLI, Cursor, VS Code, Devin and LM Studio** if you have them (each config file is backed up first). Then restart your AI app. Game somewhere unusual? Mac/Linux: add `-s -- --wow "/path/to/World of Warcraft"` after `sh`. Windows: run `$env:LEGWORK_WOW_PATH="D:\Games\World of Warcraft"` first.

Or ask an AI agent that can run commands (Codex, Cursor, Claude Code...): *"Install Legwork from github.com/kentarororo/legwork"*. It follows the repo's [AGENTS.md](../AGENTS.md).

At the end the installer prints what to paste into apps it can't set up by itself:

| App | How |
| --- | --- |
| **ChatGPT desktop** | Settings > MCP servers > Add server > **STDIO**. Paste the **Command** and **Argument** the installer printed. Save, then Restart. |
| **Claude Code** | Run the `claude mcp add ...` line the installer printed. |
| **Anything else** | Its MCP config, using the `legwork-mcp.json` block the installer saved in Legwork's folder. |

If the app answers without calling the Legwork tools, paste [AGENT-INSTRUCTIONS.md](AGENT-INSTRUCTIONS.md) into its custom instructions or system prompt. With LM Studio and a local model, everything runs on your computer with no account at all, but smaller models are worse at following long quest chains.

## 4. First start

1. **Start the game with your AI app open** (if WoW was running, quit and start it again: it only notices new addon folders at startup). Check Legwork and Polestar are ticked in the AddOns list on the character screen.
2. Log in. Legwork opens on its **Setup** tab. Pick one of the two buttons (or tick what you like), press **Done**, and that's the setup for every addon it brings. Later, the **orc icon by the minimap** opens Legwork on the **Ask** tab, with **Guides** and **Setup** next to it.
3. Press **Load my plan** in the window (or right-click the orc icon). The screen reloads once. Your character is now saved for the connector.

## 5. Get your first guide

![The Guides tab: your guide, What next?, Hand in, Guide me and every guide you have](img/home.jpg)

**In game (Guide me, no AI).** Keys, attunements, class quests and quest chains:

1. Click the orc icon by the minimap, then the **Guides** tab: your guide, **What next?**, **Hand in**, a Guide me box and every guide you have.
2. Type what you want in the Guide me box, e.g. "Onyxia attunement", "scholo key", "Rhok'delar", and press **Enter**. One loading screen.
3. Wait a few seconds while the connector builds it from OneForAll, then Questie. Press **Load my plan**. The guide opens in Polestar.

If it isn't found, the tab says so: ask your AI app instead.

**In your AI app.** Anything else, in your own words:

- "My hunter wants to run Blackmaw Hold. What do I need first?"
- "What should I do next?"
- "Where does Black Lotus drop?"
- "Hand in my finished quests."
- "Follow my RestedXP guide from here."
- "What gear upgrades can I get?", "Brief me on Scarlet Monastery.", "How should I make gold right now?", "Review my rotation on that last boss."

It answers from where your character is and saves the plan. Then press **Load my plan** in game and it opens in Polestar. In Claude desktop, the **What next**, **Replan**, **Gear**, **Gold**, **Dungeon** and **Review my rotation** prompts ask for you.

Legwork doesn't answer questions inside the game: questions go to your AI app, then one click on Load my plan.

## 6. Play in Polestar

Every Legwork guide plays in Polestar, like Polestar's own guides. Legwork has no tracker or arrow of its own.

- Legwork guides are in Polestar's guide list under **Legwork**, named after your goal. Press Play in Polestar on Legwork's Guides tab, or click a plan in the list there.
- **Steps tick in Polestar** as you pick up, complete and hand in quests, loot, kill, level, open a vendor or trainer, and fly. A step Polestar can't check by itself shows as a task you tick there by hand.
- **The arrow and map pins** are Polestar's. They work on the four maps Forever redrew too.
- **Change or redo a plan:** tell your AI app ("redo my plan from where I am"), then press Load my plan. It sees where you are and rebuilds it.
- **Guides keep working with your AI app closed.** It only needs to be open to make a new plan.
- **When a plan is done,** the next plan you asked for starts in Polestar by itself.

More:

- **Flights:** open any flight map once (talk to a flight master), then press Load my plan. After that, plans say when to fly and from where, and when your Hearthstone is quicker. Every flight you take is timed, so estimates turn into real times.
- **Not used:** right-click any addon's tile in **My addons** (under Setup) (or click its line at the bottom of Settings) and Legwork stops using it: no tile, no reminders, no install. With Polestar not used, your guide shows on Legwork's own step card with Done, Skip and an arrow. The same Settings line brings an addon back.
- **Too much on screen, or too little?** Click the orc icon by the minimap, then **Setup**. Pick **Just my guide** or **My guide and helpers**, or tick single lines. Switching a whole addon on or off (OneForAll's dungeon tracker and loot feed, for example) takes one loading screen, which **Done** makes; OneForAll's quest chains keep working with it off.
- **Quiet helpers:** at the bottom of the orc icon's list, under **Do it for me**. Sell grey items at vendors, repair at vendors, and accept and hand in your guide's quests are off until you tick them; hold Shift to skip one once. Two more only say something: how long a flight takes, and when loot is on your Gear upgrades list.
- **Find a group:** shows on your guide when the next steps need a dungeon or a group. It opens LFG Forever and tells you which dungeon to look for.
- **PathLab:** comes with Legwork and finds the learned shortcut to your step: ledges, safe drops, back ways, flights and boats. Polestar draws the proper way, by road, next to it; for one line, open **Setup**, then **Sets**, and click **Show one**. Without Polestar, Legwork hands it each step's place.
- **Sets** (under Setup): every addon you have, on or off with a click (it changes at the next loading screen). Save what's on as a named set and switch sets with one click. If another dungeon map addon is on, **Let Dungeon Maps take over** pauses it. If two or more addons do the same job (three flight timers, two boss mods), Sets says so and offers to pause one; **Resume** brings it back. Legwork's own helpers pause themselves when another addon already does their job (Settings shows **Paused** and who does it; click to run both).
- **Settings** (under Setup): switch any feature off (flight steps, loot and recipe recording, the minimap button and more) and set your role for gear.
- **Keys and locked doors:** ask for a brief or a guide and your AI says first when a door needs a key you don't have, and how to get it. Legwork learns your keys at the first loading screen after updating to 0.34.
- **"Can I sell this?"** Legwork follows your quest chains ahead, so your AI knows which items a later quest will take.
- **Gold plans** need Auctionator prices: do a Full Scan at the auction house, then press Load my plan. Every gold answer says how old the prices are, and farming spots how many kills the number rests on. Open each profession window once so Legwork knows your recipes.
- **Rotation review:** after a dungeon or raid fight, ask your AI "review my rotation". Legwork turns the combat log on by itself inside instances; elsewhere type `/combatlog` first.
- `/lw lfg` puts a group message in your chat box, `/lw play <name>` plays one of your plans in Polestar, `/lw check` lists the addons Legwork found.
- **Updates:** new versions download by themselves and take over while your AI app stays open. The game says at login when it wants one restart for the new addon. If you switched off **Download updates by itself**, Legwork reminds you in chat at every login instead. Ask your AI app to **"update Legwork from github.com/kentarororo/legwork"**: with Legwork connected it uses its update tool; an agent that can run commands follows the repo's AGENTS.md and runs the install line. Either way it downloads the new version from GitHub and checks it. Then restart your AI app and the game once. No AI app? Run the install line again, or drag the new `legwork.mcpb` onto Claude's Extensions page. The Legwork window says **Legwork updated: quit and restart the game** when a full restart is needed.
- **Something wrong?** Type `/lw note <what went wrong>`. Later, ask your AI for a "Legwork feedback report" and share it with the [feedback form](https://github.com/kentarororo/legwork/issues/new?template=plan-feedback.yml) if you like. That report goes nowhere unless you post it.

## If something's off

Ask your AI to **"run Legwork doctor"**. It checks the game folder, the addons Legwork comes with, the Legwork addon, versions and your plans, fixes what it safely can (it restores lost plans and recreates the inbox folder) and tells you what's left.

| Problem | Fix |
| --- | --- |
| Your AI says Legwork can't save into the game folder | Do the steps it gives you, then say "done". On Windows it is usually **Controlled folder access**: Windows Security > Virus & threat protection > Manage ransomware protection > Allow an app through Controlled folder access > Add an allowed app > Recently blocked apps. On a Mac: System Settings > Privacy & Security > Files & Folders, or the folder's Sharing & Permissions in Finder (Command-I). Leave the protection itself on. |
| Your AI says it can't find the game | Tell it the folder in chat: *"my game is in E:\Games\World of Warcraft"*. It remembers. |
| The app asks before every Legwork step | Pick **Always allow**, not Allow once. In Claude, all at once: **Customize > Connectors > Legwork**. Codex, ChatGPT desktop and Gemini CLI: run the install line again and answer yes. |
| The app offers to control your screen for Legwork | Say no. Legwork works through files and never needs screen control. |
| Double-clicking `legwork.mcpb` does nothing, or Windows asks which app to open it with | Drag it onto Claude's **Extensions** page instead (step 3). If your browser saved it as `legwork.zip` or `legwork.mcpb.zip`, rename it back to `legwork.mcpb` first. |
| The installer says "Legwork needs Node.js" | Install the LTS version from [nodejs.org](https://nodejs.org), then run the line again. |
| The installer skipped a config "it couldn't read" | That file has comments in it. Add the `legwork` block from `legwork-mcp.json` by hand. |
| "update Legwork" fails | Run the install line again; it does the same from a terminal. |
| "Couldn't find Questie's Forever database" | Legwork installs QuestieDB itself, so this means the download hasn't finished or couldn't run: wait a minute and ask again, or ask your AI to "run Legwork doctor". If the game is somewhere unusual, set the World of Warcraft folder (Claude: extension settings; others: `LEGWORK_WOW_PATH`). You can also install Questie or QuestieDB from CurseForge. |
| In game: "QuestieDB is missing", or Polestar or OneForAll | Open your AI app once: Legwork puts it in for you. Then quit and start the game. (CurseForge has all three too.) |
| An addon isn't there (TacoTip, LFG Forever...) | Click the orc icon: its line says why. Usually: keep your AI app open for a few minutes, then **quit and start the game** (a reload isn't enough for a new addon). TacoTip has no window of its own: point at a player to see gear score. |
| The plan never says to fly | Open any flight map once (talk to a flight master), then press Load my plan. Flights are only suggested when they save at least a minute. |
| "Legwork needs Polestar to show guides" | Open your AI app once so Legwork can install it, then quit and start the game. Or set Polestar to Not used and Legwork shows guides on its own step card. |
| "Polestar is switched off or too old for Legwork" | Tick Polestar in the AddOns list on the character screen (or update it in CurseForge), then restart the game. |
| Polestar shows nothing | Type `/polestar` to show it, or press Play in Polestar on Legwork's Guides tab. |
| No arrow | The arrow is Polestar's: check Polestar's own settings, and note that addons get no position inside dungeons. |
| The first answer takes minutes | That's the one-time download of the addons (about 285 MB). Later starts are quick. |
| I want something set up differently | Ask your AI: "sell my greys for me", "I don't want Polestar", "what is Legwork doing for me?". The change lands at the next loading screen. Or click the orc icon and tick it yourself. |
| Guide me says it can't find the goal | Try other words ("ony attune", "scholo key") or ask your AI app, which can search online. |
| Guide me saved, but no guide in Polestar | Your AI app must be open in the background. Wait a few seconds, then press Load my plan. |
| Window says "Legwork updated: quit and restart the game" | Quit WoW fully and start it again; a /reload isn't enough for new addon files. |
| Can't find the Legwork button | Press Escape: there is a Legwork button on top of the game menu. Or look for the orc icon on the minimap's rim, or open the game's addon menu under the minimap and click Legwork. If neither is there, restart the game fully and tick Legwork in the AddOns list. |
| Plan doesn't show | Press Load my plan. If doctor says the inbox folder was just created, restart the game once. |
| "Versions don't match" | Install the addon and connector from the same release. |
| Old snapshot | Press Load my plan. Legwork also saves after hand-ins, level-ups and zone changes, written to disk at your next reload or logout. |
