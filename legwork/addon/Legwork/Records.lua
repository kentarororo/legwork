-- Legwork: what the AI needs for gear, gold and dungeon plans, recorded as you play.
--   Item stats   for the items the connector asks about (inbox "lookup"), into LegworkDB.items
--   Loot         kills, items and coin per mob; gathering per zone (play log), for farming plans
--   Recipes      per profession, when its window is open, for crafting and skill-up plans
--   Boss kills   so boss steps in dungeon plans tick themselves
-- Everything stays in SavedVariables on this computer.
local ADDON, ns = ...
local C, Set = ns.C, ns.Settings
local R = {}
ns.Records = R

local function db(field)
  LegworkDB = LegworkDB or {}
  LegworkDB[field] = LegworkDB[field] or {}
  return LegworkDB[field]
end
local function mine(field)
  local d, key = db(field), C.CharKey()
  d[key] = d[key] or {}
  return d[key]
end

-- ---------- item stats ----------
-- GetItemStats keys -> the short names the connector's stat weights use.
local STAT = {
  ITEM_MOD_STRENGTH_SHORT = "str", ITEM_MOD_AGILITY_SHORT = "agi", ITEM_MOD_STAMINA_SHORT = "sta",
  ITEM_MOD_INTELLECT_SHORT = "int", ITEM_MOD_SPIRIT_SHORT = "spi", ITEM_MOD_ATTACK_POWER_SHORT = "ap",
  ITEM_MOD_RANGED_ATTACK_POWER_SHORT = "rap", ITEM_MOD_CRIT_RATING_SHORT = "crit", ITEM_MOD_HIT_RATING_SHORT = "hit",
  ITEM_MOD_SPELL_POWER_SHORT = "sp", ITEM_MOD_SPELL_HEALING_DONE_SHORT = "heal", ITEM_MOD_POWER_REGEN0_SHORT = "mpr",
  ITEM_MOD_MANA_REGENERATION_SHORT = "mpr", ITEM_MOD_DEFENSE_SKILL_RATING_SHORT = "defense", ITEM_MOD_DODGE_RATING_SHORT = "dodge",
  ITEM_MOD_PARRY_RATING_SHORT = "parry", ITEM_MOD_BLOCK_RATING_SHORT = "block", ITEM_MOD_BLOCK_VALUE_SHORT = "blockValue",
  ITEM_MOD_CRIT_SPELL_RATING_SHORT = "spellCrit", ITEM_MOD_HIT_SPELL_RATING_SHORT = "spellHit",
  ITEM_MOD_SPELL_CRIT_RATING_SHORT = "spellCrit", ITEM_MOD_SPELL_HIT_RATING_SHORT = "spellHit",
  ITEM_MOD_CRIT_MELEE_RATING_SHORT = "crit", ITEM_MOD_HIT_MELEE_RATING_SHORT = "hit",
  ITEM_MOD_HASTE_RATING_SHORT = "haste", ITEM_MOD_EXPERTISE_RATING_SHORT = "expertise",
  RESISTANCE0_NAME = "armor", ITEM_MOD_DAMAGE_PER_SECOND_SHORT = "dps",
}
local function getStats(link)
  local fn = (C_Item and C_Item.GetItemStats) or GetItemStats
  if not (fn and link) then return nil end
  local ok, t = pcall(fn, link)
  if not ok or type(t) ~= "table" then return nil end
  local out = {}
  for k, v in pairs(t) do
    local s = STAT[k]
    if s and type(v) == "number" then out[s] = math.floor(v * 10 + 0.5) / 10 end
  end
  return out
end
R.Stats = getStats

-- { loc, il, req, cls, sub, st, set } for an item (set: the id of the set it belongs to), or nil while the game hasn't loaded it yet.
function R.ItemInfo(idOrLink)
  local get = (C_Item and C_Item.GetItemInfo) or GetItemInfo
  if not get then return nil end
  local ok, name, link, _, il, req, _, _, _, loc, _, _, cls, sub, _, _, set = pcall(get, idOrLink)
  if not ok or not name then return nil end
  return { loc = loc ~= "" and loc or nil, il = il, req = req, cls = cls, sub = sub, st = getStats(link) or {},
    set = type(set) == "number" and set > 0 and set or nil }
end

