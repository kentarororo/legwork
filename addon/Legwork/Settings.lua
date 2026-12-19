-- Legwork: feature switches, set in the Legwork window (Settings tab). Everything is on unless the
-- player turns it off. Stored account-wide in LegworkDB.settings; the connector reads some of them
-- too (travel steps, and the role used for gear).
local ADDON, ns = ...
local C = ns.C
local Set = {}
ns.Settings = Set

-- In the order the Settings tab lists them.
Set.LIST = {
  { key = "card",     label = "Show the tracker card",              help = "The card with your current step (the target button sits beside it). The Legwork window and minimap button still work when it's hidden." },
  { key = "arrow",    label = "Point the arrow at each step",       help = "TomTom's arrow, or the game's map pin without TomTom." },
  { key = "target",   label = "Target button",                      help = "A button (and a key you can bind) that targets the current step's NPC or mob when you press it." },
  { key = "headsup",  label = "Say when a step's target is nearby", help = "A chat line and a ping when its nameplate appears, out of combat only." },
  { key = "travel",   label = "Flights and Hearthstone in plans",   help = "Plans include flight, Hearthstone and boat steps when they're quicker. Off: plans only list where to go." },
  { key = "flights",  label = "Learn flight paths and times",       help = "Records the flight map and how long your flights take, for better travel steps." },
  { key = "lookup",   label = "Look up item stats for gear",        help = "Looks up the stats of items in your gear list, a few at a time, so upgrades are exact." },
  { key = "loot",     label = "Record what mobs drop",              help = "Counts kills, loot and coin per mob and gathering per zone, for farming and gold plans." },
  { key = "recipes",  label = "Record your recipes",                help = "Reads a profession's recipes when you open its window, for crafting and skill-up plans." },
  { key = "bosses",   label = "Tick bosses in dungeon plans",       help = "A boss step ticks itself when that boss dies." },
  { key = "combatlog", label = "Combat log in dungeons and raids",  help = "Turns on the game's combat log file inside instances (and off again when you leave) for rotation reviews after a fight. Also ticks Advanced Combat Logging, which adds energy, rage and mana to the log." },
  { key = "autoanswer", label = "Answer what I ask by itself",     help = "While your AI app is open on this computer, the connector answers questions and buttons here without you switching to it (through Claude Code or an API key; Gear, Gold, Dungeon and Replan need neither). Off: say \"check Legwork\" in the app." },
  { key = "autoload", label = "Load replies by themselves",         help = "When a reply should be ready, Legwork reloads once to show it (up to three tries). Never in combat, in a dungeon or while you type." },
  { key = "journal",  label = "Keep a play log for feedback",       help = "Which steps ticked, were skipped or noted, kept on this computer. Nothing is sent anywhere." },
  { key = "deps",     label = "Warn at login if QuestieDB is missing", help = "Legwork can't plan without QuestieDB." },
  { key = "tomtomTip", label = "Daily tip to install TomTom",       help = "Only while TomTom isn't installed or is switched off." },
  { key = "updates",  label = "Update Legwork by itself",            help = "Once a day the connector looks for a newer Legwork on GitHub and downloads it by itself; it switches on the next time your AI app starts. Nothing about you is sent." },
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

function Set.On(key) return db()[key] ~= false end

function Set.Toggle(key, value)
  local s = db()
  if value == nil then value = s[key] == false end
  s[key] = value and true or false
  if Set.OnChange then Set.OnChange(key, value) end
  return value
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
