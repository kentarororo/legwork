-- Legwork: events, slash commands and Sync.
local ADDON, ns = ...
local P, S, UI, C, R, Set = ns.Plan, ns.Snapshot, ns.UI, ns.C, ns.Records, ns.Settings

-- A message for after the reload (anything printed just before ReloadUI is lost with the chat).
function ns.Notice(msg)
  LegworkDB.ui = LegworkDB.ui or {}
  LegworkDB.ui.notice = msg
end

function ns.Sync()
  if InCombatLockdown() then print("|cffffd14dLegwork:|r can't sync in combat."); return end
  S.Take()
  LegworkDB.lastSync = time()
  if ns.Journal then ns.Journal.Add("sync") end
  ReloadUI()
end

-- A note for the feedback report, tied to the step you're on ("this NPC isn't here", "fly instead").
function ns.Note(text)
  text = (text or ""):gsub("^%s+", ""):gsub("%s+$", "")
  if text == "" then print("|cffffd14dLegwork:|r type what went wrong after /lw note, for example: /lw note the NPC isn't here"); return end
  local plan = P.Active()
  ns.Journal.Add("note", { plan = plan and plan.id, step = plan and P.CurrentStepId(plan), text = text:sub(1, 300) })
  print(("|cffffd14dLegwork:|r noted. To send it, ask %s for a Legwork feedback report."):format(ns.AppName()))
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
-- Who the open vendor or trainer window belongs to (nil if the game hides it).
function ns.NpcGUID()
  if not UnitGUID then return nil end
  local ok, g = pcall(UnitGUID, "npc")
  return ok and g or nil
end

-- You opened a vendor or trainer the card's step waits for: tick it and move the arrow on.
function ns.Visited(kind, guid)
  local s = P.Visited(kind, guid)
  if s then UI.Refresh(true) end
  return s
end

local function refreshSoon()
  if pending then return end
  pending = true
  C_Timer.After(0.5, function() pending = false; UI.Refresh() end)
end

