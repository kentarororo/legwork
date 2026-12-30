![Legwork: your AI, now your WoW assistant](legwork/docs/img/banner.jpg)

**Legwork lets the AI app you already use help you play World of Warcraft: Forever.** Ask it what to do next. It knows your character, checks its plan against the game's own data, and puts the plan on your screen as a guide with an arrow. Every step ticks itself as you play. It works with Claude, ChatGPT, Codex, Gemini and other AI apps that can run MCP servers.

<p align="center"><b><a href="https://github.com/kentarororo/legwork/raw/main/legwork/dist/Install-Legwork.exe">Download for Windows</a></b> &nbsp;·&nbsp; <b><a href="https://github.com/kentarororo/legwork/raw/main/legwork/dist/Install-Legwork-Mac.zip">Download for Mac</a></b> &nbsp;·&nbsp; <a href="#install">How to install</a> &nbsp;·&nbsp; <a href="legwork/docs/GUIDE.md">Full guide</a> &nbsp;·&nbsp; <a href="legwork/docs/REFERENCE.md">Every detail</a></p>

## See it work

![You ask your AI, press Load my plan in game, and the guide with its arrow appears and ticks itself](legwork/docs/img/demo.webp)

You ask in your own words. Your AI looks at your level, quests, bags and gear, looks the rest up in the game's data, and saves a guide. You press **Load my plan** and play. The next time you ask, it knows how its last advice worked out and goes on from there.

