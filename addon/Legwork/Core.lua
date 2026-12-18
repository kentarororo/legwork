-- Legwork: events, slash commands and Sync.
local ADDON, ns = ...
local P, S, UI = ns.Plan, ns.Snapshot, ns.UI

function ns.Sync()
  if InCombatLockdown() then print("|cffffd14dLegwork:|r can't sync in combat."); return end
  S.Take()
  LegworkDB.lastSync = time()
  ReloadUI()
end

-- Ask Claude to work the active plan out again from where you are now.
function ns.Replan()
  if not P.RequestReplan() then print("|cffffd14dLegwork:|r no plan to replan yet."); return end
  print("|cffffd14dLegwork:|r saved. Now tell Claude \"replan\", then press Sync.")
  ns.Sync()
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
    -- TomTom finishes setting up after login; point the arrow again once it's ready.
    C_Timer.After(3, function() UI.Refresh(true) end)
    for _, e in ipairs({ "QUEST_LOG_UPDATE", "QUEST_TURNED_IN", "QUEST_ACCEPTED", "BAG_UPDATE_DELAYED",
                         "PLAYER_LEVEL_UP", "ZONE_CHANGED_NEW_AREA", "SKILL_LINES_CHANGED",
                         "PLAYER_REGEN_ENABLED", "PLAYER_REGEN_DISABLED", "BANKFRAME_OPENED",
                         "PLAYER_ENTERING_WORLD", "TAXIMAP_OPENED" }) do
      pcall(self.RegisterEvent, self, e)
    end
  elseif event == "PLAYER_ENTERING_WORLD" then
    C_Timer.After(1, function() UI.Refresh(true) end)
  elseif event == "BANKFRAME_OPENED" then
    S.TakeBank()
  elseif event == "TAXIMAP_OPENED" then
    S.TakeTaxi()
  else
    if event == "QUEST_TURNED_IN" or event == "PLAYER_LEVEL_UP" or event == "ZONE_CHANGED_NEW_AREA" then S.TakeSoon() end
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
  elseif cmd == "reset" then
    LegworkDB.ui = {}; print("|cffffd14dLegwork:|r position reset after next reload.")
  else
    print("|cffffd14dLegwork:|r /lw (open), /lw sync, /lw next, /lw skip, /lw goal <name>, /lw replan, /lw lfg")
  end
end
