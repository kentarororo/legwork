-- Runs Legwork's Lua against a mocked game and checks what it does.
-- usage: lua5.1 harness/test.lua [addonDir]   (default: addon/Legwork next to this folder)
local here = (arg[0]:match("^(.*)[/\\]") or ".")
local dir = arg[1] or (here .. "/../addon/Legwork")
local passed, failed = 0, 0
local say = print
local function check(name, cond, detail)
  if cond then passed = passed + 1 else failed = failed + 1; io.stderr:write("FAIL: " .. name .. (detail and ("  (" .. tostring(detail) .. ")") or "") .. "\n") end
end

-- A fresh game for each scenario.
local function boot(state, inbox, saved)
  MOCK = state
  for _, k in ipairs({ "LegworkDB", "Legwork_Inbox", "LegworkBar", "LegworkPanel" }) do _G[k] = nil end
  dofile(here .. "/mock.lua"); dofile(here .. "/frames.lua")
  LegworkDB = saved
  Legwork_Inbox = inbox
  local ns = {}
  for _, f in ipairs({ "Compat.lua", "Snapshot.lua", "Plan.lua", "UI.lua", "Core.lua" }) do assert(loadfile(dir .. "/" .. f))("Legwork", ns) end
  local ev
  for _, f in ipairs(FRAMES) do if f._scripts.OnEvent then ev = f end end
  ns.fire = function(e, ...) ev._scripts.OnEvent(ev, e, ...) end
  return ns
end
local function char(over)
  local s = { name = "Hunter", realm = "Realm", class = "HUNTER", classId = 3, race = "Orc", raceFile = "Orc", raceId = 2,
    faction = "Horde", level = 54, zone = "Azshara", completed = { 100 }, log = {}, bags = { { 6948, 1 } }, map = 1447, x = 0.40, y = 0.30 }
  for k, v in pairs(over or {}) do s[k] = v end
  return s
end
local KEY = "Hunter-Realm"
local function plan(id, created, steps, extra)
  local p = { id = id, goal = id, created = created, steps = steps }
  for k, v in pairs(extra or {}) do p[k] = v end
  return p
end

-- 1. Snapshot: fields, version, and empty reads never replace good data.
do
  local ns = boot(char(), nil, nil)
  local snap = ns.Snapshot.Take()
  check("snapshot has completed quests", snap.completed == "100", snap.completed)
  check("snapshot records addon version", snap.addonVersion == "0.3.1", snap.addonVersion)
  check("snapshot has position", snap.map == 1447 and snap.x == 0.40)
  MOCK.completed = {}; MOCK.bags = {}; MOCK.money = 0
  snap = ns.Snapshot.Take()
  check("empty read keeps completed", snap.completed == "100", snap.completed)
  check("empty read keeps bags", snap.bags[6948] == 1)
end

-- 2. A new plan becomes active after Sync even when another plan was active (bug fixed in 0.3.0).
do
  local inbox = { plans = { [KEY] = {
    plan("old-plan", 1000, { { id = "a", text = "Old step", done = { t = "manual" } } }),
    plan("new-plan", 2000, { { id = "b", text = "New step", done = { t = "manual" } } }),
  } } }
  local saved = { active = { [KEY] = "old-plan" }, seen = { [KEY] = 1000 } }
  local ns = boot(char(), inbox, saved)
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("newest plan is active after login", ns.Plan.Active().id == "new-plan", ns.Plan.Active().id)
  check("card shows the new plan", LegworkBar.goal:GetText() == "new-plan", LegworkBar.goal:GetText())
  -- And the player's own choice sticks once seen.
  ns.Plan.SetActive("old-plan")
  local ns2 = boot(char(), inbox, LegworkDB)
  ns2.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("chosen plan stays active", ns2.Plan.Active().id == "old-plan", ns2.Plan.Active().id)
end

