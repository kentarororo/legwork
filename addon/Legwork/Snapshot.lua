-- Legwork: saves what the connector needs to know about this character.
-- The game writes LegworkDB to disk on /reload and on logout.
local ADDON, ns = ...
local C = ns.C
local S = {}
ns.Snapshot = S

local function db()
  LegworkDB = LegworkDB or {}
  LegworkDB.chars = LegworkDB.chars or {}
  return LegworkDB
end

-- Quests the plans care about that the game flags as done. The full completed list can come back
-- partial right after a load; asking about each one keeps the connector and the game in agreement.
local QTESTS = { quest_done = true, quest_accepted = true, quest_ready = true, objective = true }
function S.Flagged()
  local ids, out = {}, {}
  local function add(t)
    if type(t) ~= "table" then return end
    if QTESTS[t.t] and t.id then ids[t.id] = true end
    for _, sub in ipairs(t.of or {}) do add(sub) end
  end
  for _, p in ipairs(ns.Plan and ns.Plan.Plans() or {}) do
    for _, st in ipairs(p.steps or {}) do
      if st.q then ids[st.q] = true end
      add(st.done)
    end
  end
  for id in pairs(ids) do if C.IsQuestDone(id) then out[#out + 1] = id end end
  table.sort(out)
  return out
end

function S.Take()
  local d = db()
  local key = C.CharKey()
  local old = d.chars[key] or {}
  local name, realm = UnitFullName("player")
  local _, classFile, classId = UnitClass("player")
  local raceName, raceFile, raceId = UnitRace("player")
  local map, x, y = C.Position()
  local wc, wx, wy = C.PlayerWorld()

  local log, logList = C.QuestLog(), {}
  for _, q in pairs(log) do logList[#logList + 1] = q end

  local snap = {
    v = 1,
    key = key,
    name = name,
    realm = realm or GetRealmName(),
    time = time(),
    class = classFile, classId = classId,
    race = raceName, raceFile = raceFile, raceId = raceId,
    faction = UnitFactionGroup("player"),
    level = UnitLevel("player"),
    xp = UnitXP("player"), xpMax = UnitXPMax("player"),
    rested = GetXPExhaustion and GetXPExhaustion() or nil,
    unspent = C.UnspentTalents(),
    money = GetMoney(),
    map = map, x = x, y = y,
    wc = wc, wx = wx, wy = wy,
    zone = GetRealZoneText and GetRealZoneText() or nil,
    subzone = GetSubZoneText and GetSubZoneText() or nil,
    hearth = GetBindLocation and GetBindLocation() or nil,
    hearthReady = C.HearthReadyAt(),
    hearthPos = old.hearthPos,
    completed = table.concat(C.CompletedQuests(), ","),
    log = logList,
    bags = C.ScanBags(C.CarriedBags()),
    names = C.BagNames(C.CarriedBags()),
    keys = C.Keys(),
    bank = old.bank, bankNames = old.bankNames, bankTime = old.bankTime,
    taxi = old.taxi, taxiIds = old.taxiIds,
    addonVersion = C.AddonVersion(),
    reps = C.Reputations(),
    skills = C.Skills(),
    gear = C.Gear(),
    talents = C.Talents(),
    combat = C.Combat(),
  }
  snap.sets = C.Sets(snap.gear)
  -- Who does each job in this player's setup, for their AI app (Setup.lua).
  if ns.Setup then local ok, su = pcall(ns.Setup.Snapshot); if ok then snap.setup = su end end
  -- While the game is loading or tearing down, these can read as empty.
  -- Never let an empty read replace good data.
  local partial = (snap.completed == "" and (old.completed or "") ~= "") or (#(snap.gear or {}) == 0 and #(old.gear or {}) > 0)
  if snap.completed == "" and (old.completed or "") ~= "" then snap.completed = old.completed end
  if partial then
    if (snap.money or 0) == 0 then snap.money = old.money end
    if #snap.log == 0 and type(old.log) == "table" and #old.log > 0 then snap.log = old.log end
  end
  if (tonumber(old.level) or 0) > (tonumber(snap.level) or 0) then snap.level, snap.xp, snap.xpMax = old.level, old.xp, old.xpMax end
  for _, k in ipairs({ "zone", "hearth", "name", "class", "classId", "race", "raceFile", "raceId", "faction" }) do
    if (snap[k] or "") == "" then snap[k] = old[k] end
  end
  if next(snap.keys) == nil and type(old.keys) == "table" and next(old.keys) ~= nil then snap.keys = old.keys end
  snap.flagged = table.concat(S.Flagged(), ",")
  if next(snap.bags or {}) == nil and old.bags and next(old.bags) ~= nil then snap.bags, snap.names = old.bags, old.names end
  for _, k in ipairs({ "gear", "skills", "talents", "reps" }) do
    if #(snap[k] or {}) == 0 and type(old[k]) == "table" and #old[k] > 0 then snap[k] = old[k] end
  end
  -- Quest objectives and levels are the first to go when the game closes: the last good ones stand in.
  local was = {}
  for _, q in ipairs(type(old.log) == "table" and old.log or {}) do if type(q) == "table" and q.id then was[q.id] = q end end
  for _, q in ipairs(snap.log) do
    C.KeepBetter(q, was[q.id])
  end
  -- Bonus lines once read stay: a tooltip can come back without them while the game loads.
  for id, set in pairs(type(old.sets) == "table" and old.sets or {}) do
    local now = snap.sets[id]
    -- How many pieces a bonus takes, seen before it became active.
    for _, b in ipairs(now and now.b or {}) do
      if b.u then for _, o in ipairs(set.b or {}) do if o.x == b.x and not o.u then b.n, b.u = o.n, nil end end end
    end
    if not now or #now.b < #(set.b or {}) then
      local worn = false
      for _, g in ipairs(snap.gear or {}) do if g.set == id then worn = true end end
      if worn then snap.sets[id] = set end
    end
  end
  if snap.combat == nil then snap.combat = old.combat end
  d.chars[key] = snap
  d.lastChar = key
  S.TakeWorld()
  return snap
end

-- Map geometry doesn't change: read it once per addon version.
function S.TakeWorld()
  local d = db()
  local v = C.AddonVersion() or "?"
  if d.worldVersion == v and d.world and next(d.world) then return end
  local rects = C.WorldRects()
  if next(rects) then d.world, d.worldVersion = rects, v end
end

-- Called while the flight map is open. Records the flight points this character knows and,
-- account-wide per faction, where every flight point is (the connector plans flights with it).
local slotToId, hereNode = {}, nil
function S.TakeTaxi()
  if ns.Settings and not ns.Settings.On("flights") then return end
  local d = db()
  local key = C.CharKey()
  d.chars[key] = d.chars[key] or {}
  local ch = d.chars[key]
  local names = C.KnownTaxi()
  local map = C.TaxiMapNodes()
  if map then
    local fac = UnitFactionGroup("player") or "?"
    d.taxiNodes = d.taxiNodes or {}
    d.taxiNodes[fac] = d.taxiNodes[fac] or {}
    local ids = {}
    for _, id in ipairs(ch.taxiIds or {}) do ids[id] = true end
    wipe(slotToId); hereNode = nil
    for _, n in ipairs(map) do
      if n.c and n.wx then d.taxiNodes[fac][n.id] = { n = n.name, c = n.c, x = math.floor(n.wx + 0.5), y = math.floor(n.wy + 0.5) } end
      if n.slot then slotToId[n.slot] = n.id end
      if n.state == 0 then hereNode = n.id end
      if n.state == 0 or n.state == 1 then
        ids[n.id] = true
        names[#names + 1] = n.name
      end
    end
    local list = {}
    for id in pairs(ids) do list[#list + 1] = id end
    table.sort(list)
    ch.taxiIds = list
  end
  if #names == 0 then return end
  local known, list = {}, {}
  for _, n in ipairs(ch.taxi or {}) do if not known[n] then known[n] = true; list[#list + 1] = n end end
  for _, n in ipairs(names) do if not known[n] then known[n] = true; list[#list + 1] = n end end
  ch.taxi = list
end

-- Real flight times, learned from your own flights: { ["from>to"] = seconds } per faction.
local flying
function S.FlightStart(slot)
  if ns.Settings and not ns.Settings.On("flights") then return end
  local to = slotToId[slot]
  if hereNode and to and hereNode ~= to then
    flying = { from = hereNode, to = to, t = GetTime() }
    if ns.Helpers then pcall(ns.Helpers.Flight, hereNode, to) end
  end
end
function S.FlightEnd()
  if not flying then return end
  local f = flying; flying = nil
  local secs = math.floor(GetTime() - f.t + 0.5)
  if secs < 10 or secs > 1800 then return end
  local d = db()
  local fac = UnitFactionGroup("player") or "?"
  d.flightTimes = d.flightTimes or {}
  d.flightTimes[fac] = d.flightTimes[fac] or {}
  d.flightTimes[fac][f.from .. ">" .. f.to] = secs
  if ns.Journal then ns.Journal.Add("flight", { from = f.from, to = f.to, secs = secs }) end
end
function S.IsFlying() return flying ~= nil end

-- Where your Hearthstone takes you, saved when you set it at an innkeeper.
function S.TakeHearth()
  local d = db()
  local key = C.CharKey()
  d.chars[key] = d.chars[key] or {}
  local m, x, y = C.Position()
  local c, wx, wy = C.PlayerWorld()
  d.chars[key].hearthPos = { name = GetBindLocation and GetBindLocation() or nil, m = m, x = x, y = y, c = c, wx = wx, wy = wy }
end

-- Save again a little after something worth knowing happened (hand-in, level-up, new zone).
-- The game writes it to disk at the next reload or logout, so the AI never plans from stale data.
local lastTake, queued = 0, false
function S.TakeSoon()
  if queued then return end
  queued = true
  local wait = math.max(3, 20 - (time() - lastTake))
  C_Timer.After(wait, function()
    queued = false
    if InCombatLockdown and InCombatLockdown() then S.TakeSoon(); return end
    lastTake = time()
    S.Take()
  end)
end

function S.TakeBank()
  local d = db()
  local key = C.CharKey()
  d.chars[key] = d.chars[key] or {}
  d.chars[key].bank = C.ScanBags(C.BankBags())
  d.chars[key].bankNames = C.BagNames(C.BankBags())
  d.chars[key].bankTime = time()
end
