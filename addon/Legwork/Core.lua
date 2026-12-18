-- Legwork: events, slash commands and Sync.
local ADDON, ns = ...
local P, S, UI, C = ns.Plan, ns.Snapshot, ns.UI, ns.C

function ns.Sync()
  if InCombatLockdown() then print("|cffffd14dLegwork:|r can't sync in combat."); return end
  S.Take()
  LegworkDB.lastSync = time()
  if ns.Journal then ns.Journal.Add("sync") end
  ReloadUI()
end

-- Ask the AI to work the active plan out again from where you are now.
function ns.Replan()
  if not P.RequestReplan() then print("|cffffd14dLegwork:|r no plan to replan yet."); return end
  print("|cffffd14dLegwork:|r saved. Now tell your AI \"replan\", then press Sync.")
  ns.Sync()
end

-- A note for the feedback report, tied to the step you're on ("this NPC isn't here", "fly instead").
function ns.Note(text)
  text = (text or ""):gsub("^%s+", ""):gsub("%s+$", "")
  if text == "" then print("|cffffd14dLegwork:|r type what went wrong after /lw note, e.g. /lw note the NPC isn't here"); return end
  local plan = P.Active()
  ns.Journal.Add("note", { plan = plan and plan.id, step = plan and P.CurrentStepId(plan), text = text:sub(1, 300) })
  print("|cffffd14dLegwork:|r noted. Ask your AI for a \"Legwork feedback report\" when you want to send it.")
end

-- Put a group-finder line in the chat box (not sent: you pick the channel).
function ns.LFG()
  local plan = P.Active()
  if not plan then print("|cffffd14dLegwork:|r no plan yet."); return end
  local where, n, seen = nil, 0, {}
  for _, s in ipairs(plan.steps or {}) do
    if s.group and not s._done then
      where = where or s.leg
      local q = P.StepQuest(s)
      if q and not seen[q] then seen[q] = true; n = n + 1 end
    end
  end
  where = where or (plan.goal or ""):gsub(" prep$", "")
  local text = n > 0 and ("LFG %s, have %d quest%s for it"):format(where, n, n == 1 and "" or "s") or ("LFG %s"):format(where)
  if ChatFrame_OpenChat then ChatFrame_OpenChat(text) else print(text) end
end

local pending = false
local function refreshSoon()
  if pending then return end
  pending = true
  C_Timer.After(0.5, function() pending = false; UI.Refresh() end)
end