-- 3. Objective counts show on the card; ticks follow the quest log.
do
  local inbox = { plans = { [KEY] = { plan("pouches", 1000, {
    { id = "q5-start", q = 5, text = "Pick up Pouches", done = { t = "quest_accepted", id = 5 } },
    { id = "q5-do", q = 5, text = "Get Blackmaw Pouch", done = { t = "quest_ready", id = 5 }, wp = { m = 1447, x = 0.5, y = 0.5, title = "Withermaw" } },
  }) } } }
  local st = char({ log = { { id = 5, title = "Pouches", complete = false } },
    objectives = { [5] = { { text = "Blackmaw Pouch: 3/5", finished = false, numFulfilled = 3, numRequired = 5 } } } })
  local ns = boot(st, inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("accepted step ticks", LegworkBar.count:GetText() == "1 / 2", LegworkBar.count:GetText())
  local obj = LegworkBar.obj:GetText() or ""
  check("card shows 3/5", obj:find("3/5", 1, true) ~= nil, obj)
  check("arrow points at the current step", ARROWS[#ARROWS] and ARROWS[#ARROWS].m == 1447)
end

-- 4. "Go to the entrance" ticks when near, and stays ticked after you zone in.
do
  local inbox = { plans = { [KEY] = { plan("dungeon", 1000, {
    { id = "enter", text = "Go to the entrance", done = { t = "near", m = 1447, x = 0.3858, y = 0.3322, r = 0.03, inst = "Blackmaw Hold" } },
    { id = "kill", text = "Kill a boss", done = { t = "manual" } },
  }) } } }
  local ns = boot(char({ x = 0.10, y = 0.10 }), inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("far away: entrance not done", LegworkBar.count:GetText() == "0 / 2")
  MOCK.x, MOCK.y = 0.39, 0.33
  ns.UI.Refresh()
  check("near the entrance: done", LegworkBar.count:GetText() == "1 / 2")
  MOCK.map, MOCK.instance = 9999, "Blackmaw Hold"
  ns.UI.Refresh()
  check("inside: still done", LegworkBar.count:GetText() == "1 / 2")
  MOCK.map, MOCK.instance, MOCK.x, MOCK.y = 1447, nil, 0.9, 0.9
  ns.UI.Refresh()
  check("walked away: still done", LegworkBar.count:GetText() == "1 / 2")
end

-- 5. Closer step: offered when an unblocked step is much nearer; shift-right-click switches.
do
  local inbox = { plans = { [KEY] = { plan("route", 1000, {
    { id = "far", q = 1, text = "Far step", done = { t = "manual" }, wp = { m = 1447, x = 0.9, y = 0.9 } },
    { id = "near", q = 2, text = "Near step", done = { t = "manual" }, wp = { m = 1447, x = 0.41, y = 0.31 } },
    { id = "blocked", q = 3, pre = { 77 }, text = "Blocked step", done = { t = "manual" }, wp = { m = 1447, x = 0.40, y = 0.30 } },
  }) } } }
  local ns = boot(char(), inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local after = LegworkBar.after:GetText() or ""
  check("closer step offered", after:find("Near step", 1, true) ~= nil, after)
  check("blocked step not offered", after:find("Blocked", 1, true) == nil, after)
  SHIFT = true; LegworkBar._scripts.OnClick(LegworkBar, "RightButton"); SHIFT = false
  check("switched to the closer step", ns.UI.CurrentStep().id == "near", ns.UI.CurrentStep().id)
end

-- 6. Replan: the flag is saved for Claude, shown on the card, and cleared when the new plan arrives.
do
  local inbox = { plans = { [KEY] = { plan("goal", 1000, { { id = "a", text = "Step", done = { t = "manual" } } }, { src = { goal = "Goal" } }) } } }
  local ns = boot(char({ now = 5000 }), inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local reloads = RELOADS
  SlashCmdList.LEGWORK("replan")
  check("replan saves a flag", LegworkDB.replan and LegworkDB.replan[KEY] and LegworkDB.replan[KEY].plan == "goal")
  check("replan syncs", RELOADS == reloads + 1)
  ns.UI.Refresh()
  check("card says to ask Claude", (LegworkBar.after:GetText() or ""):find("replan", 1, true) ~= nil, LegworkBar.after:GetText())
  inbox.plans[KEY][1].created = 6000
  local ns2 = boot(char({ now = 6100 }), inbox, LegworkDB)
  ns2.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("flag cleared once the new plan is in", LegworkDB.replan[KEY] == nil)
end

-- 7. Fresh snapshots after hand-ins, without a reload; flight points recorded.
do
  local ns = boot(char({ taxi = { { "Valormok, Azshara", "CURRENT" }, { "Everlook, Winterspring", "NONE" } } }), nil, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  MOCK.completed = { 100, 200 }
  ns.fire("QUEST_TURNED_IN", 200); RUN_TIMERS()
  check("hand-in refreshes the snapshot", LegworkDB.chars[KEY].completed == "100,200", LegworkDB.chars[KEY].completed)
  ns.fire("TAXIMAP_OPENED")
  local taxi = LegworkDB.chars[KEY].taxi or {}
  check("known flight point saved", taxi[1] == "Valormok, Azshara" and #taxi == 1, #taxi)
  ns.Snapshot.Take()
  check("flight points survive the next snapshot", (LegworkDB.chars[KEY].taxi or {})[1] == "Valormok, Azshara")
end

-- 8. /lw lfg puts a group line in the chat box, without sending it.
do
  local inbox = { plans = { [KEY] = { plan("Blackmaw Hold prep", 1000, {
    { id = "a", q = 1, text = "Kill", leg = "Blackmaw Hold", group = true, done = { t = "manual" } },
    { id = "b", q = 2, text = "Loot", leg = "Blackmaw Hold", group = true, done = { t = "manual" } },
  }) } } }
  local ns = boot(char(), inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  SlashCmdList.LEGWORK("lfg")
  check("lfg line", CHAT == "LFG Blackmaw Hold, have 2 quests for it", CHAT)
end

-- 9. No plan: the card says what to do; the UI survives every slash command.
do
  local ns = boot(char(), nil, nil)
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("empty card", LegworkBar.leg:GetText() == "NO PLAN YET")
  for _, c in ipairs({ "", "next", "skip", "goal x", "lfg", "replan", "sync", "reset", "help" }) do SlashCmdList.LEGWORK(c) end
  check("survives commands", true)
end

-- 10. Missing addons are named upfront: QuestieDB every login, TomTom once a day; /lw check lists both.
do
  local lines = {}
  local function capture() lines = {}; print = function(m) lines[#lines + 1] = tostring(m) end end
  local function has(word) for _, l in ipairs(lines) do if l:find(word, 1, true) then return true end end return false end
  local st = char(); st.addons = { TomTom = "missing" }  -- neither installed
  local ns = boot(st, nil, nil); capture()
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("warns QuestieDB missing", has("QuestieDB is missing"))
  check("tips TomTom missing", has("TomTom isn't installed"))
  capture(); ns.CheckDeps(false)
  check("TomTom tip not repeated same day", not has("TomTom"))
  check("QuestieDB warning repeats", has("QuestieDB is missing"))
  st.addons = { QuestieDB = "installed", TomTom = "loaded" }
  capture(); ns.CheckDeps(false)
  check("silent when all present", #lines == 0, #lines)
  capture(); SlashCmdList.LEGWORK("check")
  check("/lw check lists both", has("QuestieDB installed") and has("TomTom loaded"))
  print = say
end

say(("Lua harness: %d passed, %d failed"):format(passed, failed))
os.exit(failed == 0 and 0 or 1)
