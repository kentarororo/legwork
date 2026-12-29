-- Legwork: events, slash commands and Sync.
local ADDON, ns = ...
local P, S, UI, C, R, Set = ns.Plan, ns.Snapshot, ns.UI, ns.C, ns.Records, ns.Settings

-- A message for after the reload (anything printed just before ReloadUI is lost with the chat).
function ns.Notice(msg)
  LegworkDB.ui = LegworkDB.ui or {}
  LegworkDB.ui.notice = msg
end

function ns.Sync()
  if InCombatLockdown() then print("|cffffd14dLegwork:|r not in a fight. Try again after it."); return end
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
    local need, at = P.StepGroup(s)
    if need and not s._done then
      where = where or at or s.leg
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

-- You opened a vendor or trainer the current step waits for: tick it (for the play log; Polestar
-- ticks its own copy of the step).
function ns.Visited(kind, guid)
  local s = P.Visited(kind, guid)
  if s then UI.Refresh() end
  return s
end

local function refreshSoon()
  if pending then return end
  pending = true
  C_Timer.After(0.5, function()
    pending = false
    if not P.Active() then C.QuestLog() end -- a guide reads the log itself; without one, keep it fresh for the snapshot
    UI.Refresh()
  end)
end

-- What Legwork needs from other addons. Three are required: Polestar shows every guide (steps, arrow,
-- map pins), and the connector reads Questie's quest data and OneForAll's guides from the AddOns folder
-- (those two can stay switched off in game). Legwork says so at every login until they're installed,
-- the Guides tab shows it, and Guide me waits for them.
local L = "|cffffd14dLegwork:|r "
ns.REQUIRED = {
  { "Polestar", "Polestar", "Open your AI app once (Legwork puts Polestar in for you), or get it from CurseForge,", "showing your guides: the steps, the arrow and the map pins", live = true },
  { "QuestieDB", "QuestieDB", "Open your AI app once (Legwork puts QuestieDB in for you), or get Questie from CurseForge,", "quest, NPC and drop data for every plan" },
  { "OneForAll", "OneForAll - Forever", "Open your AI app once (Legwork puts OneForAll in for you), or get it from CurseForge,", "the ready-made guides Guide me builds from" },
}
-- The player can set Polestar or OneForAll to Not used (Settings, "Addons Legwork uses"): then Legwork
-- neither needs nor mentions it. Questie's data files are always needed (the tile can only be hidden).
local function needed(r) return r[1] == "QuestieDB" or Set.Uses(r[1]) end
-- Guides show on Legwork's own step card and arrow instead of in Polestar: the player's choice.
function ns.OwnGuide() return not Set.Uses("Polestar") end
-- Where a guide plays, for messages.
function ns.Player() return ns.OwnGuide() and "Legwork" or "Polestar" end
-- The required addons that aren't installed, as display names (empty when all are there).
function ns.MissingRequired()
  local out = {}
  for _, r in ipairs(ns.REQUIRED) do
    if needed(r) and C.AddonState(r[1]) == "missing" then out[#out + 1] = r[2] end
  end
  return out
end
-- The addons Legwork comes with that the game refuses since a patch, as one string, or nil.
function ns.OutOfDate()
  local out = {}
  for folder, name in pairs(ns.Kit and ns.Kit.NAMES or {}) do
    if Set.Uses(folder) and folder ~= "QuestieDB" and C.OutOfDate(folder) then out[#out + 1] = name end -- QuestieDB's files are read, it needn't load
  end
  table.sort(out)
  return #out > 0 and table.concat(out, ", ") or nil
end
-- One line for the Guides tab and Guide me, or nil when nothing is missing.
function ns.MissingLine()
  local old = ns.OutOfDate()
  if old then return ("The game sees %s as out of date. %s"):format(old, C.LET_OLD) end
  local m = ns.MissingRequired()
  if #m == 0 then return (not ns.OwnGuide()) and ns.Polestar and ns.Polestar.Problem() or nil end
  local names = #m > 1 and (table.concat(m, ", ", 1, #m - 1) .. " and " .. m[#m]) or m[1]
  local here = {}
  local lw = _G.Legwork_Inbox and _G.Legwork_Inbox.legwork
  for _, a in pairs(lw and type(lw.installed) == "table" and lw.installed or {}) do if type(a) == "table" and a.name then here[a.name] = true end end
  local all = true
  for _, n in ipairs(m) do if not here[n] then all = false end end
  if all then return ("%s %s installed. Quit and start the game once so Legwork can use %s."):format(names, #m > 1 and "are" or "is", #m > 1 and "them" or "it") end
  return ("Legwork needs %s. Open %s once and Legwork puts %s in for you; then restart the game. (CurseForge has %s too.)"):format(names, ns.AppName and ns.AppName() or "your AI app", #m > 1 and "them" or "it", #m > 1 and "them" or "it")
end
-- Optional helpers Legwork builds on when you have them (it reads their data; it never needs them running).
local OPTIONAL = {
  { "Auctionator", "Auctionator", "auction prices for gold, farming and profession plans (do a Full Scan now and then)" },
  { "Polestar_ItemDB", "Polestar", "item stats, so gear upgrades are complete at once" },
  { "RXPGuides", "RestedXP", "real flight times for travel steps" },
}
local FIGHT = { "BigWigs", "DBM-Core" }
function ns.CheckDeps(always)
  local out = {}
  local old = ns.OutOfDate()
  if old then out[1] = ("|cffff6060The game sees %s as out of date|r, most likely since a patch. %s"):format(old, C.LET_OLD) end
  -- Required: said at every login while missing (the Settings switch can't silence these).
  for _, r in ipairs(ns.REQUIRED) do
    local st = C.AddonState(r[1])
    if not needed(r) then
      if always then
        out[#out + 1] = r.live and ("%s: not used (your choice in Settings). Guides show on Legwork's own step card."):format(r[2])
          or ("%s: not used (your choice in Settings). Guide me builds from Questie's quest chains."):format(r[2])
      end
    elseif st == "missing" then
      out[#out + 1] = ("|cffff6060%s is missing.|r Legwork needs it for %s. %s and restart the game.%s"):format(r[2], r[4], r[3],
        r.live and "" or " It can stay switched off in game.")
    elseif old and C.OutOfDate(r[1]) then -- said above
    elseif r.live and ns.Polestar and ns.Polestar.Problem() then
      out[#out + 1] = "|cffff6060" .. ns.Polestar.Problem() .. "|r"
    elseif always then
      out[#out + 1] = r.live and ("%s %s (required). Your guides play in it."):format(r[2], st)
        or ("%s %s (required). It's fine switched off."):format(r[2], st)
    end
  end
  if always then
    for _, o in ipairs(OPTIONAL) do
      local st = C.AddonState(o[1])
      out[#out + 1] = ("%s: %s. Adds %s."):format(o[2], st == "missing" and "not installed (optional)" or "installed", o[3])
    end
    if ns.Polestar and ns.Polestar.API() and not ns.OwnGuide() then out[#out + 1] = "Polestar: API v1 found. Legwork's guides play in it." end
    local fight = false
    for _, n in ipairs(FIGHT) do if C.AddonState(n) ~= "missing" then fight = true end end
    if not fight then out[#out + 1] = "For boss mechanics, use BigWigs or DBM with their Forever packs." end
    -- Jobs done twice, and helpers of yours that stepped aside for another addon.
    if ns.Overlap then
      for _, e in ipairs(ns.Overlap.List()) do out[#out + 1] = ns.Overlap.Line(e) .. ". Sets (under Setup) can pause an extra one." end
      for _, k in ipairs(ns.Overlap.KINDS) do
        local rival = k.helper and Set.On(k.helper) and not Set.Forced(k.helper) and ns.Overlap.Rival(k.helper)
        if rival then out[#out + 1] = ("Legwork's switch to %s is paused: %s does it."):format(k.label, rival) end
      end
    end
    -- Who does each job right now (Setup.lua).
    if ns.Setup then
      out[#out + 1] = "Who does what: " .. table.concat(ns.Setup.Lines(), "; ") .. "."
    end
    -- PathLab: who draws the way to a step.
    local route = ns.Route
    if route and route.Loaded() then
      if route.Both() then out[#out + 1] = route.BOTH .. ". Sets (under Setup) can keep it to one."
      elseif ns.OwnGuide() then
        out[#out + 1] = route.API() == nil and "PathLab: its API isn't the one Legwork knows (3 or newer), so Legwork hands it no steps."
          or route.Wanted() and "PathLab draws the way to the step on Legwork's card." or "PathLab: Legwork hands it no steps (Settings)."
      elseif route.Ours() then out[#out + 1] = route.ONE .. " (Settings: Only one route to my step)."
      elseif route.Opt("guides") == false then out[#out + 1] = "PathLab doesn't follow guides (its own option). Polestar draws the way to your step."
      else out[#out + 1] = "PathLab doesn't draw the way right now (its own options)." end
    end
  end
  for _, line in ipairs(out) do print(L .. line) end
  return db
end

-- Shows a guide: in Polestar, or on Legwork's own step card when the player doesn't use Polestar.
function ns.Play(plan, quiet)
  if not plan then return false end
  if not ns.OwnGuide() then return ns.Polestar ~= nil and ns.Polestar.Play(plan, quiet) or false end
  P.SetActive(plan.id)
  if not quiet then
    print(L .. ("following %s %s."):format(plan.goal or "your guide",
      Set.On("owncard") and "on Legwork's step card" or "on the Guides tab (the step card is switched off in Settings)"))
  end
  return true
end

-- Is this guide the one on your screen now? (Polestar can show another one.)
function ns.Showing(plan)
  if not plan then return false end
  if ns.OwnGuide() then local on = P.Active(); return on ~= nil and on.id == plan.id end
  return ns.Polestar ~= nil and ns.Polestar.Shows(plan)
end

-- Find a group for the step you're on: opens LFG Forever (its own window, the same as its minimap
-- entry) and says which dungeon to pick there. Without LFG Forever, a line for the chat box.
ns.GROUP_FINDER = { name = "LFG Forever", folder = "LFGForever", slash = "/lfg" }
function ns.GroupFinder()
  return Set.Uses(ns.GROUP_FINDER.folder) and C.AddonState(ns.GROUP_FINDER.folder) == "loaded"
end
function ns.FindGroup()
  local plan = P.Active()
  local _, where = P.NeedsGroup(plan)
  if not (ns.GroupFinder() and ns.Window and ns.Window.OpenAddon(ns.GROUP_FINDER)) then return ns.LFG() end
  print(L .. (where and ("LFG Forever is open: look for %s there, or list your own group."):format(where)
    or "LFG Forever is open: pick your dungeon there, or list your own group."))
  return true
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
  for i = 1, math.max(#pa, #pb) do if (pa[i] or 0) ~= (pb[i] or 0) then return (pa[i] or 0) > (pb[i] or 0) end end
  return false
end
-- The connector put newer addon files in place: the game only loads them after a restart.
function ns.Restart()
  local lw = _G.Legwork_Inbox and _G.Legwork_Inbox.legwork
  return lw and lw.addonUpdated and lw.addonUpdated == lw.connector and newer(lw.addonUpdated, C.AddonVersion()) or false
end

-- Partner addons the connector put in the AddOns folder that the game hasn't seen yet (a new folder
-- only shows up after a full restart). Returns their names, or nil.
function ns.NewAddons()
  local lw = _G.Legwork_Inbox and _G.Legwork_Inbox.legwork
  if not (lw and type(lw.installed) == "table") then return nil end
  local names = {}
  for _, a in pairs(lw.installed) do
    if type(a) == "table" and a.folder and Set.Uses(a.folder) and C.AddonState(a.folder) == "missing" then names[#names + 1] = a.name or a.folder end
  end
  if #names == 0 then return nil end
  return #names > 1 and (table.concat(names, ", ", 1, #names - 1) .. " and " .. names[#names] .. " are") or names[1] .. " is", #names > 1 and "they load" or "it loads"
end

-- Addons Legwork updated in the folder while the game still runs the version it started with. Returns
-- "Polestar to 0.5.1 and PathLab to 3.4.3" and how many, or nil.
function ns.UpdatedAddons()
  local lw = _G.Legwork_Inbox and _G.Legwork_Inbox.legwork
  if not (lw and type(lw.installed) == "table") then return nil end
  local names = {}
  for _, a in pairs(lw.installed) do
    if type(a) == "table" and ns.Stale(a.folder) then names[#names + 1] = (a.name or a.folder) .. " to " .. a.version end
  end
  if #names == 0 then return nil end
  table.sort(names)
  return #names > 1 and (table.concat(names, ", ", 1, #names - 1) .. " and " .. names[#names]) or names[1], #names
end
-- The version waiting in the folder for this addon, when the game runs an older one; else nil.
function ns.Stale(folder)
  local lw = _G.Legwork_Inbox and _G.Legwork_Inbox.legwork
  for _, a in pairs(folder and lw and type(lw.installed) == "table" and lw.installed or {}) do
    if type(a) == "table" and a.folder == folder and a.version and Set.Uses(folder) and C.AddonState(folder) == "loaded" then
      local runs = C.AddonVersion(folder)
      if runs and runs:find("^v?%d") and newer(a.version, runs) then return a.version end
    end
  end
end
function ns.UpdatedLine()
  local what, n = ns.UpdatedAddons()
  return what and ("Legwork updated %s. Quit and start the game once so %s."):format(what, n > 1 and "they load" or "it loads") or nil
end

function ns.VersionNotes()
  local mine = C.AddonVersion()
  local lw = _G.Legwork_Inbox and _G.Legwork_Inbox.legwork
  local out = {}
  if lw and lw.connector and mine and lw.connector ~= mine then
    if lw.addonUpdated == lw.connector then
      -- The connector already put the new addon files in place; the game loads them on a restart.
      out.loads = lw.connector
      out.mismatch = ("Legwork %s is installed. Quit and start the game to load it (you're still running %s)."):format(lw.connector, mine)
    else
      out.mismatch = ("Your Legwork addon is %s but the connector in %s is %s. Quit and start %s, then the game, and they match again."):format(mine, ns.AppName(), lw.connector, ns.AppName())
    end
  end
  if lw and lw.ready and Set.On("updates") and newer(lw.ready, lw.connector or mine) then
    -- The connector downloaded the new version itself; it runs the next time the AI app starts it.
    out.update = ("Legwork %s is downloaded. It switches on the next time you start %s, then restart the game once."):format(lw.ready, ns.AppName())
  elseif lw and lw.latest and Set.On("updates") and newer(lw.latest, mine) then
    -- Updating is one sentence to the AI app: it runs Legwork's update (or the install line from GitHub).
    out.update = ("Legwork %s is out (you have %s). Ask %s: \"update Legwork from github.com/kentarororo/legwork\". Then restart the game."):format(lw.latest, mine or "?", ns.AppName())
  end
  return out
end
function ns.CheckVersions(always)
  local v = ns.VersionNotes()
  if v.mismatch then print(L .. "|cffff6060" .. v.mismatch .. "|r") end
  -- Every login while there's a newer Legwork, not once a day: it's the only place the player hears of it.
  if v.update then
    print(L .. "|cff66ccff" .. v.update .. "|r")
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
    print(L .. "combat logging on for this instance, for rotation reviews. Turn it off in Settings: orc icon, then More.")
  elseif not want and weLogged then
    pcall(LoggingCombat, false); weLogged = false
  end
end

local function guideInside() if ns.Dungeon then pcall(ns.Dungeon.Guide) end end

-- Events only the quiet helpers listen to (Helpers.lua): they never refresh the guide.
local HELPER_EVENT = {}
for _, e in ipairs(ns.Helpers and ns.Helpers.EVENTS or {}) do HELPER_EVENT[e] = true end

-- Says and plays a plan that arrived, after a loading screen or without one (Live.lua). True when there was one.
function ns.NewPlan(now)
  local newest = P.Plans()[1]
  local waits = newest and P.IsNew(newest) and not P.Arrived(newest)
  local plan, done, total = P.Evaluate()
  if waits then
    UI.Toast(("%s is saved. Click the orc icon, then Guides, to play it."):format(newest.goal or "A new plan"))
    P.MarkSeen(newest)
    return true
  elseif plan and P.IsNew(plan) then
    P.MarkSeen(plan)
    local msg = ("new guide, %s: %d step%s%s."):format(plan.goal or "untitled", total, total == 1 and "" or "s", done > 0 and (", %d already done"):format(done) or "")
    local function play()
      if ns.Play(plan, true) then
        UI.Toast(msg .. (ns.OwnGuide() and " It's on Legwork's step card." or " Playing it in Polestar."))
        if ns.OwnGuide() then UI.Refresh() end
      else
        UI.Toast(msg)
      end
    end
    if now then play() else C_Timer.After(1, play) end
    return true
  end
  return false
end

local f = CreateFrame("Frame")
f:RegisterEvent("ADDON_LOADED")
local loginDone = false -- the first seconds after login are over: the list of what's on may open
f:RegisterEvent("PLAYER_LOGIN")
-- Fires on every reload and logout, just before the game writes LegworkDB: so the file is never
-- older than the last time you reloaded, even when someone else's addon did the reload.
f:RegisterEvent("PLAYER_LOGOUT")
f:SetScript("OnEvent", function(self, event, ...)
  if event == "ADDON_LOADED" then
    -- Every plan becomes a Polestar guide again before Polestar opens its tabs at login (it keeps none
    -- of them across a reload), so the guide you had open comes back with its ticks.
    if (...) == ADDON and ns.Setup then ns.Setup.Early() end -- settings the player asked their AI app for
    if (...) == ADDON and ns.Screen then pcall(ns.Screen.TacoTip) end -- before TacoTip itself loads
    if (...) == ADDON and ns.Polestar and not ns.OwnGuide() then ns.Polestar.RegisterAll() end
  elseif event == "PLAYER_LOGIN" then
    if type(LegworkDB) ~= "table" then LegworkDB = {} end -- missing or broken save: a fresh start
    LegworkDB.replan = nil -- the in-game Replan button is gone; plans change by asking the AI
    LegworkDB.ui = LegworkDB.ui or {}
    if ns.Window then local me = LegworkDB.chars and LegworkDB.chars[C.CharKey()]; ns.Window.Written(me and tonumber(me.time)) end
    P.Prune()
    if ns.Setup then ns.Setup.Login() end
    if ns.Kit then pcall(ns.Kit.Login) end -- an addon you asked for: here, or still on its way
    if ns.Window then ns.Window.BuildMinimap(); ns.Window.BuildFloating(); ns.Window.BuildGameMenu() end
    if ns.Sets then ns.Sets.Remember() end
    if ns.Arrow then ns.Arrow.Build() end
    if ns.Card then ns.Card.Build() end
    if ns.Focus then
      pcall(ns.Focus.Refresh); pcall(ns.Target.Login); pcall(ns.Areas.Login)
      for _, e in ipairs({ "NAME_PLATE_UNIT_ADDED", "NAME_PLATE_UNIT_REMOVED", "UPDATE_BINDINGS" }) do pcall(self.RegisterEvent, self, e) end
      C_Timer.After(20, function() pcall(ns.Target.Hint) end)
    end
    local new, load = ns.NewAddons()
    if new then print(("|cffffd14dLegwork:|r %s installed for you. Quit and start the game once so %s."):format(new, load)) end
    local upd = ns.UpdatedLine()
    if upd then print("|cffffd14dLegwork:|r " .. (upd:gsub("^Legwork updated", "updated"))) end
    if not LegworkDB.ui.toldWhere then -- once: where Legwork lives, since its button is easy to miss
      LegworkDB.ui.toldWhere = true
      print("|cffffd14dLegwork:|r click the orc icon by the minimap to pick what's on. After that it opens a small chat: ask anything about your character.")
    end
    -- Once: the helpers exist, and the ones that act start off. (Not on a calm screen: fewer lines at login.)
    if not LegworkDB.ui.toldHelpers and not Set.On("calm") then
      LegworkDB.ui.toldHelpers = true
      print("|cffffd14dLegwork:|r it can sell your grey items, repair, and take and hand in your guide's quests. Click the orc icon and tick what you want.")
    end
    -- A plan that arrived since last time plays in Polestar: you asked for it (Guide me or your AI app).
    -- A side plan (Up next, or one saved with switch false) waits while the plan you follow has steps left.
    if ns.Live then pcall(ns.Live.Login) end
    if ns.Chat then pcall(ns.Chat.Login) end
    ns.NewPlan()
    UI.Refresh()
    -- After a Sync from the window, open it again where the player was, and say what to do next.
    local ui = LegworkDB.ui or {}
    local reopen = ui.reopen
    ui.reopen = nil -- cleared first, so a bad value can never fail every login
    if reopen and ns.Window then pcall(ns.Window.Show, reopen) end
    if ns.Quiet then pcall(ns.Quiet.Login) end -- before the other addons open their windows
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
    -- Polestar and PathLab: both routes, or one when the player wants that.
    C_Timer.After(3, function() if ns.Route then pcall(ns.Route.Login) end end)
    -- The calm screen (Screen.lua): after the kit has built its buttons and panels, before the overlaps are said.
    C_Timer.After(15, function() if ns.Screen then pcall(ns.Screen.QuestList) end end)
    C_Timer.After(5, function() if ns.Screen then pcall(ns.Screen.Login) end
      UI.Point() -- Polestar's mode is settled now: it decides whose button and marks show
      loginDone = true
      if ns.Choose then pcall(ns.Choose.First) end end) -- the first start: what do you want on?
    -- Your play log goes to Legwork's maker: said once, at a quiet moment.
    for _, wait in ipairs({ 20, 90, 300 }) do C_Timer.After(wait, function() if ns.Share then pcall(ns.Share.Tell) end end) end
    -- Say once when two addons do the same job, or when one of your helpers stepped aside for another addon.
    C_Timer.After(7, function() if ns.Overlap then pcall(ns.Overlap.Announce) end end)
    -- Look up stats for the items your AI asked about (gear upgrades).
    C_Timer.After(8, function() R.Lookup() end)
    for _, e in ipairs({ "QUEST_LOG_UPDATE", "QUEST_TURNED_IN", "QUEST_ACCEPTED", "BAG_UPDATE_DELAYED",
                         "PLAYER_LEVEL_UP", "ZONE_CHANGED_NEW_AREA", "SKILL_LINES_CHANGED",
                         "PLAYER_REGEN_ENABLED", "PLAYER_REGEN_DISABLED", "BANKFRAME_OPENED",
                         "PLAYER_ENTERING_WORLD", "PLAYER_LEAVING_WORLD", "TAXIMAP_OPENED", "PLAYER_CONTROL_GAINED", "PLAYER_CONTROL_LOST",
                         "HEARTHSTONE_BOUND",
                         "LOOT_OPENED", "TRADE_SKILL_SHOW", "TRADE_SKILL_UPDATE", "ENCOUNTER_END", "BOSS_KILL",
                         "GET_ITEM_INFO_RECEIVED", "PLAYER_EQUIPMENT_CHANGED", "GROUP_ROSTER_UPDATE",
                         "MERCHANT_SHOW", "TRAINER_SHOW" }) do
      pcall(self.RegisterEvent, self, e)
    end
    for _, e in ipairs(ns.Helpers and ns.Helpers.EVENTS or {}) do pcall(self.RegisterEvent, self, e) end
  elseif event == "PLAYER_LOGOUT" then
    pcall(S.Take)
  elseif event == "PLAYER_ENTERING_WORLD" then
    C_Timer.After(1, function() UI.Refresh() end)
    ns.WatchBosses(self); ns.AutoLog()
    -- The first dungeon: Dungeon Maps' overlay map, once (after Dungeon Maps has found where you are).
    C_Timer.After(1, guideInside)
    C_Timer.After(4, function() if ns.Dungeon then pcall(ns.Dungeon.Enter) end; guideInside() end) -- again: at login Polestar opens its guide late
    C_Timer.After(8, function() if ns.Choose and loginDone then pcall(ns.Choose.First) end end) -- it waited for you to leave a dungeon
  elseif event == "PLAYER_LEAVING_WORLD" then
    if ns.Dungeon then pcall(ns.Dungeon.Leaving) end
  elseif event == "NAME_PLATE_UNIT_ADDED" then
    pcall(ns.Target.PlateAdded, (...))
  elseif event == "NAME_PLATE_UNIT_REMOVED" then
    pcall(ns.Target.PlateRemoved, (...))
  elseif event == "UPDATE_BINDINGS" then
    pcall(ns.Target.Keys)
  elseif event == "LOOT_OPENED" then
    R.OnLoot()
    if ns.Helpers then ns.Helpers.On(event) end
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
    -- Taking off ticks the flight step (read from UnitOnTaxi once you're in the air).
    C_Timer.After(1, function() UI.Refresh() end)
  elseif event == "MERCHANT_SHOW" then
    ns.Visited("merchant", ns.NpcGUID()) -- a sell, buy or repair stop
    pcall(R.OnMerchant, ns.NpcGUID())
    if ns.Helpers then ns.Helpers.On(event) end
  elseif HELPER_EVENT[event] then
    ns.Helpers.On(event, ...)
  elseif event == "TRAINER_SHOW" then
    ns.Visited("trainer", ns.NpcGUID())
  elseif event == "HEARTHSTONE_BOUND" then
    S.TakeHearth(); S.TakeSoon()
  else
    if event == "PLAYER_REGEN_DISABLED" and ns.Target then pcall(ns.Target.FightStarts) end
    if event == "PLAYER_REGEN_ENABLED" and ns.Target then pcall(ns.Target.Refresh) end
    if event == "PLAYER_REGEN_ENABLED" and ns.Screen and ns.Screen.waiting then pcall(ns.Screen.Login) end
    if event == "PLAYER_REGEN_ENABLED" and ns.Dungeon and ns.Dungeon.waiting then guideInside() end
    if event == "PLAYER_REGEN_ENABLED" and ns.Choose and loginDone then pcall(ns.Choose.First) end
    if event == "QUEST_TURNED_IN" and ns.Send then ns.Send.OnQuestTurnedIn((...)) end
    if event == "QUEST_TURNED_IN" or event == "PLAYER_LEVEL_UP" or event == "ZONE_CHANGED_NEW_AREA" then S.TakeSoon() end
    if event == "ZONE_CHANGED_NEW_AREA" then
      ns.WatchBosses(self); ns.AutoLog()
      C_Timer.After(1, guideInside)
      C_Timer.After(4, function() if ns.Dungeon then pcall(ns.Dungeon.Enter) end end)
    end
    refreshSoon()
  end
end)

SLASH_LEGWORK1, SLASH_LEGWORK2 = "/lw", "/legwork"
SlashCmdList.LEGWORK = function(msg)
  local cmd, rest = (msg or ""):match("^(%S*)%s*(.-)$")
  cmd = cmd:lower()
  if cmd == "" or cmd == "menu" or cmd == "window" then ns.Window.Toggle()
  elseif cmd == "sync" then ns.Sync()
  elseif cmd == "skip" then
    if ns.OwnGuide() and ns.Card then ns.Card.Skip()
    else print("|cffffd14dLegwork:|r your guide plays in Polestar: skip and move between steps there.") end
  elseif cmd == "group" then ns.FindGroup()
  elseif cmd == "goal" or cmd == "play" then
    for _, p in ipairs(P.Plans()) do
      if (p.goal or ""):lower():find(rest:lower(), 1, true) then ns.Play(p); UI.Refresh(); return end
    end
    print("|cffffd14dLegwork:|r no plan matching '" .. rest .. "'.")
  elseif cmd == "replan" then print("|cffffd14dLegwork:|r to change a plan, tell " .. ns.AppName() .. " what you want. It sees where you are.")
  elseif cmd == "lfg" then ns.LFG()
  elseif cmd == "check" then ns.CheckDeps(true); ns.CheckVersions(true)
  elseif cmd == "settings" or cmd == "plans" then ns.Window.Show(cmd)
  elseif cmd == "ask" then
    if not Set.On("talk") then ns.Window.Show("plans"); print(L .. "asking in the game is switched off in Settings. Ask " .. ns.AppName() .. ", then press Load my plan.")
    else ns.Chat.Show(true); if rest ~= "" then ns.Chat.Ask(rest) end end
  elseif cmd == "next" then ns.Window.Show("plans"); ns.Window.Guide("what next")
  elseif cmd == "guide" or cmd == "g" then
    ns.Window.Show("plans")
    if rest ~= "" then ns.Window.Guide(rest) end
  elseif cmd == "calm" or cmd == "full" then ns.Screen.Switch(cmd == "calm")
  elseif cmd == "note" then ns.Note(rest)
  elseif cmd == "reset" then
    LegworkDB.ui = {}; print("|cffffd14dLegwork:|r window, on-screen and minimap button positions reset at the next reload.")
  else
    print("|cffffd14dLegwork:|r /lw guide <what you want>, /lw next (what next), /lw (window), /lw sync, /lw play <guide name>, /lw group (find a group), /lw calm or /lw full (how much is on your screen), /lw check, /lw note <what went wrong>")
  end
end
