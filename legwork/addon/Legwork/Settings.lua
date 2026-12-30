-- Legwork: feature switches, set in the Legwork window (Settings tab). Everything is on unless the
-- player turns it off, except the few marked off = true (the helpers that act for the player). Stored account-wide in LegworkDB.settings; the connector reads some of them
-- too (travel steps, and the role used for gear).
local ADDON, ns = ...
local C = ns.C
local Set = {}
ns.Settings = Set

-- In the order Settings (under Setup) lists them.
Set.LIST = {
  { key = "calm", head = "YOUR SCREEN: how much of it Legwork's addons may fill.",
    label = "Calm screen", help = "Keeps the addons Legwork comes with small: your guide and its arrow, the dungeon tracker, and one Legwork button by the minimap. Polestar goes to its own Lite Mode (guide, arrow, routes, dungeons and attunements stay, its extras rest), PathLab stays on with its travel buttons, the other addons' minimap buttons hide, and Dungeon Maps' overlay waits for its key. All of it is still one click away in My addons. Each is done once, so what you switch on yourself stays on. The list behind the orc icon has a tick for each. Off: every addon shows everything it has." },
  { key = "fullpolestar", calmoff = true, label = "Polestar's extras", help = "Polestar's Full Mode: everything it does besides your guide, such as its own selling, repairs and flight timer. Off (as long as Calm screen is on, unless you switch this on): its Lite Mode, with the guide, arrow, routes, dungeons and attunements." },
  { key = "travelpanel", label = "PathLab's travel buttons", help = "PathLab's services panel, with buttons that take you to the nearest services. Off: the panel is closed, and PathLab still draws the way when you click a place." },
  { key = "addonbuttons", calmoff = true, label = "Other addons' minimap buttons", help = "The minimap buttons of Polestar, LFG Forever, Dungeon Maps and TacoTip. Off (as long as Calm screen is on, unless you switch this on): they are hidden, and each addon opens from its tile on Legwork's Home." },
  { key = "quiet", label = "Put away other addons' pop-ups", help = "What's new, welcome and setup windows of other addons, and the questions they ask in the first two minutes after you log in. Legwork closes them the way Escape does and answers nothing for you. Anything you open yourself stays, and the Setup tab shows what was put away." },
  { key = "marks", head = "FINDING THINGS: who and what your quests need, for every quest in your log.",
    label = "Mark the mobs my quests need", help = "A golden arrow over every mob your quests still need, with the count, as soon as its nameplate shows. Your other quests' mobs get a blue one while a Legwork guide plays. Needs the game's enemy nameplates." },
  { key = "ping", label = "Ping when one is near", help = "A sound and one chat line when a mob or person your step needs comes into view. The same one pings again after three minutes at the earliest, and never in a fight or a dungeon." },
  { key = "target", label = "Target button and key", help = "One button that targets the nearest mob or person your quests need and puts a skull (mob) or star (person) on it. It has a key too, the first free one of Ctrl+T, Alt+T, Ctrl+G and Alt+G, or the one you pick in Options, Keybindings. Right-click also pings it for your group. It shows only when there is somebody to target. The game does the targeting, and only when you press." },
  { key = "areas", label = "Areas on my maps", help = "Round areas on the world map and minimap where the mobs, people and places of your step are, or of all your quests when no Legwork guide plays. Point at one on the world map to see what it is for." },
  { key = "selljunk", off = true, head = "QUIET HELPERS: small chores, one chat line each, no windows. Hold Shift to skip one once.",
    label = "Sell grey items at vendors", help = "When you open a vendor, Legwork sells the grey items in your bags and says what you got for them. Only grey items, and only to a vendor: nothing is ever deleted. Hold Shift while you open the vendor to skip it." },
  { key = "repair",   off = true, label = "Repair at vendors",                  help = "When you open a vendor who repairs, Legwork repairs your gear with your own coin (never the guild bank's) and says what it cost. Hold Shift while you open the vendor to skip it." },
  { key = "autoquest", off = true, label = "Accept and hand in my guide's quests", help = "At a quest giver, Legwork accepts and hands in the quests of the guide you're playing, and no others. A reward with a choice is always left for you to pick. Hold Shift while you talk to read the quest yourself." },
  { key = "flighttime", label = "Say how long a flight takes",          help = "When you take off, one chat line says how long the flight took last time. Nothing is said for a route you haven't flown yet. Needs Learn flight paths and times." },
  { key = "wanted",   label = "Tell me when loot is on my gear list",   help = "When an item from the Gear upgrades list your AI made drops or comes up for a roll, one chat line says so. Legwork never rolls for you." },
  { key = "yield",    label = "Step aside when another addon does the same", help = "If another addon you have already does one of these jobs (Leatrix Plus selling your grey items, a flight timer addon), Legwork's own helper pauses so nothing happens twice, and Sets (under Setup) lists jobs that two or more of your addons do, with a click to pause an extra one. Off: Legwork's helpers run whatever else is loaded, and overlaps aren't listed." },
  { key = "travel",   head = "HOW LEGWORK WORKS",   label = "Flights and Hearthstone in plans",   help = "Plans include flight, Hearthstone and boat steps when they're quicker. Off: plans only list where to go." },
  { key = "flights",  label = "Learn flight paths and times",       help = "Records the flight map and how long your flights take, for better travel steps." },
  { key = "lookup",   label = "Look up item stats for gear",        help = "Looks up the stats of items in your gear list, a few at a time, so upgrades are exact." },
  { key = "loot",     label = "Record what mobs drop",              help = "Counts kills, loot and coin per mob and gathering per zone, for farming and gold plans." },
  { key = "recipes",  label = "Record your recipes",                help = "Reads a profession's recipes when you open its window, for crafting and skill-up plans." },
  { key = "combatlog", label = "Combat log in dungeons and raids",  help = "Turns on the game's combat log file inside instances (and off again when you leave) for rotation reviews after a fight. Also ticks Advanced Combat Logging, which adds energy, rage and mana to the log." },
  { key = "journal",  label = "Keep a play log for feedback",       help = "Which steps ticked, were skipped or noted, kept on this computer. Legwork tells you once when it also starts sending this log to its maker, without your character's name or realm. Off: nothing new is kept." },
  { key = "talk",     label = "Ask Legwork in the game", help = "The orc icon opens the Ask tab. Your question goes to your AI on this computer as one quick picture of the top left corner of your screen, which is deleted as soon as it is read, and the answer comes back here. It uses your own Claude, ChatGPT or Gemini account, and only when you ask something. Off: the orc icon opens the list of what's on, and you ask in your AI app." },
  { key = "live",     label = "Load plans without a loading screen", help = "Load my plan first looks for what your AI app made in one of its small helper addons (Legwork live slot 1 to 40 in the AddOns list), which needs no loading screen. When that finds nothing new, it does the usual loading screen. Off: always the loading screen." },
  { key = "updates",  label = "Tell me when a new Legwork is out",   help = "Once a day the connector asks GitHub for the newest version number and Legwork tells you here when there's a newer one. Nothing about you is sent." },
  { key = "autoupdate", label = "Download updates by itself", help = "When a new Legwork is out, the connector downloads it from GitHub, checks it against its checksum, and runs it the next time your AI app starts; the addon updates after one game restart. If a new version fails to start, the one you had runs again. Off: Legwork only tells you, and you ask your AI app to update." },
  { key = "companions", label = "Install and update the addons Legwork comes with", help = "Legwork comes with the addons it works with, each one its author's own release, unchanged: QuestieDB (quest data), OneForAll (ready-made chains), Polestar (shows your guide), Dungeon Maps Navigation by Stiven_RS (maps of the new dungeons by Santiago Reyes), LFG Forever by Artefius, PathLab by JomDarbert and TacoTip by AcidBomb (gear score on tooltips). If you don't have one, the connector puts it in your AddOns folder and Legwork tells you to restart the game once. One that goes missing is put back, and when its author brings out a newer release, the connector puts that in too, also over an older copy you installed yourself (that one is kept for two weeks in Interface\\Legwork-old-addons). To do without one, set it to Not used below. Off: nothing but Legwork is installed, and you get QuestieDB, OneForAll and Polestar yourself." },
  { key = "dungeonguide", label = "Keep my guide on screen in dungeons", help = "Polestar's guide window waits outside dungeons and raids. With this on, Legwork opens it when you walk in with a guide playing. Close it inside and it stays closed for that dungeon. Off, from the next dungeon on: open it there yourself with Polestar's tile on Legwork's Home." },
  { key = "dungeonmap", calmoff = true, label = "Switch the dungeon overlay on at my first dungeon", help = "The first time you walk into a dungeon or raid that Dungeon Maps Navigation has a map for, Legwork switches on its overlay map (a see-through map on your screen that follows you) and says the keys in one chat line. It does this once: after that Dungeon Maps remembers how you left it. Off (as long as Calm screen is on, unless you switch this on): the line only names the keys, M for the map and Shift+M for the overlay. Needs Dungeon Maps Navigation." },
  { key = "owncard",  label = "Step card and arrow without Polestar", help = "Only when Polestar is set to Not used below: Legwork shows the step you're on in its own small card, with Done, Skip and an arrow to the place. Off: the steps are only listed on the Guides tab." },
  { key = "pathlab",  label = "PathLab draws the way to my step", help = "Only when Polestar is set to Not used below: Legwork hands the place of the step you're on to PathLab, which draws the way there on your map and minimap. How it looks is set in PathLab's own window (its tile in My addons). Off: PathLab only goes where you send it yourself. When Polestar plays your guide, PathLab follows it by itself." },
  { key = "oneroute", off = true, label = "Only one route to my step", help = "Your map shows two ways to your guide's step: the proper way, by road (Polestar draws it), and the learned shortcut, with ledges, drops, flights and boats (PathLab draws it). With this on, only the proper way stays: Legwork switches PathLab's own option \"Follow guides\" off. PathLab still goes where you send it (its click keys), but no longer follows map pins or other guide addons. If you tick \"Follow guides\" in PathLab yourself, Legwork leaves it. Off: Legwork puts that option back." },
  { key = "floating", calmoff = true, label = "Legwork button on screen", help = "The orc icon on your screen (off as long as Calm screen is on, unless you switch it on or have dragged it somewhere): click opens Ask Legwork, right-click loads your plan, drag it anywhere. It glows when a new Legwork is out." },
  { key = "gamemenu", label = "Legwork button in the Escape menu",  help = "A big Legwork button on top of the game menu you get with Escape. Click it to open the Legwork window." },
  { key = "minimap",  label = "Minimap button",                     help = "The orc icon by the minimap: click opens Ask Legwork, right-click loads your plan. Drag it around the minimap." },
}

