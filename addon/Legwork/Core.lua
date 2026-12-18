-- Legwork: events, slash commands and Sync.
local ADDON, ns = ...
local P, S, UI = ns.Plan, ns.Snapshot, ns.UI

function ns.Sync()
  if InCombatLockdown() then print("|cffffd14dLegwork:|r can't sync in combat."); return end
  S.Take()
  LegworkDB.lastSync = time()
  ReloadUI()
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
                         "PLAYER_ENTERING_WORLD" }) do
      pcall(self.RegisterEvent, self, e)
    end
  elseif event == "PLAYER_ENTERING_WORLD" then
    C_Timer.After(1, function() UI.Refresh(true) end)
  elseif event == "BANKFRAME_OPENED" then
    S.TakeBank()
  else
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
  elseif cmd == "reset" then
    LegworkDB.ui = {}; print("|cffffd14dLegwork:|r position reset after next reload.")
  else
    print("|cffffd14dLegwork:|r /lw (open), /lw sync, /lw next, /lw skip, /lw goal <name>")
  end
end
