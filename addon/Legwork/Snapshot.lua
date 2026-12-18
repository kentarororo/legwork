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

function S.Take()
  local d = db()
  local key = C.CharKey()
  local old = d.chars[key] or {}
  local name, realm = UnitFullName("player")
  local _, classFile, classId = UnitClass("player")
  local raceName, raceFile, raceId = UnitRace("player")
  local map, x, y = C.Position()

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
    money = GetMoney(),
    map = map, x = x, y = y,
    zone = GetRealZoneText and GetRealZoneText() or nil,
    subzone = GetSubZoneText and GetSubZoneText() or nil,
    hearth = GetBindLocation and GetBindLocation() or nil,
    completed = table.concat(C.CompletedQuests(), ","),
    log = logList,
    bags = C.ScanBags(C.CarriedBags()),
    bank = old.bank, bankTime = old.bankTime,
    reps = C.Reputations(),
    skills = C.Skills(),
  }
  -- While the game is loading or tearing down, these can read as empty.
  -- Never let an empty read replace good data.
  if snap.completed == "" and (old.completed or "") ~= "" then
    snap.completed = old.completed
    if (snap.money or 0) == 0 then snap.money = old.money end
  end
  if next(snap.bags or {}) == nil and old.bags and next(old.bags) ~= nil then snap.bags = old.bags end
  d.chars[key] = snap
  d.lastChar = key
  return snap
end

function S.TakeBank()
  local d = db()
  local key = C.CharKey()
  d.chars[key] = d.chars[key] or {}
  d.chars[key].bank = C.ScanBags(C.BankBags())
  d.chars[key].bankTime = time()
end