Set.ROLES = { "auto", "tank", "healer", "melee", "agile", "ranged", "meleehunter", "caster" }
Set.ROLE_NAMES = { auto = "Auto (class and talents)", tank = "Tank", healer = "Healer", melee = "Melee, Strength", agile = "Melee, Agility",
  ranged = "Ranged", meleehunter = "Melee hunter", caster = "Caster" }

local function db()
  LegworkDB = LegworkDB or {}
  LegworkDB.settings = LegworkDB.settings or {}
  return LegworkDB.settings
end

-- off = true starts off. calmoff = true starts off while the Calm screen switch is on (the boot button a
-- player has already dragged somewhere stays: they put it there).
local OFF, CALMOFF = {}, {}
for _, e in ipairs(Set.LIST) do OFF[e.key] = e.off; CALMOFF[e.key] = e.calmoff end
function Set.On(key)
  local v = db()[key]
  if v == nil and CALMOFF[key] then
    if key == "floating" and LegworkDB.ui and LegworkDB.ui.fbPoint then return true end
    return not Set.On("calm")
  end
  if v == nil then return not OFF[key] end
  return v ~= false
end

-- A helper told to carry on even though another addon does the same job ("On anyway").
function Set.Forced(key) return db()[key] == "force" end
function Set.Force(key)
  db()[key] = "force"
  if Set.OnChange then Set.OnChange(key, true) end
  return true
