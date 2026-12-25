-- Legwork: overlaps. Two addons doing the same job means two flight timers, two sales at one vendor or
-- two windows for one thing. Legwork looks at what is loaded, by folder name and by what each addon says
-- about itself (its title and notes), and:
--   - its own quiet helpers step aside when another addon already does that job;
--   - Sets (under More) lists every job that two or more addons do, with a click to pause an extra one.
-- Pausing is the game's own on/off tick for this character (Sets.lua). Nothing is deleted, and Legwork
-- changes no other addon's settings here (the one it does set is PathLab's "Follow guides", Route.lua).
-- Off with the Settings switch "yield".
local ADDON, ns = ...
local C, Set = ns.C, ns.Settings
local O = {}
ns.Overlap = O

local function plain(s) return (tostring(s or ""):gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", ""):gsub("|T.-|t", "")) end
local function meta(folder, field)
  local f = (C_AddOns and C_AddOns.GetAddOnMetadata) or GetAddOnMetadata
  if not f then return nil end
  local ok, v = pcall(f, folder, field)
  return ok and v or nil
end
-- Leatrix Plus keeps each option as "On" or "Off" in its saved settings: read, never written.
local function leatrix(key)
  return function()
    local d = _G.LeaPlusDB
    if type(d) ~= "table" then return nil end
    return d[key] == "On"
  end
end

-- OneForAll keeps its quality-of-life switches in OneForAllDB.qol; a switch never touched has its default.
-- Read, never written.
local function oneforall(key, default)
  return function()
    local d = type(_G.OneForAllDB) == "table" and _G.OneForAllDB.qol or nil
    local v
    if type(d) == "table" then v = d[key] end
    if v == nil then return default end
    return v and true or false
  end
end
local function either(a, b) return function() return a() or b() end end

-- Polestar keeps its settings in PolestarDB.settings, by section; one never touched has its default (on, for
-- these). In its Lite Mode none of them runs. Read, never written.
local function polestar(section, key)
  return function()
    local d = type(_G.PolestarDB) == "table" and _G.PolestarDB.settings
    if type(d) ~= "table" or (ns.Screen and ns.Screen.PolestarLite()) then return false end
    local v
    if type(d[section]) == "table" then v = d[section][key] end
    return v ~= false
  end
end
-- OneForAll and TacoTip write the same score; only in the character window do they meet.
local function twoScores()
  local cfg = _G.TacoTipConfig
  return oneforall("gearScore", true)() and type(cfg) == "table" and cfg.show_gs_character ~= false
end

-- One entry per job. An addon does the job when its folder is listed, when its own description uses one
-- of the words (a list of words means all of them), or when it is one of the "parts": big addons where the job is one option among many
-- (true = can't tell whether the option is on, so it counts; a function reads the addon's own setting).
-- helper: Legwork's own switch for the same job. keep: the addon Legwork comes with, listed first.
O.KINDS = {
  { key = "flight", label = "show flight times", helper = "flighttime",
    words = { "flight time", "flight clock", "flight timer", "flighttime", { "flight", "countdown" } },
    parts = { Leatrix_Plus = leatrix("ShowFlightTimes"), OneForAll = oneforall("flightTimes", true), Polestar = polestar("maps", "flightTimer") } },
  { key = "sell", label = "sell grey items", helper = "selljunk",
    words = { "auto sell", "autosell", { "sell", "junk" }, { "sell", "grey" }, { "sell", "gray" }, { "vendor", "greys" }, { "vendor", "grays" } },
    parts = { Leatrix_Plus = leatrix("AutoSellJunk"), ForeverForge = true, OneForAll = oneforall("sellJunk", false), Polestar = polestar("qol", "sellJunk") } },
  { key = "repair", label = "repair at vendors", helper = "repair",
    words = { "autorepair", { "auto", "repair" }, { "junk", "repair" }, "repairs your gear" },
    parts = { Leatrix_Plus = leatrix("AutoRepairGear"), ForeverForge = true, OneForAll = oneforall("autoRepair", false), Polestar = polestar("qol", "autoRepair") } },
  { key = "quests", label = "accept and hand in quests", helper = "autoquest",
    words = { "autoquest", { "auto", "quest" }, { "quest", "accept", "turn" }, { "quest", "accept", "hand in" } },
    parts = { Leatrix_Plus = leatrix("AutomateQuests"), ForeverForge = true, OneForAll = either(oneforall("autoAccept", false), oneforall("autoTurnIn", false)),
      Polestar = either(polestar("behavior", "autoAccept"), polestar("behavior", "autoTurnin")) } },
  { key = "gear", label = "call out gear upgrades", helper = "wanted", folders = { GearQuestForever = true } },
  { key = "groups", label = "find groups", keep = "LFGForever",
    folders = { LFGForever = true, LFGBulletinBoard = true, GroupBulletinBoard = true },
    words = { "group finder", "bulletin board", "looking for group" }, parts = { Polestar = polestar("groupFinder", "enabled") } },
  { key = "gearscore", label = "show your gear score in the character window", keep = "TacoTip",
    folders = { TacoTip = true }, words = { "gearscore", "gear score" }, parts = { OneForAll = twoScores } },
  -- Polestar draws route lines too, but it is the guide Legwork plays in: that pair is Route.lua's.
  { key = "route", label = "find the way and draw it on your map", keep = "Pathlab",
    folders = { Pathlab = true, ShortestPathForever = true, ShortestPath = true },
    words = { "pathfinding", "pathfinder", "shortest path" }, never = { Polestar = true } },
  { key = "guides", label = "show a step-by-step guide", keep = "Polestar",
    folders = { Polestar = true, RXPGuides = true, Guidelime = true, ZygorGuidesViewer = true } },
  { key = "questpins", label = "put quest givers on your map", folders = { Questie = true },
    parts = { OneForAll = oneforall("mapQuests", true) } },
  { key = "flightmap", label = "change the flight map", words = { "flight map", { "flight", "paths" } } },
  { key = "auction", label = "help at the auction house",
    folders = { Auctionator = true, ["Auc-Advanced"] = true, TradeSkillMaster = true, AuctionFaster = true } },
  { key = "boss", label = "give boss warnings", folders = { BigWigs = true, ["DBM-Core"] = true } },
  { key = "meter", label = "show damage meters", folders = { Details = true, Recount = true, Skada = true }, words = { "damage meter" } },
  { key = "bags", label = "replace the bag window", folders = { Baganator = true, Bagnon = true, AdiBags = true, ArkInventory = true, BetterBags = true } },
  { key = "plates", label = "replace nameplates", folders = { Plater = true, Kui_Nameplates = true, TidyPlates_ThreatPlates = true, NeatPlates = true } },
}

-- Every loaded addon but Legwork's own, with what it says about itself. Read once: the list only changes
-- at a loading screen.
local cache
local function addons()
  if cache then return cache end
  cache = {}
  for _, a in ipairs(ns.Sets and ns.Sets.All() or {}) do
    if not ns.Sets.Kept(a.folder) and C.AddonState(a.folder) == "loaded" then
      cache[#cache + 1] = { folder = a.folder, title = a.title, text = (a.folder .. " " .. a.title .. " " .. plain(meta(a.folder, "Notes"))):lower() }
    end
  end
  return cache
end
function O.Reset() cache = nil end

-- Does this addon do this job? Returns true, and "part" when it is one option of a bigger addon.
local function does(kind, a)
  if kind.never and kind.never[a.folder] then return false end
  local part = kind.parts and kind.parts[a.folder]
  if part ~= nil then
    if part == true then return true, "part" end
    return part() ~= false, "part"
  end
  if kind.folders and kind.folders[a.folder] then return true end
  for _, w in ipairs(kind.words or {}) do
    if type(w) == "string" then
      if a.text:find(w, 1, true) then return true end
    else
      local all = true
      for _, part2 in ipairs(w) do if not a.text:find(part2, 1, true) then all = false; break end end
      if all then return true end
    end
  end
  return false
end
-- How many of the jobs an addon does.
local function jobs(a)
  if a.jobs then return a.jobs end
  local n = 0
  for _, k in ipairs(O.KINDS) do if does(k, a) then n = n + 1 end end
  a.jobs = n
  return n
end

-- Who does a job right now: { { folder, title, whole, jobs } }, the addon Legwork comes with first. whole =
-- not one of the big addons where the job is a single option, so pausing it can be offered; jobs = how
-- many of these jobs it does (the offer says so when it is more than one). An addon already switched off on the
-- Sets tab (waiting for its loading screen) no longer counts.
function O.Doing(kind)
  local out = {}
  for _, a in ipairs(addons()) do
    if not ns.Sets or ns.Sets.IsOn(a.folder) then
      local yes, part = does(kind, a)
      if yes then out[#out + 1] = { folder = a.folder, title = a.title, whole = part == nil, jobs = jobs(a) } end
    end
  end
  table.sort(out, function(x, y)
    if (x.folder == kind.keep) ~= (y.folder == kind.keep) then return x.folder == kind.keep end
    return x.title:lower() < y.title:lower()
  end)
  return out
end

function O.Kind(helper)
  for _, k in ipairs(O.KINDS) do if k.helper == helper then return k end end
end

-- The addon that already does what one of Legwork's helpers does (its title), or nil.
function O.Rival(helper)
  if not Set.On("yield") then return nil end
  local k = O.Kind(helper)
  local d = k and O.Doing(k) or {}
  return d[1] and d[1].title or nil
end

-- Jobs done twice or more: { { kind, doing, legwork } }. legwork = Legwork's own helper is one of them
-- (only when the player told it to carry on next to the other addon).
function O.List()
  local out = {}
  if not Set.On("yield") then return out end
  for _, k in ipairs(O.KINDS) do
    local d = O.Doing(k)
    local ours = k.helper ~= nil and Set.Forced(k.helper)
    if #d + (ours and 1 or 0) >= 2 then out[#out + 1] = { kind = k, doing = d, legwork = ours or nil } end
  end
  return out
end

-- The one to offer pausing: the last addon in the list that can be paused (never the one Legwork comes
-- with, never a big addon where the job is one option among many).
function O.Extra(entry)
  for i = #entry.doing, 1, -1 do
    local a = entry.doing[i]
    if a.whole and a.folder ~= entry.kind.keep then return a end
  end
end

function O.Names(entry)
  local names = {}
  if entry.legwork then names[#names + 1] = "Legwork" end
  for _, a in ipairs(entry.doing) do names[#names + 1] = a.title end
  return names
end
function O.Line(entry)
  local names = O.Names(entry)
  return ("%d addons %s: %s"):format(#names, entry.kind.label, table.concat(names, ", "))
end

-- Said once per combination, at login: a new overlap, or a helper of yours that stepped aside.
function O.Announce()
  if not Set.On("yield") then return 0 end
  LegworkDB = LegworkDB or {}
  LegworkDB.ui = LegworkDB.ui or {}
  LegworkDB.ui.overlaps = LegworkDB.ui.overlaps or {}
  local seen, n = LegworkDB.ui.overlaps, 0
  local function once(key, sig, msg)
    if seen[key] == sig then return end
    seen[key] = sig
    if msg then print("|cffffd14dLegwork:|r " .. msg); n = n + 1 end
  end
  local listed = {}
  for _, e in ipairs(O.List()) do
    listed[e.kind.key] = true
    once(e.kind.key, table.concat(O.Names(e), "|"), O.Line(e) .. ". Sets (under More) can pause an extra one.")
  end
  for _, k in ipairs(O.KINDS) do
    if not listed[k.key] then once(k.key, "", nil) end
    if k.helper then
      local rival = Set.On(k.helper) and not Set.Forced(k.helper) and O.Rival(k.helper) or nil
      -- only worth a line for a helper the player switched on themselves
      local chosen = rival and LegworkDB.settings and LegworkDB.settings[k.helper] == true
      once("y:" .. k.key, rival or "", chosen and ("%s already does this, so Legwork's own switch to %s is paused (Settings)."):format(rival, k.label) or nil)
    end
  end
  -- Polestar and PathLab both drawing the way to a step (Route.lua).
  local double = ns.Route ~= nil and ns.Route.Double() and not ns.Route.Sorted()
  once("route2", double and "1" or "", double and (ns.Route.DOUBLE .. ". Sets (under More) opens the switch for either one.") or nil)
  return n
end
