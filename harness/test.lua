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
  for _, k in ipairs({ "LegworkDB", "Legwork_Inbox", "LegworkBar", "LegworkPanel", "LegworkWindow", "LegworkMinimapButton" }) do _G[k] = nil end
  dofile(here .. "/mock.lua"); dofile(here .. "/frames.lua")
  LegworkDB = saved
  Legwork_Inbox = inbox
  local ns = {}
  -- Load the files in the order the .toc lists them.
  for line in io.lines(dir .. "/Legwork.toc") do
    if line:match("%.lua%s*$") then assert(loadfile(dir .. "/" .. line:gsub("%s+$", "")))("Legwork", ns) end
  end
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
  check("snapshot records addon version", snap.addonVersion == "0.4.0", snap.addonVersion)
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

-- 6. No Replan in game (0.11.0): plans change by asking the AI. An old flag is cleared at login.
do
  local inbox = { plans = { [KEY] = { plan("goal", 1000, { { id = "a", text = "Step", done = { t = "manual" } } }, { src = { goal = "Goal" } }) } } }
  local ns = boot(char({ now = 5000 }), inbox, { replan = { [KEY] = { plan = "goal", t = 4000 } } })
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("old replan flag cleared", LegworkDB.replan == nil)
  local reloads = RELOADS
  SlashCmdList.LEGWORK("replan")
  check("/lw replan doesn't reload", RELOADS == reloads)
  check("/lw replan says to ask the AI", (PRINTED[#PRINTED] or ""):find("tell", 1, true) ~= nil, PRINTED[#PRINTED])
  check("no Replan button on the list", rawget(LegworkPanel, "replan") == nil)
  ns.UI.Refresh()
  local aft = rawget(LegworkBar.after, "_text") or ""
  check("card doesn't talk about replanning", not aft:find("eplan"), aft)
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
  check("empty card: sync first", LegworkBar.leg:GetText() == "Sync once", LegworkBar.leg:GetText())
  LegworkDB.lastSync = 1; ns.UI.Refresh()
  check("empty card after a sync: ask", LegworkBar.leg:GetText() == "No plan yet")
  for _, c in ipairs({ "", "next", "skip", "goal x", "lfg", "replan", "sync", "reset", "help" }) do SlashCmdList.LEGWORK(c) end
  check("survives commands", true)
end

-- 10. Missing addons are named upfront: QuestieDB every login; TomTom is no longer used at all.
do
  local lines = {}
  local function capture() lines = {}; print = function(m) lines[#lines + 1] = tostring(m) end end
  local function has(word) for _, l in ipairs(lines) do if l:find(word, 1, true) then return true end end return false end
  local st = char(); st.addons = { TomTom = "missing" }  -- neither installed
  local ns = boot(st, nil, nil); capture()
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("warns Questie missing", has("Questie is missing") and has("OneForAll - Forever is missing"))
  check("no daily TomTom tip: the arrow is Legwork's own", not has("TomTom"))
  capture(); ns.CheckDeps(false)
  check("TomTom tip not repeated same day", not has("TomTom"))
  check("required-addon warning repeats", has("Questie is missing"))
  check("card: says what to install", LegworkBar.leg:GetText() == "Install the addons Legwork needs"
    and LegworkBar.step:GetText():find("Questie and OneForAll - Forever", 1, true) ~= nil, LegworkBar.step:GetText())
  check("Guide me waits for the required addons", ns.Window.Guide("onyxia attunement") == false)
  st.addons = { QuestieDB = "installed", OneForAll = "installed", TomTom = "loaded" }
  capture(); ns.CheckDeps(false)
  check("silent when all present", #lines == 0, #lines)
  capture(); SlashCmdList.LEGWORK("check")
  check("/lw check lists the required addons, never TomTom", has("Questie installed (required)") and has("OneForAll - Forever installed (required)") and not has("TomTom"))
  print = say
end

-- 11. Flight map: the whole network is recorded with world positions, only found points count as known,
--     and a flight's real time is learned when you land.
do
  local st = char({ faction = "Horde", taxiNodes = {
    { 10, "Here Camp, Zone A", 0, 1, 0.10, 0.20 }, { 11, "Far Post, Zone B", 1, 2, 0.80, 0.50 }, { 12, "Unfound, Zone C", 2, 3, 0.40, 0.40 } } })
  st.gt = 1000
  local ns = boot(st, nil, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  ns.fire("TAXIMAP_OPENED")
  local net = LegworkDB.taxiNodes and LegworkDB.taxiNodes.Horde or {}
  check("all three points recorded", net[10] and net[11] and net[12], "")
  check("world position kept", net[11] and net[11].x == 8000 and net[11].y == 5000 and net[11].c == 1, net[11] and net[11].x)
  local ids = LegworkDB.chars[KEY].taxiIds or {}
  check("known = here + reachable only", #ids == 2 and ids[1] == 10 and ids[2] == 11, #ids)
  TakeTaxiNode(2)
  MOCK.gt = 1000 + 143
  ns.fire("PLAYER_CONTROL_GAINED")
  local ft = LegworkDB.flightTimes and LegworkDB.flightTimes.Horde or {}
  check("flight time learned", ft["10>11"] == 143, ft["10>11"])
  local j = LegworkDB.journal[KEY]
  check("flight in the play log", j[#j].e == "flight" and j[#j].secs == 143)
  MOCK.gt = 2000; ns.fire("PLAYER_CONTROL_GAINED")
  check("a stray control event records nothing", ft["10>11"] == 143)
end

-- 12. Hearthstone: where it goes is saved when you set it; the snapshot knows when it's ready.
do
  local st = char({ bags = { { 6948, 1 } }, now = 10000 })
  st.gt = 500; st.hearthCd = { 400, 3600 } -- used 100 s ago
  local ns = boot(st, nil, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  ns.fire("HEARTHSTONE_BOUND")
  local hp = LegworkDB.chars[KEY].hearthPos
  check("hearth spot saved", hp and hp.m == 1447 and hp.c == 1, hp and hp.m)
  local snap = ns.Snapshot.Take()
  check("hearth ready time", snap.hearthReady == 10000 + 3500, snap.hearthReady)
  check("hearth spot carried into new snapshots", snap.hearthPos and snap.hearthPos.m == 1447)
  check("player world position in snapshot", snap.wc == 1 and snap.wx == 4000, snap.wx)
end

-- 13. Target button: targets the step's mobs (skull for kills), waits for combat to end, hides when there's nothing.
do
  local inbox = { plans = { [KEY] = { plan("hunt", 1000, {
    { id = "kill", kind = "do", text = "Kill Withermaw", tg = { "Withermaw", "Withermaw Pup" }, done = { t = "manual" } },
    { id = "talk", kind = "end", text = "Hand in", tg = { "Elder" }, done = { t = "manual" } },
    { id = "walk", text = "Walk", done = { t = "manual" } },
  }) } } }
  local st = char({ bindings = { ["CLICK LegworkTargetButton:LeftButton"] = "T" }, units = { nameplate1 = "Withermaw" } })
  local ns = boot(st, inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local b = LegworkTargetButton
  local mt = b:GetAttribute("macrotext") or ""
  check("clears the old target first", mt:find("^/cleartarget\n") ~= nil, mt)
  check("targets each name, only over no target or a corpse", mt:find("/targetexact [noexists][dead] Withermaw\n", 1, true) and mt:find("/targetexact [noexists][dead] Withermaw Pup", 1, true), mt)
  check("never keeps a dead target", mt:find("/cleartarget [dead]", 1, true) ~= nil, mt)
  check("skull on kill targets, from the macro's own /tm", mt:find("/tm [exists,harm,nodead] !8", 1, true) ~= nil, mt)
  check("no /run lines and no SetRaidTarget", not mt:find("/run", 1, true) and not mt:find("SetRaidTarget", 1, true), mt)
  check("under 255 characters", #mt <= 255, #mt)
  check("button shown", b:IsShown())
  local lines = {}
  print = function(m) lines[#lines + 1] = tostring(m) end
  ns.fire("NAME_PLATE_UNIT_ADDED", "nameplate1")
  print = say
  check("heads-up when a target is in view", lines[1] and lines[1]:find("Withermaw is nearby. Press T", 1, true), lines[1])
  lines = {}
  print = function(m) lines[#lines + 1] = tostring(m) end
  ns.fire("NAME_PLATE_UNIT_ADDED", "nameplate1")
  print = say
  check("heads-up once per step", #lines == 0)
  MOCK.group = true; ns.UI.Refresh()
  check("in a party: only an unmarked mob gets the skull", (b:GetAttribute("macrotext") or ""):find("/tm [exists,harm,nodead] ~8", 1, true) ~= nil, b:GetAttribute("macrotext"))
  MOCK.group = nil; MOCK.raid = true; ns.UI.Refresh()
  check("in a raid without lead: no mark", not (b:GetAttribute("macrotext") or ""):find("/tm", 1, true), b:GetAttribute("macrotext"))
  MOCK.lead = true; ns.UI.Refresh()
  check("raid leader: skull kept on", (b:GetAttribute("macrotext") or ""):find("!8", 1, true) ~= nil)
  MOCK.raid = nil; MOCK.lead = nil; ns.UI.Refresh()
  SLASH_TARGET_MARKER1 = "/marcaralvo"; SLASH_TARGET_MARKER2 = "/marcar"
  local long = {}
  for i = 1, 12 do long[i] = "Very Long Named Withermaw Variant " .. i end
  local m2 = ns.Target.Macro(long, true)
  SLASH_TARGET_MARKER1 = nil; SLASH_TARGET_MARKER2 = nil
  check("a client without /tm uses its own word", m2:find("/marcar [exists", 1, true) ~= nil, m2)
  check("many names still fit in 255 characters, mark kept", #m2 <= 255 and m2:find("!8", 1, true) ~= nil, #m2)
  MOCK.combat = true
  ns.Plan.Skip(ns.Plan.Active(), ns.UI.CurrentStep()); ns.UI.Refresh()
  check("no change in combat", (b:GetAttribute("macrotext") or ""):find("Withermaw", 1, true) ~= nil)
  MOCK.combat = false
  ns.fire("PLAYER_REGEN_ENABLED")
  mt = b:GetAttribute("macrotext") or ""
  check("changed after combat, no skull for an NPC", mt:find("[dead] Elder", 1, true) ~= nil and not mt:find("/tm", 1, true), mt)
  ns.Plan.Skip(ns.Plan.Active(), ns.UI.CurrentStep()); ns.UI.Refresh()
  check("still shown when the step has no target, greyed out", b:IsShown() and b:GetAlpha() < 1, b:GetAlpha())
end

-- 14. Play log: steps done later are logged as auto / by hand / skipped; steps already done at load are not; notes attach to the step.
do
  local inbox = { plans = { [KEY] = { plan("log", 1000, {
    { id = "old", text = "Already done", done = { t = "quest_done", id = 100 } },
    { id = "auto", text = "Pick up", done = { t = "quest_accepted", id = 7 } },
    { id = "hand", text = "By hand", done = { t = "manual" } },
    { id = "skip", text = "Skip me", done = { t = "manual" } },
  }) } } }
  local st = char({ now = 5000 })
  local ns = boot(st, inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local j = LegworkDB.journal[KEY]
  local function last(e) for i = #j, 1, -1 do if j[i].e == e then return j[i] end end end
  check("plan start logged", last("plan") and last("plan").done == 1)
  check("pre-done step not logged", last("step") == nil)
  MOCK.now = 5060
  MOCK.log = { { id = 7, title = "Pick up", complete = false } }
  ns.UI.Refresh()
  check("auto tick logged with time", last("step") and last("step").step == "auto" and last("step").how == "auto" and last("step").secs == 60, last("step") and last("step").secs)
  SlashCmdList.LEGWORK("note the NPC isn't here")
  check("note tied to the current step", last("note") and last("note").step == "hand" and last("note").text == "the NPC isn't here", last("note") and last("note").step)
  ns.Plan.ToggleManual(ns.Plan.Active(), ns.UI.CurrentStep()); ns.UI.Refresh()
  check("hand tick logged", last("step").step == "hand" and last("step").how == "manual")
  ns.Plan.Skip(ns.Plan.Active(), ns.UI.CurrentStep()); ns.UI.Refresh()
  check("skip logged", last("step").step == "skip" and last("step").how == "skip")
end

-- 15. "Travel to Kalimdor" ticks when you arrive on that continent.
do
  local inbox = { plans = { [KEY] = { plan("boat", 1000, { { id = "cross", kind = "travel", text = "Travel to Kalimdor", done = { t = "continent", c = 1 } } }) } } }
  local st = char({ mapOrigin = { [1447] = { 0, 0, 0 } } })
  local ns = boot(st, inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("not there yet", LegworkBar.count:GetText() == "0 / 1")
  MOCK.mapOrigin = { [1447] = { 0, 0, 1 } }
  ns.UI.Refresh()
  check("arrived", LegworkBar.count:GetText() == "1 / 1")
end

-- 16. Gear and talents go into the snapshot, with stats read from the item.
do
  local st = char({ gear = { [1] = 501, [16] = 502 }, talents = { { "Beast Mastery", 5 }, { "Marksmanship", 21 } },
    items = { [501] = { loc = "INVTYPE_HEAD", il = 30, req = 25, cls = 4, sub = 2, stats = { ITEM_MOD_AGILITY_SHORT = 8, RESISTANCE0_NAME = 90 } },
              [502] = { loc = "INVTYPE_2HWEAPON", il = 31, req = 26, cls = 2, sub = 1, stats = { ITEM_MOD_DAMAGE_PER_SECOND_SHORT = 20.5 } } } })
  local ns = boot(st, nil, nil)
  local snap = ns.Snapshot.Take()
  check("gear has two items", #snap.gear == 2, #snap.gear)
  check("gear stats mapped", snap.gear[1].s == 1 and snap.gear[1].st.agi == 8 and snap.gear[1].st.armor == 90, snap.gear[1].st and snap.gear[1].st.agi)
  check("weapon dps kept", snap.gear[2].st.dps == 20.5 and snap.gear[2].loc == "INVTYPE_2HWEAPON")
  check("talents per tree", snap.talents[2].name == "Marksmanship" and snap.talents[2].n == 21)
end

-- 17. Item lookups the connector asked for land in LegworkDB.items; unknown ones are requested.
do
  local inbox = { plans = {}, lookup = { 601, 602 } }
  local st = char({ items = { [601] = { loc = "INVTYPE_FEET", il = 28, req = 23, cls = 4, sub = 2, stats = { ITEM_MOD_STAMINA_SHORT = 5 } } } })
  local ns = boot(st, inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("known item cached", LegworkDB.items[601] and LegworkDB.items[601].st.sta == 5 and LegworkDB.items[601].loc == "INVTYPE_FEET")
  check("unknown item requested", REQUESTED[1] == 602, REQUESTED[1])
  MOCK.items[602] = { loc = "INVTYPE_WRIST", il = 27, req = 22, cls = 4, sub = 2, stats = { ITEM_MOD_AGILITY_SHORT = 3 } }
  ns.fire("GET_ITEM_INFO_RECEIVED", 602, true)
  check("arrives later", LegworkDB.items[602] and LegworkDB.items[602].st.agi == 3)
  LegworkDB.settings = { lookup = false }; LegworkDB.items = {}
  check("lookup can be switched off", ns.Records.Lookup() == 0)
end

-- 18. Loot: kills counted once per corpse, items and coin per mob; gathering goes to the play log.
do
  local mob1, mob2 = "Creature-0-1-2-3-3127-0001", "Creature-0-1-2-3-3127-0002"
  local st = char({ loot = { { item = 2589, src = { mob1, 2 } }, { coin = true, src = { mob1, 37 } } } })
  local ns = boot(st, nil, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  ns.fire("LOOT_OPENED")
  ns.fire("LOOT_OPENED") -- the same corpse again
  MOCK.loot = { { item = 2589, src = { mob2, 1 } } }
  ns.fire("LOOT_OPENED")
  local r = LegworkDB.loot[KEY][3127]
  check("two kills", r and r.kills == 2, r and r.kills)
  check("items counted", r.items[2589] == 5, r.items[2589])
  check("coin counted", r.copper == 74, r.copper)
  MOCK.loot = { { item = 2770, src = { "GameObject-0-1-2-3-1731-0009", 2 } } }
  ns.fire("LOOT_OPENED")
  local j = LegworkDB.journal[KEY]
  check("gathering logged with zone", j[#j].e == "gather" and j[#j].o == 1731 and j[#j].m == 1447, j[#j].e)
end

-- 19. Recipes are read when the profession window opens.
do
  local st = char({ trade = { name = "Tailoring", recipes = { { "Cloth", "header" }, { "Bolt of Linen Cloth", "optimal", 2996, 1, reagents = { { 2589, 2 } } } } } })
  local ns = boot(st, nil, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  ns.fire("TRADE_SKILL_SHOW")
  local r = LegworkDB.recipes[KEY].Tailoring
  check("recipe saved without headers", #r == 1 and r[1].item == 2996 and r[1].c == "optimal")
  check("reagents saved", r[1].reagents[1].id == 2589 and r[1].reagents[1].n == 2)
end

-- 20. Boss steps tick when the boss dies after the plan was saved; an older kill doesn't count.
do
  local inbox = { plans = { [KEY] = { plan("sm", 1000, {
    { id = "b1", kind = "boss", text = "Kill Herod", done = { t = "boss", name = "Herod" } },
    { id = "b2", kind = "boss", text = "Kill Whitemane", done = { t = "boss", name = "High Inquisitor Whitemane", ids = { 3977 } } },
  }) } } }
  local saved = { bossKills = { [KEY] = { Herod = 500 } } }
  local st = char({ now = 2000, instance = "Scarlet Monastery" })
  local ns = boot(st, inbox, saved)
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("old kill doesn't count", LegworkBar.count:GetText() == "0 / 2", LegworkBar.count:GetText())
  ns.fire("ENCOUNTER_END", 1, "Herod", 1, 5, 1); RUN_TIMERS()
  check("encounter kill ticks", LegworkBar.count:GetText() == "1 / 2", LegworkBar.count:GetText())
  ns.fire("PLAYER_ENTERING_WORLD"); RUN_TIMERS()
  check("combat log never registered", not REGISTERED.COMBAT_LOG_EVENT_UNFILTERED)
  check("UNIT_DIED registered inside while a boss with an id is wanted", REGISTERED.UNIT_DIED == true)
  issecretvalue = function(v) return v == "SECRET" end
  ns.fire("UNIT_DIED", "SECRET"); RUN_TIMERS()
  check("a secret GUID is ignored", LegworkBar.count:GetText() == "1 / 2", LegworkBar.count:GetText())
  ns.fire("UNIT_DIED", "Creature-0-1-2-3-1234-1"); RUN_TIMERS()
  check("another npc dying doesn't tick", LegworkBar.count:GetText() == "1 / 2")
  ns.fire("UNIT_DIED", "Creature-0-1-2-3-3977-0000AB"); RUN_TIMERS()
  issecretvalue = nil
  check("UNIT_DIED of the boss's npc ticks", LegworkBar.count:GetText() == "2 / 2", LegworkBar.count:GetText())
  local ok = pcall(ns.fire, "BOSS_KILL", 1, setmetatable({}, { __eq = function() error("secret") end }))
  check("BOSS_KILL with an odd name doesn't break", ok)
end

-- 21. Settings switch features off: arrow, card, target button, play log.
do
  local inbox = { plans = { [KEY] = { plan("p", 1000, {
    { id = "a", text = "Talk to Elder", done = { t = "manual" }, tg = { "Elder" }, wp = { m = 1447, x = 0.5, y = 0.5, title = "Elder" } },
  }) } } }
  ARROWS = {}
  local ns = boot(char(), inbox, { settings = { arrow = false, card = false, target = false, journal = false } })
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("no arrow when off", #ARROWS == 0, #ARROWS)
  check("card hidden when off", not LegworkBar:IsShown())
  check("no target macro when off", (LegworkTargetButton:GetAttribute("macrotext") or "") == "")
  check("no play log when off", not (LegworkDB.journal and LegworkDB.journal[KEY] and #LegworkDB.journal[KEY] > 0))
  ns.Settings.Toggle("arrow"); ns.UI.Refresh(true)
  check("arrow back on", #ARROWS == 1, #ARROWS)
end

-- 22. The Legwork window: Menu opens it, tabs show the AI's reports, asks are saved and synced.
do
  local inbox = { plans = { [KEY] = { plan("one", 1000, { { id = "a", text = "A", done = { t = "manual" } } }), plan("two", 2000, { { id = "b", text = "B", done = { t = "manual" } } }) } },
    reports = { [KEY] = { gear = { t = 3000, title = "Upgrades: ranged", sub = "8 equipped items", rows = { { a = "Head", b = "Horns of Varrox", c = "+20%: drops from Varrox" } } } } } }
  local st = char({ now = 4000 })
  local ns = boot(st, inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("minimap button made", LegworkMinimapButton ~= nil)
  LegworkBar.menu._scripts.OnClick()
  check("menu opens the window", ns.Window.IsShown())
  ns.Window.Show("plans")
  local rows = ns.Window.Rows()
  check("plans listed newest first", rows[1].b:GetText() == "two" and rows[2].b:GetText() == "one", rows[1].b:GetText())
  rows[2]._scripts.OnClick(rows[2])
  check("click a plan to follow it", ns.Plan.Active().id == "one")
  check("only Guide and Settings tabs", table.concat(ns.Window.Tabs(), ",") == "plans,settings")
  local before = RELOADS
  MOCK.now = 5000
  ns.Window.Guide("Onyxia attunement")
  check("guide ask saved and sent with one reload from the click", LegworkDB.asks[KEY].guide.t == 5000 and LegworkDB.asks[KEY].guide.arg == "Onyxia attunement" and RELOADS == before + 1)
  check("guide pending until a plan arrives", ns.Window.Pending("guide") ~= nil)
  table.insert(inbox.plans[KEY], 1, plan("ony", 5100, { { id = "c", text = "C", done = { t = "manual" } } }))
  check("answered when a newer plan lands", ns.Window.Pending("guide") == nil)
  ns.Window.Show("settings")
  local arrowRow
  for _, r in ipairs(rows) do if r.b:GetText() == "Show the arrow" then arrowRow = r end end
  arrowRow._scripts.OnClick(arrowRow)
  check("settings row toggles", LegworkDB.settings.arrow == false)
  rows[1]._scripts.OnClick(rows[1])
  check("role cycles", LegworkDB.settings.roles[KEY] == "tank", LegworkDB.settings.roles[KEY])
  SlashCmdList.LEGWORK("menu")
  check("/lw menu toggles", not ns.Window.IsShown())
  ns.Settings.Toggle("minimap", false)
  check("minimap button hides", not LegworkMinimapButton:IsShown())
end

-- 23. Versions: a mismatch with the connector and a newer Legwork on GitHub are both said in game.
do
  local inbox = { plans = {}, legwork = { connector = "0.6.0", latest = "0.7.0" } }
  local st = char({ version = "0.5.0" })
  local ns = boot(st, inbox, {})
  local lines = {}
  print = function(m) lines[#lines + 1] = tostring(m) end
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  print = say
  local all = table.concat(lines, "\n")
  check("mismatch said at login", all:find("addon is 0.5.0 but the connector", 1, true) ~= nil)
  check("update said at login", all:find("Legwork 0.7.0 is out", 1, true) ~= nil)
  local again = {}
  print = function(m) again[#again + 1] = tostring(m) end
  ns.CheckVersions(false)
  print = say
  check("update tip once a day", not table.concat(again, "\n"):find("0.7.0 is out", 1, true))
  LegworkDB.settings = { updates = false }
  check("update note off with the switch", ns.VersionNotes().update == nil)
  ns.Window.Show("plans")
  check("window shows the mismatch", (LegworkWindow.who:GetText() or ""):find("versions differ", 1, true) ~= nil)
end

-- 24. Combat logging turns on inside a dungeon and off when you leave (only if Legwork turned it on).
do
  LOGGING = false
  local ns = boot(char({ instance = "Scarlet Monastery" }), nil, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  ns.fire("PLAYER_ENTERING_WORLD")
  check("logging on in a dungeon", LOGGING == true)
  check("advanced combat logging ticked", CVARS.advancedCombatLogging == "1")
  MOCK.instance = nil
  ns.fire("ZONE_CHANGED_NEW_AREA"); RUN_TIMERS()
  check("logging off outside", LOGGING == false)
  LOGGING = true
  ns.fire("ZONE_CHANGED_NEW_AREA")
  check("player's own /combatlog left alone", LOGGING == true)
  LOGGING = false
  LegworkDB.settings = { combatlog = false }
  MOCK.instance = "Scarlet Monastery"
  ns.fire("PLAYER_ENTERING_WORLD")
  check("switch keeps it off", LOGGING == false)
end

-- 25. No answer loop (0.14.1): no Ask tab, no typed questions, no timer reloads. Guide me saves the ask
-- and syncs once from the click; after that reload the card says to press Sync again to load the guide.
do
  local inbox = { plans = {}, legwork = { connector = "0.14.1", app = "Claude" } }
  local st = char({ now = 7000 })
  local ns = boot(st, inbox, { ui = { } })
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("no typed-question code left", ns.Window.AskText == nil and ns.Window.Chat == nil and ns.Window.SendLater == nil and ns.AppOpen == nil)
  ns.Window.Show("ask")
  check("an old Ask tab opens the Guide tab", ns.Window.Tab() == "plans", ns.Window.Tab())
  local before = RELOADS
  check("blank guide ignored", ns.Window.Guide("   ") == false and RELOADS == before)
  check("guide me sent with one reload", ns.Window.Guide("Scholomance key") and RELOADS == before + 1)
  check("window reopens on Guide", LegworkDB.ui.reopen == "plans")
  check("before the reload the card says to press Sync", ns.Window.Waiting() == "Saved. Press Sync to send it.", ns.Window.Waiting())
  MOCK.now = 7005
  local ns2 = boot(st, inbox, LegworkDB)
  ns2.fire("PLAYER_LOGIN")
  local r0 = RELOADS
  RUN_TIMERS(); RUN_TIMERS()
  check("no reload by itself after login", RELOADS == r0)
  check("after it the card says how to load the guide", ns2.Window.Waiting() == "Finding your guide. Press Sync in a few seconds to load it.", ns2.Window.Waiting())
  inbox.plans[KEY] = { plan("scholo", 7010, { { id = "a", text = "A", done = { t = "manual" } } }) }
  check("nothing waiting once the plan is in", ns2.Window.Waiting() == nil)
end

-- 26. A new inbox folder needs a game restart: the empty card says so.
do
  local st = char(); st.addons = { QuestieDB = "installed", OneForAll = "installed", TomTom = "loaded" }
  local ns = boot(st, nil, { lastSync = 5 })
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("card asks for a restart when the inbox addon isn't loaded", LegworkBar.leg:GetText() == "Restart the game", LegworkBar.leg:GetText())
end

-- 27. Steps tick in order: "be somewhere" steps only for the step you're on, and a step that finishes
-- by itself passes the open click/travel steps before it (0.8.0, from player feedback).
do
  local inbox = { plans = { [KEY] = { plan("order", 1000, {
    { id = "buy", text = "Buy food", done = { t = "manual" } },
    { id = "q200", text = "Kill the bears", done = { t = "quest_done", id = 200 } },
    { id = "later", text = "Travel to Azshara", done = { t = "zone", map = 1447 } },
    { id = "last", text = "Talk to someone", done = { t = "manual" } },
  }) } } }
  local ns = boot(char(), inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local steps = ns.Plan.Active().steps
  check("a travel step further down doesn't tick because you're already in that zone", not steps[3]._done)
  check("the manual step is still current while nothing after it has finished", ns.UI.CurrentStep().id == "buy", ns.UI.CurrentStep().id)
  table.insert(MOCK.completed, 200); ns.UI.Refresh()
  check("a finished quest passes the manual step before it", steps[1]._done)
  check("then the travel step is current and ticks", steps[3]._done)
  check("so the card moves on", ns.UI.CurrentStep().id == "last", ns.UI.CurrentStep() and ns.UI.CurrentStep().id)
  local j = LegworkDB.journal[KEY]; local passedLogged = false
  for _, e in ipairs(j or {}) do if e.e == "step" and e.step == "buy" and e.how == "passed" then passedLogged = true end end
  check("the journal says it was passed", passedLogged)
  ns.Plan.ToggleManual(ns.Plan.Active(), steps[1]); ns.UI.Refresh()
  check("unticking a passed step brings it back and it stays back", not steps[1]._done)
end

-- 28. New checks: one objective, where your Hearthstone is set, and reputation.
do
  local inbox = { plans = { [KEY] = { plan("checks", 1000, {
    { id = "o1", text = "Kill owlbeasts", done = { t = "objective", id = 300, n = 1 } },
    { id = "o2", text = "Get claws", done = { t = "objective", id = 300, n = 2 } },
    { id = "bind", text = "Set your Hearthstone to Everlook", done = { t = "bind", name = "everlook" } },
    { id = "rep", text = "Get to Neutral with Timbermaw", done = { t = "rep", id = 576, n = 0 } },
  }) } } }
  local st = char({ log = { { id = 300, title = "Owls", complete = false } }, bind = "Everlook", reps = { [576] = -2970 },
    objectives = { [300] = { { text = "Owlbeast slain: 3/6", finished = false }, { text = "Claw: 4/4", finished = true } } } })
  local ns = boot(st, inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local steps = ns.Plan.Active().steps
  check("objective 1 not done yet", not steps[1]._done)
  check("objective 2 done", steps[2]._done)
  check("Hearthstone set in Everlook", steps[3]._done)
  check("Unfriendly isn't Neutral", not steps[4]._done)
  MOCK.reps[576] = 10
  ns.Plan.Evaluate()
  check("Neutral ticks it", steps[4]._done)
end

-- 29. Legwork's own arrow (0.11.0): nearest camp first, on to the next when you get there, in yards
-- across maps, pointing the right way for where you face, and never at camps for finished objectives.
do
  local step = { id = "camps", text = "Kill Ursius", done = { t = "manual" }, wp = { m = 1447, x = 0.40, y = 0.30, title = "Ursius" },
    sp = { { x = 0.60, y = 0.60 }, { x = 0.20, y = 0.20 } } }
  local inbox = { plans = { [KEY] = { plan("camps", 1000, { step }) } } }
  local ns = boot(char({ x = 0.70, y = 0.70 }), inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local A = ns.Arrow
  A.Update()
  local p, d = A.Choose(1447, 0.70, 0.70)
  check("arrow: starts at the camp nearest to you", p and p.x == 0.60 and p.y == 0.60, p and (p.x .. "," .. p.y))
  check("arrow: distance in yards", d and math.abs(d - math.sqrt(2) * 1000) < 1, d)
  MOCK.x, MOCK.y = 0.601, 0.601
  A.Update()
  p = A.Choose(1447, 0.601, 0.601)
  check("arrow: reaching a camp moves it on to the next nearest", p and p.x == 0.40 and p.y == 0.30, p and (p.x .. "," .. p.y))
  check("arrow: card shows yards to it", (A.Yards()) ~= nil)
  -- Which way: 0 = straight ahead, positive = turn left. Facing north (0), a place to the west is a quarter turn left.
  local e, s = A.Vector(1447, 0.5, 0.5, { m = 1447, x = 0.5, y = 0.4 })
  check("arrow: north is straight ahead when facing north", math.abs(A.Rotation(e, s, 0)) < 1e-6, A.Rotation(e, s, 0))
  e, s = A.Vector(1447, 0.5, 0.5, { m = 1447, x = 0.4, y = 0.5 })
  check("arrow: west is a quarter turn left", math.abs(A.Rotation(e, s, 0) - math.pi / 2) < 1e-6, A.Rotation(e, s, 0))
  check("arrow: facing west, north is a quarter turn right", math.abs(A.Rotation(0, -100, math.pi / 2) + math.pi / 2) < 1e-6)
  -- Another map on the same continent: measured in world yards.
  MOCK.mapOrigin = { [1447] = { 0, 0, 1 }, [1448] = { 10000, 0, 1 }, [1453] = { 0, 0, 0 } }
  e, s = A.Vector(1447, 0.9, 0.5, { m = 1448, x = 0.1, y = 0.5 })
  check("arrow: next map over is 2000 yards east", e and math.abs(e - 2000) < 1 and math.abs(s) < 1, tostring(e) .. "," .. tostring(s))
  local none, why = A.Vector(1447, 0.5, 0.5, { m = 1453, x = 0.5, y = 0.5 })
  check("arrow: another continent is told apart", none == nil and why == "other", why)
  -- Objective places: the camps of a finished objective drop out.
  local st2 = char({ x = 0.5, y = 0.5, log = { { id = 9, title = "Two kills", complete = false } },
    objectives = { [9] = { { text = "Bloodpetal Lasher slain: 10/10", finished = true, numFulfilled = 10, numRequired = 10 },
                           { text = "Bloodpetal Flayer slain: 2/10", finished = false, numFulfilled = 2, numRequired = 10 } } } })
  local s2 = { id = "two", q = 9, kind = "do", text = "Kill", done = { t = "quest_ready", id = 9 }, tg = { "Bloodpetal Lasher", "Bloodpetal Flayer" },
    wp = { m = 1447, x = 0.52, y = 0.5, title = "Bloodpetal Lasher" },
    pts = { { m = 1447, x = 0.52, y = 0.5, nm = "Bloodpetal Lasher" }, { m = 1447, x = 0.8, y = 0.8, nm = "Bloodpetal Flayer" } } }
  local ns2 = boot(st2, { plans = { [KEY] = { plan("two", 1000, { s2 }) } } }, {})
  ns2.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local places = ns2.Arrow.Places(ns2.UI.CurrentStep())
  check("arrow: only the unfinished objective's camps", #places == 1 and places[1].nm == "Bloodpetal Flayer", #places)
  local mt = LegworkTargetButton:GetAttribute("macrotext") or ""
  check("target key: only the unfinished objective's mob", mt:find("Flayer", 1, true) ~= nil and not mt:find("Lasher", 1, true), mt)
end

-- 30. The snapshot carries quests the game flags as done one by one, and is saved again on every reload.
do
  local inbox = { plans = { [KEY] = { plan("p", 1000, { { id = "a", text = "Hand in", q = 86746, done = { t = "quest_done", id = 86746 } } }) } } }
  local st = char({ flagged = { [86746] = true }, now = 4000 })
  local ns = boot(st, inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local snap = ns.Snapshot.Take()
  check("flagged quests are in the snapshot", snap.flagged == "86746", snap.flagged)
  MOCK.now = 9000
  ns.fire("PLAYER_LOGOUT")
  check("a reload saves a fresh snapshot", LegworkDB.chars[KEY].time == 9000, LegworkDB.chars[KEY].time)
end

-- 31. Reloads only ever come from a click (ReloadUI is a hardware-event call in Forever). In a dungeon or a
-- fight Guide me saves the ask and says when to press Sync; nothing reloads by itself later.
do
  local st = char({ now = 9000 }); st.instance = "Blackmaw Hold"
  local ns = boot(st, { plans = {}, legwork = { connector = "0.14.1", app = "Claude" } }, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local said = {}
  print = function(m) said[#said + 1] = tostring(m) end
  local r0 = RELOADS
  ns.Window.Guide("Onyxia attunement")
  print = say
  check("dungeon: saved, no reload", RELOADS == r0 and LegworkDB.asks[KEY].guide.arg == "Onyxia attunement")
  check("dungeon: says to press Sync once out", table.concat(said, " "):find("Press Sync once you're out", 1, true) ~= nil, table.concat(said, " "))
  st.instance = nil
  RUN_TIMERS(); RUN_TIMERS()
  check("left the dungeon: still no reload by itself", RELOADS == r0)
  -- A leftover autoload from 0.14.0 never fires.
  local n2 = boot(char({ now = 9100 }), { plans = {} }, { ui = { autoload = { kind = "chat", t = 9090, n = 0, at = 9100 } } })
  n2.fire("PLAYER_LOGIN"); local r1 = RELOADS; RUN_TIMERS(); RUN_TIMERS()
  check("old autoload ignored", RELOADS == r1)
  -- An ask nobody answered for 15 minutes stops showing on the card.
  local n3 = boot(char({ now = 9150 }), { plans = {} }, {})
  n3.fire("PLAYER_LOGIN"); RUN_TIMERS()
  n3.Window.Guide("Scholomance key")
  MOCK.now = 9150 + 16 * 60
  check("stale ask dropped from the card", n3.Window.Waiting() == nil, n3.Window.Waiting())
  -- A reload left a non-tab to reopen (0.10.0 bug: every login failed): no error, it opens Plans.
  local n9 = boot(char({ now = 9400 }), { plans = {} }, { ui = { reopen = "ask" } })
  local ok = pcall(n9.fire, "PLAYER_LOGIN")
  check("bad reopen value doesn't break login", ok and LegworkDB.ui.reopen == nil)
  check("and opens Plans", n9.Window.Tab() == "plans", n9.Window.Tab())
end

-- 32. A newer connector downloaded itself: the login note says it switches on with the app, not "go download".
do
  local ns = boot(char({ now = 9300 }), { plans = {}, legwork = { connector = "0.10.0", app = "Claude", latest = "0.11.0", ready = "0.11.0" } }, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local v = ns.VersionNotes()
  check("self-update: says the download is ready", (v.update or ""):find("0.11.0 is downloaded", 1, true) ~= nil and (v.update or ""):find("Claude", 1, true) ~= nil, v.update)
end

-- 33. A travel step to a town ticks in the town, not anywhere on the zone's map.
do
  local ns = boot(char({ now = 9500, map = 1449, zone = "Un'Goro Crater" }), { plans = {} }, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  GetZoneText = function() return "Un'Goro Crater" end
  GetSubZoneText = function() return "Fire Plume Ridge" end
  GetMinimapZoneText = function() return "Fire Plume Ridge" end
  local plan = { id = "t", steps = {} }
  local step = { id = "go", done = { t = "zone", map = 1449, name = "Marshal's Refuge" } }
  check("town step: not ticked elsewhere in the zone", not ns.Plan.IsDone(plan, step, true))
  GetSubZoneText = function() return "Marshal's Refuge" end
  check("town step: ticks in the town", ns.Plan.IsDone(plan, { id = "go2", done = step.done }, true))
  check("zone step: ticks anywhere in the zone", ns.Plan.IsDone(plan, { id = "go3", done = { t = "zone", map = 1449, name = "Un'Goro Crater" } }, true))
  check("zone step without a name still works", ns.Plan.IsDone(plan, { id = "go4", done = { t = "zone", map = 1449 } }, true))
end

-- 34. Up next: a side plan waits while the card's plan has steps left; at "Done" a plan the player asked for
-- carries on by itself, and the connector's own suggestion is offered on the card for one click. No reload.
do
  local cur = plan("main", 1000, { { id = "m1", text = "Hand in", done = { t = "quest_done", id = 200 } } })
  local side = plan("up-next", 2000, { { id = "u1", text = "Next quest", done = { t = "quest_done", id = 300 } } }, { switch = false, auto = true })
  local ns = boot(char({ now = 9600 }), { plans = { [KEY] = { cur, side } } }, { active = { [KEY] = "main" }, seen = { [KEY] = 1000 } })
  local said = {}; local say0 = print
  print = function(m) said[#said + 1] = tostring(m) end
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  print = say0
  check("side plan doesn't take over", LegworkBar.goal:GetText() == "main", LegworkBar.goal:GetText())
  check("and says it's ready", table.concat(said, " "):find("up-next is saved", 1, true) ~= nil, table.concat(said, " "))
  -- The quest gets handed in: the card offers the suggestion instead of a dead end.
  MOCK.completed = { 100, 200 }
  ns.UI.Refresh()
  check("done: card offers up next", (LegworkBar.step:GetText() or ""):find("Up next:", 1, true) ~= nil, LegworkBar.step:GetText())
  check("done: suggestion doesn't start by itself", LegworkBar.goal:GetText() == "main")
  local r0 = RELOADS
  LegworkBar._scripts.OnClick(LegworkBar, "LeftButton")
  check("click starts it, no reload", LegworkBar.goal:GetText() == "up-next" and RELOADS == r0, LegworkBar.goal:GetText())

  -- A plan the player asked for (no switch flag) waiting behind: it carries on by itself at Done.
  local a = plan("first", 1000, { { id = "f1", text = "Do it", done = { t = "quest_done", id = 400 } } })
  local b = plan("second", 900, { { id = "s1", text = "Then this", done = { t = "quest_done", id = 500 } } })
  local ns2 = boot(char({ now = 9700 }), { plans = { [KEY] = { a, b } } }, { active = { [KEY] = "first" }, seen = { [KEY] = 1000 } })
  ns2.fire("PLAYER_LOGIN"); RUN_TIMERS()
  MOCK.completed = { 100, 400 }
  ns2.UI.Refresh()
  check("done: asked-for plan carries on", LegworkBar.goal:GetText() == "second", LegworkBar.goal:GetText())
  -- Picking the finished plan again from the list doesn't bounce straight back.
  ns2.Plan.SetActive("first"); ns2.UI.Refresh()
  check("finished plan picked again stays", LegworkBar.goal:GetText() == "first", LegworkBar.goal:GetText())

  -- A new plan the player asked for still replaces the one on the card.
  local c = plan("asked", 3000, { { id = "c1", text = "New goal", done = { t = "quest_done", id = 600 } } })
  local ns3 = boot(char({ now = 9800 }), { plans = { [KEY] = { cur, c } } }, { active = { [KEY] = "main" }, seen = { [KEY] = 1000 } })
  ns3.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("asked-for plan takes over", LegworkBar.goal:GetText() == "asked", LegworkBar.goal:GetText())

  -- Guide tab: type a goal, Guide me asks the connector, which answers from OneForAll with no AI.
  local ns4 = boot(char({ now = 9900 }), { plans = { [KEY] = { cur } }, legwork = { connector = "0.14.1", app = "Claude" } }, { active = { [KEY] = "main" }, seen = { [KEY] = 1000 } })
  ns4.fire("PLAYER_LOGIN"); RUN_TIMERS()
  ns4.Window.Show("plans")
  LegworkWindowGuide:SetText("  Onyxia attunement ")
  local g0 = RELOADS
  ns4.Window.AskTab()
  check("guide me: asked and sent from the click", LegworkDB.asks[KEY].guide and LegworkDB.asks[KEY].guide.arg == "Onyxia attunement" and RELOADS == g0 + 1 and LegworkDB.ui.autoload == nil)
  check("guide me: box cleared", (rawget(LegworkWindowGuide, "_text") or "") == "")
end

-- 35. In combat Guide me waits for you: saved, no reload, and the button is off until the fight ends.
do
  local ns = boot(char({ now = 9950 }), { plans = {} }, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local ic = InCombatLockdown
  InCombatLockdown = function() return true end
  local said = {}; local say0 = print
  print = function(m) said[#said + 1] = tostring(m) end
  local r0 = RELOADS
  ns.Window.Guide("Scarlet Monastery key")
  print = say0
  check("combat: saved, no reload", RELOADS == r0 and table.concat(said, " "):find("after the fight", 1, true) ~= nil, table.concat(said, " "))
  check("combat: card says to press Sync", ns.Window.Waiting() == "Saved. Press Sync to send it.", ns.Window.Waiting())
  InCombatLockdown = ic
  RUN_TIMERS()
  check("combat over: no reload by itself", RELOADS == r0)
end

-- 36. Flights and deleting items (RestedXP-style steps): a "Fly to" step ticks once you take off,
-- and a "Delete <item>" step ticks when it's gone; the button picks it up for you to drop.
do
  local st = char({ now = 9960 })
  st.bags = { { 5996, 1 } } -- an Elixir of Water Breathing
  local inbox = { plans = { [KEY] = { plan("guide", 1000, {
    { id = "fly", kind = "travel", mode = "fly", text = "Fly to Winterspring", wp = { m = 1452, x = 0.6, y = 0.36 }, done = { t = "zone", map = 1452 } },
    { id = "del", kind = "delete", text = "Delete Elixir of Water Breathing", done = { t = "noitem", id = 5996 } },
  }) } } }
  local ns = boot(st, inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local p = ns.Plan.Active()
  local fly, del = p.steps[1], p.steps[2]
  check("fly: not ticked on the ground", not ns.Plan.IsDone(p, fly, true))
  UnitOnTaxi = function() return true end
  ns.UI.Refresh()
  check("fly: ticks once you're in the air", fly._done)
  UnitOnTaxi = nil
  ns.UI.Refresh()
  check("fly: stays ticked after landing", fly._done)
  check("delete: not ticked while it's in the bags", not ns.Plan.IsDone(p, del, true))
  ns.UI.Refresh()
  local mt = LegworkTargetButton:GetAttribute("macrotext") or ""
  check("delete: the button picks the item up", mt == "/run LegworkPickUp(5996)", mt)
  local picked
  C_Container.PickupContainerItem = function(b, s) picked = { b, s } end
  local lines = {}; local say0 = print
  print = function(m) lines[#lines + 1] = tostring(m) end
  LegworkPickUp(5996)
  print = say0
  check("delete: picked up from its slot", picked and picked[1] == 0 and picked[2] == 1)
  check("delete: says to drop it, never deletes it", (lines[1] or ""):find("drop it outside your bags", 1, true) ~= nil, lines[1])
  C_Container.PickupContainerItem = nil
  st.bags = {}
  check("delete: ticks once it's gone", ns.Plan.IsDone(p, del, true))
end

-- 37. Nothing in game offers to answer questions: /lw ask points to the AI app, and no text says
-- "ask Claude directly".
do
  local ns = boot(char({ now = 9970 }), { plans = {}, legwork = { connector = "0.14.1", app = "Claude" } }, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local said = {}; local say0 = print
  print = function(m) said[#said + 1] = tostring(m) end
  SlashCmdList.LEGWORK("ask what next")
  print = say0
  local all = table.concat(said, " ")
  check("/lw ask: points to the app, then Sync", all:find("ask Claude, then press Sync", 1, true) ~= nil, all)
  check("/lw ask: opens the Guide tab", ns.Window.IsShown() and ns.Window.Tab() == "plans")
  check("nothing says ask directly", not all:find("directly", 1, true) and not (LegworkWindow.hint:GetText() or ""):find("directly", 1, true))
end

-- 38. Vendor, trainer and flight stops tick by themselves (also old plain-text steps), and the arrow
-- shows on every step: a step with no place of its own points at the next one that has a place.
do
  local inbox = { plans = { [KEY] = { plan("town", 1000, {
    { id = "lvl", text = "Reach level 61", done = { t = "level", n = 61 } },
    { id = "sell", text = "Sell your junk", wp = { m = 1454, x = 0.5, y = 0.6, title = "Shimra (General Goods)" }, done = { t = "visit", w = "merchant" } },
    { id = "train", text = "Train new skills", done = { t = "manual" } },
    { id = "fly", text = "Fly to Crossroads", done = { t = "manual" } },
    { id = "end", text = "Talk to Thork", wp = { m = 1413, x = 0.52, y = 0.31, title = "Thork" }, done = { t = "manual" } },
  }) } } }
  local ns = boot(char({ now = 9990 }), inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local p = ns.Plan.Active()
  check("stops: kinds read from old plain text too", ns.Plan.StopKind(p.steps[3]) == "trainer" and ns.Plan.StopKind(p.steps[4]) == "fly" and ns.Plan.StopKind(p.steps[2]) == "merchant")
  -- "Reach level 61" has no place: the arrow and the card point at the vendor after it.
  local aim = ns.Plan.ArrowStep(ns.UI.CurrentStep())
  check("arrow: a step with no place points at the next one", aim.id == "lvl" and aim.wp and aim.wp.title == "Next: Shimra (General Goods)", aim.wp and aim.wp.title)
  -- Opening a vendor while the card is on "Reach level 61" does nothing: a level isn't passed by shopping.
  ns.fire("MERCHANT_SHOW")
  check("vendor: no tick when the card's step is a quest or a level", not p.steps[2]._done)
  local lv = MOCK.level; MOCK.level = 61
  ns.UI.Refresh()
  check("vendor: on the card now", ns.UI.CurrentStep().id == "sell", ns.UI.CurrentStep().id)
  -- A vendor far from the step's place doesn't count (the player is at 0.5,0.5 on another map).
  local pos = MOCK.map; MOCK.map = 1454; MOCK.x, MOCK.y = 0.9, 0.9
  ns.fire("MERCHANT_SHOW")
  check("vendor: a vendor far from the step's place doesn't tick it", not p.steps[2]._done)
  MOCK.x, MOCK.y = 0.5, 0.6
  ns.fire("MERCHANT_SHOW")
  check("vendor: opening the vendor ticks it", p.steps[2]._done and ns.UI.CurrentStep().id == "train", ns.UI.CurrentStep().id)
  ns.fire("MERCHANT_SHOW")
  check("vendor: a second MERCHANT_SHOW ticks nothing more", not p.steps[3]._done)
  MOCK.map = pos
  ns.fire("TRAINER_SHOW")
  check("trainer: opening the trainer ticks it", p.steps[3]._done and ns.UI.CurrentStep().id == "fly")
  check("arrow: the flight step, with no place, points ahead", ns.Plan.ArrowStep(ns.UI.CurrentStep()).wp.title == "Next: Thork")
  UnitOnTaxi = function() return true end
  ns.fire("PLAYER_CONTROL_LOST"); RUN_TIMERS()
  check("fly: taking off ticks an old plain-text flight step", p.steps[4]._done and ns.UI.CurrentStep().id == "end")
  UnitOnTaxi = nil
  ns.UI.Refresh()
  MOCK.level = lv
  -- Taking off when the card is on a click step passes it and ticks the flight after it.
  local inbox2 = { plans = { [KEY] = { plan("t2", 1000, {
    { id = "talk", text = "Talk to the flight master", done = { t = "manual" } },
    { id = "fly", kind = "travel", mode = "fly", text = "Fly from Orgrimmar to Crossroads", done = { t = "near", m = 1413, x = 0.51, y = 0.3, r = 0.03 } },
  }) } } }
  inbox2.plans[KEY][1].steps[3] = { id = "fly2", text = "Fly to Thunder Bluff", done = { t = "manual" } }
  local ns2 = boot(char({ now = 9995 }), inbox2, {})
  ns2.fire("PLAYER_LOGIN"); RUN_TIMERS()
  UnitOnTaxi = function() return true end
  ns2.fire("PLAYER_CONTROL_LOST"); RUN_TIMERS(); ns2.UI.Refresh(); ns2.UI.Refresh()
  local p2 = ns2.Plan.Active()
  check("fly: the click step before it is passed", p2.steps[1]._done and p2.steps[2]._done)
  check("fly: one flight ticks one flight step", not p2.steps[3]._done)
  UnitOnTaxi = nil; ns2.UI.Refresh()
  UnitOnTaxi = function() return true end; ns2.UI.Refresh()
  UnitOnTaxi = nil
  check("fly: the next flight ticks the next one", p2.steps[3]._done)
  -- Vendor steps that name their NPC: only that NPC counts; a secret GUID falls back to the place.
  local inbox3 = { plans = { [KEY] = { plan("t3", 1000, {
    { id = "rep", text = "Repair", wp = { m = 1454, x = 0.5, y = 0.6 }, done = { t = "visit", w = "merchant", npc = 3330 } },
  }) } } }
  local ns3 = boot(char({ now = 9996 }), inbox3, {})
  ns3.fire("PLAYER_LOGIN"); RUN_TIMERS()
  UnitGUID = function() return "Creature-0-1-2-3-9999-0001" end
  ns3.fire("MERCHANT_SHOW")
  check("vendor: another NPC doesn't tick a step that names its NPC", not ns3.Plan.Active().steps[1]._done)
  UnitGUID = function() return "Creature-0-1-2-3-3330-0001" end
  ns3.fire("MERCHANT_SHOW")
  UnitGUID = nil
  check("vendor: the named NPC ticks it", ns3.Plan.Active().steps[1]._done)
  -- The connector only guessed the nearest vendor ("any"): a vendor anywhere ticks it.
  local ns4 = boot(char({ now = 9997, x = 0.95, y = 0.95 }), { plans = { [KEY] = { plan("t4", 1000, {
    { id = "sell", text = "Sell your junk", wp = { m = 1454, x = 0.1, y = 0.1 }, done = { t = "visit", w = "merchant", any = true } },
  }) } } }, {})
  ns4.fire("PLAYER_LOGIN"); RUN_TIMERS()
  ns4.fire("MERCHANT_SHOW")
  check("vendor: any vendor ticks a step whose vendor was only a guess", ns4.Plan.Active().steps[1]._done)
end

-- 39. Reads Forever can hide: quests by ID, secret or 0,0 positions, no skill data, a broken save.
do
  local st = char({ now = 10000, log = { { id = 11, title = "Other", complete = false }, { id = 12, title = "Ready", complete = true } } })
  local inbox = { plans = { [KEY] = { plan("q", 1000, {
    { id = "r", text = "Hand in", done = { t = "quest_ready", id = 12 } },
    { id = "a", text = "Pick up", done = { t = "quest_accepted", id = 11 } },
    { id = "s", text = "Reach 225 Blacksmithing", done = { t = "skill", name = "Blacksmithing", n = 225 } },
  }) } } }
  local ns = boot(st, inbox, { progress = { [KEY] = { gone = { manual = { x = true }, skipped = {} } } } })
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("old progress for a plan that's gone is pruned", LegworkDB.progress[KEY].gone == nil)
  local p = ns.Plan.Active()
  check("quest state read by ID", p.steps[1]._done and p.steps[2]._done)
  check("skill rank from GetProfessions", ns.C.SkillRank("Blacksmithing") == 210)
  local gp = GetProfessions; GetProfessions = function() end
  check("no skill data: skill step waits for a click", not ns.Plan.IsDone(p, p.steps[3], true))
  GetProfessions = gp
  issecretvalue = function(v) return v == -1 end
  MOCK.x, MOCK.y = -1, -1
  local m, x = ns.C.Position()
  check("a secret position is unknown", m == 1447 and x == nil, tostring(x))
  MOCK.x, MOCK.y = 0, 0
  m, x = ns.C.Position()
  check("a 0,0 position is unknown", m == 1447 and x == nil)
  issecretvalue = nil
  local ok = pcall(function()
    local n2 = boot(char({ now = 10001 }), { plans = {} }, nil)
    LegworkDB = "broken"
    n2.fire("PLAYER_LOGIN"); RUN_TIMERS()
  end)
  check("a broken save starts fresh", ok and type(LegworkDB) == "table")
end

-- 40. Lint: nothing Forever blocks or protects, and every reload comes from a click or a key.
do
  local dir = "../addon/Legwork/"
  local files = { "Compat.lua", "Settings.lua", "Plan.lua", "Snapshot.lua", "Records.lua", "Journal.lua", "UI.lua",
                  "Target.lua", "Arrow.lua", "Window.lua", "Core.lua" }
  local function code(f)
    local out, n = {}, 0
    for line in io.lines(dir .. f) do
      n = n + 1
      out[#out + 1] = { n = n, text = (line:gsub("%-%-.*$", "")) } -- comments don't count
    end
    return out
  end
  local FORBIDDEN_EVENTS = { "COMBAT_LOG_EVENT_UNFILTERED" }
  -- Protected or automation calls an addon must never make (no auto-play, no deleting for the player).
  local PROTECTED = { "SetRaidTarget", "TargetUnit", "CastSpell", "CastSpellByName", "UseAction", "RunMacroText",
                      "MoveForwardStart", "TurnLeftStart", "JumpOrAscendStart", "InteractUnit", "DeleteCursorItem",
                      "CombatLogGetCurrentEventInfo", "AttackTarget", "AssistUnit" }
  -- Every reload goes through ns.Sync, and ns.Sync is only called from these (all clicks or a typed command).
  local SYNC_CALLERS = { ["Core.lua"] = { 'cmd == "sync"' }, ["UI.lua"] = { "OnClick", "smallButton" },
                         ["Window.lua"] = { "UI.Button", "OnClick", "^  ns.Sync%(%)$" } }
  local bad = {}
  for _, f in ipairs(files) do
    for _, l in ipairs(code(f)) do
      for _, e in ipairs(FORBIDDEN_EVENTS) do if l.text:find(e, 1, true) then bad[#bad + 1] = f .. ":" .. l.n .. " registers " .. e end end
      for _, fn in ipairs(PROTECTED) do
        if l.text:find("%f[%w_]" .. fn .. "%s*%(") then bad[#bad + 1] = f .. ":" .. l.n .. " calls " .. fn end
      end
      if l.text:find("ReloadUI%s*%(") and not (f == "Core.lua" and l.text:match("^%s*ReloadUI%(%)%s*$")) then
        bad[#bad + 1] = f .. ":" .. l.n .. " calls ReloadUI outside ns.Sync"
      end
      if l.text:find("ns%.Sync%(%)") and not l.text:find("function ns.Sync", 1, true) then
        local ok = false
        for _, pat in ipairs(SYNC_CALLERS[f] or {}) do if l.text:find(pat) then ok = true end end
        if l.text:find("C_Timer", 1, true) then ok = false end
        if not ok then bad[#bad + 1] = f .. ":" .. l.n .. " calls ns.Sync from somewhere that isn't a click" end
      end
    end
  end
  -- The one ns.Sync() line in Window.lua is Win.Ask, reached only from Guide me (a click or Enter).
  local winAsk = false
  for _, l in ipairs(code("Window.lua")) do if l.text:find("^function Win%.Ask%(") then winAsk = true end end
  check("lint: Win.Ask is the window's only bare Sync", winAsk)
  check("lint: no forbidden events, protected calls or timer reloads", #bad == 0, table.concat(bad, "; "))
  -- Sync itself refuses in combat.
  local sync = io.open(dir .. "Core.lua"):read("*a"):match("function ns%.Sync%(%)(.-)\nend")
  check("lint: Sync checks for combat first", sync and sync:find("InCombatLockdown", 1, true) ~= nil)
  -- Key bindings: the target button is a secure click; the window key only shows a frame.
  local xml = io.open(dir .. "Bindings.xml"):read("*a")
  local calls = {}
  for body in xml:gmatch(">([^<]+)</Binding>") do calls[#calls + 1] = body end
  check("lint: bindings only open the window or click the secure button", #calls == 1 and calls[1]:match("^%s*LegworkWindow_Toggle%(%)%s*$") ~= nil, table.concat(calls, " | "))
  -- No mock of a Classic-only global the Forever client lacks.
  check("lint: the mock has no Classic quest log or skill globals", GetQuestLogTitle == nil and GetSkillLineInfo == nil)
end

-- 41. Updates: the connector replaced the addon files, so the card says to restart; downloading
-- updates by itself is off unless switched on; the "new version" note says how to get it.
do
  local inbox = { plans = { [KEY] = { plan("p", 1000, { { id = "a", text = "A", done = { t = "manual" } } }) } },
                  legwork = { connector = "0.14.2", addonUpdated = "0.14.2" } }
  local ns = boot(char({ now = 10100, version = "0.14.1" }), inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("restart: the card says so", (LegworkBar.after:GetText() or ""):find("Legwork updated: quit and restart the game.", 1, true) ~= nil, LegworkBar.after:GetText())
  check("auto download is off by default", ns.Settings.On("autoupdate") == false and ns.Settings.On("updates") == true)
  ns.Settings.Toggle("autoupdate")
  check("and can be switched on", ns.Settings.On("autoupdate") == true and LegworkDB.settings.autoupdate == true)
  local n2 = boot(char({ now = 10101, version = "0.14.1" }), { plans = {}, legwork = { connector = "0.14.1", latest = "0.15.0" } }, {})
  n2.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("new version note says how to get it", (n2.VersionNotes().update or ""):find("Download updates by itself", 1, true) ~= nil, n2.VersionNotes().update)
  check("no restart line when versions match", not n2.Restart())
end

-- 42. With Polestar: its arrow leads while you follow a Polestar guide started after the Legwork plan;
-- a Legwork plan picked later takes the arrow back; a login restoring the same guide changes nothing.
do
  local handlers = {}
  Polestar = { API = { version = 1 }, On = function(msg, fn) handlers[msg] = fn; return 1 end }
  local inbox = { plans = { [KEY] = { plan("lw", 1000, { { id = "a", text = "Talk to Thork", wp = { m = 1413, x = 0.5, y = 0.5, title = "Thork" }, done = { t = "manual" } } }) } } }
  local ns = boot(char({ now = 10200 }), inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("polestar: hooked through its public API", handlers.GUIDE_CHANGED ~= nil)
  check("polestar: no guide open, Legwork's arrow shows", not ns.PolestarLeads())
  MOCK.now = 10300
  handlers.GUIDE_CHANGED("polestar-guide-1")
  check("polestar: a guide started after the plan leads", ns.PolestarLeads())
  check("polestar: no Legwork map pin while it leads", ns.Plan.PointAt(ns.UI.CurrentStep()) == false)
  -- A reload restores the same Polestar guide: still Polestar's.
  local db = LegworkDB
  MOCK.now = 10400
  local h2 = {}
  Polestar.On = function(msg, fn) h2[msg] = fn; return 1 end
  local n2 = boot(char({ now = 10400 }), inbox, db)
  n2.fire("PLAYER_LOGIN"); h2.GUIDE_CHANGED("polestar-guide-1"); RUN_TIMERS()
  check("polestar: login restoring the same guide keeps it leading", n2.PolestarLeads())
  -- The player picks the Legwork plan again: Legwork leads.
  MOCK.now = 10500
  n2.Plan.SetActive("lw")
  check("polestar: picking the Legwork plan later takes the arrow back", not n2.PolestarLeads())
  h2.GUIDE_CHANGED(nil)
  check("polestar: guide closed", not n2.PolestarLeads())
  Polestar = nil
  check("without Polestar, Legwork's arrow always", not n2.PolestarLeads())
end

-- 43. /lw check: OneForAll (required) and Polestar's API; a login warning while OneForAll is missing.
do
  local st = char({ now = 10600 }); st.addons = { QuestieDB = "installed", OneForAll = "missing", Polestar = "loaded" }
  Polestar = { API = { version = 1 }, On = function() return 1 end }
  local ns = boot(st, { plans = {} }, {})
  local lines = {}
  print = function(m) lines[#lines + 1] = tostring(m) end
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local login = table.concat(lines, "\n"); lines = {}
  ns.CheckDeps(false)
  local again = table.concat(lines, "\n"); lines = {}
  SlashCmdList.LEGWORK("check")
  print = say
  local all = table.concat(lines, "\n")
  Polestar = nil
  check("login: OneForAll is required", login:find("OneForAll - Forever is missing", 1, true) ~= nil, login)
  check("login: said again at every check", again:find("OneForAll - Forever is missing", 1, true) ~= nil)
  check("/lw check: Polestar API found", all:find("Polestar: API v1 found", 1, true) ~= nil, all)
  check("/lw check: OneForAll listed as missing", all:find("OneForAll - Forever is missing", 1, true) ~= nil)
end

-- 44. Maps Forever moved (Mulgore and three more): guide points there count as unknown until converted.
do
  local inbox = { version = 1, plans = { [KEY] = { plan("moved", 1, {
    { id = "sell", text = "Sell your junk", wp = { m = 1412, x = 0.46, y = 0.58, title = "Vendor" }, done = { t = "visit", w = "merchant" } },
    { id = "mul", text = "Talk to Baine", wp = { m = 1412, x = 0.47, y = 0.57, title = "Baine" }, done = { t = "manual" } },
    { id = "end", text = "Talk to Thork", wp = { m = 1413, x = 0.52, y = 0.31, title = "Thork" }, done = { t = "manual" } },
  }) } } }
  local ns = boot(char({ now = 9995, map = 1412, x = 0.10, y = 0.10 }), inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local cur = ns.UI.CurrentStep()
  check("moved map: the card is on the Mulgore vendor step", cur.id == "sell", cur.id)
  check("moved map: no places on a Mulgore step", #ns.Arrow.Places(cur) == 0)
  local aim = ns.Plan.ArrowStep(cur)
  check("moved map: the arrow doesn't jump to the next step", aim.id == "sell" and not aim.ahead)
  check("moved map: no map pin", ns.Plan.PointAt(cur) == false)
  check("moved map: a live-frame point is fine", not ns.C.Unconverted({ m = 1412, f = "l" }) and ns.C.Unconverted({ m = 1453 }) and not ns.C.Unconverted({ m = 1413 }))
  -- Far from the Era point by map fraction, but the distance is unknown there, so opening a vendor still ticks it.
  ns.fire("MERCHANT_SHOW")
  local p = ns.Plan.Active()
  check("moved map: a vendor still ticks (distance unknown, not failed)", p.steps[1]._done and ns.UI.CurrentStep().id == "mul", ns.UI.CurrentStep().id)
end

-- 45. A plan keeps running without a required addon, but the card says what to install.
do
  local inbox = { version = 1, plans = { [KEY] = { plan("req", 1, {
    { id = "a", text = "Talk to Thork", wp = { m = 1413, x = 0.52, y = 0.31, title = "Thork" }, done = { t = "manual" } },
    { id = "b", text = "Talk to Rexxar", done = { t = "manual" } },
  }) } } }
  local st = char({ now = 9996 }); st.addons = { QuestieDB = "installed", Legwork_Inbox = "loaded" }
  local ns = boot(st, inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local after = LegworkBar.after:GetText() or ""
  check("card: the step still shows", LegworkBar.step:GetText() == "Talk to Thork", LegworkBar.step:GetText())
  check("card: red line names the missing addon", after:find("Legwork needs OneForAll - Forever", 1, true) ~= nil, after)
end

say(("Lua harness: %d passed, %d failed"):format(passed, failed))
os.exit(failed == 0 and 0 or 1)