end

-- Calm screen was flipped: the switches it starts off (calmoff) follow it again, all but the ones in keep.
function Set.FollowCalm(keep)
  local n = 0
  for _, e in ipairs(Set.LIST) do
    if e.calmoff and not (keep and keep[e.key] ~= nil) and db()[e.key] ~= nil then db()[e.key] = nil; n = n + 1 end
  end
  if LegworkDB.calm then LegworkDB.calm.wish = nil end
  if LegworkDB.ui then LegworkDB.ui.dungeonWish = nil end
  return n
end

function Set.Toggle(key, value)
  local s = db()
  if value == nil then value = not Set.On(key) end
  s[key] = value and true or false
  if key == "calm" then Set.FollowCalm() end
  if Set.OnChange then Set.OnChange(key, value) end
  return value
end

-- Addons the player told Legwork not to use: hidden in My addons, no reminders about them, nothing handed
-- to them, and the connector neither installs them nor builds from them. Account-wide, like the rest.
function Set.Uses(folder)
  local u = db().unlinked
  return not (type(u) == "table" and u[folder])
end
function Set.Use(folder, on)
  local s = db()
  if type(s.unlinked) ~= "table" then s.unlinked = {} end
  s.unlinked[folder] = (not on) and true or nil
  if Set.OnChange then Set.OnChange("unlinked", on, folder) end
  return on and true or false
end
-- The folders not used, sorted.
function Set.NotUsed()
  local out = {}
  for k, v in pairs(type(db().unlinked) == "table" and db().unlinked or {}) do if v then out[#out + 1] = k end end
  table.sort(out)
  return out
end

function Set.Role()
  local r = db().roles
  return r and r[C.CharKey()] or "auto"
end

function Set.NextRole()
  local s = db()
  s.roles = s.roles or {}
  local cur, nxt = Set.Role(), "auto"
  local _, class = UnitClass("player")
  local list = {}
  for _, r in ipairs(Set.ROLES) do if r ~= "meleehunter" or class == "HUNTER" then list[#list + 1] = r end end
  for i, r in ipairs(list) do if r == cur then nxt = list[i % #list + 1] end end
  s.roles[C.CharKey()] = nxt
  return nxt
end
