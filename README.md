# Legwork: ask Claude, get the steps in game

A World of Warcraft: Forever addon plus a Claude desktop connector. You ask Claude for a goal ("what do I need before Blackmaw Hold?", "get me attuned to Onyxia") and it answers from your character's real progress. One Sync puts the plan in game: a tracker card with the current step, a checklist that ticks itself as you play, and a TomTom arrow to the next stop.

Built with Claude in one afternoon (Dec 2026). Zero hand-written code.

## What's here

| Folder | What it is |
| --- | --- |
| `addon/Legwork` | The in-game addon (Lua): snapshot, plan checklist, tracker card, TomTom arrow |
| `addon/Legwork_Inbox` | Holds the plans Claude writes. Install once; don't overwrite it on updates or you lose saved plans |
| `connector/` | The Claude desktop extension (Node MCP server). Reads Questie's Forever database and your snapshot, writes plans |
| `harness/` | Lua 5.1 mock of the WoW API for testing the addon outside the game |

## Install

The easiest way: download the ready-made files from [`dist/`](dist): `Legwork-addon.zip` for a first install, `Legwork-update.zip` to update without losing your saved plans, and `legwork.mcpb` for Claude desktop.


1. **Addon.** Copy `addon/Legwork` and `addon/Legwork_Inbox` into your Forever AddOns folder, next to Questie:
   - Mac: `/Applications/World of Warcraft/_forever_/Interface/AddOns/`
   - Windows: `C:\Program Files (x86)\World of Warcraft\_forever_\Interface\AddOns\`
2. **Restart the game once** (WoW only finds new addon folders at startup), then enable Legwork.
3. **Connector.** Open `dist/legwork.mcpb` (or build it, below) in Claude desktop (Settings > Extensions). Set the World of Warcraft folder: `/Applications/World of Warcraft` on Mac. It finds the Forever folder itself.
4. **Sync.** Click Sync on the card or type `/lw sync`.

Questie and TomTom must be installed. Legwork reads Questie's own Forever quest database at runtime, so no quest data is bundled here.

**Updating the addon:** replace only `addon/Legwork`, then `/reload`. Leave `Legwork_Inbox` alone.

## Build the connector

```sh
cd connector
npm install
npx @anthropic-ai/mcpb pack . ../legwork.mcpb
```

## Use

- In Claude: "My hunter wants to run Blackmaw Hold. What do I need first?" Claude lists the steps and saves the plan.
- In game: press **Sync**. Click the card for the full list, right-click to skip ahead, click a step to point the arrow there, shift-click to tick a step by hand.
- `/lw goal <name>` switches plans, `/lw skip` skips a step, `/lw` opens the list.

## How it works

Addons can't use the internet or read files while the game runs, so Legwork uses the two moments WoW touches the disk:

- **Sync (a /reload) writes your snapshot** to `WTF/Account/<account>/SavedVariables/Legwork.lua`: level, zone, completed quests, quest log, bags, reputations, skills.
- **The same reload reads the plan** from `Interface/AddOns/Legwork_Inbox/Inbox.lua`, an addon file the game loads fresh each time. Plans never go into SavedVariables, because the game overwrites those on reload.

Everything stays on your computer. The connector never goes online.

## Tests

```sh
cd connector && node test/t1.mjs      # Onyxia attunement plan
lua5.1 harness/run.lua addon/Legwork snap /tmp/sv.lua
lua5.1 harness/ui.lua addon/Legwork /tmp/sv.lua <path to Inbox.lua>
```

The tests expect a WoW folder with QuestieDB installed (see `connector/test/`); adjust the paths at the top of each file.

## Known gaps

- Bank items are only known after you open your bank once.
- Questie's code-based Forever corrections aren't applied, so a rare quest may show the wrong giver.
- Routes are a good order, not a provably shortest one.
- Quests with no listed giver (e.g. started from an item) need a manual tick.

## License

MIT. Quest data is not included: Legwork reads your own Questie install at runtime.

## Changelog

- **0.2.0** (18 Dec 2026): tracker card redesign, arrow follows each step automatically and re-points after loading screens, map-pin fallback.
- **0.1.1**: fixed an empty snapshot written during reload.
- **0.1.0** (17 Dec 2026): first build.