-- What Legwork needs from other addons. Two are required: the connector reads Questie's quest data
-- and OneForAll's guides from the AddOns folder (both can stay switched off in game). Legwork says so at
-- every login until they're installed, the card shows it, and Guide me waits for them.
local L = "|cffffd14dLegwork:|r "
ns.REQUIRED = {
  { "QuestieDB", "Questie", "Install Questie from CurseForge (QuestieDB comes with it)", "quest, NPC and drop data for every plan" },
  { "OneForAll", "OneForAll - Forever", "Install OneForAll - Forever by Smoergi from CurseForge", "the hand-checked guides Guide me builds from" },
}
-- The required addons that aren't installed, as display names (empty when all are there).
function ns.MissingRequired()
  local out = {}
  for _, r in ipairs(ns.REQUIRED) do
    if C.AddonState(r[1]) == "missing" then out[#out + 1] = r[2] end
  end
  return out
end
-- One line for the card and the Guide tab, or nil when nothing is missing.
function ns.MissingLine()
  local m = ns.MissingRequired()
  if #m == 0 then return nil end
  return ("Legwork needs %s. Install %s from CurseForge, then restart the game."):format(table.concat(m, " and "), #m > 1 and "them" or "it")
end
-- Optional helpers Legwork builds on when you have them (it reads their data; it never needs them running).
local OPTIONAL = {
  { "Auctionator", "Auctionator", "auction prices for gold, farming and profession plans (do a Full Scan now and then)" },
  { "Polestar_ItemDB", "Polestar", "item stats, so gear upgrades are complete without a second Sync" },
  { "RXPGuides", "RestedXP", "real flight times for travel steps" },
}
local FIGHT = { "BigWigs", "DBM-Core" }
function ns.CheckDeps(always)
  local db = C.AddonState("QuestieDB")
  local out = {}
  -- Required: said at every login while missing (the Settings switch can't silence these).
  for _, r in ipairs(ns.REQUIRED) do
    local st = C.AddonState(r[1])
    if st == "missing" then
      out[#out + 1] = ("|cffff6060%s is missing.|r Legwork needs it for %s. %s and restart the game. It can stay switched off in game."):format(r[2], r[4], r[3])
    elseif always then
      out[#out + 1] = ("%s %s (required). It's fine switched off."):format(r[2], st)
    end
  end
  if always then
    for _, o in ipairs(OPTIONAL) do
      local st = C.AddonState(o[1])
      out[#out + 1] = ("%s: %s. Adds %s."):format(o[2], st == "missing" and "not installed (optional)" or "installed", o[3])
    end
    local ps = _G.Polestar
    if C.AddonState("Polestar") ~= "missing" or ps then
      out[#out + 1] = (ps and ps.API and ps.API.version == 1) and
        "Polestar: API v1 found. While you follow one of its guides, its arrow leads and Legwork's hides." or
        "Polestar: installed, but its API wasn't found (switched off, or a version Legwork doesn't know)."
    end
    local fight = false
    for _, n in ipairs(FIGHT) do if C.AddonState(n) ~= "missing" then fight = true end end
    if not fight then out[#out + 1] = "For boss mechanics, use BigWigs or DBM with their Forever packs." end
  end
  for _, line in ipairs(out) do print(L .. line) end
  return db
end

-- Boss steps tick on ENCOUNTER_END and BOSS_KILL. UNIT_DIED catches bosses with no encounter: it is
-- only listened to inside an instance while the plan waits for a boss with a known npc id.
-- (Legwork never registers COMBAT_LOG_EVENT_UNFILTERED: Forever blocks it for addons.)
function ns.WatchBosses(frame)
  local inside = IsInInstance and IsInInstance()
  local _, ids = R.WantedBosses()
  local want = inside and Set.On("bosses") and next(ids) ~= nil
  if want then pcall(frame.RegisterEvent, frame, "UNIT_DIED")
  else pcall(frame.UnregisterEvent, frame, "UNIT_DIED") end
end

-- Versions: the connector writes its own version (and the newest on GitHub, when it checked) into
-- the inbox. Say so when the addon and connector differ, and when a newer Legwork is out.
local function newer(a, b)
  local pa, pb = {}, {}
  for n in tostring(a or ""):gmatch("%d+") do pa[#pa + 1] = tonumber(n) end
  for n in tostring(b or ""):gmatch("%d+") do pb[#pb + 1] = tonumber(n) end
  for i = 1, 3 do if (pa[i] or 0) ~= (pb[i] or 0) then return (pa[i] or 0) > (pb[i] or 0) end end
  return false
end
-- ---------- Polestar ----------
-- When Polestar (a full guide addon) is loaded and you started one of its guides after the Legwork
-- plan on the card, Polestar's arrow leads and Legwork's stays hidden, so two arrows never point at
-- different places. Read through Polestar's public API v1 only: GUIDE_CHANGED says which guide is
-- active; the time it changed is kept, so a login that restores the same guide changes nothing.
local function polestar()
  local API = _G.Polestar and _G.Polestar.API
  return API and API.version == 1 and type(_G.Polestar.On) == "function" and _G.Polestar or nil
end
function ns.PolestarGuide(guideId)
  LegworkDB = type(LegworkDB) == "table" and LegworkDB or {}
  local ps = LegworkDB.polestar or {}
  if guideId ~= ps.guide then ps = { guide = guideId, t = guideId and time() or nil } end
  LegworkDB.polestar = ps
  if UI and UI.Refresh then pcall(UI.Refresh) end
end
function ns.PolestarLeads()
  if not polestar() then return false end
  local ps = type(LegworkDB) == "table" and LegworkDB.polestar
  if not (ps and ps.guide and ps.t) then return false end
  local since = P.ActiveSince()
  return since == nil or ps.t > since
end
function ns.HookPolestar()
  local ps = polestar()
  if not ps or ns.polestarHooked then return ps ~= nil end
  ns.polestarHooked = true
  pcall(ps.On, "GUIDE_CHANGED", function(guideId) ns.PolestarGuide(type(guideId) == "string" and guideId or guideId and tostring(guideId) or nil) end)
  return true
end
-- Hooked as soon as this file loads (Polestar loads first: it's an OptionalDep), so the guide Polestar
-- restores at login reaches Legwork too.
ns.HookPolestar()

-- The connector put newer addon files in place: the game only loads them after a restart.
function ns.Restart()
  local lw = _G.Legwork_Inbox and _G.Legwork_Inbox.legwork
  return lw and lw.addonUpdated and lw.addonUpdated == lw.connector and newer(lw.addonUpdated, C.AddonVersion()) or false
end

function ns.VersionNotes()
  local mine = C.AddonVersion()
  local lw = _G.Legwork_Inbox and _G.Legwork_Inbox.legwork
  local out = {}
  if lw and lw.connector and mine and lw.connector ~= mine then
    if lw.addonUpdated == lw.connector then
      -- The connector already put the new addon files in place; the game loads them on a restart.
      out.mismatch = ("Legwork %s is installed. Quit and start the game to load it (you're still running %s)."):format(lw.connector, mine)
    else
      out.mismatch = ("Your Legwork addon is %s but the connector in %s is %s. Install both from the same download, then restart the game."):format(mine, ns.AppName(), lw.connector)
    end
  end
  if lw and lw.ready and Set.On("updates") and newer(lw.ready, lw.connector or mine) then
    -- The connector downloaded the new version itself; it runs the next time the AI app starts it.
    out.update = ("Legwork %s is downloaded. It switches on the next time you start %s, then restart the game once."):format(lw.ready, ns.AppName())
  elseif lw and lw.latest and Set.On("updates") and newer(lw.latest, mine) then
    out.update = ("Legwork %s is out (you have %s). Get it from github.com/kentarororo/legwork, or switch on \"Download updates by itself\" in Settings."):format(lw.latest, mine or "?")
  end
  return out
end
function ns.CheckVersions(always)
  local v = ns.VersionNotes()
  if v.mismatch then print(L .. "|cffff6060" .. v.mismatch .. "|r") end
  local today = date and date("%Y-%m-%d") or ""
  if v.update and (always or LegworkDB.updateTip ~= today) then
    LegworkDB.updateTip = today
    print(L .. v.update)
  elseif always and not v.mismatch then
    print(L .. "Legwork " .. (C.AddonVersion() or "?") .. (Set.On("updates") and ", up to date as of the last check." or ". The update check is off in Settings."))
  end
  return v
end

-- Combat log file inside dungeons and raids, for rotation reviews. Turned off again on the way out
-- only if Legwork turned it on.
local weLogged = false
function ns.AutoLog()
  if not LoggingCombat then return end
  local inside, kind = false, nil
  if IsInInstance then inside, kind = IsInInstance() end
  local want = inside and (kind == "party" or kind == "raid") and Set.On("combatlog")
  local ok, on = pcall(LoggingCombat)
  if want then
    -- Advanced logging adds health and energy/rage/mana numbers to each line, which the review
    -- needs to tell waiting for resources from idle time. It changes nothing in play.
    local get = (C_CVar and C_CVar.GetCVar) or GetCVar
    local set = (C_CVar and C_CVar.SetCVar) or SetCVar
    if get and set then
      local okc, v = pcall(get, "advancedCombatLogging")
      if okc and v ~= "1" then pcall(set, "advancedCombatLogging", "1") end
    end
  end
  if want and ok and not on then
    pcall(LoggingCombat, true); weLogged = true
    print(L .. "combat logging on for this instance, for rotation reviews. Turn it off in /lw settings.")
  elseif not want and weLogged then
    pcall(LoggingCombat, false); weLogged = false
  end
end

local f = CreateFrame("Frame")
f:RegisterEvent("PLAYER_LOGIN")
-- Fires on every reload and logout, just before the game writes LegworkDB: so the file is never
-- older than the last time you reloaded, even when someone else's addon did the reload.
f:RegisterEvent("PLAYER_LOGOUT")
f:SetScript("OnEvent", function(self, event, ...)
  if event == "PLAYER_LOGIN" then
    if type(LegworkDB) ~= "table" then LegworkDB = {} end -- missing or broken save: a fresh start
    LegworkDB.replan = nil -- the in-game Replan button is gone; plans change by asking the AI
    P.Prune()
    UI.Build()
    if ns.Window then ns.Window.BuildMinimap() end
    if ns.Arrow then ns.Arrow.Build() end
    -- A plan that arrived since last time becomes the active one.
    -- A side plan (Up next, or one saved with switch false) waits while the plan on the card has steps left.
    local newest = P.Plans()[1]
    local waits = newest and P.IsNew(newest) and not P.Arrived(newest)
    local plan, done, total = P.Evaluate()
    if waits then
      UI.Toast(("%s is saved. It comes up when this plan is done (or pick it on the Guide tab)."):format(newest.goal or "A new plan"))
      P.MarkSeen(newest)
    elseif plan and P.IsNew(plan) then
      UI.Toast(("new plan, %s: %d steps, %d already done."):format(plan.goal or "untitled", total, done))
      P.MarkSeen(plan)
    end
    UI.Refresh(true)
    -- After a Sync from the window, open it again where the player was, and say what to do next.
    local ui = LegworkDB.ui or {}
    local reopen = ui.reopen
    ui.reopen = nil -- cleared first, so a bad value can never fail every login
    if reopen and ns.Window then pcall(ns.Window.Show, reopen) end
    if ui.notice then
      local msg = ui.notice
      ui.notice = nil
      C_Timer.After(2, function() print(L .. msg) end)
    end
    -- Quest, money and bag data can lag behind PLAYER_LOGIN, so wait a moment.
    C_Timer.After(5, function() S.Take() end)
    -- Learn real flight times from your own flights.
    if hooksecurefunc and TakeTaxiNode then hooksecurefunc("TakeTaxiNode", function(slot) S.FlightStart(slot) end) end
    -- Say upfront if an addon Legwork needs is missing.
    C_Timer.After(6, function() ns.CheckDeps(false); ns.CheckVersions(false) end)
    -- Look up stats for the items your AI asked about (gear upgrades).
    C_Timer.After(8, function() R.Lookup() end)
    -- Map data can lag behind login: point the arrow again a moment later.
    C_Timer.After(3, function() UI.Refresh(true) end)
    for _, e in ipairs({ "QUEST_LOG_UPDATE", "QUEST_TURNED_IN", "QUEST_ACCEPTED", "BAG_UPDATE_DELAYED",
                         "PLAYER_LEVEL_UP", "ZONE_CHANGED_NEW_AREA", "SKILL_LINES_CHANGED",
                         "PLAYER_REGEN_ENABLED", "PLAYER_REGEN_DISABLED", "BANKFRAME_OPENED",
                         "PLAYER_ENTERING_WORLD", "TAXIMAP_OPENED", "PLAYER_CONTROL_GAINED", "PLAYER_CONTROL_LOST",
                         "HEARTHSTONE_BOUND", "NAME_PLATE_UNIT_ADDED",
                         "LOOT_OPENED", "TRADE_SKILL_SHOW", "TRADE_SKILL_UPDATE", "ENCOUNTER_END", "BOSS_KILL",
                         "GET_ITEM_INFO_RECEIVED", "PLAYER_EQUIPMENT_CHANGED", "GROUP_ROSTER_UPDATE",
                         "MERCHANT_SHOW", "TRAINER_SHOW" }) do
      pcall(self.RegisterEvent, self, e)
    end
  elseif event == "PLAYER_LOGOUT" then
    pcall(S.Take)
  elseif event == "PLAYER_ENTERING_WORLD" then
    -- No repoint here: a loading screen shouldn't take over an arrow the player set with /way.
    C_Timer.After(1, function() UI.Refresh() end)
    ns.WatchBosses(self); ns.AutoLog()
  elseif event == "LOOT_OPENED" then
    R.OnLoot()
  elseif event == "TRADE_SKILL_SHOW" or event == "TRADE_SKILL_UPDATE" then
    R.OnTradeSkill()
  elseif event == "ENCOUNTER_END" then
    local args = { ... }
    pcall(function() if args[5] == 1 or args[5] == true then R.BossDied(args[2]) end end); refreshSoon()
  elseif event == "BOSS_KILL" then
    local args = { ... }
    pcall(function() R.BossDied(args[2]) end); refreshSoon()
  elseif event == "UNIT_DIED" then
    if R.OnUnitDied((...)) then refreshSoon() end
  elseif event == "GET_ITEM_INFO_RECEIVED" then
    R.OnItemInfo(...)
  elseif event == "PLAYER_EQUIPMENT_CHANGED" then
    S.TakeSoon()
  elseif event == "BANKFRAME_OPENED" then
    S.TakeBank()
  elseif event == "TAXIMAP_OPENED" then
    S.TakeTaxi()
  elseif event == "PLAYER_CONTROL_GAINED" then
    S.FlightEnd(); refreshSoon()
  elseif event == "PLAYER_CONTROL_LOST" then
    -- Taking off ticks the flight step (the card reads UnitOnTaxi once you're in the air).
    C_Timer.After(1, function() UI.Refresh(true) end)
  elseif event == "MERCHANT_SHOW" then
    ns.Visited("merchant", ns.NpcGUID()) -- a sell, buy or repair stop
  elseif event == "TRAINER_SHOW" then
    ns.Visited("trainer", ns.NpcGUID())
  elseif event == "HEARTHSTONE_BOUND" then
    S.TakeHearth(); S.TakeSoon()
  elseif event == "NAME_PLATE_UNIT_ADDED" then
    if ns.Target then ns.Target.OnNameplate(...) end
  else
    if event == "QUEST_TURNED_IN" or event == "PLAYER_LEVEL_UP" or event == "ZONE_CHANGED_NEW_AREA" then S.TakeSoon() end
    if event == "ZONE_CHANGED_NEW_AREA" then ns.WatchBosses(self); ns.AutoLog() end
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
  elseif cmd == "replan" then print("|cffffd14dLegwork:|r to change a plan, tell " .. ns.AppName() .. " what you want. It sees where you are.")
  elseif cmd == "lfg" then ns.LFG()
  elseif cmd == "check" then ns.CheckDeps(true); ns.CheckVersions(true)
  elseif cmd == "menu" or cmd == "window" then ns.Window.Toggle()
  elseif cmd == "settings" or cmd == "plans" then ns.Window.Show(cmd)
  elseif cmd == "ask" then ns.Window.Show("plans"); print("|cffffd14dLegwork:|r ask " .. ns.AppName() .. ", then press Sync. Guide me finds keys, attunements and quest chains in game.")
  elseif cmd == "guide" or cmd == "g" then
    ns.Window.Show("plans")
    if rest ~= "" then ns.Window.Guide(rest) end
  elseif cmd == "note" then ns.Note(rest)
  elseif cmd == "reset" then
    LegworkDB.ui = {}; print("|cffffd14dLegwork:|r card and window positions reset at the next reload.")
  else
    print("|cffffd14dLegwork:|r /lw guide <what you want>, /lw (steps), /lw menu, /lw sync, /lw skip, /lw goal <name>, /lw check, /lw note <what went wrong>")
  end
end