| Say this | You get |
| --- | --- |
| *"What should I do next?"* | A route from where you stand: hand-ins first, then what is nearby. |
| *"I want to run Blackmaw Hold. What do I need first?"* | Every quest to pick up before you go in, in order, then the run. |
| *"What gear should I chase?"* | Upgrades for your role, where each one comes from, the drop chance where it is known, and which dungeon holds the most for you. |
| *"This belt or that one?"* | A verdict with the size of the gap. When the gap is too small to matter, it says so. |
| *"How do I make 50 gold tonight?"* | A plan from your own professions and your own auction prices. This one needs the [Auctionator](https://www.curseforge.com/wow/addons/auctionator) addon, which Legwork does not bring. |
| *"How did that run go?"* | This run against your last one, read from your combat log: what to press more, and which buffs you were missing. |
| *"There's too much on my screen."* | A calmer screen. Your AI changes the setup for you. |

## In the game

![In game: two routes on the map, one arrow, the guide window and gear score on a tooltip](legwork/docs/img/ingame.jpg)

You get one guide and one arrow. Every step ticks as you pick up, kill, loot, fly and hand in.

**Your map shows two ways to each step:**

- **The proper way** keeps to the roads, off steep ground and out of hostile towns.
- **The learned shortcut** is the fastest way there, the kind a veteran knows: ledges to jump, drops you survive, back ways into dungeons, flights, boats and zeppelins. It is worked out from a 3D model of the world.

On some trips the two are the same. Follow the one you like, or keep only one.

**It shows you who to look for,** for every quest in your log, with any guide or with none:

- a marker with your count over every mob you still need, and a ping when one comes into view;
- one key that targets a mob or quest giver in range and puts a skull or star on it. The button shows the key;
- soft circles on the world map and minimap where they are.

You can switch each of these off in Setup.

![The Guides tab: your guide, What next, Hand in, Guide me and every guide you have](legwork/docs/img/home.jpg)

**What next?**, **Hand in** and **Guide me** build a guide from the game's data alone, without asking an AI. Your AI app only has to be open in the background. For Guide me, type a goal such as "Onyxia attunement" or "Scholomance key" and press Enter.

## Ask without leaving the game

![In game: you ask whether a dagger is better, the answer comes back in the same window, and a plan starts in your guide](legwork/docs/img/chat.jpg)

Click the orc icon and type. **Your own Claude, ChatGPT or Gemini** answers in the same window. It knows your character as it stands that second: your level, your gear, your bags, your quest counts and the item you just pointed at. Ask for a guide and it starts by itself, with the arrow. Answers come without a loading screen (after about forty you get one), and there is nothing to pay on top of the plan you have.

Legwork uses the AI whose app is open on the same computer. The button at the top of the window picks another one. Each AI asks you to sign in once, the first time. Every question counts toward the limits of your plan.

**This part is new.** Claude and ChatGPT have each answered in the real game on a Mac, in 16 and 20 seconds. Windows and Gemini are tested outside the game so far. If it does not work on your computer, the same question is sent with one loading screen instead. [How it works, and what it does on your screen](legwork/docs/REFERENCE.md#asking-inside-the-game).

## Install

**One installer, whichever AI you use.** Tick your apps, click **Install**, done. It brings everything it needs.

1. Download it for [**Windows**](https://github.com/kentarororo/legwork/raw/main/legwork/dist/Install-Legwork.exe) or [**Mac**](https://github.com/kentarororo/legwork/raw/main/legwork/dist/Install-Legwork-Mac.zip) (unzip that one), and double-click it.
2. The AI apps on your computer are ticked already: Claude, ChatGPT, Codex, Gemini, Claude Code, Cursor, VS Code, Devin or LM Studio. Click **Install**.
3. Open your AI app, start the game, and click the orc by your minimap. If either was open, quit it first.

If you had an older Legwork, or the Claude extension, the installer takes it out, so there is only ever one.

![The installer: which AI do you use, and what to do when it is done](legwork/docs/img/installer.jpg)

Legwork's installer has no paid signature, so your computer doesn't know it yet and asks if you trust it:

- **Windows** may say "Windows protected your PC". To go on, choose **More info**, then **Run anyway**. If there is no such button, Windows is set to block every unsigned program: use another way below.
- **Mac** says it can't check the file. To go on, open **System Settings > Privacy & Security**, scroll down and choose **Open Anyway**. The one line for Terminal below does the same without that step.

<details><summary><b>Other ways: one line to paste, let your AI do it, or a file for Claude only</b></summary>

**One line** does the same as the installer, for every AI app it finds:

```sh
# Mac or Linux, in Terminal
curl -fsSL https://raw.githubusercontent.com/kentarororo/legwork/main/legwork/install.sh | sh
```
```powershell
# Windows, in PowerShell
irm https://raw.githubusercontent.com/kentarororo/legwork/main/legwork/install.ps1 | iex
```

**Let your AI do it.** Tell an agent that can run commands *"Install Legwork from github.com/kentarororo/legwork"*. The steps for it are in [AGENTS.md](legwork/AGENTS.md).

**Claude only, without an installer.** Download [**legwork.mcpb**](https://github.com/kentarororo/legwork/raw/main/legwork/dist/legwork.mcpb), open **Settings > Extensions** in Claude, drag the file onto that page and click **Install**. On Windows, don't double-click it. (If there is no Extensions row: **Settings > Desktop app**, then **Manage** next to **Extensions**.) Then ask Claude *"Connect Legwork to my game"* and choose **Always allow**.

</details>

The first time, Legwork downloads about 285 MB of addons. That takes a few minutes on a slow line. After that Legwork updates itself. If something is not working, ask your AI to *"run the Legwork doctor"*, or read the [guide](legwork/docs/GUIDE.md).

### Your first login

![The Setup tab: two buttons, or one tick each](legwork/docs/img/choose.jpg)

Tick what you like and press **Done**. Then click the **Guides** tab and **Load my plan** once, so Legwork can see your character. That one screen is the setup for everything Legwork brings. The welcome, setup and what's new windows of the other addons are put away when you log in. There are no commands to learn.

## The addons it brings

Legwork builds on seven addons that players already trust. Each one is its author's own release, unchanged. Legwork keeps them up to date: when an author brings out a newer one, it goes in by itself and the game tells you to restart once.

| Addon | By | What it does for you |
| --- | --- | --- |
| [**Polestar**](https://www.curseforge.com/wow/addons/polestar) | The Polestar authors | Shows your guide: the steps, the arrow, the map pins and the ticking. Draws the proper way to each step. |
| [**OneForAll - Forever**](https://www.curseforge.com/wow/addons/oneforall-forever) | Smoergi | Ready-made chains for keys, attunements and class quests; a dungeon tracker. |
| [**QuestieDB**](https://www.curseforge.com/wow/addons/questiedb) | The Questie team | The quest, NPC, item and drop facts behind every plan. Nothing shows in game. |
| [**PathLab**](https://www.curseforge.com/wow/addons/pathlab) | JomDarbert | Finds the learned shortcut to each step, and the way to any place you click. |
| [**Dungeon Maps Navigation**](https://www.curseforge.com/wow/addons/dungeon-maps-navigation) | Stiven_RS, with maps by Santiago Reyes | Maps of every dungeon with bosses and loot. |
| [**LFG Forever**](https://www.curseforge.com/wow/addons/lfg-forever) | Artefius | Finds dungeon and raid groups. |
| [**TacoTip**](https://www.curseforge.com/wow/addons/tacotip-gearscore) | AcidBomb, based on kebabstorm's TacoTip | Gear score, item level and talents when you point at a player. |

If you don't want one of them, untick it, or tell your AI. Who does which job, and how to change it: [every detail](legwork/docs/REFERENCE.md#what-is-on-out-of-the-box).

## What it never does

- **It never plays for you.** It doesn't move your character or cast. It targets something only when you press its button or key. It never deletes items.
- **It does no chores unasked.** Selling grey items, repairing, and taking or handing in your guide's quests stay off until you switch them on.
- **It never needs control of your screen,** and it never changes a permission for you.
- **It never sends your name, chat or combat logs to its maker.** What does leave your computer is listed here in full.

**What goes to your AI provider.** When your AI app calls a Legwork tool, the answer goes to that app's AI provider (Anthropic, if you use Claude): your character's name, realm, level, class, gold, quests, bags and reputations, plus whatever else that tool needs. A question you type in the game goes to the AI that answers it the same way (Anthropic, OpenAI or Google), through your own account.

**What goes to Legwork's maker.** Legwork keeps its own play log. When its maker has a place to receive play logs, Legwork tells you once in the game. Nothing goes before you have closed that notice. After that it sends the play log about every 20 minutes, when there is something new.

- **Sent, under a random number:** your class, race, faction, level and versions, the goals and steps of your guides and how and when they went, bosses killed, which Legwork tools were used, your own notes, and errors.
- **Never sent:** your character's name or realm, places, chat, questions typed to your AI, gear, bags, gold or combat logs.
- **Where it lands:** a private Google Sheet of Legwork's maker.
- **How to stop it:** with **Settings > Keep a play log for feedback** off, the game keeps nothing new. `LEGWORK_NO_LOGBOOK=1` stops the sending.

**What Legwork fetches.** Its own files and the addons, from this repository. If your computer has no Node.js, which Legwork runs on, the installer also gets that from nodejs.org.

Legwork reads the files the game writes and saves your plans in an addon file, the way other companion apps do. Blizzard hasn't reviewed it, so use it at your own risk.

## How it works

![Your AI app, Legwork and the game, and what goes between them](legwork/docs/img/how.jpg)

An addon can't go online or read files while you play. So the game saves your character at each loading screen. Legwork reads that for your AI, checks every plan against the game's data, and puts the plan where the game picks it up. [Questions you type in the game](legwork/docs/REFERENCE.md#asking-inside-the-game) travel another way. More: [how it works](legwork/docs/REFERENCE.md#how-it-works) and [how plans are checked](legwork/docs/HARNESS.md).

**New, and still being tested in the real game.** Most of Legwork is tested against a pretend copy of the game and the addons' real files. See the [known gaps](legwork/docs/REFERENCE.md#known-gaps), and [tell us](https://github.com/kentarororo/legwork/issues) when a guide goes wrong.

## More

- [Guide with troubleshooting](legwork/docs/GUIDE.md)
- [Every detail](legwork/docs/REFERENCE.md): settings, sets of addons, other AI apps, building it yourself
- [Changelog](legwork/docs/CHANGELOG.md)
- [For AI agents](legwork/AGENTS.md)
- [Working on Legwork](.github/CONTRIBUTING.md): how to help build it

## Credits and licence

Legwork is GPL-3.0-only ([LICENSE](LICENSE)). The addons it brings belong to their authors and keep their own licences: see [THIRD_PARTY.md](legwork/docs/THIRD_PARTY.md). Thank you to the Questie team, Smoergi, the Polestar authors, Stiven_RS, Santiago Reyes (Atlas de Azeroth Forever), Artefius, JomDarbert, AcidBomb and kebabstorm, and to lucasmenares, whose Forever AI Companion showed how a question can be answered inside the game.

Legwork is a fan project, not made or endorsed by Blizzard Entertainment or by the authors of the addons it works with. Its code is written with AI (Claude). The pictures on this page are illustrations: the orc and the landscapes are AI-made, the windows are drawn to match the real ones, and none of it is Blizzard's art.