-- What Legwork needs from other addons. QuestieDB is required: the connector reads its quest
-- data from the AddOns folder (it can stay switched off in game). TomTom is optional: it draws the arrow.
local L = "|cffffd14dLegwork:|r "
function ns.CheckDeps(always)
  local db, tt = C.AddonState("QuestieDB"), C.AddonState("TomTom")
  local out = {}
  if db == "missing" then
    out[#out + 1] = "|cffff6060QuestieDB is missing.|r Plans can't be made without it: the AI reads its quest data. " ..
      "Install Questie from CurseForge (QuestieDB comes with it), then restart the game. It can stay switched off in game."
    UI.Toast("Legwork needs QuestieDB. Install Questie (QuestieDB comes with it).")
  elseif always then
    out[#out + 1] = "QuestieDB " .. db .. ". Plans can be made" .. (db == "installed" and " (it's fine switched off)." or ".")
  end
  local today = date and date("%Y-%m-%d") or ""
  if tt ~= "loaded" and (always or LegworkDB.tomtomTip ~= today) then
    LegworkDB.tomtomTip = today
    out[#out + 1] = (tt == "installed" and "TomTom is switched off" or "TomTom isn't installed") ..
      ", so steps show as a map pin instead of an arrow. Optional, but the arrow is nicer: get TomTom from CurseForge."
  elseif always and tt == "loaded" then
    out[#out + 1] = "TomTom loaded. The arrow points to each step."
  end
  for _, line in ipairs(out) do print(L .. line) end
  return db, tt
end

local f = CreateFrame("Frame")
f:RegisterEvent("PLAYER_LOGIN")
f:SetScript("OnEvent", function(self, event, ...)
  if event == "PLAYER_LOGIN" then
    LegworkDB = LegworkDB or {}
    UI.Build()
    -- A plan that arrived since last time becomes the active one.
    local newest = P.Plans()[1]
    if newest and P.IsNew(newest) then P.SetActive(newest.id) end
    P.ReplanPending()
    local plan, done, total = P.Evaluate()
    if plan and P.IsNew(plan) then
      UI.Toast(("%s: %d steps, %d already done"):format(plan.goal or "New plan", total, done))
      P.MarkSeen(plan)
    end
    UI.Refresh(true)
    -- Quest, money and bag data can lag behind PLAYER_LOGIN, so wait a moment.
    C_Timer.After(5, function() S.Take() end)
    -- Learn real flight times from your own flights.
    if hooksecurefunc and TakeTaxiNode then hooksecurefunc("TakeTaxiNode", function(slot) S.FlightStart(slot) end) end
    -- Say upfront if an addon Legwork needs is missing.
    C_Timer.After(6, function() ns.CheckDeps(false) end)
    -- TomTom finishes setting up after login; point the arrow again once it's ready.
    C_Timer.After(3, function() UI.Refresh(true) end)
    for _, e in ipairs({ "QUEST_LOG_UPDATE", "QUEST_TURNED_IN", "QUEST_ACCEPTED", "BAG_UPDATE_DELAYED",
                         "PLAYER_LEVEL_UP", "ZONE_CHANGED_NEW_AREA", "SKILL_LINES_CHANGED",
                         "PLAYER_REGEN_ENABLED", "PLAYER_REGEN_DISABLED", "BANKFRAME_OPENED",
                         "PLAYER_ENTERING_WORLD", "TAXIMAP_OPENED", "PLAYER_CONTROL_GAINED",
                         "HEARTHSTONE_BOUND", "NAME_PLATE_UNIT_ADDED" }) do
      pcall(self.RegisterEvent, self, e)
    end
  elseif event == "PLAYER_ENTERING_WORLD" then
    C_Timer.After(1, function() UI.Refresh(true) end)
  elseif event == "BANKFRAME_OPENED" then
    S.TakeBank()
  elseif event == "TAXIMAP_OPENED" then
    S.TakeTaxi()
  elseif event == "PLAYER_CONTROL_GAINED" then
    S.FlightEnd()
  elseif event == "HEARTHSTONE_BOUND" then
    S.TakeHearth(); S.TakeSoon()
  elseif event == "NAME_PLATE_UNIT_ADDED" then
    if ns.Target then ns.Target.OnNameplate(...) end
  else
    if event == "QUEST_TURNED_IN" or event == "PLAYER_LEVEL_UP" or event == "ZONE_CHANGED_NEW_AREA" then S.TakeSoon() end
    if event == "PLAYER_REGEN_ENABLED" and ns.Target and ns.Target.pending then ns.Target.Apply() end
    refreshSoon()
  end
end)

SLASH_LEGWORK1, SLASH_LEGWORK2 = "/lw", "/legwork"
SlashCmdList.LEGWORK = function(msg)
  local cmd, rest = (msg or ""):match("^(%S*)%s*(.-)$")
  cmd = cmd:lower()
  if cmd == "" then UI.Toggle()
  elseif cmd == "sync" then ns.Sync()
  elseif cmd == "next" then UI.NextStep()
  elseif cmd == "skip" then
    local plan, cur = P.Active(), UI.CurrentStep()
    if plan and cur then P.Skip(plan, cur); UI.Refresh(true) end
  elseif cmd == "goal" then
    for _, p in ipairs(P.Plans()) do
      if (p.goal or ""):lower():find(rest:lower(), 1, true) then P.SetActive(p.id); UI.Refresh(true); return end
    end
    print("|cffffd14dLegwork:|r no plan matching '" .. rest .. "'.")
  elseif cmd == "replan" then ns.Replan()
  elseif cmd == "lfg" then ns.LFG()
  elseif cmd == "check" then ns.CheckDeps(true)
  elseif cmd == "note" then ns.Note(rest)
  elseif cmd == "reset" then
    LegworkDB.ui = {}; print("|cffffd14dLegwork:|r position reset after next reload.")
  else
    print("|cffffd14dLegwork:|r /lw (open), /lw sync, /lw next, /lw skip, /lw goal <name>, /lw replan, /lw lfg, /lw check, /lw note <what went wrong>")
  end
end
