-- Legwork: thin wrappers over the game API, so the same code works on the
-- classic-style and modern-style functions the Forever client may expose.
local ADDON, ns = ...
local C = {}
ns.C = C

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

local function objectives(questID)
  local out = {}
  if C_QuestLog and C_QuestLog.GetQuestObjectives then
    for _, o in ipairs(C_QuestLog.GetQuestObjectives(questID) or {}) do
      out[#out + 1] = { text = o.text, done = o.finished and true or false,
                        have = o.numFulfilled, need = o.numRequired }
    end
  end
  return out
end

-- Returns { [questID] = { id, title, level, complete, objectives } }
function C.QuestLog()
  local log = {}
  if GetNumQuestLogEntries and GetQuestLogTitle then
    local n = GetNumQuestLogEntries() or 0
    for i = 1, n do
      local title, level, _, isHeader, _, isComplete, _, questID = GetQuestLogTitle(i)
      if not isHeader and questID and questID > 0 then
        log[questID] = { id = questID, title = title, level = level,
                         complete = (isComplete == 1 or isComplete == true), objectives = objectives(questID) }
      end
    end
  elseif C_QuestLog and C_QuestLog.GetNumQuestLogEntries and C_QuestLog.GetInfo then
    for i = 1, C_QuestLog.GetNumQuestLogEntries() or 0 do
      local info = C_QuestLog.GetInfo(i)
      if info and not info.isHeader and info.questID and info.questID > 0 then
        local done = C_QuestLog.IsComplete and C_QuestLog.IsComplete(info.questID)
        log[info.questID] = { id = info.questID, title = info.title, level = info.level,
                              complete = done and true or false, objectives = objectives(info.questID) }
      end
    end
  end
  return log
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

function C.Skills()
  local out = {}
  if GetNumSkillLines and GetSkillLineInfo then
    for i = 1, GetNumSkillLines() or 0 do
      local name, isHeader, _, rank, _, _, maxRank = GetSkillLineInfo(i)
      if name and not isHeader then out[#out + 1] = { name = name, rank = rank, max = maxRank } end
    end
  end
  return out
end

function C.Position()
  if not (C_Map and C_Map.GetBestMapForUnit) then return nil end
  local map = C_Map.GetBestMapForUnit("player")
  if not map then return nil end
  local x, y
  local pos = C_Map.GetPlayerMapPosition and C_Map.GetPlayerMapPosition(map, "player")
  if pos then x, y = pos:GetXY() end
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
