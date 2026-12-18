-- Minimal WoW API mock to run Legwork's Lua outside the game. Set MOCK before loading.
local STATE = assert(MOCK, "set MOCK first")
function UnitFullName() return STATE.name, STATE.realm end
function GetRealmName() return STATE.realm end
function UnitClass() return "Paladin", STATE.class, STATE.classId end
function UnitRace() return STATE.race, STATE.raceFile, STATE.raceId end
function UnitFactionGroup() return STATE.faction end
function UnitLevel() return STATE.level end
function UnitXP() return 1000 end
function UnitXPMax() return 5000 end
function GetMoney() return STATE.money or 1234567 end
function GetRealZoneText() return STATE.zone end
function GetSubZoneText() return "" end
function GetBindLocation() return "Orgrimmar" end
function time() return STATE.now or os.time() end
function GetAddOnMetadata(_, field) if field == "Version" then return STATE.version or "0.3.1" end end
-- Other addons: STATE.addons = { QuestieDB = "installed", TomTom = "loaded" } by default.
local function addonState(n) return ((STATE.addons or { QuestieDB = "installed", TomTom = "loaded" })[n]) or "missing" end
C_AddOns = {
  IsAddOnLoaded = function(n) return addonState(n) == "loaded" end,
  GetAddOnInfo = function(n)
    local st = addonState(n)
    return n, n, "", st ~= "missing", st == "missing" and "MISSING" or (st == "installed" and "DISABLED" or nil)
  end,
  GetAddOnMetadata = function(_, field) if field == "Version" then return STATE.version or "0.3.1" end end,
}
function date(fmt) return os.date(fmt, STATE.now or os.time()) end
function IsInInstance() return STATE.instance ~= nil end
function GetInstanceInfo() return STATE.instance end
C_Map = {
  GetBestMapForUnit = function() return STATE.map or 1454 end,
  GetPlayerMapPosition = function() return { GetXY = function() return STATE.x or 0.45, STATE.y or 0.6 end } end,
}
local function isDone(id) for _, q in ipairs(STATE.completed) do if q == id then return true end end return false end
C_QuestLog = {
  GetAllCompletedQuestIDs = function() return STATE.completed end,
  IsQuestFlaggedCompleted = isDone,
  GetQuestObjectives = function(id) return (STATE.objectives or {})[id] or {} end,
}
function GetNumQuestLogEntries() return #STATE.log end
function GetQuestLogTitle(i) local q = STATE.log[i]; return q.title, 60, nil, false, nil, q.complete and 1 or nil, nil, q.id end
C_Container = {
  GetContainerNumSlots = function(b) return b == 0 and #STATE.bags or 0 end,
  GetContainerItemInfo = function(b, s) local it = STATE.bags[s]; if it then return { itemID = it[1], stackCount = it[2] } end end,
}
function GetNumFactions() return 0 end
function GetNumSkillLines() return 1 end
function GetSkillLineInfo() return "Blacksmithing", false, nil, 210, nil, nil, 300 end
C_Item = { GetItemCount = function(id) for _, it in pairs(STATE.bags) do if it[1] == id then return it[2] end end return 0 end }
function IsQuestFlaggedCompleted(id) return isDone(id) end
function NumTaxiNodes() return #(STATE.taxi or {}) end
function TaxiNodeName(i) return STATE.taxi[i][1] end
function TaxiNodeGetType(i) return STATE.taxi[i][2] end
function InCombatLockdown() return false end
NUM_BAG_SLOTS = 4

-- Serializer in the style the game writes SavedVariables.
local function ser(v, ind)
  local t = type(v)
  if t == "string" then return string.format("%q", v) end
  if t ~= "table" then return tostring(v) end
  local out = { "{\n" }
  local keys = {}
  for k in pairs(v) do keys[#keys + 1] = k end
  table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
  for _, k in ipairs(keys) do
    local ks = type(k) == "number" and ("[" .. k .. "]") or ("[" .. string.format("%q", k) .. "]")
    out[#out + 1] = ind .. "\t" .. ks .. " = " .. ser(v[k], ind .. "\t") .. ",\n"
  end
  out[#out + 1] = ind .. "}"
  return table.concat(out)
end
function DUMP_SV(name) return name .. " = " .. ser(_G[name], "") .. "\n" end
