-- Legwork: thin wrappers over the game API, so the same code works on the
-- classic-style and modern-style functions the Forever client may expose.
local ADDON, ns = ...
local C = {}
ns.C = C

-- Forever runs Midnight's addon rules: some values come back "secret" and can't be compared.
local function secret(v) return issecretvalue ~= nil and issecretvalue(v) end
C.Secret = secret
-- Calls a game function safely: nil when it's missing, errors, or answers with a secret.
local function ask(fn, ...)
  if not fn then return nil end
  local ok, v = pcall(fn, ...)
  if ok and not secret(v) then return v end
end

function C.CharKey()
  local name, realm = UnitFullName("player")
  realm = (realm and realm ~= "") and realm or GetRealmName() or ""
  realm = realm:gsub("%s", "")
  return (name or "?") .. "-" .. realm
end

function C.CompletedQuests()
  local ids = {}
  if C_QuestLog and C_QuestLog.GetAllCompletedQuestIDs then
    for _, id in ipairs(C_QuestLog.GetAllCompletedQuestIDs() or {}) do ids[#ids + 1] = id end
  elseif GetQuestsCompleted then
    for id in pairs(GetQuestsCompleted() or {}) do ids[#ids + 1] = id end
  end
  table.sort(ids)
  return ids
end

function C.IsQuestDone(id)
  if C_QuestLog and C_QuestLog.IsQuestFlaggedCompleted then
    return C_QuestLog.IsQuestFlaggedCompleted(id) and true or false
  elseif IsQuestFlaggedCompleted then
    return IsQuestFlaggedCompleted(id) and true or false
  end
  return false
end

local function plainText(v) if type(v) == "string" and not secret(v) then return v end end
local function plainNum(v) if type(v) == "number" and not secret(v) then return v end end
local function objectives(questID, index)
  local out = {}
  if C_QuestLog and C_QuestLog.GetQuestObjectives then
    local list = ask(C_QuestLog.GetQuestObjectives, questID)
    for _, o in ipairs(type(list) == "table" and list or {}) do
      out[#out + 1] = { text = plainText(o.text), done = (not secret(o.finished) and o.finished) and true or false,
                        have = plainNum(o.numFulfilled), need = plainNum(o.numRequired) }
    end
  end
  -- The older per-line call, by log position, where the by-ID one says nothing.
  if #out == 0 and index and GetNumQuestLeaderBoards and GetQuestLogLeaderBoard then
    for i = 1, tonumber(ask(GetNumQuestLeaderBoards, index)) or 0 do
      local ok, text, _, finished = pcall(GetQuestLogLeaderBoard, i, index)
      text = ok and plainText(text)
      if text then
        local have, need = text:match("(%d+)%s*/%s*(%d+)")
        out[#out + 1] = { text = text, done = (not secret(finished) and finished) and true or false, have = tonumber(have), need = tonumber(need) }
      end
    end
  end
  return out
end
local function questLevel(id, level)
  level = plainNum(level)
  if level and level > 0 then return level end
  local v = C_QuestLog and plainNum(ask(C_QuestLog.GetQuestDifficultyLevel, id))
  return v and v > 0 and v or nil
end

-- While the game is loading or closing (a /reload and a logout both save the snapshot then) the log still
-- lists your quests, but their objectives and levels read as empty. What was last read stands in (#5).
-- One rule for every field: a poorer reading never replaces a better one. A quest's level doesn't fall, and
-- "ready to hand in" only goes when an objective says it is open again.
local lastRead = {}
function C.KeepBetter(q, was)
  if type(was) ~= "table" then return q end
  local unread = #(q.objectives or {}) == 0
  if unread and type(was.objectives) == "table" and #was.objectives > 0 then q.objectives = was.objectives end
  local old = tonumber(was.level) or 0
  if old > (tonumber(q.level) or 0) then q.level = old end
  if (q.title or "") == "" then q.title = was.title end
  if was.complete and not q.complete then
    local open = false
    for _, o in ipairs(q.objectives or {}) do if not o.done then open = true end end
    if not open then q.complete = true end
  end
  return q
end
local function filled(q)
  C.KeepBetter(q, lastRead[q.id])
  lastRead[q.id] = { level = q.level, objectives = q.objectives, title = q.title, complete = q.complete }
  return q
end

-- Returns { [questID] = { id, title, level, complete, objectives } }. The modern C_QuestLog first
-- (what Forever has); the Classic globals only where it's missing.
function C.QuestLog()
  local log = {}
  if C_QuestLog and C_QuestLog.GetNumQuestLogEntries and C_QuestLog.GetInfo then
    for i = 1, ask(C_QuestLog.GetNumQuestLogEntries) or 0 do
      local info = ask(C_QuestLog.GetInfo, i)
      local id = type(info) == "table" and not secret(info.questID) and info.questID
      if id and not info.isHeader and id > 0 then
        log[id] = filled({ id = id, title = plainText(info.title), level = questLevel(id, info.level),
                           complete = C.QuestReady(id), objectives = objectives(id, i) })
      end
    end
  elseif GetNumQuestLogEntries and GetQuestLogTitle then
    for i = 1, GetNumQuestLogEntries() or 0 do
      local title, level, _, isHeader, _, isComplete, _, questID = GetQuestLogTitle(i)
      if not isHeader and questID and questID > 0 then
        log[questID] = { id = questID, title = title, level = level,
                         complete = (isComplete == 1 or isComplete == true), objectives = objectives(questID) }
      end
    end
  end
  return log
end

-- Quest state read by quest ID (never by log position, which shifts as quests come and go).
-- log: a C.QuestLog() result, used only when the game has no by-ID call.
function C.OnQuest(id, log)
  if C_QuestLog then
    local v = ask(C_QuestLog.IsOnQuest, id)
    if v ~= nil then return v and true or false end
    local i = ask(C_QuestLog.GetLogIndexForQuestID, id)
    if type(i) == "number" then return i > 0 end
  end
  return log ~= nil and log[id] ~= nil
end
function C.QuestReady(id, log)
  if C_QuestLog then
    local v = ask(C_QuestLog.ReadyForTurnIn, id)
    if v == nil then v = ask(C_QuestLog.IsComplete, id) end
    if v ~= nil then return v and true or false end
  end
  local q = log and log[id]
  return q ~= nil and q.complete == true
end

local function numSlots(bag)
  if C_Container and C_Container.GetContainerNumSlots then return C_Container.GetContainerNumSlots(bag) or 0 end
  if GetContainerNumSlots then return GetContainerNumSlots(bag) or 0 end
  return 0
end

local function slotItem(bag, slot)
  if C_Container and C_Container.GetContainerItemInfo then
    local info = C_Container.GetContainerItemInfo(bag, slot)
    if info then return info.itemID, info.stackCount or 1 end
    return nil
  end
  if GetContainerItemInfo then
    local _, count, _, _, _, _, _, _, _, itemID = GetContainerItemInfo(bag, slot)
    return itemID, count or 1
  end
end

-- How many of an item are in the bags (not the bank).
function C.BagCount(id)
  if C_Item and C_Item.GetItemCount then return C_Item.GetItemCount(id, false) or 0 end
  if GetItemCount then return GetItemCount(id, false) or 0 end
  return 0
end

-- Puts the first stack of an item from the bags on the cursor. The player drops it outside the bags
-- and the game asks to confirm the delete: Legwork never deletes anything itself.
function C.PickUpItem(id)
  for bag = 0, 4 do
    for slot = 1, numSlots(bag) do
      if slotItem(bag, slot) == id then
        local pick = (C_Container and C_Container.PickupContainerItem) or PickupContainerItem
        if pick then pick(bag, slot); return true end
      end
    end
  end
  return false
end

-- What a vendor pays for one of an item, in copper (nil when the game doesn't know the item yet).
function C.SellPrice(id)
  local info = (C_Item and C_Item.GetItemInfo) or GetItemInfo
  if not info then return nil end
  local ok, _, _, quality, _, _, _, _, _, _, _, price = pcall(info, id)
  if ok then return price, quality end
end

-- Grey items in the bags that a vendor buys: { { bag, slot, id, count, price } }, price for the stack.
function C.JunkSlots()
  local out = {}
  for bag = 0, 4 do
    for slot = 1, numSlots(bag) do
      local id, count, quality, locked, noValue
      if C_Container and C_Container.GetContainerItemInfo then
        local info = C_Container.GetContainerItemInfo(bag, slot)
        if info then id, count, quality, locked, noValue = info.itemID, info.stackCount or 1, info.quality, info.isLocked, info.hasNoValue end
      elseif GetContainerItemInfo then
        local _, n, lock, q, _, _, _, _, none, itemID = GetContainerItemInfo(bag, slot)
        id, count, quality, locked, noValue = itemID, n or 1, q, lock, none
      end
      if id and not locked and not noValue then
        local price, q = C.SellPrice(id)
        if quality == nil or quality < 0 then quality = q end
        if quality == 0 and price and price > 0 then
          out[#out + 1] = { bag = bag, slot = slot, id = id, count = count, price = price * count }
        end
      end
    end
  end
  return out
end

-- Which item sits in a bag slot right now.
function C.SlotItem(bag, slot) return (slotItem(bag, slot)) end

-- "Uses" a bag slot. With a vendor's window open the game sells the item; Legwork only calls this there.
function C.UseBagSlot(bag, slot)
  local use = (C_Container and C_Container.UseContainerItem) or UseContainerItem
  if use then use(bag, slot); return true end
  return false
end

-- Counts every item in the given bags: { [itemID] = count }
function C.ScanBags(bags)
  local counts = {}
  for _, bag in ipairs(bags) do
    for slot = 1, numSlots(bag) do
      local id, count = slotItem(bag, slot)
      if id then counts[id] = (counts[id] or 0) + (count or 1) end
    end
  end
  return counts
end

-- An item's own name out of its link, with what comes after it ("... of the Bear"): nil when the game hasn't
-- loaded it yet or keeps it secret.
function C.LinkName(link)
  if type(link) ~= "string" or (issecretvalue and issecretvalue(link)) then return nil end
  local n = link:match("%[(.-)%]")
  return n ~= nil and n ~= "" and n or nil
end
-- What the items in these bags are called: item id -> name. Two of one id with other endings: both names.
function C.BagNames(bags)
  local out = {}
  local get = C_Container and C_Container.GetContainerItemLink or GetContainerItemLink
  if not get then return out end
  for _, bag in ipairs(bags) do
    for slot = 1, numSlots(bag) do
      local id = slotItem(bag, slot)
      local ok, link = pcall(get, bag, slot)
      local n = id and ok and C.LinkName(link) or nil
      if n and not out[id] then out[id] = n
      elseif n and not (" / " .. out[id] .. " / "):find(" / " .. n .. " / ", 1, true) and #out[id] < 120 then out[id] = out[id] .. " / " .. n end
    end
  end
  return out
end

-- Talent points you haven't spent, or nil when this client has no way to ask.
function C.UnspentTalents()
  for _, fn in ipairs({ GetUnspentTalentPoints or false, UnitCharacterPoints or false }) do
    if fn then
      local ok, n = pcall(fn, "player")
      if ok and plainNum(n) then return n end
    end
  end
end

-- The keys they carry: { [itemID] = count }. The key ring where the game has one, and the known dungeon keys
-- by count, which finds them on the ring, in the bags or worn.
local DOOR_KEYS = { 13704, 12344, 18249, 12382, 7146, 11000, 6893, 16309 }
function C.Keys()
  local ok, out = pcall(C.ScanBags, { KEYRING_CONTAINER or -2 })
  if not ok then out = {} end
  for _, id in ipairs(DOOR_KEYS) do
    local got, n = pcall(C.BagCount, id)
    if got and (tonumber(n) or 0) > 0 then out[id] = n end
  end
  return out
end

function C.CarriedBags()
  local bags, last = {}, NUM_BAG_SLOTS or 4
  for b = 0, last do bags[#bags + 1] = b end
  return bags
end

function C.BankBags()
  local first = (NUM_BAG_SLOTS or 4) + 1
  local bags = { BANK_CONTAINER or -1 }
  for b = first, first + (NUM_BANKBAGSLOTS or 6) - 1 do bags[#bags + 1] = b end
  return bags
end

function C.Reputations()
  local out = {}
  if C_Reputation and C_Reputation.GetNumFactions and C_Reputation.GetFactionDataByIndex then
    for i = 1, C_Reputation.GetNumFactions() or 0 do
      local f = C_Reputation.GetFactionDataByIndex(i)
      if f and (not f.isHeader or f.isHeaderWithRep) then
        out[#out + 1] = { name = f.name, id = f.factionID, standing = f.reaction,
                          value = f.currentStanding }
      end
    end
  elseif GetNumFactions and GetFactionInfo then
    for i = 1, GetNumFactions() or 0 do
      local name, _, standing, _, _, value, _, _, isHeader, _, hasRep, _, _, factionID = GetFactionInfo(i)
      if name and (not isHeader or hasRep) then
        out[#out + 1] = { name = name, id = factionID, standing = standing, value = value }
      end
    end
  end
  return out
end

-- factionID -> reputation value (Neutral starts at 0). Asks by ID too, so collapsed headers don't hide one.
function C.RepValues()
  local out = {}
  for _, r in ipairs(C.Reputations()) do if r.id then out[r.id] = r.value end end
  return setmetatable(out, { __index = function(t, id)
    local v
    if C_Reputation and C_Reputation.GetFactionDataByID then
      local f = C_Reputation.GetFactionDataByID(id); v = f and f.currentStanding
    elseif GetFactionInfoByID then
      local name, _, _, _, _, value = GetFactionInfoByID(id); v = name and value or nil
    end
    rawset(t, id, v or false)
    return v
  end })
end

-- Professions and their ranks. Forever's Classic skill globals return nothing, so the modern
-- GetProfessions comes first, then C_SkillInfo's list (weapon skills and Defense are only there). Empty
-- when the game says nothing: skill steps then wait for a click.
function C.Skills()
  local out, seen = {}, {}
  if GetProfessions and GetProfessionInfo then
    for _, idx in ipairs({ GetProfessions() }) do
      if type(idx) == "number" then
        local ok, name, _, rank, maxRank = pcall(GetProfessionInfo, idx)
        if ok and type(name) == "string" and not secret(rank) then seen[name] = true; out[#out + 1] = { name = name, rank = rank, max = maxRank } end
      end
    end
  end
  local SI = C_SkillInfo
  if SI and SI.GetNumSkillLines and SI.GetSkillLineInfo then
    for i = 1, tonumber(ask(SI.GetNumSkillLines)) or 0 do
      local info = ask(SI.GetSkillLineInfo, i)
      if type(info) == "table" and not secret(info.isHeader) and not info.isHeader then
        local name, rank, max = plainText(info.name), plainNum(info.rank), plainNum(info.maxRank)
        if name and rank and (rank > 0 or (max or 0) > 0) and not seen[name] then seen[name] = true; out[#out + 1] = { name = name, rank = rank, max = max } end
      end
    end
  end
  if #out == 0 and GetNumSkillLines and GetSkillLineInfo then
    for i = 1, ask(GetNumSkillLines) or 0 do
      local name, isHeader, _, rank, _, _, maxRank = GetSkillLineInfo(i)
      if name and not isHeader then out[#out + 1] = { name = name, rank = rank, max = maxRank } end
    end
  end
  return out
end

-- Where you are: map, x, y (0-1). A secret, missing or 0,0 position (the game hides it, e.g. in some
-- instances) is unknown: map only.
function C.Position()
  if not (C_Map and C_Map.GetBestMapForUnit) then return nil end
  local map = ask(C_Map.GetBestMapForUnit, "player")
  if not map then return nil end
  local pos = ask(C_Map.GetPlayerMapPosition, map, "player")
  if not pos then return map end
  local ok, x, y = pcall(pos.GetXY, pos)
  if not ok or secret(x) or secret(y) or type(x) ~= "number" or type(y) ~= "number" or (x == 0 and y == 0) then return map end
  return map, x, y
end

function C.ItemCount(id)
  if C_Item and C_Item.GetItemCount then return C_Item.GetItemCount(id, true) or 0 end
  if GetItemCount then return GetItemCount(id, true) or 0 end
  return 0
end

function C.SkillRank(skillName)
  for _, s in ipairs(C.Skills()) do
    if s.name and s.name:lower() == tostring(skillName):lower() then return s.rank or 0 end
  end
  return 0
end

function C.AddonVersion(folder)
  local get = (C_AddOns and C_AddOns.GetAddOnMetadata) or GetAddOnMetadata
  if not get then return nil end
  local ok, v = pcall(get, folder or "Legwork", "Version")
  return ok and v or nil
end

-- Is another addon here? "loaded", "installed" (in the AddOns folder but switched off), "missing" or "unknown".
function C.AddonState(name)
  local isLoaded = (C_AddOns and C_AddOns.IsAddOnLoaded) or IsAddOnLoaded
  if isLoaded then
    local ok, l = pcall(isLoaded, name)
    if ok and l then return "loaded" end
  end
  local info = (C_AddOns and C_AddOns.GetAddOnInfo) or GetAddOnInfo
  if not info then return "unknown" end
  local ok, n, _, _, _, reason = pcall(info, name)
  if not ok or not n or reason == "MISSING" then return "missing" end
  return "installed"
end

-- In the folder and switched on, but the game won't load it: made for an older patch. The day a patch
-- lands this can be every addon at once. The way out is the player's own tick on the character screen.
function C.OutOfDate(name)
  if C.AddonState(name) ~= "installed" then return false end
  local info = (C_AddOns and C_AddOns.GetAddOnInfo) or GetAddOnInfo
  if not info then return false end
  local ok, n, _, _, _, reason = pcall(info, name)
  return ok and n ~= nil and reason == "INTERFACE_VERSION"
end
C.LET_OLD = "On the character screen, click AddOns and tick Load out of date AddOns."

-- Name of the instance the player is in, if any.
function C.InstanceName()
  if not IsInInstance then return nil end
  local inside = IsInInstance()
  if not inside then return nil end
  return GetInstanceInfo and (GetInstanceInfo()) or GetRealZoneText()
end

-- Flight points this character knows, read while the flight map is open.
function C.KnownTaxi()
  local out = {}
  if NumTaxiNodes and TaxiNodeName then
    for i = 1, NumTaxiNodes() or 0 do
      local kind = TaxiNodeGetType and TaxiNodeGetType(i)
      if kind == "CURRENT" or kind == "REACHABLE" then out[#out + 1] = TaxiNodeName(i) end
    end
  elseif C_TaxiMap and C_TaxiMap.GetAllTaxiNodes and C_Map and C_Map.GetBestMapForUnit then
    local ok, nodes = pcall(C_TaxiMap.GetAllTaxiNodes, C_Map.GetBestMapForUnit("player"))
    for _, n in ipairs(ok and nodes or {}) do
      if n.state == 0 or n.state == 1 then out[#out + 1] = n.name end
    end
  end
  return out
end

-- A point on a map in world yards: instance (0 Eastern Kingdoms, 1 Kalimdor...), x, y.
-- Maps Forever drew differently from Classic Era: Mulgore, Eastern Plaguelands, Redridge Mountains and
-- Stormwind City. Questie's and OneForAll's Forever points are already on the new maps. Only a point marked
-- f = "e" (a Classic one) counts as unknown there: no distance check (Polestar converts the ones it shows).
C.MOVED_MAPS = { [1412] = true, [1423] = true, [1433] = true, [1453] = true }
function C.Unconverted(p)
  return type(p) == "table" and p.m ~= nil and C.MOVED_MAPS[p.m] == true and p.f == "e"
end

function C.WorldPos(map, x, y)
  if not (map and x and y and C_Map and C_Map.GetWorldPosFromMapPos and CreateVector2D) then return nil end
  local ok, c, p = pcall(C_Map.GetWorldPosFromMapPos, map, CreateVector2D(x, y))
  if ok and c and p then local wx, wy = p:GetXY(); return c, wx, wy end
end

function C.PlayerWorld()
  local m, x, y = C.Position()
  if m and x then return C.WorldPos(m, x, y) end
end

-- Every flight point on the open flight map, known or not, with where it is.
-- state: 0 = you're here, 1 = you can fly there, 2 = you haven't found it yet.
function C.TaxiMapNodes()
  if not (C_TaxiMap and C_TaxiMap.GetAllTaxiNodes) then return nil end
  local mapID = (GetTaxiMapID and GetTaxiMapID()) or (C_Map and C_Map.GetBestMapForUnit and C_Map.GetBestMapForUnit("player"))
  if not mapID then return nil end
  local ok, nodes = pcall(C_TaxiMap.GetAllTaxiNodes, mapID)
  if not ok or type(nodes) ~= "table" then return nil end
  local out = {}
  for _, n in ipairs(nodes) do
    local e = { id = n.nodeID, name = n.name, state = n.state, slot = n.slotIndex }
    local pos = n.position
    if type(pos) == "table" then
      local px, py
      if pos.GetXY then px, py = pos:GetXY() else px, py = pos.x, pos.y end
      e.c, e.wx, e.wy = C.WorldPos(mapID, px, py)
    end
    if e.id and e.name then out[#out + 1] = e end
  end
  return out
end

-- When the Hearthstone can be used again (a time() value), or nil if there's no Hearthstone.
function C.HearthReadyAt()
  if C.ItemCount(6948) == 0 then return nil end
  local get = (C_Container and C_Container.GetItemCooldown) or GetItemCooldown
  if not get then return nil end
  local ok, start, dur = pcall(get, 6948)
  if not ok or not start then return nil end
  if start == 0 or (dur or 0) == 0 then return time() end
  return time() + math.max(0, math.floor(start + dur - GetTime()))
end

-- World corners of every zone map, so the connector can tell how far apart two places are.
-- { [uiMapID] = { c = continent, ax, ay, bx, by } }
function C.WorldRects()
  local out = {}
  if not (C_Map and C_Map.GetWorldPosFromMapPos and C_Map.GetMapChildrenInfo and CreateVector2D) then return out end
  for _, continent in ipairs({ 1414, 1415 }) do
    local ok, kids = pcall(C_Map.GetMapChildrenInfo, continent, nil, true)
    for _, info in ipairs(ok and kids or {}) do
      if info.mapType ~= 4 then -- skip dungeon maps
        local ok1, c1, p1 = pcall(C_Map.GetWorldPosFromMapPos, info.mapID, CreateVector2D(0, 0))
        local ok2, c2, p2 = pcall(C_Map.GetWorldPosFromMapPos, info.mapID, CreateVector2D(1, 1))
        if ok1 and ok2 and c1 and c1 == c2 and p1 and p2 then
          local ax, ay = p1:GetXY()
          local bx, by = p2:GetXY()
          if ax ~= bx then out[info.mapID] = { c = c1, ax = ax, ay = ay, bx = bx, by = by } end
        end
      end
    end
  end
  return out
end

-- What the character wears: { { s = slot, id, loc, il, st } }, slots 1-19 (shirt and tabard left out).
-- st comes from the item link, so random-suffix gear ("of the Monkey") gets its real stats.
function C.Gear()
  local out = {}
  if not GetInventoryItemLink then return out end
  for slot = 1, 19 do
    if slot ~= 4 and slot ~= 19 then
      local link = GetInventoryItemLink("player", slot)
      local id = link and tonumber(link:match("item:(%d+)"))
      if id then
        local info = ns.Records and ns.Records.ItemInfo(link) or {}
        out[#out + 1] = { s = slot, id = id, n = C.LinkName(link), loc = info.loc, il = info.il, st = info.st, set = info.set }
      end
    end
  end
  return out
end

-- Your real numbers from the character sheet, in percent: talents, sets and gear together. Only what the
-- game answers with is there; the connector adds up the gear when hit is missing.
local RATING_HIT, RATING_RANGED_HIT, RATING_SPELL_HIT, RATING_EXPERTISE = 6, 7, 8, 24
function C.Combat()
  local out = {}
  local function bonus(id) return plainNum(ask(GetCombatRatingBonus, id)) end
  local function put(k, v) if v then out[k] = math.floor(v * 100 + 0.5) / 100 end end
  local function hit(rating, extra) local r = bonus(rating); if r then return r + (plainNum(ask(extra)) or 0) end end
  put("hit", hit(RATING_HIT, GetHitModifier))
  put("rangedHit", hit(RATING_RANGED_HIT, GetHitModifier))
  put("spellHit", hit(RATING_SPELL_HIT, GetSpellHitModifier))
  put("expertise", bonus(RATING_EXPERTISE))
  put("crit", plainNum(ask(GetCritChance)))
  put("rangedCrit", plainNum(ask(GetRangedCritChance)))
  if UnitAttackPower then
    local ok, base, plus, minus = pcall(UnitAttackPower, "player")
    if ok and plainNum(base) then put("ap", base + (plainNum(plus) or 0) + (plainNum(minus) or 0)) end
  end
  return next(out) and out or nil
end

-- The sets you wear: [set id] = { n = name, b = { { n = pieces, x = what it gives } } }, read from the item's tooltip:
-- "Devilsaur Armor (2/2)" and under it "(2) Set: Improves your chance to hit by 2%." (without the number once active).
function C.Sets(gear)
  local out = {}
  if not (C_TooltipInfo and C_TooltipInfo.GetInventoryItem) then return out end
  for _, g in ipairs(gear or {}) do
    if g.set and not out[g.set] then
      local data = ask(C_TooltipInfo.GetInventoryItem, "player", g.s)
      local set, active
      for _, line in ipairs(type(data) == "table" and type(data.lines) == "table" and data.lines or {}) do
        local text = plainText(line.leftText)
        if text then
          text = text:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "")
          local name, have = text:match("^(.+) %((%d+)/%d+%)$")
          if name and not set then set = { n = name, b = {} }; active = tonumber(have)
          elseif set then
            local n, x = text:match("^%((%d+)%) .-: (.+)$")
            if n then set.b[#set.b + 1] = { n = tonumber(n), x = x }
            else
              x = text:match("^Set: (.+)$")
              -- An active bonus no longer says how many pieces it takes: at most the number worn (u: not sure).
              if x then set.b[#set.b + 1] = { n = active, x = x, u = (active or 0) > 2 or nil } end
            end
          end
        end
      end
      if set then out[g.set] = set end
    end
  end
  return out
end

-- Forever keeps talents in the modern trait system: the active spec group has a config, the config a tree,
-- and the tree's display groups are the class's three talent trees, each with the points spent in it.
local function traitTalents()
  local S, T = C_SpecializationInfo, C_Traits
  if not (T and T.GetConfigInfo and T.GetGroupDisplayInfoByTreeID and T.GetGroupCurrencyInfo) then return nil end
  local config
  if S and S.GetActiveSpecGroup and S.GetCombatConfigIDForSpecGroup then
    local group = ask(S.GetActiveSpecGroup)
    config = group and ask(S.GetCombatConfigIDForSpecGroup, group)
  end
  if not plainNum(config) and C_ClassTalents then config = ask(C_ClassTalents.GetActiveConfigID) end
  if not plainNum(config) then return nil end
  local info = ask(T.GetConfigInfo, config)
  local tree = type(info) == "table" and type(info.treeIDs) == "table" and info.treeIDs[1]
  local groups = plainNum(tree) and ask(T.GetGroupDisplayInfoByTreeID, tree)
  if type(groups) ~= "table" then return nil end
  local list, ids = {}, {}
  for _, g in ipairs(groups) do
    if type(g) == "table" and plainNum(g.groupID) and plainText(g.displayName) then
      list[#list + 1] = { id = g.groupID, name = g.displayName, at = plainNum(g.orderIndex) or 0 }
    end
  end
  table.sort(list, function(a, b) if a.at ~= b.at then return a.at < b.at end return a.id < b.id end)
  for i, g in ipairs(list) do ids[i] = g.id end
  if #ids == 0 then return nil end
  local spent, any = {}, ask(T.GetGroupCurrencyInfo, config, ids)
  if type(any) ~= "table" then return nil end
  for _, g in ipairs(any) do
    local cur = type(g) == "table" and type(g.currencyInfos) == "table" and g.currencyInfos[1]
    if cur and plainNum(g.traitNodeGroupID) then spent[g.traitNodeGroupID] = plainNum(cur.spent) or plainNum(cur.spentInTree) or 0 end
  end
  local out = {}
  for _, g in ipairs(list) do out[#out + 1] = { name = g.name, n = spent[g.id] or 0 } end
  return out
end

-- Talent points per tree: { { name, n } }. Classic returns name, icon, points; newer clients put an id first.
function C.Talents()
  local ok, modern = pcall(traitTalents)
  if ok and modern and #modern > 0 then return modern end
  local out = {}
  if not (GetNumTalentTabs and GetTalentTabInfo) then return out end
  for i = 1, GetNumTalentTabs() or 0 do
    local r = { pcall(GetTalentTabInfo, i) }
    if r[1] then
      local name, n
      if type(r[2]) == "string" then name, n = r[2], r[4] else name, n = r[3], r[6] end
      if type(name) == "string" then out[#out + 1] = { name = name, n = tonumber(n) or 0 } end
    end
  end
  return out
end
