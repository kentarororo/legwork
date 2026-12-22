-- Legwork: feature switches, set in the Legwork window (Settings tab). Everything is on unless the
-- player turns it off, except the few marked off = true. Stored account-wide in LegworkDB.settings; the connector reads some of them
-- too (travel steps, and the role used for gear).
local ADDON, ns = ...
local C = ns.C
local Set = {}
ns.Settings = Set

-- In the order the Settings tab lists them.
Set.LIST = {
  { key = "travel",   label = "Flights and Hearthstone in plans",   help = "Plans include flight, Hearthstone and boat steps when they're quicker. Off: plans only list where to go." },
  { key = "flights",  label = "Learn flight paths and times",       help = "Records the flight map and how long your flights take, for better travel steps." },
  { key = "lookup",   label = "Look up item stats for gear",        help = "Looks up the stats of items in your gear list, a few at a time, so upgrades are exact." },
  { key = "loot",     label = "Record what mobs drop",              help = "Counts kills, loot and coin per mob and gathering per zone, for farming and gold plans." },
  { key = "recipes",  label = "Record your recipes",                help = "Reads a profession's recipes when you open its window, for crafting and skill-up plans." },
  { key = "combatlog", label = "Combat log in dungeons and raids",  help = "Turns on the game's combat log file inside instances (and off again when you leave) for rotation reviews after a fight. Also ticks Advanced Combat Logging, which adds energy, rage and mana to the log." },
  { key = "journal",  label = "Keep a play log for feedback",       help = "Which steps ticked, were skipped or noted, kept on this computer. Nothing is sent anywhere." },
  { key = "updates",  label = "Tell me when a new Legwork is out",   help = "Once a day the connector asks GitHub for the newest version number and Legwork tells you here when there's a newer one. Nothing about you is sent." },
  { key = "autoupdate", label = "Download updates by itself", help = "When a new Legwork is out, the connector downloads it from GitHub, checks it against its checksum, and runs it the next time your AI app starts; the addon updates after one game restart. If a new version fails to start, the one you had runs again. Off: Legwork only tells you, and you ask your AI app to update." },
  { key = "companions", label = "Install partner addons for me", help = "Legwork comes with Dungeon Maps Navigation by Stiven_RS (maps of the new dungeons by Santiago Reyes) and LFG Forever by Artefius, included with their authors' permission. If you don't have one, the connector puts it in your AddOns folder and Legwork tells you to restart the game once. A copy you installed yourself is never touched, and if you delete one, it stays deleted. Off: nothing but Legwork is installed." },
  { key = "owncard",  label = "Step card and arrow without Polestar", help = "Only when Polestar is set to Not used below: Legwork shows the step you're on in its own small card, with Done, Skip and an arrow to the place. Off: the steps are only listed on the Guides tab." },
  { key = "floating", label = "Legwork button on screen",           help = "The Legwork boot button on your screen: click opens the Legwork window, right-click syncs, drag it anywhere. It glows when a new Legwork is out." },
  { key = "gamemenu", label = "Legwork button in the Escape menu",  help = "A big Legwork button on top of the game menu you get with Escape. Click it to open the Legwork window." },
  { key = "minimap",  label = "Minimap button",                     help = "Left-click opens the Legwork window, right-click syncs. Drag it around the minimap." },
}

Set.ROLES = { "auto", "tank", "healer", "melee", "agile", "ranged", "caster" }
Set.ROLE_NAMES = { auto = "Auto (class and talents)", tank = "Tank", healer = "Healer", melee = "Melee, Strength", agile = "Melee, Agility",
  ranged = "Ranged", caster = "Caster" }

local function db()
  LegworkDB = LegworkDB or {}
  LegworkDB.settings = LegworkDB.settings or {}
  return LegworkDB.settings
end

local OFF = {}
for _, e in ipairs(Set.LIST) do if e.off then OFF[e.key] = true end end
function Set.On(key)
  local v = db()[key]
  if v == nil then return not OFF[key] end
  return v ~= false
end

function Set.Toggle(key, value)
  local s = db()
  if value == nil then value = not Set.On(key) end
  s[key] = value and true or false
  if Set.OnChange then Set.OnChange(key, value) end
  return value
end

-- Addons the player told Legwork not to use: hidden on Home, no reminders about them, nothing handed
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
  for i, r in ipairs(Set.ROLES) do if r == cur then nxt = Set.ROLES[i % #Set.ROLES + 1] end end
  s.roles[C.CharKey()] = nxt
  return nxt
end
