# Third-party code and data

## Shipped with Legwork
- npm dependencies of the connector (see connector/package-lock.json). All are under MIT, ISC, BSD, Apache-2.0 or
  Unlicense terms, which are compatible with GPL-3.0-only.
- fengari (MIT): a Lua VM in JavaScript, used to read OneForAll's data files from your install.

## Carried along unchanged, not part of Legwork and not under its licence
- Dungeon Maps Navigation 2.9.7 (addon folder `DungeonNav`) by Stiven_RS, https://www.curseforge.com/wow/addons/dungeon-maps-navigation.
  All rights reserved by its author (see the LICENSE.txt inside the zip). `dist/companions/DungeonNav-2.9.7.zip` is the
  author's own release, byte for byte (SHA-256 in `connector/companions.json`), included with the authors' permission so
  the connector can install it for players who don't have it. Its LICENSE.txt names content it does not own: the maps of
  the new dungeons are by Santiago Reyes (Atlas de Azeroth Forever), loot data comes from Wowhead, translations are by
  LuChuJiu, zeachiean, mecazod and Zhang Chen, and game art is Blizzard's. Legwork's GPL-3.0 licence does not apply to
  it, none of its code or art is used in Legwork's own files, and Legwork only opens it through its `/dnav` command and
  addon-menu entry. Don't reuse the zip from here: ask its author.
- LFG Forever 4.0.0 (addon folder `LFGForever`) by Artefius, https://www.curseforge.com/wow/addons/lfg-forever.
  GPL-3.0 (the LICENSE inside the zip; its source is the Lua in the same zip). `dist/companions/LFGForever-4.0.0.zip`
  is the author's own release, byte for byte (SHA-256 in `connector/companions.json`), included with the author's
  permission so the connector can install it for players who don't have it. None of its code is used in Legwork's
  own files; Legwork only opens it through its addon-menu entry and its `/lfg` command.

No code from Polestar, RestedXP, OneForAll or Questie is shipped in this version. Where Legwork follows a pattern
from Polestar (https://github.com/Polestar-Guides/polestar, GPL-3.0), it is written in Legwork's own code.

## Read from your own install at runtime, never shipped
- OneForAll by Smoergi (GPL-3.0): dungeon keys, attunements, class quests and special chains.
- Questie / QuestieDB (GPL-3.0): quests, NPCs, objects, items and their places.
- RestedXP: flight times you have recorded, if installed.
- Auctionator: your own price scans, if installed.
- Polestar: item stats, if installed; later versions hand guides to Polestar through its public API.

Legwork is not made by or endorsed by Polestar, OneForAll, Questie, RestedXP or Auctionator. Dungeon Maps Navigation and
LFG Forever are made by their own authors, who allowed Legwork to carry them.
