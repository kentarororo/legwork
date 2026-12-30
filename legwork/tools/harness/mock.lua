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
function GetSubZoneText() return STATE.subzone or "" end
function GetBindLocation() return STATE.bind or "Orgrimmar" end
function time() return STATE.now or os.time() end
function GetAddOnMetadata(_, field) if field == "Version" then return STATE.version or "0.4.0" end end
-- Other addons: STATE.addons = { QuestieDB = "installed", OneForAll = "installed", ... } by default.
local function addonState(n) return ((STATE.addons or { QuestieDB = "installed", OneForAll = "installed", Polestar = "loaded", Legwork_Inbox = "loaded" })[n]) or "missing" end
C_AddOns = {
  IsAddOnLoaded = function(n) return addonState(n) == "loaded" end,
  GetAddOnInfo = function(n)
    local st = addonState(n)
    return n, n, "", st ~= "missing", st == "missing" and "MISSING" or (st == "installed" and "DISABLED" or st == "old" and "INTERFACE_VERSION" or st == "demand" and "DEMAND_LOADED" or nil)
  end,
  GetAddOnMetadata = function(_, field) if field == "Version" then return STATE.version or "0.4.0" end end,
  EnableAddOn = function(n) STATE.enabled = n end,
  -- A LoadOnDemand addon: STATE.disk[name] is what its file does right now.
  LoadAddOn = function(n)
    STATE.loads = (STATE.loads or 0) + 1
    if addonState(n) ~= "demand" then return nil, "MISSING" end
    STATE.addons[n] = "loaded"
    if STATE.disk and STATE.disk[n] then STATE.disk[n]() end
    return true
  end,
}
function date(fmt) return os.date(fmt, STATE.now or os.time()) end
function IsInInstance() return STATE.instance ~= nil, STATE.instance and (STATE.instanceType or "party") or "none" end
function GetInstanceInfo() return STATE.instance, STATE.instance and (STATE.instanceType or "party") or "none", nil, nil, nil, nil, nil, STATE.instanceId end
C_Map = {
  GetBestMapForUnit = function() return STATE.map or 1454 end,
  GetPlayerMapPosition = function() return { GetXY = function() return STATE.x or 0.45, STATE.y or 0.6 end } end,
}
local function isDone(id) if (STATE.flagged or {})[id] then return true end for _, q in ipairs(STATE.completed) do if q == id then return true end end return false end
-- The quest log as Forever exposes it: the modern C_QuestLog (no Classic GetQuestLogTitle).
local function inLog(id) for _, q in ipairs(STATE.log) do if q.id == id then return q end end end
C_QuestLog = {
  GetAllCompletedQuestIDs = function() return STATE.completed end,
  IsQuestFlaggedCompleted = isDone,
  GetQuestObjectives = function(id) return (STATE.objectives or {})[id] or {} end,
  GetNumQuestLogEntries = function() return #STATE.log end,
  GetInfo = function(i) local q = STATE.log[i]; if q then return { title = q.title, level = 60, isHeader = false, questID = q.id } end end,
  IsOnQuest = function(id) return inLog(id) ~= nil end,
  ReadyForTurnIn = function(id) local q = inLog(id); return q ~= nil and q.complete == true end,
}
C_Container = {
  GetContainerNumSlots = function(b) return b == 0 and #STATE.bags or 0 end,
  -- a bag entry is { itemId, count, quality }; quality 0 is grey
  GetContainerItemLink = function(_, s) local it = STATE.bags[s]; local n = it and (STATE.links or {})[it[1]]; return n and ("|Hitem:" .. it[1] .. "::|h[" .. n .. "]|h") or nil end,
  GetContainerItemInfo = function(b, s) local it = STATE.bags[s]; if it then return { itemID = it[1], stackCount = it[2], quality = it[3], isLocked = it.locked, hasNoValue = it.noValue } end end,
  UseContainerItem = function(b, s) local it = STATE.bags[s]; if STATE.onUse then STATE.onUse(b, s) end; USED[#USED + 1] = it and it[1] or false end,
}
USED = {}
function GetNumFactions() return 0 end
-- Professions the modern way (Forever's Classic skill globals return nothing).
function GetProfessions() return 1 end
function GetProfessionInfo(i) if i == 1 then return "Blacksmithing", 0, 210, 300 end end
C_Item = { GetItemCount = function(id) for _, it in pairs(STATE.bags) do if it[1] == id then return it[2] end end return 0 end }
function IsQuestFlaggedCompleted(id) return isDone(id) end
function NumTaxiNodes() return #(STATE.taxi or {}) end
function TaxiNodeName(i) return STATE.taxi[i][1] end
function TaxiNodeGetType(i) return STATE.taxi[i][2] end
function InCombatLockdown() return STATE.combat == true end
NUM_BAG_SLOTS = 4
function wipe(t) for k in pairs(t) do t[k] = nil end return t end
function UnitName(u) if u == "player" then return STATE.name end return (STATE.units or {})[u] end
function GetBindingKey(cmd) return (STATE.bindings or {})[cmd] end
-- World coordinates: every map is a 10000-yard square placed by STATE.mapOrigin[map] (default 0,0), continent 1.
function CreateVector2D(x, y) return { x = x, y = y, GetXY = function(self) return self.x, self.y end } end
C_Map.GetWorldPosFromMapPos = function(map, v)
  local o = (STATE.mapOrigin or {})[map] or { 0, 0, 1 }
  return o[3] or 1, CreateVector2D(o[1] + v.x * 10000, o[2] + v.y * 10000)
end
C_Map.GetMapChildrenInfo = function() return {} end
-- Flight map: STATE.taxiNodes = { { nodeID, name, state, slotIndex, x, y } }
function GetTaxiMapID() return 1414 end
C_TaxiMap = { GetAllTaxiNodes = function()
  local out = {}
  for _, n in ipairs(STATE.taxiNodes or {}) do
    out[#out + 1] = { nodeID = n[1], name = n[2], state = n[3], slotIndex = n[4], position = CreateVector2D(n[5], n[6]) }
  end
  return out
end }
HOOKS = {}
function hooksecurefunc(name, fn) HOOKS[name] = fn end
function TakeTaxiNode(slot) if HOOKS.TakeTaxiNode then HOOKS.TakeTaxiNode(slot) end end
C_Container.GetItemCooldown = function(id) local cd = STATE.hearthCd; if cd then return cd[1], cd[2], 1 end return 0, 0, 1 end
function GetItemCooldown(id) return C_Container.GetItemCooldown(id) end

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

-- 0.5.0: gear, item info, talents, loot, trade skills, combat log.
-- STATE.gear = { [slot] = itemId }; STATE.items = { [id] = { loc, il, req, cls, sub, stats } }
local function idOf(x) return type(x) == "number" and x or tonumber(tostring(x):match("item:(%d+)")) end
function GetInventoryItemLink(_, slot) local id = (STATE.gear or {})[slot]; return id and ("|Hitem:" .. id .. "::|h[" .. ((STATE.links or {})[id] or "x") .. "]|h") or nil end
function GetItemInfo(x)
  local id = idOf(x); local it = (STATE.items or {})[id]
  if not it then return nil end
  return it.name or "Item", "|Hitem:" .. id .. "::|h", it.q or 2, it.il, it.req, "Armor", "Leather", 1, it.loc, 0, it.price or 0, it.cls, it.sub, 1, 0, it.set
end
function GetItemStats(link) local it = (STATE.items or {})[idOf(link)]; return it and it.stats or {} end
REQUESTED = {}
C_Item.RequestLoadItemDataByID = function(id) REQUESTED[#REQUESTED + 1] = id end
function IsEquippedItem(id) for _, g in pairs(STATE.gear or {}) do if g == id then return true end end return false end
function GetNumTalentTabs() return #(STATE.talents or {}) end
function GetTalentTabInfo(i) local t = STATE.talents[i]; return t[1], "icon", t[2], "file" end
-- STATE.loot = { { item = id | nil, coin = true | nil, src = { guid, qty, guid, qty } } }
function GetNumLootItems() return #(STATE.loot or {}) end
function GetLootSlotLink(i) local l = STATE.loot[i]; return l.item and ("|Hitem:" .. l.item .. "::|h[x]|h") or nil end
function GetLootSlotType(i) return STATE.loot[i].coin and 2 or 1 end
function GetLootSourceInfo(i) return unpack(STATE.loot[i].src) end
-- STATE.trade = { name = "Tailoring", recipes = { { name, colour, item, made, reagents = { { id, n } } } } }
function GetTradeSkillLine() return STATE.trade and STATE.trade.name or "UNKNOWN", 100, 150 end
function GetNumTradeSkills() return #(STATE.trade and STATE.trade.recipes or {}) end
function GetTradeSkillInfo(i) local r = STATE.trade.recipes[i]; return r[1], r[2] end
function GetTradeSkillItemLink(i) local r = STATE.trade.recipes[i]; return r[3] and ("|Hitem:" .. r[3] .. "::|h[x]|h") or nil end
function GetTradeSkillNumMade(i) local r = STATE.trade.recipes[i]; return r[4] or 1, r[4] or 1 end
function GetTradeSkillNumReagents(i) return #(STATE.trade.recipes[i].reagents or {}) end
function GetTradeSkillReagentItemLink(i, j) return "|Hitem:" .. STATE.trade.recipes[i].reagents[j][1] .. "::|h[x]|h" end
function GetTradeSkillReagentInfo(i, j) return "Reagent", "tex", STATE.trade.recipes[i].reagents[j][2], 0 end
LOGGING = false
function IsInGroup() return MOCK and (MOCK.group or MOCK.raid) or false end
function IsInRaid() return MOCK and MOCK.raid or false end
function UnitIsGroupLeader() return MOCK and MOCK.lead or false end
function UnitIsGroupAssistant() return false end
function LoggingCombat(on) if on ~= nil then LOGGING = on end return LOGGING end
CVARS = {}
function GetCVar(k) return CVARS[k] end
function SetCVar(k, v) CVARS[k] = tostring(v) end
function GetFactionInfoByID(id) local v = (STATE.reps or {})[id]; if v then return "Faction " .. id, "", 4, -3000, 3000, v end end

-- 0.21.0: the quiet helpers. STATE.repair = { cost, can }, STATE.quest = { id, choices, completable, auto },
-- STATE.gossip = { active = { { questID, isComplete } }, available = { { questID } } }, STATE.rolls = { [rollId] = itemId }
REPAIRS, QUESTS = {}, {}
function CanMerchantRepair() return STATE.repair ~= nil end
function GetRepairAllCost() local r = STATE.repair or {}; return r[1] or 0, r[2] ~= false and (r[1] or 0) > 0 end
function RepairAllItems(guild) REPAIRS[#REPAIRS + 1] = guild and "guild" or "own" end
function GetQuestID() return STATE.quest and STATE.quest.id or 0 end
function QuestGetAutoAccept() return STATE.quest and STATE.quest.auto or false end
function AcceptQuest() QUESTS[#QUESTS + 1] = "accept " .. GetQuestID() end
function IsQuestCompletable() return STATE.quest and STATE.quest.completable ~= false end
function CompleteQuest() QUESTS[#QUESTS + 1] = "complete " .. GetQuestID() end
function GetNumQuestChoices() return STATE.quest and STATE.quest.choices or 0 end
function GetQuestReward(n) QUESTS[#QUESTS + 1] = "reward " .. GetQuestID() .. " " .. tostring(n) end
C_GossipInfo = {
  GetActiveQuests = function() return STATE.gossip and STATE.gossip.active or {} end,
  GetAvailableQuests = function() return STATE.gossip and STATE.gossip.available or {} end,
  SelectActiveQuest = function(id) QUESTS[#QUESTS + 1] = "pick " .. id end,
  SelectAvailableQuest = function(id) QUESTS[#QUESTS + 1] = "offer " .. id end,
}
function GetLootRollItemLink(roll) local id = (STATE.rolls or {})[roll]; return id and ("|Hitem:" .. id .. "::|h[Roll item]|h") or nil end
