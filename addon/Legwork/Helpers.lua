-- Legwork: quiet helpers. Small chores that popular addons do, written here from scratch: each one is a
-- switch in Settings (under Setup), says what it did in one chat line at most, and opens no window. The ones
-- that act for you (sell, repair, quests) are off until you turn them on, and holding Shift skips them
-- once. None of them moves you, casts, targets or deletes anything.
local ADDON, ns = ...
local C, Set = ns.C, ns.Settings
local H = {}
ns.Helpers = H
local L = "|cffffd14dLegwork:|r "

-- A helper runs when its switch is on and no other addon already does the same job (Overlap.lua), unless
-- the player told it to carry on anyway.
function H.Active(key)
  if not Set.On(key) then return false end
  if Set.Forced(key) then return true end
  return not (ns.Overlap and ns.Overlap.Rival(key))
end

local function held() return IsShiftKeyDown ~= nil and IsShiftKeyDown() and true or false end

-- 12345 copper reads "1g 23s 45c".
function H.Coin(copper)
  copper = math.floor(tonumber(copper) or 0)
  local g, s, c = math.floor(copper / 10000), math.floor(copper / 100) % 100, copper % 100
  local out = {}
  if g > 0 then out[#out + 1] = g .. "g" end
  if s > 0 then out[#out + 1] = s .. "s" end
  if c > 0 or #out == 0 then out[#out + 1] = c .. "c" end
  return table.concat(out, " ")
end

-- 200 seconds reads "3 min 20 s".
function H.Clock(secs)
  secs = math.floor(tonumber(secs) or 0)
  if secs < 60 then return secs .. " s" end
  local m, s = math.floor(secs / 60), secs % 60
  return s > 0 and (m .. " min " .. s .. " s") or (m .. " min")
end

-- ---------- At a vendor: sell grey items, repair ----------
-- Selling goes a few items at a time (a vendor refuses a long burst), and only while the vendor's window
-- is open: with it closed the same call would use the item instead.
local BATCH = 8
function H.SellJunk()
  if not H.Active("selljunk") or not H.open then return 0 end
  local junk = C.JunkSlots()
  if #junk == 0 then return 0 end
  local sold, copper = 0, 0
  local function pass(from)
    local last = math.min(#junk, from + BATCH - 1)
    for i = from, last do
      local j = junk[i]
      -- the slot still holds what was counted, and the vendor is still there
      if H.open and C.SlotItem(j.bag, j.slot) == j.id and C.UseBagSlot(j.bag, j.slot) then
        sold = sold + 1; copper = copper + j.price
      end
    end
    if H.open and last < #junk then
      C_Timer.After(0.3, function() pass(last + 1) end)
    elseif sold > 0 then
      print(L .. ("sold %d grey %s for %s."):format(sold, sold == 1 and "item" or "items", H.Coin(copper)))
    end
  end
  pass(1)
  return #junk
end

-- Repairs with your own coin, never the guild bank's.
function H.Repair()
  if not H.Active("repair") or not H.open then return false end
  if not (CanMerchantRepair and CanMerchantRepair() and GetRepairAllCost and RepairAllItems) then return false end
  local cost, needed = GetRepairAllCost()
  if not needed or not cost or cost <= 0 then return false end
  if cost > (GetMoney and GetMoney() or 0) then
    print(L .. ("not enough coin to repair (%s)."):format(H.Coin(cost)))
    return false
  end
  RepairAllItems(false)
  print(L .. ("repaired for %s."):format(H.Coin(cost)))
  return true
end

function H.AtVendor()
  H.open = true
  if held() then return end
  local selling = H.SellJunk()
  if not H.Active("repair") then return end
  -- the coin from what was just sold counts towards the repair
  if selling > 0 then C_Timer.After(1, function() H.Repair() end) else H.Repair() end
end
function H.LeftVendor() H.open = false end

-- ---------- Quests of the guide you're playing ----------
-- Accepts and hands in only the quests your guide lists, when their quest giver's window is open. A reward
-- with a choice is left for you to pick. Everything else at the same quest giver is left alone.
local acted = {}
local function once(what, id)
  local now = GetTime and GetTime() or 0
  local key = what .. id
  if acted[key] and now - acted[key] < 1 then return false end
  acted[key] = now
  return true
end

function H.OnQuest(event)
  if not H.Active("autoquest") or held() then return end
  local plan = ns.Plan and ns.Plan.Active()
  if not plan then return end
  local accept, handIn = ns.Plan.GuideQuests(plan)
  local id = GetQuestID and GetQuestID() or 0
  if event == "QUEST_DETAIL" then
    if accept[id] and AcceptQuest and not (QuestGetAutoAccept and QuestGetAutoAccept()) and once("accept", id) then AcceptQuest() end
  elseif event == "QUEST_PROGRESS" then
    if handIn[id] and CompleteQuest and IsQuestCompletable and IsQuestCompletable() and once("progress", id) then CompleteQuest() end
  elseif event == "QUEST_COMPLETE" then
    local choices = GetNumQuestChoices and GetNumQuestChoices() or 0
    if handIn[id] and GetQuestReward and choices <= 1 and once("reward", id) then GetQuestReward(choices) end
  elseif event == "GOSSIP_SHOW" then
    local G = C_GossipInfo
    if not G then return end
    for _, q in ipairs(G.GetActiveQuests and G.GetActiveQuests() or {}) do
      if q.questID and handIn[q.questID] and q.isComplete and G.SelectActiveQuest and once("pick", q.questID) then
        G.SelectActiveQuest(q.questID); return
      end
    end
    for _, q in ipairs(G.GetAvailableQuests and G.GetAvailableQuests() or {}) do
      if q.questID and accept[q.questID] and G.SelectAvailableQuest and once("offer", q.questID) then
        G.SelectAvailableQuest(q.questID); return
      end
    end
  elseif event == "QUEST_GREETING" then
    for i = 1, GetNumActiveQuests and GetNumActiveQuests() or 0 do
      local qid = GetActiveQuestID and GetActiveQuestID(i)
      local _, complete = GetActiveTitle(i)
      if qid and handIn[qid] and complete and SelectActiveQuest and once("pick", qid) then SelectActiveQuest(i); return end
    end
    for i = 1, GetNumAvailableQuests and GetNumAvailableQuests() or 0 do
      local qid = GetAvailableQuestInfo and select(5, GetAvailableQuestInfo(i))
      if qid and accept[qid] and SelectAvailableQuest and once("offer", qid) then SelectAvailableQuest(i); return end
    end
  end
end

-- ---------- Flights: how long this one takes ----------
-- From your own flights (Snapshot times them). Nothing is said for a route you haven't flown yet.
function H.Flight(from, to)
  if not H.Active("flighttime") or not from or not to then return end
  local d = type(LegworkDB) == "table" and LegworkDB or {}
  local fac = UnitFactionGroup and UnitFactionGroup("player") or "?"
  local times = d.flightTimes and d.flightTimes[fac] or {}
  local secs, back = times[from .. ">" .. to], false
  if not secs then secs = times[to .. ">" .. from]; back = secs ~= nil end
  if not secs then return end
  local node = d.taxiNodes and d.taxiNodes[fac] and d.taxiNodes[fac][to]
  print(L .. ("flight to %s: about %s%s."):format(node and node.n or "there", H.Clock(secs), back and " (timed the other way)" or ""))
  return secs
end

-- ---------- Loot that is on your gear list ----------
-- The Gear upgrades list your AI made (gear_upgrades) names items. When one of them drops or comes up
-- for a roll, say so once.
local told = {}
local function gearRow(id)
  local inbox = _G.Legwork_Inbox
  local r = type(inbox) == "table" and type(inbox.reports) == "table" and inbox.reports[C.CharKey()]
  r = type(r) == "table" and r.gear
  for _, row in ipairs(type(r) == "table" and r.rows or {}) do
    if row.id == id then return row end
  end
end
function H.Wanted(link, how)
  if not H.Active("wanted") or type(link) ~= "string" or C.Secret(link) then return false end
  local id = tonumber(link:match("item:(%d+)"))
  local row = id and gearRow(id)
  if not row or told[id] == how then return false end
  if IsEquippedItem and IsEquippedItem(id) then return false end
  told[id] = how
  local gain = type(row.c) == "string" and row.c:match("^(%+%d+%%)") or nil
  local what = (row.a and gain) and (" (%s, %s)"):format(row.a, gain) or row.a and (" (%s)"):format(row.a) or ""
  print(L .. ("%s is on your gear list%s%s"):format(link, what, how == "roll" and ": an upgrade for you." or "."))
  return true
end
function H.OnLoot()
  if not H.Active("wanted") or not GetNumLootItems or not GetLootSlotLink then return end
  for slot = 1, GetNumLootItems() or 0 do H.Wanted(GetLootSlotLink(slot), "loot") end
end
function H.OnRoll(rollId)
  if not GetLootRollItemLink then return end
  H.Wanted(GetLootRollItemLink(rollId), "roll")
end

-- One place for every event, so a helper that breaks says so once and never stops the rest of Legwork.
local failed = {}
function H.On(event, ...)
  local ok, err
  if event == "MERCHANT_SHOW" then ok, err = pcall(H.AtVendor)
  elseif event == "MERCHANT_CLOSED" then ok, err = pcall(H.LeftVendor)
  elseif event == "LOOT_OPENED" then ok, err = pcall(H.OnLoot)
  elseif event == "START_LOOT_ROLL" then ok, err = pcall(H.OnRoll, ...)
  else ok, err = pcall(H.OnQuest, event) end
  if not ok and not failed[event] then
    failed[event] = true
    print(L .. "a helper stopped with an error; turn it off in Settings (under Setup) and tell your AI app: " .. tostring(err))
    if ns.Journal then ns.Journal.Add("helper_error", { e = event, err = tostring(err) }) end
  end
end
H.EVENTS = { "MERCHANT_CLOSED", "QUEST_DETAIL", "QUEST_PROGRESS", "QUEST_COMPLETE", "GOSSIP_SHOW", "QUEST_GREETING", "START_LOOT_ROLL" }
