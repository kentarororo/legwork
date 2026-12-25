-- Legwork: the setup. One install brings a whole kit (Polestar, PathLab, Dungeon Maps Navigation,
-- LFG Forever, OneForAll, TacoTip, QuestieDB), so this file answers one question for the player and for their AI
-- app: who does each job right now? Every job has one owner out of the box:
--   guide steps and the arrow   Polestar (Legwork's own card and arrow when Polestar is set to Not used)
--   the route on your map       Polestar (PathLab when Polestar is Not used; PathLab's click keys always work)
--   maps inside dungeons        Dungeon Maps Navigation
--   finding a group             LFG Forever
--   gear score                 TacoTip on tooltips, OneForAll in the character window (the same formula)
--   flight times, selling greys, repairs, guide quests: whichever addon already does it, else Legwork's
--   own helper when its switch is on (the ones that act for you start off).
-- It also applies the changes the player asked their AI app for (the connector's settings tool writes
-- them to the inbox; they take effect at the next Sync, and one chat line says what changed).
local ADDON, ns = ...
local C, Set = ns.C, ns.Settings
local S = {}
ns.Setup = S

local function loaded(folder) return Set.Uses(folder) and C.AddonState(folder) == "loaded" end

-- { { job, who, note } } in a fixed order. who is a name, "Legwork" or "nobody".
function S.Who()
  local out = {}
  local function add(job, who, note) out[#out + 1] = { job = job, who = who, note = note } end
  local R, O, H = ns.Route, ns.Overlap, ns.Helpers
  local own = ns.OwnGuide()
  local problem = not own and ns.Polestar and ns.Polestar.Problem() or nil
  if own then
    add("Guide steps", Set.On("owncard") and "Legwork's step card" or "Legwork's Guides tab")
    if not Set.On("owncard") then add("Arrow to your step", "nobody", "the step card is switched off")
    elseif R and R.Wanted() and R.Opt("arrowPlace") == "free" then add("Arrow to your step", "PathLab")
    else add("Arrow to your step", "Legwork") end
    add("Route on your map", R and R.Loaded() and R.Wanted() and "PathLab" or "nobody")
  elseif problem then
    add("Guide steps", "nobody", problem)
    add("Arrow to your step", "nobody")
    add("Route on your map", "nobody")
  else
    add("Guide steps", "Polestar")
    add("Arrow to your step", "Polestar")
    if R and R.Double() and not R.Sorted() then add("Route on your map", "Polestar and PathLab", "two lines: Sets (under More) sorts it out")
    else add("Route on your map", "Polestar", R and R.Loaded() and R.Opt("guides") == false and "PathLab keeps to its own click keys" or nil) end
  end
  if loaded("DungeonNav") then add("Maps inside dungeons", "Dungeon Maps Navigation", ns.Dungeon and ns.Dungeon.Hint() or nil)
  else add("Maps inside dungeons", "nobody") end
  add("Find a group", loaded("LFGForever") and "LFG Forever" or "a line in your chat box")
  add("Gear score", loaded("TacoTip") and "TacoTip" or loaded("OneForAll") and "OneForAll" or "nobody", loaded("TacoTip") and "point at a player" or nil)
  for _, k in ipairs(O and O.KINDS or {}) do
    if k.helper then
      local label = k.label:sub(1, 1):upper() .. k.label:sub(2)
      if H and H.Active(k.helper) then add(label, "Legwork")
      else
        local rival = O.Doing(k)[1]
        add(label, rival and rival.title or "nobody", (not Set.On(k.helper)) and "Legwork's own switch is off" or rival and "Legwork's own switch is paused" or nil)
      end
    end
  end
  return out
end

-- For /lw check and the connector: "Guide steps: Polestar".
function S.Lines()
  local out = {}
  for _, w in ipairs(S.Who()) do out[#out + 1] = ("%s: %s%s"):format(w.job, w.who, w.note and (" (" .. w.note .. ")") or "") end
  return out
end

-- What goes into the snapshot, so the player's AI app can see the setup and talk about it.
function S.Snapshot()
  local who = {}
  for _, w in ipairs(S.Who()) do who[#who + 1] = { job = w.job, who = w.who, note = w.note } end
  local twice = {}
  if ns.Overlap then for _, e in ipairs(ns.Overlap.List()) do twice[#twice + 1] = ns.Overlap.Line(e) end end
  local addons = {}
  for _, f in ipairs({ "Polestar", "Pathlab", "DungeonNav", "LFGForever", "OneForAll", "TacoTip", "QuestieDB", "Questie", "Auctionator" }) do
    addons[f] = Set.Uses(f) and C.AddonState(f) or "not used"
  end
  return { who = who, twice = twice, addons = addons, calm = Set.On("calm"), applied = LegworkDB and LegworkDB.ui and LegworkDB.ui.settingsId or nil }
end

-- ---------- changes asked for through the AI app ----------
local KEYS
local function known(key)
  if not KEYS then KEYS = {}; for _, e in ipairs(Set.LIST) do KEYS[e.key] = e end end
  return KEYS[key]
end
local ROLE = {}
for _, r in ipairs(Set.ROLES) do ROLE[r] = true end

-- Applies Legwork_Inbox.settings once (each batch carries an id). Only Legwork's own switches, the
-- addons it uses and the gear role: nothing of another addon is touched here. Returns what changed.
function S.Apply()
  local box = _G.Legwork_Inbox and _G.Legwork_Inbox.settings
  if type(box) ~= "table" or box.id == nil then return nil end
  LegworkDB = LegworkDB or {}
  LegworkDB.ui = LegworkDB.ui or {}
  LegworkDB.settings = LegworkDB.settings or {}
  if LegworkDB.ui.settingsId == box.id then return nil end
  LegworkDB.ui.settingsId = box.id
  local db, changed = LegworkDB.settings, {}
  local set = type(box.set) == "table" and box.set or {}
  -- Calm screen first: the switches that follow it are read against what it becomes.
  if type(set.calm) == "boolean" then
    local n, was = Set.FollowCalm(set), Set.On("calm")
    db.calm = set.calm
    if n > 0 or was ~= set.calm then changed[#changed + 1] = ("%s: %s"):format(known("calm").label, set.calm and "on" or "off") end
  end
  for key, want in pairs(set) do
    local e = known(key)
    if e and key ~= "calm" and type(want) == "boolean" and Set.On(key) ~= want then
      db[key] = want
      -- Carried out at login (Screen.lua) or at the next dungeon (Dungeon.lua).
      if ns.Screen and ns.Screen.PARTS[key] then ns.Screen.Want(key, want) end
      if ns.Dungeon and key == "dungeonmap" then ns.Dungeon.Want(want) end
      changed[#changed + 1] = ("%s: %s"):format(e.label, want and "on" or "off")
    end
  end
  for folder, want in pairs(type(box.use) == "table" and box.use or {}) do
    if type(folder) == "string" and type(want) == "boolean" and folder ~= ADDON and folder ~= "QuestieDB" and Set.Uses(folder) ~= want then
      if type(db.unlinked) ~= "table" then db.unlinked = {} end
      db.unlinked[folder] = (not want) and true or nil
      changed[#changed + 1] = ("%s: %s"):format(folder, want and "used again" or "not used")
    end
  end
  if type(box.role) == "string" and ROLE[box.role] and Set.Role() ~= box.role then
    db.roles = db.roles or {}
    db.roles[C.CharKey()] = box.role
    changed[#changed + 1] = "Gear role: " .. (Set.ROLE_NAMES[box.role] or box.role)
  end
  table.sort(changed)
  if #changed > 0 and ns.Journal then ns.Journal.Add("settings", { n = #changed, by = "app" }) end
  return changed
end

-- As Legwork loads, before plans go to Polestar and before anything is built from the settings.
function S.Early()
  local ok, changed = pcall(S.Apply)
  S.changed = ok and changed or nil
end
-- At login: one line says what changed.
function S.Login()
  if S.changed == nil then S.Early() end
  local ok, changed = true, S.changed
  S.changed = nil
  if ok and changed and #changed > 0 then
    local app = ns.AppName and ns.AppName() or "your AI app"
    print(("|cffffd14dLegwork:|r %s changed %d setting%s for you: %s. (Click the kick icon to change them back.)"):format(app, #changed, #changed == 1 and "" or "s", table.concat(changed, "; ")))
  end
  return ok and changed or nil
end
