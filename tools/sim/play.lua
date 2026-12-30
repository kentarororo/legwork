-- One "loading screen" of the real Legwork addon against a simulated character, for tools/sim/lw.mjs.
-- usage: lua5.1 tools/sim/play.lua <state.lua> <SavedVariables/Legwork.lua> <Inbox.lua or -> <action> [arg]
-- Loads the addon files from addon/Legwork, the player's saved data and the connector's inbox, logs in,
-- runs the timers (snapshot included), does the action, prints what the card and window show, and
-- writes the saved data back the way the game does on reload.
local here = (arg[0]:match("^(.*)[/\\]") or ".")
local root = here .. "/../.."
local stateFile, svFile, inboxFile, action, a1 = arg[1], arg[2], arg[3], arg[4] or "look", arg[5]
dofile(stateFile) -- sets MOCK
dofile(root .. "/tools/harness/mock.lua"); dofile(root .. "/tools/harness/frames.lua")
-- Reputation list from MOCK.reps = { [factionId] = value }, as the game's reputation panel gives it.
local REPS = {}
for id, v in pairs(MOCK.reps or {}) do REPS[#REPS + 1] = { id, v } end
local function standing(v) if v < -6000 then return 1 elseif v < -3000 then return 2 elseif v < 0 then return 3 elseif v < 3000 then return 4 elseif v < 9000 then return 5 elseif v < 21000 then return 6 else return 7 end end
function GetNumFactions() return #REPS end
function GetFactionInfo(i) local r = REPS[i]; return "Faction " .. r[1], "", standing(r[2]), 0, 0, r[2], nil, nil, false, nil, true, nil, nil, r[1] end
local f = io.open(svFile, "r"); if f then f:close(); dofile(svFile) end
-- The game only writes the snapshot to disk at a reload or logout. A glance at the card ("look", "skip",
-- "tick", "follow") keeps the snapshot the connector last saw; the rest (ticks, asks) is kept as if the
-- session went on.
local function copy(t) if type(t) ~= "table" then return t end local o = {} for k, v in pairs(t) do o[k] = copy(v) end return o end
local hadSave = LegworkDB ~= nil and LegworkDB.chars ~= nil
local oldChars, oldSync = hadSave and copy(LegworkDB.chars), LegworkDB and LegworkDB.lastSync
if inboxFile ~= "-" then local g = io.open(inboxFile, "r"); if g then g:close(); dofile(inboxFile) end end
local ns = {}
for line in io.lines(root .. "/addon/Legwork/Legwork.toc") do
  if line:match("%.lua%s*$") then assert(loadfile(root .. "/addon/Legwork/" .. line:gsub("%s+$", "")))("Legwork", ns) end
end
local ev
for _, fr in ipairs(FRAMES) do if fr._scripts.OnEvent then ev = fr end end
local function fire(e, ...) ev._scripts.OnEvent(ev, e, ...) end
fire("ADDON_LOADED", "Legwork"); fire("PLAYER_LOGIN"); fire("PLAYER_ENTERING_WORLD")
RUN_TIMERS()
local reloads = RELOADS
local P = ns.Plan
local function out(k, v) if v ~= nil and v ~= "" then io.write(k, ": ", tostring(v), "\n") end end
local function card()
  local B = LegworkBar
  if not B then out("card", "(none)") return end
  if not B:IsShown() then out("card", "hidden") end
  for _, k in ipairs({ "goal", "leg", "step", "count", "obj", "after" }) do
    local fs = rawget(B, k)
    if fs and fs:IsShown() then out("card." .. k, fs:GetText()) end
  end
end
-- actions
if action == "ask" then ns.Window.Show("ask"); ns.Window.AskText(a1 or "")
elseif action == "button" then
  local kind, darg = (a1 or ""):match("^(%w+):?(.*)$")
  ns.Window.Ask(kind, darg ~= "" and darg or nil)
elseif action == "replan" then ns.Replan()
elseif action == "skip" or action == "tick" then
  local plan, _, _, first = P.Evaluate()
  local idx = tonumber(a1) or first
  local step = plan and idx and plan.steps[idx]
  if step then if action == "skip" then P.Skip(plan, step) else P.ToggleManual(plan, step) end end
elseif action == "follow" then P.SetActive(a1)
elseif action == "slash" then SlashCmdList.LEGWORK(a1 or "")
elseif action == "sync" then ns.Sync()
end
RUN_TIMERS()
if ns.UI and ns.UI.Refresh then ns.UI.Refresh(true) end
local plan, done, total, first = P.Evaluate()
out("now", os.date("!%H:%M", MOCK.now or 0))
if plan then
  out("plan", ("%s (%d/%d done)"):format(plan.goal or plan.id, done, total))
  for i, s in ipairs(plan.steps or {}) do
    local mark = s._done and "x" or (i == first and ">" or " ")
    io.write(("  [%s] %d. %s%s\n"):format(mark, i, s.text or "?", s.done and s.done.t and ("   {" .. s.done.t .. "}") or ""))
  end
else out("plan", "(no active plan)") end
card()
local arrow = ARROWS[#ARROWS]
if arrow then out("arrow", ("map %s %.1f, %.1f %s"):format(arrow.m, arrow.x * 100, arrow.y * 100, arrow.title or "")) end
local tb = _G.LegworkTargetButton
if tb then out("targetButton", (tb:IsShown() and "shown" or "hidden") .. " " .. tostring(tb:GetAttribute("macrotext") or "")) end
if ns.Window and ns.Window.IsShown() then out("window.tab", ns.Window.Tab()); out("window.hint", LegworkWindow.hint and LegworkWindow.hint:GetText()) end
if LegworkDB.ui and LegworkDB.ui.notice then out("notice", LegworkDB.ui.notice) end
for _, l in ipairs(PRINTED) do out("chat", (l:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", ""))) end
out("reloaded", RELOADS > reloads and "yes (the game saved and reloaded)" or nil)
if hadSave and RELOADS == reloads and action ~= "sync" then LegworkDB.chars, LegworkDB.lastSync = oldChars, oldSync end
local w = io.open(svFile, "w"); w:write(DUMP_SV("LegworkDB")); w:close()
