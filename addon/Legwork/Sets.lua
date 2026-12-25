-- Legwork: Sets. A set is a named combination of addons that are switched on. Pick one and Legwork
-- switches every addon the set knows on or off for this character, with one loading screen. Also here:
-- switching single addons, and pausing other dungeon map addons so Dungeon Maps has the map to itself.
-- Sets are kept account-wide in LegworkDB.sets; switching is per character, like the game's own AddOns list.
-- Nothing is ever deleted or changed on disk: this is the same on/off tick as the character screen.
local ADDON, ns = ...
local C = ns.C
local Sets = {}
ns.Sets = Sets

-- Legwork and its inbox stay on, whatever a set says.
local KEEP = { [ADDON] = true, Legwork_Inbox = true }
for i = 1, 5 do KEEP["Legwork_Live" .. i] = true end -- plans without a loading screen (Live.lua)
Sets.MAX = 12

local function who() return UnitName and UnitName("player") or nil end
local function api(n) return (C_AddOns and C_AddOns[n]) or _G[n] end
local function plain(s) return (tostring(s or ""):gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", ""):gsub("|T.-|t", "")) end
local function db()
  LegworkDB = LegworkDB or {}
  LegworkDB.sets = LegworkDB.sets or {}
  return LegworkDB.sets
end

function Sets.Kept(name) return KEEP[name] == true end

-- Ticked for this character (it loads, or would after a reload)?
function Sets.IsOn(name)
  if C_AddOns and C_AddOns.GetAddOnEnableState then
    local ok, v = pcall(C_AddOns.GetAddOnEnableState, name, who())
    if ok and type(v) == "number" then return v > 0 end
  end
  if GetAddOnEnableState then
    local ok, v = pcall(GetAddOnEnableState, who(), name)
    if ok and type(v) == "number" then return v > 0 end
  end
  return C.AddonState(name) == "loaded"
end

-- What was on when this session started: anything different now is waiting for a reload.
local atLogin
function Sets.Remember()
  atLogin = {}
  for _, a in ipairs(Sets.All()) do atLogin[a.folder] = a.on end
end

-- Every installed addon, by title.
function Sets.All()
  local out = {}
  local num, info = api("GetNumAddOns"), api("GetAddOnInfo")
  if not (num and info) then return out end
  for i = 1, num() or 0 do
    local ok, name, title, _, _, reason = pcall(info, i)
    if ok and name and reason ~= "MISSING" then
      local on = Sets.IsOn(name)
      out[#out + 1] = { folder = name, title = plain(title or name), on = on, waits = atLogin ~= nil and atLogin[name] ~= nil and atLogin[name] ~= on }
    end
  end
  table.sort(out, function(x, y) return x.title:lower() < y.title:lower() end)
  return out
end

-- Switched on or off since this session started: the game follows at the next reload.
function Sets.Waits(name) return atLogin ~= nil and atLogin[name] ~= nil and atLogin[name] ~= Sets.IsOn(name) end

function Sets.Pending()
  local n = 0
  for _, a in ipairs(Sets.All()) do if a.waits then n = n + 1 end end
  return n
end

function Sets.Switch(name, on)
  if KEEP[name] and not on then return false end
  local f = api(on and "EnableAddOn" or "DisableAddOn")
  if not f then return false end
  return (pcall(f, name, who()))
end

-- ---------- sets ----------
function Sets.List() return db() end

-- Saves what's on right now (ticks waiting for a reload included) under a name; the same name replaces.
function Sets.Save(name)
  name = plain(name):gsub("^%s+", ""):gsub("%s+$", ""):sub(1, 24)
  if name == "" then return nil, "Type a name for the set first, e.g. Raid." end
  local set = { name = name, on = {}, off = {} }
  for _, a in ipairs(Sets.All()) do
    if a.on or KEEP[a.folder] then set.on[a.folder] = true else set.off[a.folder] = true end
  end
  local list = db()
  for i, s in ipairs(list) do if s.name:lower() == name:lower() then list[i] = set; return set end end
  if #list >= Sets.MAX then return nil, ("You have %d sets, the most Legwork keeps. Shift-click one to delete it."):format(Sets.MAX) end
  list[#list + 1] = set
  return set
end

function Sets.Delete(name)
  local list = db()
  for i, s in ipairs(list) do if s.name == name then table.remove(list, i); return true end end
  return false
end

function Sets.Count(set)
  local on, off = 0, 0
  for _ in pairs(set.on or {}) do on = on + 1 end
  for _ in pairs(set.off or {}) do off = off + 1 end
  return on, off
end

-- Is every addon this set knows already the way the set wants it?
function Sets.InUse(set)
  for _, a in ipairs(Sets.All()) do
    if set.on[a.folder] and not a.on then return false end
    if set.off[a.folder] and a.on and not KEEP[a.folder] then return false end
  end
  return true
end

-- Switches to a set. Addons installed after the set was saved are left as they are. Returns how many changed.
function Sets.Apply(set)
  local n = 0
  for _, a in ipairs(Sets.All()) do
    if set.on[a.folder] and not a.on then if Sets.Switch(a.folder, true) then n = n + 1 end
    elseif set.off[a.folder] and a.on and not KEEP[a.folder] then if Sets.Switch(a.folder, false) then n = n + 1 end end
  end
  return n
end

-- ---------- dungeon maps ----------
Sets.MAPS = "DungeonNav" -- Dungeon Maps Navigation, by Stiven_RS: the dungeon map Legwork comes with.

-- Another addon that draws dungeon maps (Atlas and its parts, or anything that calls itself a dungeon or
-- instance map). AtlasLoot is a loot browser, not a map.
function Sets.IsDungeonMap(folder, title)
  local f, t = tostring(folder or ""):lower(), plain(title):lower()
  if f == Sets.MAPS:lower() or KEEP[folder] then return false end
  if f:find("^atlasloot") then return false end
  if f == "atlas" or f:find("^atlas[_%-]") or f:find("^atlasquest") then return true end
  if f:find("dungeonmap") or f:find("instancemap") then return true end
  return t:find("dungeon map", 1, true) ~= nil or t:find("instance map", 1, true) ~= nil
end

-- The other dungeon map addons that are on for this character.
function Sets.MapRivals()
  local out = {}
  for _, a in ipairs(Sets.All()) do if a.on and Sets.IsDungeonMap(a.folder, a.title) then out[#out + 1] = a end end
  return out
end

local function paused()
  LegworkDB = LegworkDB or {}
  LegworkDB.pausedMaps = LegworkDB.pausedMaps or {}
  local key = C.CharKey()
  LegworkDB.pausedMaps[key] = LegworkDB.pausedMaps[key] or {}
  return LegworkDB.pausedMaps[key]
end
-- What a Pause switched off for this character, still off and still installed.
function Sets.Paused()
  local out, list = {}, paused()
  for i = #list, 1, -1 do
    local f = list[i]
    if C.AddonState(f) == "missing" or Sets.IsOn(f) then table.remove(list, i) else table.insert(out, 1, f) end
  end
  return out
end

-- Switches one addon off for this character and remembers it, so Resume can switch it back.
function Sets.Pause(folder)
  if not Sets.Switch(folder, false) then return false end
  local list = paused()
  for _, f in ipairs(list) do if f == folder then return true end end
  list[#list + 1] = folder
  return true
end

-- Switches the other dungeon map addons off for this character (and Dungeon Maps on), and remembers
-- them so Resume can switch them back. Returns their titles; the caller reloads.
function Sets.PauseMaps()
  local names = {}
  for _, a in ipairs(Sets.MapRivals()) do
    if Sets.Pause(a.folder) then names[#names + 1] = a.title end
  end
  if C.AddonState(Sets.MAPS) ~= "missing" and not Sets.IsOn(Sets.MAPS) then Sets.Switch(Sets.MAPS, true) end
  return names
end

function Sets.ResumeMaps()
  local n = 0
  for _, f in ipairs(Sets.Paused()) do if Sets.Switch(f, true) then n = n + 1 end end
  LegworkDB.pausedMaps[C.CharKey()] = {}
  return n
end
