# Third-party code and data

## Shipped with Legwork
- npm dependencies of the connector (see connector/package-lock.json). All are under MIT, ISC, BSD, Apache-2.0 or
  Unlicense terms, which are compatible with GPL-3.0-only.
- fengari (MIT): a Lua VM in JavaScript, used to read OneForAll's data files from your install.

- Asking inside the game follows Forever AI Companion by lucasmenares,
  https://github.com/lucasmenares/forever-ai-companion. Taken from it, rewritten: telling the game something with sound
  files that are empty or silent (and asking again a moment later whether they play), a row of load-on-demand addons
  that each bring one message, where Claude Code, Codex and Antigravity sit on a computer, the arguments that keep
  each of them to a plain chat, and the silent WAV. In `addon/Legwork/Chat.lua`, `connector/src/claude.mjs`, `connector/src/answerers.mjs`,
  `connector/src/talk.mjs` and `connector/src/live.mjs`. None of its name, characters, stories, art or voice files is
  used. Its licence:

  > MIT License
  >
  > Copyright (c) 2026 lucasmenares
  >
  > Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
  > documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
  > rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
  > permit persons to whom the Software is furnished to do so, subject to the following conditions:
  >
  > The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
  > Software.
  >
  > THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
  > WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
  > COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
  > OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