-- ---------- vendors that ask for marks, tokens or coins of their own ----------
-- LegworkDB.vendors[npc id] = { n = name, zone, t, items = { { id, g = copper, c = { { n, name, id | cur, have } } } } }.
-- Only what costs something besides gold: the connector can't know those prices any other way.
function R.OnMerchant(guid)
  local count = GetMerchantNumItems and GetMerchantNumItems()
  local npc = type(guid) == "string" and not C.Secret(guid) and tonumber(guid:match("^[^-]+%-[^-]+%-[^-]+%-[^-]+%-[^-]+%-(%d+)"))
  if not npc or type(count) ~= "number" or C.Secret(count) or not GetMerchantItemCostInfo then return end
  local items = {}
  for i = 1, math.min(count, 300) do
    local ok, kinds = pcall(GetMerchantItemCostInfo, i)
    local link = ok and type(kinds) == "number" and not C.Secret(kinds) and kinds > 0 and GetMerchantItemLink and GetMerchantItemLink(i)
    local id = type(link) == "string" and not C.Secret(link) and tonumber(link:match("item:(%d+)"))
    if id then
      local cost = {}
      for k = 1, kinds do
        local got, _, n, costLink, name = pcall(GetMerchantItemCostItem, i, k)
        if got and type(n) == "number" and not C.Secret(n) and n > 0 then
          local str = type(costLink) == "string" and not C.Secret(costLink) and costLink or ""
          local item, cur = tonumber(str:match("item:(%d+)")), tonumber(str:match("currency:(%d+)"))
          local have
          if item then have = (C_Item and C_Item.GetItemCount or GetItemCount)(item, true)
          elseif cur and C_CurrencyInfo and C_CurrencyInfo.GetCurrencyInfo then have = (C_CurrencyInfo.GetCurrencyInfo(cur) or {}).quantity end
          cost[#cost + 1] = { n = n, name = type(name) == "string" and not C.Secret(name) and name or str:match("%[(.-)%]"), id = item, cur = cur,
            have = type(have) == "number" and not C.Secret(have) and have or nil }
        end
      end
      if #cost > 0 then
        local money
        if C_MerchantFrame and C_MerchantFrame.GetItemInfo then local good, info = pcall(C_MerchantFrame.GetItemInfo, i); money = good and type(info) == "table" and info.price
        elseif GetMerchantItemInfo then local good, _, _, price = pcall(GetMerchantItemInfo, i); money = good and price end
        items[#items + 1] = { id = id, g = type(money) == "number" and not C.Secret(money) and money > 0 and money or nil, c = cost }
        -- Its stats too, so the AI can say what the coins are best spent on.
        local known = db("items")
        if not known[id] then known[id] = R.ItemInfo(link) end
      end
    end
  end
  if #items == 0 then return end
  local name = UnitName and UnitName("npc")
  db("vendors")[npc] = { n = type(name) == "string" and not C.Secret(name) and name or nil, zone = GetRealZoneText and GetRealZoneText() or nil, t = time(), items = items }
end

local queue, busy = {}, false
local function step()
  local items, n = db("items"), 0
  while #queue > 0 and n < 15 do
    local id = table.remove(queue, 1)
    if not items[id] then
      local info = R.ItemInfo(id)
      if info then items[id] = info
      else
        -- Ask the game to load it; GET_ITEM_INFO_RECEIVED brings it back.
        if C_Item and C_Item.RequestLoadItemDataByID then pcall(C_Item.RequestLoadItemDataByID, id) end
      end
    end
    n = n + 1
  end
  if #queue > 0 then C_Timer.After(0.2, step) else busy = false end
end

-- The connector lists items it has no stats for in the inbox; look them up a few at a time.
function R.Lookup()
  if not Set.On("lookup") then return 0 end
  local inbox = _G.Legwork_Inbox
  local list = inbox and inbox.lookup
  if type(list) ~= "table" then return 0 end
  local items, n = db("items"), 0
  for _, id in ipairs(list) do
    if type(id) == "number" and not items[id] then queue[#queue + 1] = id; n = n + 1 end
  end
  if n > 0 and not busy then busy = true; step() end
  return n
end

function R.OnItemInfo(id, ok)
  if not id or ok == false then return end
  local items = db("items")
  if items[id] then return end
  local inbox = _G.Legwork_Inbox
  local wanted = false
  for _, x in ipairs(inbox and inbox.lookup or {}) do if x == id then wanted = true; break end end
  if wanted then local info = R.ItemInfo(id); if info then items[id] = info end end
end

-- ---------- loot ----------
-- GUIDs look like "Creature-0-1-2-3-<npcId>-<spawn>" and "GameObject-0-1-2-3-<objectId>-<spawn>".
local function guidInfo(guid)
  if type(guid) ~= "string" then return nil end
  local kind, id = guid:match("^(%a+)%-[^-]*%-[^-]*%-[^-]*%-[^-]*%-(%d+)")
  return kind, tonumber(id)
end
R.GuidInfo = guidInfo

local looted, lootedN = {}, 0
local function seenOnce(guid)
  if looted[guid] then return false end
  looted[guid] = true; lootedN = lootedN + 1
  if lootedN > 500 then looted, lootedN = { [guid] = true }, 1 end
  return true
end

local function itemIdOf(link)
  return link and tonumber(link:match("item:(%d+)"))
end

local lastKill = { t = 0 }
function R.OnLoot()
  if not Set.On("loot") or not GetNumLootItems then return end
  local loot = mine("loot")
  local gathered = {}
  for slot = 1, GetNumLootItems() or 0 do
    local link = GetLootSlotLink and GetLootSlotLink(slot)
    local itemId = itemIdOf(link)
    local coin = GetLootSlotType and GetLootSlotType(slot) == 2 -- LOOT_SLOT_MONEY
    local src = { pcall(GetLootSourceInfo or function() end, slot) }
    for i = 2, #src, 2 do
      local guid, qty = src[i], src[i + 1] or 1
      local kind, id = guidInfo(guid)
      if kind == "Creature" and id then
        local r = loot[id] or { kills = 0, items = {}, copper = 0 }
        loot[id] = r
        if seenOnce(guid) then
          r.kills = r.kills + 1
          -- How fast this player really kills them: the time between two of the same, when they kept at it.
          local now = time()
          if lastKill.id == id and now - lastKill.t <= 180 then r.timed, r.secs = (r.timed or 0) + 1, (r.secs or 0) + (now - lastKill.t) end
          lastKill.id, lastKill.t = id, now
        end
        if itemId then r.items[itemId] = (r.items[itemId] or 0) + qty
        elseif coin then r.copper = (r.copper or 0) + qty end
      elseif kind == "GameObject" and id and not gathered[guid] then
        gathered[guid] = true
        if seenOnce(guid) and ns.Journal then ns.Journal.Add("gather", { o = id, item = itemId }) end
      end
    end
  end
end

-- ---------- recipes ----------
local function tradeSkillName()
  if not GetTradeSkillLine then return nil end
  local ok, name = pcall(GetTradeSkillLine)
  return ok and name ~= "UNKNOWN" and name or nil
end

function R.OnTradeSkill()
  if not Set.On("recipes") or not GetNumTradeSkills then return 0 end
  local prof = tradeSkillName()
  if not prof then return 0 end
  local list = {}
  for i = 1, GetNumTradeSkills() or 0 do
    local ok, name, colour = pcall(GetTradeSkillInfo, i)
    if ok and name and colour ~= "header" and colour ~= "subheader" then
      local item = itemIdOf(GetTradeSkillItemLink and GetTradeSkillItemLink(i))
      if item then
        local lo, hi = 1, 1
        if GetTradeSkillNumMade then lo, hi = GetTradeSkillNumMade(i) end
        local r = { item = item, n = math.floor(((lo or 1) + (hi or lo or 1)) / 2 + 0.5), c = colour, reagents = {} }
        for j = 1, (GetTradeSkillNumReagents and GetTradeSkillNumReagents(i)) or 0 do
          local rid = itemIdOf(GetTradeSkillReagentItemLink and GetTradeSkillReagentItemLink(i, j))
          local _, _, count = GetTradeSkillReagentInfo(i, j)
          if rid then r.reagents[#r.reagents + 1] = { id = rid, n = count or 1 } end
        end
        list[#list + 1] = r
      end
    end
  end
  if #list > 0 then mine("recipes")[prof] = list end
  return #list
end

-- ---------- bosses ----------
function R.BossDied(name)
  if not Set.On("bosses") or type(name) ~= "string" or (issecretvalue and issecretvalue(name)) or name == "" then return end
  mine("bossKills")[name] = time()
  if ns.Journal then ns.Journal.Add("boss", { name = name }) end
end

function R.KilledAt(name)
  local k = LegworkDB and LegworkDB.bossKills and LegworkDB.bossKills[C.CharKey()]
  return k and k[name]
end

-- Bosses the active plan is waiting for: name -> true, and npc id -> name (so UNIT_DIED stays cheap).
function R.WantedBosses()
  local out, ids = {}, {}
  local plan = ns.Plan and ns.Plan.Active()
  for _, s in ipairs(plan and plan.steps or {}) do
    local d = s.done
    if d and d.t == "boss" and d.name and not s._done then
      out[d.name] = true
      for _, id in ipairs(type(d.ids) == "table" and d.ids or {}) do ids[tonumber(id) or -1] = d.name end
    end
  end
  return out, ids
end

-- The npc id inside a creature GUID ("Creature-0-1-2-3-<npc>-<spawn>"), or nil. A secret GUID is nil.
function R.NpcOf(guid)
  if type(guid) ~= "string" or (issecretvalue and issecretvalue(guid)) then return nil end
  local kind, id = guid:match("^(%a+)%-%d+%-%d+%-%d+%-%d+%-(%d+)")
  if kind == "Creature" or kind == "Vehicle" then return tonumber(id) end
end

-- UNIT_DIED (a GUID only): the fallback for bosses with no encounter. Listened to only inside an
-- instance while the plan waits for a boss. Legwork never registers the combat log.
function R.OnUnitDied(guid)
  if not Set.On("bosses") then return end
  local npc = R.NpcOf(guid)
  if not npc then return end
  local _, ids = R.WantedBosses()
  local name = ids[npc]
  if name then R.BossDied(name); return true end
end