- Stat weights for level 60 damage builds in `connector/src/weights.mjs`: from MythicSim,
  https://mythicsim.com/wow-forever/stat-priority (read 26 Dec 2026), licensed CC BY 4.0
  (https://creativecommons.org/licenses/by/4.0/). Changed: hit, crit, haste and expertise are given per 1% instead of
  per point of rating, and stats Legwork can't read are left out.
- Facts, not files: how much hit is needed against each enemy level is as measured by Ask Mr. Robot
  (https://www.askmrrobot.com/forever/mechanics/hit-cap); rating per percent is as listed by Classic WoW Forever
  (https://classicwowforever.com/hit-cap/).

- The Windows installer (`dist/Install-Legwork.exe`) carries Node.js (https://nodejs.org), unchanged, with its licence
  (`node-LICENSE.txt` next to it), and is made with NSIS (https://nsis.sourceforge.io, zlib/libpng licence).

## Carried along unchanged, not part of Legwork and not under its licence
Each of these is its author's own release, byte for byte (version and SHA-256 in `connector/companions.json`), kept
in `dist/companions/` so the connector can install it for a player who doesn't have it. A copy the player installed is
never touched. None of their code, data or art is used in Legwork's own files, and every licence and notice file they
ship stays inside their zip. Legwork's own licence covers Legwork's files only.

- QuestieDB 1.1.16 for Forever (addon folder `QuestieDB`) by the Questie team,
  https://www.curseforge.com/wow/addons/questiedb. Quest, NPC, object and item data; Legwork reads it from the
  player's AddOns folder. Its own LICENSE.md (inside the zip) is the authority and is not a plain open-source grant:
  it says to treat content it doesn't cover as "all rights reserved" when in doubt, because not every historic
  contributor has agreed to a licence, and that the Questie team itself is fine with copying under GPLv3 terms and is
  moving the project to GPL-3.0. Legwork carries the team's unchanged release on those GPLv3 terms, under its own
  name, with its licence, provenance and GPL files intact. Legwork is not Questie and is not endorsed by the Questie
  team. If the Questie team or a contributor objects, the zip comes out and players install QuestieDB from CurseForge.
- OneForAll - Forever 6.19.1 (addon folder `OneForAll`) by Smoergi,
  https://www.curseforge.com/wow/addons/oneforall-forever. GPL-3.0-or-later (LICENSE.txt and
  THIRD_PARTY_LICENSES.txt inside the zip; its source is the Lua in the same zip). Legwork reads its guide data from
  the player's AddOns folder in a sandbox and reads which of its own switches the player has on.
- Polestar 0.5.1 (addon folders `Polestar` and 24 more beginning `Polestar_`) by the Polestar authors,
  https://www.curseforge.com/wow/addons/polestar, source https://github.com/Polestar-Guides/polestar. GPL-3.0-only
  (LICENSE, LICENSE-NODES.txt and the LICENSE-DATA.txt files inside the zip). The zip is 78 MB, so it is kept as two
  byte ranges of the same file (`dist/companions/Polestar-0.5.1.zip.part1` and `.part2`): joined in order they are the
  authors' zip again, and the checksum is checked on the whole. Legwork hands guides to Polestar through its public
  API and never writes its settings; unless the player ticks Polestar's extras it asks for Polestar's own Lite Mode with `/polestar lite`, as the
  player could.
- Dungeon Maps Navigation 2.9.7 (addon folder `DungeonNav`) by Stiven_RS, https://www.curseforge.com/wow/addons/dungeon-maps-navigation.
  All rights reserved by its author (see the LICENSE.txt inside the zip). `dist/companions/DungeonNav-2.9.7.zip` is the
  author's own release, byte for byte (SHA-256 in `connector/companions.json`), included with the authors' permission so
  the connector can install it for players who don't have it. Its LICENSE.txt names content it does not own: the maps of
  the new dungeons are by Santiago Reyes (Atlas de Azeroth Forever), loot data comes from Wowhead, translations are by
  LuChuJiu, zeachiean, mecazod and Zhang Chen, and game art is Blizzard's. Legwork's GPL-3.0 licence does not apply to
  it, none of its code or art is used in Legwork's own files, and Legwork only opens it through its `/dnav` command and
  addon-menu entry (`/dnav overlay`, once, for a player who switches the first-dungeon overlay on; and once to put away
  the overlay Legwork 0.24.1 had switched on). Don't reuse the zip from here: ask its author.
- LFG Forever 4.0.0 (addon folder `LFGForever`) by Artefius, https://www.curseforge.com/wow/addons/lfg-forever.
  GPL-3.0 (the LICENSE inside the zip; its source is the Lua in the same zip). `dist/companions/LFGForever-4.0.0.zip`
  is the author's own release, byte for byte (SHA-256 in `connector/companions.json`), included with the author's
  permission so the connector can install it for players who don't have it. None of its code is used in Legwork's
  own files; Legwork only opens it through its addon-menu entry and its `/lfg` command.
- PathLab 2.17.0 (addon folder `Pathlab`) by JomDarbert, https://www.curseforge.com/wow/addons/pathlab.
  All rights reserved by its author (its CurseForge page; the zip has no licence file). It is the author's own release,
  byte for byte (SHA-256 in `connector/companions.json`), included with the author's permission so the connector can
  install it for players who don't have it. The zip is 110 MB, over GitHub's 100 MB limit for one file, so it is kept
  as three byte ranges of the same file (`dist/companions/PathLab-2.17.0.zip.part1` to `.part3`): joined in order they
  are the author's zip again, and the checksum is checked on the whole. Legwork's GPL-3.0 licence does not apply to
  it and none of its code or data is used in Legwork's own files. Legwork opens it through its `/pathlab` command,
  hands it a place to go through its public API (`PathlabAPI.SetGoal` and `ClearGoal`), and reads the options the
  player set in it. It sets one of them: when the player asks for one route line, Legwork switches PathLab's
  "Follow guides" off, and puts it back when they want both. When the player unticks
  Routes and travel buttons it closes PathLab's services panel with `/pathlab services`.
  Don't reuse the zip from here: ask its author.
- TacoTip 1.3.3 (addon folder `TacoTip`) by AcidBomb, based on kebabstorm's TacoTip,
  https://www.curseforge.com/wow/addons/tacotip-gearscore. MIT (the LICENSE inside the zip, with the notices of the
  libraries and fonts it carries next to them). `dist/companions/TacoTip-1.3.3.zip` is the author's own release, byte
  for byte (SHA-256 in `connector/companions.json`). None of its code is used in Legwork's own files. For a player who
  has never run TacoTip, Legwork gives it starting settings (`TacoTipConfig`): gear score, item level and talents on,
  its portrait, bars, pop-ups and sounds off. Saved TacoTip settings are never touched.

No code from Polestar, RestedXP, OneForAll, Questie or QuestieDB is in Legwork's own files. Where Legwork follows a
pattern from Polestar, it is written in Legwork's own code. RestedXP's guides and data are never shipped.

## Read from your own install at runtime
- QuestieDB: quests, NPCs, objects, items and their places.
- OneForAll - Forever: dungeon keys, attunements, class quests and special chains.
- Polestar: item stats.
- RestedXP: flight times you have recorded, if installed. Never shipped.
- Auctionator: your own price scans, if installed. Never shipped.

Legwork is not made by or endorsed by the authors of QuestieDB, Questie, OneForAll, Polestar, RestedXP or
Auctionator, TacoTip's included. Dungeon Maps Navigation, LFG Forever and PathLab are made by their own authors, who allowed Legwork to
carry them.
