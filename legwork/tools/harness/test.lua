-- Runs Legwork's Lua against a mocked game and checks what it does.
-- usage: lua5.1 tools/harness/test.lua [addonDir]   (default: addon/Legwork in this repository)
local here = (arg[0]:match("^(.*)[/\\]") or ".")
local dir = arg[1] or (here .. "/../../addon/Legwork")
local passed, failed = 0, 0
local say = print
-- Clicks a tab of a Legwork window.
function TAB(f, name) for _, b in ipairs(FRAMES) do if rawget(b, "_parent") == f and b.id == name and b.line then b._scripts.OnClick(b); return true end end error("no tab " .. name) end
local function check(name, cond, detail)
  if cond then passed = passed + 1 else failed = failed + 1; io.stderr:write("FAIL: " .. name .. (detail and ("  (" .. tostring(detail) .. ")") or "") .. "\n") end
end

-- A fresh game for each scenario.
local function boot(state, inbox, saved)
  MOCK = state
  for _, k in ipairs({ "LegworkDB", "Legwork_Inbox", "LegworkBar", "LegworkPanel", "LegworkWindow", "LegworkMinimapButton", "LegworkCard", "LegworkArrow", "LegworkChoose", "LegworkChat", "LegworkTargetButton" }) do _G[k] = nil end
  dofile(here .. "/mock.lua"); dofile(here .. "/frames.lua"); dofile(here .. "/polestar.lua")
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
-- The step a plan is on: the first one not done (what Polestar shows; Legwork has no card).
local function count(ns) local _, d, t = ns.Plan.Evaluate(); return ("%d / %d"):format(d or 0, t or 0) end
local function goal(ns) return (ns.Plan.Active() or {}).goal end
local function cur(ns)
  local plan = ns.Plan.Evaluate()
  for _, s in ipairs(plan and plan.steps or {}) do if not s._done then return s end end
end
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
  -- 0.29.0: names, so the AI can say what you wear and carry.
  MOCK.bags = { { 6948, 1 }, { 9001, 1 } }; MOCK.gear = { [1] = 9002 }; MOCK.links = { [9001] = "Bandit Cloak of the Monkey", [9002] = "Raider's Helm" }
  GetXPExhaustion = function() return 700 end; UnitCharacterPoints = function() return 2 end
  snap = ns.Snapshot.Take()
  check("snapshot names bags and gear", snap.names[9001] == "Bandit Cloak of the Monkey" and snap.gear[1].n == "Raider's Helm", tostring(snap.names[9001]))
  check("snapshot has rested XP and points to spend", snap.rested == 700 and snap.unspent == 2)
  MOCK.bags = {}; snap = ns.Snapshot.Take()
  check("empty read keeps the names too", snap.names[9001] == "Bandit Cloak of the Monkey")
  GetXPExhaustion, UnitCharacterPoints = nil, nil
end

-- 1b. No field goes backwards on a poor read (#7): each one is broken in turn, as it is while the game closes.
do
  local quest = { id = 9017, title = "Parting Words", complete = true }
  local ns = boot(char({ log = { quest }, objectives = { [9017] = { { text = "Boots: 1/1", finished = true } } }, bags = { { 13704, 1 }, { 6948, 1 } } }), nil, nil)
  local first = ns.Snapshot.Take()
  local function q(snap) return snap.log[1] or {} end
  check("save: quest level, state and the key are there", q(first).level == 60 and q(first).complete == true and first.keys[13704] == 1)
  local getInfo, ready = C_QuestLog.GetInfo, C_QuestLog.ReadyForTurnIn
  C_QuestLog.GetInfo = function(i) local v = getInfo(i); if v then v.level = 1 end; return v end
  C_QuestLog.ReadyForTurnIn = function() return false end
  check("save: a quest doesn't fall to level 1", q(ns.Snapshot.Take()).level == 60)
  check("save: ready to hand in stays while nothing says it is open", q(ns.Snapshot.Take()).complete == true)
  MOCK.objectives = { [9017] = { { text = "Boots: 0/1", finished = false } } }
  check("save: it goes when an objective is open again", q(ns.Snapshot.Take()).complete == false)
  C_QuestLog.GetInfo, C_QuestLog.ReadyForTurnIn = getInfo, ready
  MOCK.objectives = {}
  MOCK.bags, MOCK.completed, MOCK.log, MOCK.level, MOCK.zone = {}, {}, {}, 1, ""
  local last = ns.Snapshot.Take()
  check("save: closing the game loses no log, level, zone or key", #last.log == 1 and last.level == 54 and last.zone == "Azshara" and last.keys[13704] == 1,
    ("%d %s %s"):format(#last.log, tostring(last.level), tostring(last.zone)))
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
  check("the new plan plays in Polestar", Polestar.shown == ns.Polestar.GuideId(ns.Plan.Active()), Polestar.shown)
  -- And the player's own choice sticks once seen.
  ns.Plan.SetActive("old-plan")
  local ns2 = boot(char(), inbox, LegworkDB)
  ns2.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("chosen plan stays active", ns2.Plan.Active().id == "old-plan", ns2.Plan.Active().id)
end

-- 3. Ticks follow the quest log; the guide Polestar gets has the quest goals and the place.
do
  local inbox = { plans = { [KEY] = { plan("pouches", 1000, {
    { id = "q5-start", q = 5, text = "Pick up Pouches", done = { t = "quest_accepted", id = 5 } },
    { id = "q5-do", q = 5, text = "Get Blackmaw Pouch", done = { t = "quest_ready", id = 5 }, wp = { m = 1447, x = 0.5, y = 0.5, title = "Withermaw" } },
  }) } } }
  local st = char({ log = { { id = 5, title = "Pouches", complete = false } },
    objectives = { [5] = { { text = "Blackmaw Pouch: 3/5", finished = false, numFulfilled = 3, numRequired = 5 } } } })
  local ns = boot(st, inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local _, done = ns.Plan.Evaluate()
  check("accepted step ticks", done == 1, done)
  local g = Polestar.guides[ns.Polestar.GuideId(ns.Plan.Active())]
  check("Polestar has the guide", g ~= nil)
  local a, c = g.steps[1].goals[1], g.steps[2].goals[1]
  check("accept goal", a.t == "accept" and a.quest == 5, a.t)
  check("complete goal with its place, 0-100, on the live map", c.t == "complete" and c.quest == 5 and c.map == 1447 and c.x == 50 and c.f == nil, c.x)
end

-- 4. "Go to the entrance" ticks when near, and stays ticked after you zone in.
do
  local inbox = { plans = { [KEY] = { plan("dungeon", 1000, {
    { id = "enter", text = "Go to the entrance", done = { t = "near", m = 1447, x = 0.3858, y = 0.3322, r = 0.03, inst = "Blackmaw Hold" } },
    { id = "kill", text = "Kill a boss", done = { t = "manual" } },
  }) } } }
  local ns = boot(char({ x = 0.10, y = 0.10 }), inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local function n() local _, d = ns.Plan.Evaluate(); return d end
  check("far away: entrance not done", n() == 0)
  MOCK.x, MOCK.y = 0.39, 0.33
  check("near the entrance: done", n() == 1)
  MOCK.map, MOCK.instance = 9999, "Blackmaw Hold"
  check("inside: still done", n() == 1)
  MOCK.map, MOCK.instance, MOCK.x, MOCK.y = 1447, nil, 0.9, 0.9
  check("walked away: still done", n() == 1)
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

-- 9. No plan: /lw opens the window; the UI survives every slash command. No card, no arrow.
do
  local ns = boot(char(), nil, nil)
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("no tracker card while Polestar is used", _G.LegworkBar == nil and _G.LegworkPanel == nil and not _G.LegworkTargetButton:IsShown()
    and not LegworkCard:IsShown() and not LegworkArrow:IsShown())
  SlashCmdList.LEGWORK("")
  check("/lw opens the Legwork window", LegworkWindow:IsShown())
  for _, c in ipairs({ "", "next", "skip", "goal x", "play x", "lfg", "replan", "sync", "reset", "help" }) do SlashCmdList.LEGWORK(c) end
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
  check("warns Questie missing", has("QuestieDB is missing") and has("OneForAll - Forever is missing") and has("Polestar is missing"))
  check("no daily TomTom tip: the arrow is Legwork's own", not has("TomTom"))
  capture(); ns.CheckDeps(false)
  check("TomTom tip not repeated same day", not has("TomTom"))
  check("required-addon warning repeats", has("QuestieDB is missing"))
  check("one line names what to install", ns.MissingLine() == "Legwork needs Polestar, QuestieDB and OneForAll - Forever. Open your AI app once and Legwork puts them in for you; then restart the game. (CurseForge has them too.)", ns.MissingLine())
  check("Guide me waits for the required addons", ns.Window.Guide("onyxia attunement") == false)
  st.addons = { QuestieDB = "installed", OneForAll = "installed", Polestar = "loaded", TomTom = "loaded" }
  capture(); ns.CheckDeps(false)
  check("silent when all present", #lines == 0, #lines)
  capture(); SlashCmdList.LEGWORK("check")
  check("/lw check lists the required addons, never TomTom", has("QuestieDB installed (required)") and has("OneForAll - Forever installed (required)")
    and has("Polestar loaded (required)") and not has("TomTom"))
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
  ns.Plan.ToggleManual(ns.Plan.Active(), cur(ns)); ns.UI.Refresh()
  check("hand tick logged", last("step").step == "hand" and last("step").how == "manual")
  ns.Plan.Skip(ns.Plan.Active(), cur(ns)); ns.UI.Refresh()
  check("skip logged", last("step").step == "skip" and last("step").how == "skip")
end

-- 15. "Travel to Kalimdor" ticks when you arrive on that continent.
do
  local inbox = { plans = { [KEY] = { plan("boat", 1000, { { id = "cross", kind = "travel", text = "Travel to Kalimdor", done = { t = "continent", c = 1 } } }) } } }
  local st = char({ mapOrigin = { [1447] = { 0, 0, 0 } } })
  local ns = boot(st, inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("not there yet", count(ns) == "0 / 1")
  MOCK.mapOrigin = { [1447] = { 0, 0, 1 } }
  ns.UI.Refresh()
  check("arrived", count(ns) == "1 / 1")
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
  MOCK.loot, MOCK.now = { { item = 2589, src = { mob2, 1 } } }, time() + 40
  ns.fire("LOOT_OPENED")
  local r = LegworkDB.loot[KEY][3127]
  check("two kills", r and r.kills == 2, r and r.kills)
  check("and how long from one to the next", r.timed == 1 and r.secs >= 40 and r.secs < 60, r.secs)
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
  check("old kill doesn't count", count(ns) == "0 / 2", count(ns))
  ns.fire("ENCOUNTER_END", 1, "Herod", 1, 5, 1); RUN_TIMERS()
  check("encounter kill ticks", count(ns) == "1 / 2", count(ns))
  ns.fire("PLAYER_ENTERING_WORLD"); RUN_TIMERS()
  check("combat log never registered", not REGISTERED.COMBAT_LOG_EVENT_UNFILTERED)
  check("UNIT_DIED registered inside while a boss with an id is wanted", REGISTERED.UNIT_DIED == true)
  issecretvalue = function(v) return v == "SECRET" end
  ns.fire("UNIT_DIED", "SECRET"); RUN_TIMERS()
  check("a secret GUID is ignored", count(ns) == "1 / 2", count(ns))
  ns.fire("UNIT_DIED", "Creature-0-1-2-3-1234-1"); RUN_TIMERS()
  check("another npc dying doesn't tick", count(ns) == "1 / 2")
  ns.fire("UNIT_DIED", "Creature-0-1-2-3-3977-0000AB"); RUN_TIMERS()
  issecretvalue = nil
  check("UNIT_DIED of the boss's npc ticks", count(ns) == "2 / 2", count(ns))
  local ok = pcall(ns.fire, "BOSS_KILL", 1, setmetatable({}, { __eq = function() error("secret") end }))
  check("BOSS_KILL with an odd name doesn't break", ok)
end

-- 21. Settings: the play log can be switched off; the card, arrow and target settings are gone.
do
  local inbox = { plans = { [KEY] = { plan("p", 1000, {
    { id = "a", text = "Talk to Elder", done = { t = "manual" }, tg = { "Elder" }, wp = { m = 1447, x = 0.5, y = 0.5, title = "Elder" } },
  }) } } }
  local ns = boot(char(), inbox, { settings = { journal = false } })
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("no play log when off", not (LegworkDB.journal and LegworkDB.journal[KEY] and #LegworkDB.journal[KEY] > 0))
  local keys = {}
  for _, e in ipairs(ns.Settings.LIST) do keys[e.key] = true end
  check("no card, arrow or heads-up settings", not (keys.card or keys.arrow or keys.headsup))
end

-- 22. The Legwork window: the minimap button opens it, a click plays a plan in Polestar, asks are saved and synced.
do
  local inbox = { plans = { [KEY] = { plan("one", 1000, { { id = "a", text = "A", done = { t = "manual" } } }), plan("two", 2000, { { id = "b", text = "B", done = { t = "manual" } } }) } },
    reports = { [KEY] = { gear = { t = 3000, title = "Upgrades: ranged", sub = "8 equipped items", rows = { { a = "Head", b = "Horns of Varrox", c = "+20%: drops from Varrox" } } } } } }
  local st = char({ now = 4000 })
  local ns = boot(st, inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("minimap button made", LegworkMinimapButton ~= nil)
  LegworkMinimapButton._scripts.OnClick(LegworkMinimapButton, "LeftButton")
  check("0.26.0: the orc icon by the minimap closes the list the first start opened, and opens it again", not ns.Choose.IsShown())
  LegworkMinimapButton._scripts.OnClick(LegworkMinimapButton, "LeftButton")
  check("the orc icon opens the list of what's on", ns.Choose.IsShown() and not ns.Window.IsShown())
  ns.Choose.Show(); TAB(ns.Choose.Frame(), "plans")
  check("the Guides tab there opens the guides", ns.Window.IsShown() and ns.Window.Tab() == "plans" and not ns.Choose.IsShown())
  ns.Window.Show("plans")
  local rows = ns.Window.Rows()
  check("plans listed newest first", rows[1].b:GetText() == "two" and rows[2].b:GetText() == "one", rows[1].b:GetText())
  rows[2]._scripts.OnClick(rows[2])
  check("click a plan to play it in Polestar", ns.Plan.Active().id == "one" and Polestar.shown == ns.Polestar.GuideId(ns.Plan.Active()), Polestar.shown)
  check("the window marks it Playing", rows[2].a:GetText() == "Playing", rows[2].a:GetText())
  check("three tabs: Ask, Guides, Setup", table.concat(ns.Window.Tabs(), ",") == "ask,plans,setup")
  local before = RELOADS
  MOCK.now = 5000
  ns.Window.Guide("Onyxia attunement")
  check("guide ask saved and sent with one reload from the click", LegworkDB.asks[KEY].guide.t == 5000 and LegworkDB.asks[KEY].guide.arg == "Onyxia attunement" and RELOADS == before + 1)
  check("guide pending until a plan arrives", ns.Window.Pending("guide") ~= nil)
  table.insert(inbox.plans[KEY], 1, plan("ony", 5100, { { id = "c", text = "C", done = { t = "manual" } } }))
  check("answered when a newer plan lands", ns.Window.Pending("guide") == nil)
  MOCK.now = 5200
  SlashCmdList.LEGWORK("next")
  check("/lw next asks for a What next guide", LegworkDB.asks[KEY].guide.arg == "what next" and LegworkDB.asks[KEY].guide.t == 5200)
  -- Home: the dashboard. Your guide, quick actions, every addon as a tile.
  local opened
  SLASH_POLESTAR1 = "/polestar"; SlashCmdList.POLESTAR = function() opened = "polestar" end
  ns.Window.Show("addons")
  check("My addons is a page under Setup", ns.Window.Tab() == "addons", ns.Window.Tab())
  local tiles = ns.Window.Tiles()
  check("Home shows the partner addons first", tiles[1].lwAddon and tiles[1].lwAddon.folder == "Polestar" and tiles[1]:IsShown())
  check("Polestar's tile says it's on", (tiles[1].tipLines[2][1]):find("Click to open", 1, true) ~= nil, tiles[1].tipLines[2][1])
  tiles[1]._scripts.OnClick(tiles[1])
  check("clicking Polestar's tile opens it with /polestar", opened == "polestar", tostring(opened))
  check("slash lookup ignores unknown commands", ns.Window.SlashFor("/nothinghere") == nil)
  local q
  for _, t in ipairs(tiles) do if t.lwAddon and t.lwAddon.folder == "Questie" then q = t end end
  check("an addon Legwork doesn't come with has no tile until you have it", q == nil)
  local mine
  for _, t in ipairs(tiles) do if t.lwAddon and t.lwAddon.folder == "TacoTip" then mine = t end end
  check("one it comes with keeps its tile while it's missing", mine and mine.tipLines[2][1]:find("Comes with Legwork", 1, true) ~= nil)
  local ofa
  for _, t in ipairs(tiles) do if t.lwAddon and t.lwAddon.folder == "OneForAll" then ofa = t end end
  local r0 = RELOADS
  ofa._scripts.OnClick(ofa)
  check("an addon that's off switches on with one reload from the click", RELOADS == r0 + 1 and MOCK.enabled == "OneForAll", tostring(MOCK.enabled))
  -- Other addons that put themselves in the game's addon menu get a tile too.
  local mapOpened
  _G.Atlas_OnMenu = function() mapOpened = true end
  local oldNum, oldInfo, oldMeta, oldLoaded = C_AddOns.GetNumAddOns, C_AddOns.GetAddOnInfo, C_AddOns.GetAddOnMetadata, C_AddOns.IsAddOnLoaded
  C_AddOns.GetNumAddOns = function() return 1 end
  C_AddOns.GetAddOnInfo = function(n) if n == 1 or n == "AtlasMaps" then return "AtlasMaps", "Atlas Maps", "", true, nil end return oldInfo(n) end
  C_AddOns.IsAddOnLoaded = function(n) if n == "AtlasMaps" then return true end return oldLoaded(n) end
  C_AddOns.GetAddOnMetadata = function(n, f) if n == "AtlasMaps" and f == "AddonCompartmentFunc" then return "Atlas_OnMenu" end if n == "AtlasMaps" and f == "Title" then return "|cff00ff00Atlas|r Maps" end return oldMeta(n, f) end
  local menuList = ns.Window.MenuAddons()
  check("addons with a menu entry are found", #menuList == 1 and menuList[1].name == "Atlas Maps", menuList[1] and menuList[1].name)
  ns.Window.Show("addons")
  local at
  for _, t in ipairs(ns.Window.Tiles()) do if t.lwAddon and t.lwAddon.folder == "AtlasMaps" then at = t end end
  if at then at._scripts.OnClick(at) end
  check("and open through it", mapOpened == true)
  C_AddOns.GetNumAddOns, C_AddOns.GetAddOnInfo, C_AddOns.GetAddOnMetadata, C_AddOns.IsAddOnLoaded = oldNum, oldInfo, oldMeta, oldLoaded
  _G.Atlas_OnMenu = nil
  SLASH_POLESTAR1, SlashCmdList.POLESTAR = nil, nil
  -- Sets: your own combinations of addons, and Dungeon Maps taking over from other dungeon map addons.
  do
    local S = ns.Sets
    local list = { { "Atlas", "Atlas" }, { "AtlasLootClassic", "AtlasLoot Classic" }, { "DungeonNav", "Dungeon Maps Navigation" },
                   { "Legwork", "Legwork" }, { "Bagnon", "|cff00ff00Bagnon|r" } }
    local on = { Atlas = true, AtlasLootClassic = true, DungeonNav = true, Legwork = true, Bagnon = false }
    local o = { C_AddOns.GetNumAddOns, C_AddOns.GetAddOnInfo, C_AddOns.EnableAddOn, C_AddOns.DisableAddOn, C_AddOns.GetAddOnEnableState, C_AddOns.IsAddOnLoaded }
    C_AddOns.GetNumAddOns = function() return #list end
    C_AddOns.GetAddOnInfo = function(n)
      for i, a in ipairs(list) do if n == i or n == a[1] then return a[1], a[2], "", true, nil end end
      return o[2](n)
    end
    C_AddOns.GetAddOnEnableState = function(n) return on[n] and 2 or 0 end
    C_AddOns.EnableAddOn = function(n) on[n] = true end
    C_AddOns.DisableAddOn = function(n) on[n] = false end
    C_AddOns.IsAddOnLoaded = function(n) if n == "DungeonNav" or n == "Atlas" then return true end return o[6](n) end
    S.Remember()
    check("Atlas and anything called a dungeon map count as dungeon maps", S.IsDungeonMap("Atlas", "Atlas") and S.IsDungeonMap("Atlas_ClassicWoW", "x") and S.IsDungeonMap("Foo", "Classic |cffffffffDungeon Maps|r"))
    check("AtlasLoot, Dungeon Maps itself and Legwork do not", not S.IsDungeonMap("AtlasLootClassic", "AtlasLoot Classic") and not S.IsDungeonMap("DungeonNav", "Dungeon Maps Navigation") and not S.IsDungeonMap("Legwork", "Legwork dungeon map"))
    ns.Window.Show("sets")
    local function find(text) for _, r in ipairs(rows) do if r:IsShown() and (r.b:GetText() or ""):find(text, 1, true) then return r end end end
    local pause = find("Let Dungeon Maps take over from Atlas")
    check("Sets offers to pause the other dungeon map addon", pause ~= nil and pause.c:GetText():find("Pause", 1, true) ~= nil)
    local r1 = RELOADS
    pause._scripts.OnClick(pause)
    check("Pause switches Atlas off for this character with one reload", on.Atlas == false and RELOADS == r1 + 1 and on.AtlasLootClassic == true and on.DungeonNav == true)
    check("and remembers it", LegworkDB.pausedMaps[KEY][1] == "Atlas")
    C_AddOns.IsAddOnLoaded = function(n) if n == "DungeonNav" then return true end return o[6](n) end
    S.Remember() -- the loading screen
    ns.Window.Show("sets")
    local resume = find("Paused to stop doubles: Atlas")
    check("after the reload Sets lists what was paused", resume ~= nil and resume.c:GetText() == "Resume", resume and resume.c:GetText())
    -- One addon at a time: it waits for a loading screen, no reload by itself.
    local bag = find("Bagnon")
    check("addon titles are shown without colour codes", bag ~= nil and bag.b:GetText() == "Bagnon")
    r1 = RELOADS
    bag._scripts.OnClick(bag)
    check("clicking an addon switches it on, waiting for a reload", on.Bagnon == true and RELOADS == r1 and S.Pending() == 1)
    bag = find("Bagnon")
    check("the line says so", bag.c:GetText():find("after reload", 1, true) ~= nil, bag.c:GetText())
    local lw = find("Legwork")
    check("Legwork itself can't be switched off", lw.c:GetText():find("Always on", 1, true) ~= nil and rawget(lw, "onClick") == nil and S.Switch("Legwork", false) == false and on.Legwork == true)
    -- Save what's on as a set, from the box at the bottom.
    LegworkWindowSet:SetText(" Raid ")
    ns.Window.SaveSet()
    check("Save set keeps what's on now under the name", #S.List() == 1 and S.List()[1].name == "Raid" and S.List()[1].on.Bagnon and S.List()[1].off.Atlas and S.List()[1].on.Legwork)
    check("a set with no name is refused", S.Save("  ") == nil and #S.List() == 1)
    local waiting = find("1 change waiting")
    r1 = RELOADS
    waiting._scripts.OnClick(waiting)
    check("Reload now is one reload from the click", RELOADS == r1 + 1)
    S.Remember()
    on.Bagnon = false; on.Atlas = true; S.Remember() -- the player changed things later
    ns.Window.Show("sets")
    local raid = find("Raid")
    check("a set that isn't what's on says how many it switches on", raid.c:GetText():find("Click to use", 1, true) ~= nil and not S.InUse(S.List()[1]), raid.c:GetText())
    MOCK.combat = true
    r1 = RELOADS
    raid._scripts.OnClick(raid)
    check("in a fight a set is ticked but nothing reloads", RELOADS == r1 and on.Bagnon == true and on.Atlas == false)
    MOCK.combat = nil
    on.Bagnon = false; on.Atlas = true; S.Remember()
    ns.Window.Show("sets")
    raid = find("Raid")
    r1 = RELOADS
    raid._scripts.OnClick(raid)
    check("clicking a set switches to it with one reload", RELOADS == r1 + 1 and on.Bagnon == true and on.Atlas == false and on.Legwork == true and S.InUse(S.List()[1]))
    list[#list + 1] = { "NewOne", "New One" }; on.NewOne = true
    check("an addon installed after the set was saved is left alone", S.Apply(S.List()[1]) == 0 and on.NewOne == true)
    _G.IsShiftKeyDown = function() return true end
    ns.Window.Show("sets"); raid = find("Raid")
    raid._scripts.OnClick(raid)
    _G.IsShiftKeyDown = nil
    check("shift-click deletes the set and changes no addon", #S.List() == 0 and on.Bagnon == true)
    for i = 1, S.MAX do S.Save("Set " .. i) end
    local extra, why = S.Save("One too many")
    check("there's a limit on how many sets are kept", extra == nil and why:find("most Legwork keeps", 1, true) ~= nil and #S.List() == S.MAX)
    LegworkDB.sets = nil
    C_AddOns.GetNumAddOns, C_AddOns.GetAddOnInfo, C_AddOns.EnableAddOn, C_AddOns.DisableAddOn, C_AddOns.GetAddOnEnableState, C_AddOns.IsAddOnLoaded = o[1], o[2], o[3], o[4], o[5], o[6]
    S.Remember()
  end
  -- Dungeon Maps comes with Legwork: the tile, and the restart line once the connector has put it in.
  do
    ns.Window.Show("addons")
    local dn
    for _, t in ipairs(ns.Window.Tiles()) do if t.lwAddon and t.lwAddon.folder == "DungeonNav" then dn = t end end
    check("Dungeon Maps has a tile that credits its authors", dn ~= nil and dn.tipLines[2][1]:find("Stiven_RS", 1, true) ~= nil and dn.tipLines[2][1]:find("Santiago Reyes", 1, true) ~= nil)
    check("not there yet: the tile says it comes with Legwork", dn.tipLines[2][1]:find("Comes with Legwork", 1, true) ~= nil, dn.tipLines[2][1])
    check("no restart line before the connector installed anything", ns.NewAddons() == nil)
    local inboxWas = Legwork_Inbox.legwork
    Legwork_Inbox.legwork = { installed = { { folder = "DungeonNav", name = "Dungeon Maps Navigation" } } }
    check("installed but not loaded: Legwork says restart once", ns.NewAddons() == "Dungeon Maps Navigation is")
    local n0 = #PRINTED
    dn._scripts.OnClick(dn)
    check("and so does a click on the tile", PRINTED[#PRINTED]:find("Quit and start the game once", 1, true) ~= nil and #PRINTED == n0 + 1, PRINTED[#PRINTED])
    local oldLoaded = C_AddOns.IsAddOnLoaded
    C_AddOns.IsAddOnLoaded = function(n) if n == "DungeonNav" then return true end return oldLoaded(n) end
    check("once the game has loaded it the line is gone", ns.NewAddons() == nil)
    -- 0.36.0: every addon Legwork updated while the game runs the older one is named, with the restart.
    do
      local metaWas, runs = C_AddOns.GetAddOnMetadata, "2.9.7"
      C_AddOns.IsAddOnLoaded = function(n) if ns.Kit.NAMES[n] then return true end return oldLoaded(n) end
      C_AddOns.GetAddOnMetadata = function(n, f) if ns.Kit.NAMES[n] and f == "Version" then return runs end return metaWas(n, f) end
      for folder, name in pairs(ns.Kit.NAMES) do
        Legwork_Inbox.legwork = { installed = { { folder = folder, name = name, version = "2.9.8" } } }
        check("updated in the folder, older in the game: " .. name, ns.UpdatedLine() == "Legwork updated " .. name .. " to 2.9.8. Quit and start the game once so it loads.", tostring(ns.UpdatedLine()))
      end
      Legwork_Inbox.legwork = { installed = { { folder = "DungeonNav", name = "Dungeon Maps", version = "2.9.8" }, { folder = "Polestar", name = "Polestar", version = "2.10" } } }
      check("two are one line", ns.UpdatedLine() == "Legwork updated Dungeon Maps to 2.9.8 and Polestar to 2.10. Quit and start the game once so they load.", tostring(ns.UpdatedLine()))
      ns.Window.Show("addons")
      check("and the tile says Restart", dn.state:GetText():find("Restart", 1, true) ~= nil and dn.tipLines[2][1]:find("updated it to 2.9.8", 1, true) ~= nil, dn.tipLines[2][1])
      runs = "2.10"
      check("once the game runs the newer one there is no line", ns.UpdatedLine() == nil and ns.Stale("Polestar") == nil)
      runs = "@project-version@"
      check("a copy without a real version isn't called old", ns.UpdatedLine() == nil)
      C_AddOns.GetAddOnMetadata = metaWas
      C_AddOns.IsAddOnLoaded = function(n) if n == "DungeonNav" then return true end return oldLoaded(n) end
    end
    local opened
    SLASH_DUNGEONNAV1, SlashCmdList.DUNGEONNAV = "/dnav", function() opened = true end
    ns.Window.Show("addons")
    dn._scripts.OnClick(dn)
    check("and the tile opens it with /dnav", opened == true)
    SLASH_DUNGEONNAV1, SlashCmdList.DUNGEONNAV = nil, nil
    C_AddOns.IsAddOnLoaded = oldLoaded
    Legwork_Inbox.legwork = inboxWas
    check("Settings has the switch for it", ns.Settings.On("companions") == true)
    -- LFG Forever comes with Legwork too: its tile opens it through its own addon-menu entry.
    local lfg
    for _, t in ipairs(ns.Window.Tiles()) do if t.lwAddon and t.lwAddon.folder == "LFGForever" then lfg = t end end
    check("LFG Forever has a tile that credits its author", lfg ~= nil and lfg.tipLines[2][1]:find("Artefius", 1, true) ~= nil and lfg.tipLines[2][1]:find("Comes with Legwork", 1, true) ~= nil)
    Legwork_Inbox.legwork = { installed = { { folder = "DungeonNav", name = "Dungeon Maps Navigation" }, { folder = "LFGForever", name = "LFG Forever" } } }
    check("two new addons are named in one restart line", ns.NewAddons() == "Dungeon Maps Navigation and LFG Forever are", tostring(ns.NewAddons()))
    Legwork_Inbox.legwork = inboxWas
    local oldLoaded2, oldMeta2, lfgOpened = C_AddOns.IsAddOnLoaded, C_AddOns.GetAddOnMetadata, nil
    C_AddOns.IsAddOnLoaded = function(n) if n == "LFGForever" then return true end return oldLoaded2(n) end
    C_AddOns.GetAddOnMetadata = function(n, f) if n == "LFGForever" and f == "AddonCompartmentFunc" then return "LFGForever_OnAddonCompartmentClick" end return oldMeta2(n, f) end
    _G.LFGForever_OnAddonCompartmentClick = function(_, button) lfgOpened = button end
    ns.Window.Show("addons")
    for _, t in ipairs(ns.Window.Tiles()) do if t.lwAddon and t.lwAddon.folder == "LFGForever" then lfg = t end end
    lfg._scripts.OnClick(lfg)
    check("and the tile opens it", lfgOpened == "LeftButton", tostring(lfgOpened))
    _G.LFGForever_OnAddonCompartmentClick = nil
    C_AddOns.IsAddOnLoaded, C_AddOns.GetAddOnMetadata = oldLoaded2, oldMeta2
  end
  ns.Window.Show("settings")
  check("Settings opens on the calm screen, then finding things and the quiet helpers", rows[2].b:GetText():find("YOUR SCREEN", 1, true) ~= nil and rows[3].b:GetText() == "Calm screen" and rows[3].c:GetText():find("On", 1, true) ~= nil
    and rows[4].b:GetText() == "Polestar's extras" and rows[4].c:GetText():find("Off", 1, true) ~= nil
    and rows[7].b:GetText() == "Put away other addons' pop-ups" and rows[8].b:GetText():find("FINDING THINGS", 1, true) ~= nil and rows[9].b:GetText() == "Mark the mobs my quests need" and rows[9].c:GetText():find("On", 1, true) ~= nil, rows[2].b:GetText())
  do
    LegworkWindow._scripts.OnMouseWheel(LegworkWindow, -1)
    local head, sell
    for i, r in ipairs(rows) do
      if (r.b:GetText() or ""):find("QUIET HELPERS", 1, true) then head = i end
      if r.b:GetText() == "Sell grey items at vendors" then sell = i end
    end
    check("the quiet helpers come after it, and start off", head ~= nil and sell == head + 1 and rows[sell].c:GetText():find("Off", 1, true) ~= nil, tostring(head) .. " " .. tostring(sell))
    LegworkWindow._scripts.OnMouseWheel(LegworkWindow, 1)
  end
  local logRow
  for _ = 1, 8 do
    for _, r in ipairs(rows) do if r.b:GetText() == "Keep a play log for feedback" then logRow = r end end
    if logRow then break end
    LegworkWindow._scripts.OnMouseWheel(LegworkWindow, -1)
  end
  logRow._scripts.OnClick(logRow)
  check("settings row toggles", LegworkDB.settings.journal == false)
  for _ = 1, 8 do LegworkWindow._scripts.OnMouseWheel(LegworkWindow, 1) end
  rows[1]._scripts.OnClick(rows[1])
  check("role cycles", LegworkDB.settings.roles[KEY] == "tank", LegworkDB.settings.roles[KEY])
  SlashCmdList.LEGWORK("menu")
  check("/lw menu toggles", not ns.Window.IsShown())
  ns.Settings.Toggle("minimap", false)
  check("minimap button hides", not LegworkMinimapButton:IsShown())
  -- The game's addon menu under the minimap still opens Legwork with the button off.
  ns.Window.Hide()
  Legwork_OnAddonCompartmentClick(nil, "LeftButton")
  check("addon menu entry opens the chat, once the first list is answered", ns.Chat.IsShown() and not ns.Choose.IsShown())
  Legwork_OnAddonCompartmentClick(nil, "LeftButton")
  check("and closes it", not ns.Chat.IsShown())
  ns.Settings.Toggle("talk", false)
  local told = 0
  for _, l in ipairs(PRINTED) do if l:find("click the orc icon by the minimap", 1, true) then told = told + 1 end end
  check("login says once where Legwork's button is", told == 1 and LegworkDB.ui.toldWhere == true, told)
  local toc = io.open(dir .. "/Legwork.toc"):read("*a")
  check("toc lists Legwork in the addon menu with its logo", toc:find("## AddonCompartmentFunc: Legwork_OnAddonCompartmentClick", 1, true) and toc:find("Interface\\AddOns\\Legwork\\Logo.tga", 1, true))
  check("the logo is Legwork's own file, and it ships with the addon", ns.Window.LOGO == "Interface\\AddOns\\Legwork\\Logo.tga" and io.open(dir .. "/Logo.tga", "rb") ~= nil)
  -- The Legwork button on screen: opens the window, drags anywhere, has its own switch.
  check("on-screen Legwork button made, and off on a calm screen", LegworkFloatButton ~= nil and not LegworkFloatButton:IsShown())
  ns.Settings.Toggle("floating", true)
  check("on-screen button: switched on, it shows", LegworkFloatButton:IsShown())
  LegworkFloatButton._scripts.OnClick(LegworkFloatButton, "LeftButton")
  check("on-screen button opens Legwork", ns.Chat.IsShown() or ns.Window.IsShown())
  ns.Chat.Hide(); ns.Window.Hide()
  check("on-screen button doesn't glow with no update", not LegworkFloatButton.glow:IsShown())
  ns.Settings.Toggle("floating", false)
  check("on-screen button hides with its switch", not LegworkFloatButton:IsShown())
  ns.Settings.Toggle("floating", true)
  check("and comes back", LegworkFloatButton:IsShown())
  -- The Escape menu: a big Legwork button on top of it opens Home and closes the menu.
  GameMenuFrame = CreateFrame("Frame", "GameMenuFrame", UIParent); GameMenuFrame:Show()
  ns.Window.Hide()
  ns.Window.BuildGameMenu()
  check("Escape menu gets a Legwork button", LegworkGameMenuButton ~= nil and LegworkGameMenuButton:IsShown())
  LegworkGameMenuButton._scripts.OnClick(LegworkGameMenuButton, "LeftButton")
  check("it opens the guides and closes the menu", ns.Window.IsShown() and ns.Window.Tab() == "plans" and not GameMenuFrame:IsShown())
  ns.Settings.Toggle("gamemenu", false)
  check("Escape menu button has its own switch", not LegworkGameMenuButton:IsShown())
  ns.Settings.Toggle("gamemenu", true)
  GameMenuFrame = nil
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
  check("update reminder at every login, not once a day", table.concat(again, "\n"):find("0.7.0 is out", 1, true) ~= nil)
  LegworkDB.settings = { updates = false }
  check("update note off with the switch", ns.VersionNotes().update == nil)
  ns.Window.Show("plans")
  check("window shows the mismatch", (LegworkWindow.who:GetText() or ""):find("older", 1, true) ~= nil)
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
  check("the Ask tab is the chat", ns.Chat.IsShown() and not ns.Window.IsShown())
  ns.Window.Show("home")
  local before = RELOADS
  check("blank guide ignored", ns.Window.Guide("   ") == false and RELOADS == before)
  check("guide me sent with one reload", ns.Window.Guide("Scholomance key") and RELOADS == before + 1)
  check("window reopens on Guide", LegworkDB.ui.reopen == "plans")
  check("before the reload the card says what to press", ns.Window.Waiting() == "Saved. Press Load my plan to send it.", ns.Window.Waiting())
  MOCK.now = 7005
  local ns2 = boot(st, inbox, LegworkDB)
  ns2.fire("PLAYER_LOGIN")
  local r0 = RELOADS
  RUN_TIMERS(); RUN_TIMERS()
  check("no reload by itself after login", RELOADS == r0)
  check("after it the card says how to load the guide", ns2.Window.Waiting() == "Your guide is on its way. Press Load my plan to show it.", ns2.Window.Waiting())
  inbox.plans[KEY] = { plan("scholo", 7010, { { id = "a", text = "A", done = { t = "manual" } } }) }
  check("nothing waiting once the plan is in", ns2.Window.Waiting() == nil)
end

-- 26. A new inbox folder needs a game restart: the Guide tab says so.
do
  local st = char(); st.addons = { QuestieDB = "installed", OneForAll = "installed", Polestar = "loaded" }
  local ns = boot(st, nil, { lastSync = 5 })
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  ns.Window.Show("plans")
  local hint = LegworkWindow.hint:GetText() or ""
  check("Guide tab asks for a restart when the inbox addon isn't loaded", hint:find("Quit and start the game once", 1, true) ~= nil, hint)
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
  check("the manual step is still current while nothing after it has finished", cur(ns).id == "buy", cur(ns).id)
  table.insert(MOCK.completed, 200); ns.UI.Refresh()
  check("a finished quest passes the manual step before it", steps[1]._done)
  check("then the travel step is current and ticks", steps[3]._done)
  check("so the card moves on", cur(ns).id == "last", cur(ns) and cur(ns).id)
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
  check("dungeon: says what to press once out", table.concat(said, " "):find("Press Load my plan once you're out", 1, true) ~= nil, table.concat(said, " "))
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
  check("and opens the Ask tab", n9.Chat.IsShown() and not n9.Window.IsShown())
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
-- #3: "Get the Light's Hope Chapel flight path" ticks once the flight master's map lists it.
do
  local ns = boot(char({ now = 9600 }), { plans = {} }, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local plan = { id = "fp", steps = {} }
  local step = { id = "fp1", done = { t = "fp", name = "Light's Hope Chapel" } }
  check("flight path: not known yet", not ns.Plan.IsDone(plan, step, true))
  LegworkDB.chars = LegworkDB.chars or {}
  local key = next(LegworkDB.chars) or "Hunter-Realm"
  LegworkDB.chars[key] = LegworkDB.chars[key] or {}
  LegworkDB.chars[key].taxi = { "Light's Hope Chapel, Eastern Plaguelands" }
  check("flight path: ticks once known", ns.Plan.IsDone(plan, { id = "fp2", done = step.done }, true))
end

-- 34. Up next: a side plan waits while the plan you follow has steps left; at "Done" a plan the player asked for
-- carries on by itself in Polestar, and the connector's own suggestion is offered for one click. No reload.
do
  local cur = plan("main", 1000, { { id = "m1", text = "Hand in", done = { t = "quest_done", id = 200 } } })
  local side = plan("up-next", 2000, { { id = "u1", text = "Next quest", done = { t = "quest_done", id = 300 } } }, { switch = false, auto = true })
  local ns = boot(char({ now = 9600 }), { plans = { [KEY] = { cur, side } } }, { active = { [KEY] = "main" }, seen = { [KEY] = 1000 } })
  local said = {}; local say0 = print
  print = function(m) said[#said + 1] = tostring(m) end
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  print = say0
  check("side plan doesn't take over", goal(ns) == "main", goal(ns))
  check("and says it's ready", table.concat(said, " "):find("up-next is saved", 1, true) ~= nil, table.concat(said, " "))
  check("side plan not opened in Polestar", Polestar.shown == nil, Polestar.shown)
  -- The quest gets handed in: the suggestion is offered instead of a dead end.
  said = {}; print = function(m) said[#said + 1] = tostring(m) end
  MOCK.completed = { 100, 200 }
  ns.UI.Refresh()
  print = say0
  check("done: up next offered", table.concat(said, " "):find("Up next: up-next, 1 steps", 1, true) ~= nil, table.concat(said, " "))
  check("done: suggestion doesn't start by itself", goal(ns) == "main" and Polestar.shown == nil)
  local r0 = RELOADS
  ns.Window.Show("plans")
  local rows = ns.Window.Rows()
  rows[1]._scripts.OnClick(rows[1])
  check("click plays it in Polestar, no reload", goal(ns) == "up-next" and RELOADS == r0 and Polestar.shown == ns.Polestar.GuideId(side), goal(ns))

  -- A plan the player asked for (no switch flag) waiting behind: it carries on by itself at Done.
  local a = plan("first", 1000, { { id = "f1", text = "Do it", done = { t = "quest_done", id = 400 } } })
  local b = plan("second", 900, { { id = "s1", text = "Then this", done = { t = "quest_done", id = 500 } } })
  local ns2 = boot(char({ now = 9700 }), { plans = { [KEY] = { a, b } } }, { active = { [KEY] = "first" }, seen = { [KEY] = 1000 } })
  ns2.fire("PLAYER_LOGIN"); RUN_TIMERS()
  MOCK.completed = { 100, 400 }
  ns2.UI.Refresh()
  check("done: asked-for plan carries on, in Polestar", goal(ns2) == "second" and Polestar.shown == ns2.Polestar.GuideId(b), goal(ns2))
  -- Picking the finished plan again from the list doesn't bounce straight back.
  ns2.Plan.SetActive("first"); ns2.UI.Refresh()
  check("finished plan picked again stays", goal(ns2) == "first", goal(ns2))

  -- A new plan the player asked for still replaces the one on the card.
  local c = plan("asked", 3000, { { id = "c1", text = "New goal", done = { t = "quest_done", id = 600 } } })
  local ns3 = boot(char({ now = 9800 }), { plans = { [KEY] = { cur, c } } }, { active = { [KEY] = "main" }, seen = { [KEY] = 1000 } })
  ns3.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("asked-for plan takes over in Polestar", goal(ns3) == "asked" and Polestar.shown == ns3.Polestar.GuideId(c), goal(ns3))

  -- Guide tab: type a goal, Guide me asks the connector, which answers from OneForAll with no AI.
  local ns4 = boot(char({ now = 9900 }), { plans = { [KEY] = { cur } }, legwork = { connector = "0.14.1", app = "Claude" } }, { active = { [KEY] = "main" }, seen = { [KEY] = 1000 } })
  ns4.fire("PLAYER_LOGIN"); RUN_TIMERS()
  ns4.Window.Show("plans")
  LegworkWindowGuide:SetText("  Onyxia attunement ")
  local g0 = RELOADS
  do local e = LegworkWindow.guides.edit.edit; e._scripts.OnEnterPressed(e) end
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
  check("combat: card says what to press", ns.Window.Waiting() == "Saved. Press Load my plan to send it.", ns.Window.Waiting())
  InCombatLockdown = ic
  RUN_TIMERS()
  check("combat over: no reload by itself", RELOADS == r0)
end

-- 36. Flights and deleting items (RestedXP-style steps): a "Fly to" step ticks once you take off,
-- and a "Delete <item>" step ticks when it's gone. In Polestar they are fly and destroy goals.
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
  local g = Polestar.guides[ns.Polestar.GuideId(p)]
  local f1, d1 = g.steps[1].goals[1], g.steps[2].goals[1]
  check("Polestar: a flight step is a fly goal, at the place you land", f1.t == "fly" and f1.location == "Winterspring" and f1.map == 1452 and f1.x == 60, f1.t)
  check("Polestar: delete is a destroy goal (Polestar never deletes for you either)", d1.t == "destroy" and d1.item == 5996 and d1.itemName == "Elixir of Water Breathing", d1.itemName)
  check("Legwork never picks up or deletes items itself", _G.LegworkPickUp == nil)
  st.bags = {}
  check("delete: ticks once it's gone", ns.Plan.IsDone(p, del, true))
end

-- 37. With asking in the game switched off, /lw ask points to the AI app, and no text says "ask Claude directly".
do
  local ns = boot(char({ now = 9970 }), { plans = {}, legwork = { connector = "0.14.1", app = "Claude" } }, { settings = { talk = false } })
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local said = {}; local say0 = print
  print = function(m) said[#said + 1] = tostring(m) end
  SlashCmdList.LEGWORK("ask what next")
  print = say0
  local all = table.concat(said, " ")
  check("/lw ask: points to the app, then the button", all:find("Ask Claude, then press Load my plan", 1, true) ~= nil, all)
  check("/lw ask: opens the Guide tab", ns.Window.IsShown() and ns.Window.Tab() == "plans")
  check("nothing says ask directly", not all:find("directly", 1, true) and not (LegworkWindow.hint:GetText() or ""):find("directly", 1, true))
end

-- 38. Vendor, trainer and flight stops tick by themselves (also old plain-text steps), and become
-- Polestar's vendor, train and fly goals.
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
  local gs = Polestar.guides[ns.Polestar.GuideId(p)].steps
  check("Polestar: level goal", gs[1].goals[1].t == "level" and gs[1].goals[1].level == 61)
  check("Polestar: vendor goal at the vendor's place", gs[2].goals[1].t == "vendor" and gs[2].goals[1].map == 1454 and gs[2].goals[1].y == 60)
  check("Polestar: plain-text training is a train goal", gs[3].goals[1].t == "train")
  check("Polestar: plain-text flight is a fly goal", gs[4].goals[1].t == "fly" and gs[4].goals[1].location == "Crossroads", gs[4].goals[1].location)
  -- Opening a vendor while the card is on "Reach level 61" does nothing: a level isn't passed by shopping.
  ns.fire("MERCHANT_SHOW")
  check("vendor: no tick when the card's step is a quest or a level", not p.steps[2]._done)
  local lv = MOCK.level; MOCK.level = 61
  ns.UI.Refresh()
  check("vendor: on the card now", cur(ns).id == "sell", cur(ns).id)
  -- A vendor far from the step's place doesn't count (the player is at 0.5,0.5 on another map).
  local pos = MOCK.map; MOCK.map = 1454; MOCK.x, MOCK.y = 0.9, 0.9
  ns.fire("MERCHANT_SHOW")
  check("vendor: a vendor far from the step's place doesn't tick it", not p.steps[2]._done)
  MOCK.x, MOCK.y = 0.5, 0.6
  ns.fire("MERCHANT_SHOW")
  check("vendor: opening the vendor ticks it", p.steps[2]._done and cur(ns).id == "train", cur(ns).id)
  ns.fire("MERCHANT_SHOW")
  check("vendor: a second MERCHANT_SHOW ticks nothing more", not p.steps[3]._done)
  MOCK.map = pos
  ns.fire("TRAINER_SHOW")
  check("trainer: opening the trainer ticks it", p.steps[3]._done and cur(ns).id == "fly")
  UnitOnTaxi = function() return true end
  ns.fire("PLAYER_CONTROL_LOST"); RUN_TIMERS()
  check("fly: taking off ticks an old plain-text flight step", p.steps[4]._done and cur(ns).id == "end")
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
                  "Polestar.lua", "Window.lua", "Core.lua", "Helpers.lua", "Card.lua", "Arrow.lua", "Sets.lua", "Overlap.lua", "Route.lua", "Setup.lua", "Dungeon.lua", "Screen.lua", "Choose.lua", "Kit.lua", "Live.lua", "Send.lua", "Chat.lua" }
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
  local SYNC_CALLERS = { ["Choose.lua"] = { "^  ns%.Sync%(%)$", '^  if button == "RightButton" then ns%.LoadPlan%(%); return end$' }, ["Live.lua"] = { "^  ns%.Sync%(%)$" }, ["Chat.lua"] = { "^  ns%.Sync%(%)$" }, ["Core.lua"] = { 'cmd == "sync"' }, ["UI.lua"] = { "OnClick", "smallButton" },
                         ["Window.lua"] = { "UI.Button", "OnClick", "^  ns.Sync%(%)$", "^function Legwork_OnAddonCompartmentClick", "^  fb:SetScript%(\"OnClick\"", "^    leaveOpen%(\"addons\"%); ns%.Sync%(%); return true$" } }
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
      if l.text:find("ns%.LoadPlan%(") and not l.text:find("^function ns%.LoadPlan") and not (f == "Choose.lua" and l.text:find('^  if button == "RightButton"')) then
        bad[#bad + 1] = f .. ":" .. l.n .. " calls ns.LoadPlan from somewhere that isn't a click"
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
  -- The chat's loading screen: only its own button (a click) gets there, by way of A.Press.
  local ways = {}
  for _, l in ipairs(code("Chat.lua")) do if l.text:find("A%.WithScreen%(") or l.text:find("A%.Press%(") then ways[#ways + 1] = l.text:gsub("^%s+", "") end end
  check("lint: the chat reloads only from its button", #ways == 4 and ways[1]:find("^function A%.WithScreen") and ways[2]:find("^function A%.Press") and ways[3] == "return A.WithScreen()" and ways[4]:find("A%.WithScreen%(%) else A%.Press%(%) end$"), table.concat(ways, " / "))
  -- The other one is reload() on the Sets tab: only the lines of that tab (onClick handlers) may call it.
  local inSets, strays, calls = false, 0, 0
  for _, l in ipairs(code("Window.lua")) do
    if l.text:find("^function DRAW%.sets%(") then inSets = true elseif l.text:find("^end") then inSets = false end
    if l.text:find("%f[%w_]reload%(") and not l.text:find("^local function reload%(") then
      calls = calls + 1
      if not inSets then strays = strays + 1 end
    end
  end
  check("lint: the Sets reload is only called from the Sets tab's click handlers", calls >= 3 and strays == 0, calls .. " calls, " .. strays .. " outside")
  check("lint: no forbidden events, protected calls or timer reloads", #bad == 0, table.concat(bad, "; "))
  -- Sync itself refuses in combat.
  local sync = io.open(dir .. "Core.lua"):read("*a"):match("function ns%.Sync%(%)(.-)\nend")
  check("lint: Sync checks for combat first", sync and sync:find("InCombatLockdown", 1, true) ~= nil)
  -- Polestar: only the calls its docs/API.md lists, and only from Polestar.lua.
  local ALLOWED = { API = true, ["API.version"] = true, Lookup = true, ["Lookup.RegisterPlanner"] = true, ["Lookup.BuildGuide"] = true,
                    RegisterGuide = true, Engine = true, ["Engine.SetGuide"] = true, ["API.ReplaceSteps"] = true, On = true }
  local used, stray = {}, {}
  for _, l in ipairs(code("Polestar.lua")) do
    for chain in l.text:gmatch("ps%.([%a][%w%.]*)") do if not ALLOWED[chain] then used[#used + 1] = chain end end
    for chain in l.text:gmatch("API%(%)%.([%a][%w%.]*)") do if not ALLOWED[chain] then used[#used + 1] = chain end end
  end
  for _, f in ipairs(files) do
    if f ~= "Polestar.lua" then
      for _, l in ipairs(code(f)) do
        if l.text:find("_G%.Polestar%f[^%w]") or l.text:find("[^%.%w_]Polestar%.%a") then stray[#stray + 1] = f .. ":" .. l.n end
      end
    end
  end
  check("lint: only Polestar's documented API calls", #used == 0, table.concat(used, ", "))
  check("lint: Polestar is only touched from Polestar.lua", #stray == 0, table.concat(stray, ", "))
  -- Other addons' saved settings are read, never written. Declared exceptions: PathLab's "Follow guides"
  -- (Route.lua) and what a first-time TacoTip player starts with (Screen.lua).
  local writes = {}
  for _, f in ipairs(files) do
    for _, l in ipairs(code(f)) do
      for _, sv in ipairs({ "PolestarDB", "PolestarCharDB", "OneForAllDB", "OneForAllCharDB", "PathlabOptions", "DungeonNavDB", "LFGForeverDB", "TacoTipConfig", "LeaPlusDB" }) do
        if l.text:find(sv .. "[%w_%.%[%]\"]*%s*=[^=]") then writes[#writes + 1] = f .. " " .. sv end
      end
    end
  end
  check("lint: no other addon's saved settings are written, but TacoTip's first start", #writes == 1 and writes[1] == "Screen.lua TacoTipConfig", table.concat(writes, ", "))
  -- Nobody has to know a command: text the player sees names none, but the answers to a typed /lw itself.
  local typed = {}
  for _, f in ipairs(files) do
    for _, l in ipairs(code(f)) do
      for t in l.text:gmatch('"([^"]*)"') do
        if t:find("%s/%l%l+") or t:find("%(/%l%l+") or t:find("^/%l+%s") then
          if not (t:find("type what went wrong after /lw note", 1, true) or t:find("/lw guide <what you want>", 1, true)) then typed[#typed + 1] = f .. ":" .. l.n .. " " .. t:sub(1, 60) end
        end
      end
    end
  end
  check("lint: no text sends the player to a chat command", #typed == 0, table.concat(typed, " | "))
  -- Key bindings: the window key only shows a frame.
  local xml = io.open(dir .. "Bindings.xml"):read("*a")
  local calls = {}
  for body in xml:gmatch(">([^<]+)</Binding>") do calls[#calls + 1] = body end
  check("lint: the bindings only open the window and the chat", #calls == 2 and calls[1]:match("^%s*LegworkWindow_Toggle%(%)%s*$") ~= nil and calls[2]:match("^%s*LegworkChat_Toggle%(%)%s*$") ~= nil, table.concat(calls, " | "))
  -- No mock of a Classic-only global the Forever client lacks.
  check("lint: the mock has no Classic quest log or skill globals", GetQuestLogTitle == nil and GetSkillLineInfo == nil)
end

-- 41. Updates: the connector replaced the addon files, so the Guide tab says to restart; downloading
-- updates download by themselves unless switched off; the "new version" note says how to get it.
do
  local inbox = { plans = { [KEY] = { plan("p", 1000, { { id = "a", text = "A", done = { t = "manual" } } }) } },
                  legwork = { connector = "0.14.2", addonUpdated = "0.14.2" } }
  local ns = boot(char({ now = 10100, version = "0.14.1" }), inbox, {})
  ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  ns.Window.Show("plans")
  check("restart: the Guide tab says so", (LegworkWindow.hint:GetText() or ""):find("Legwork updated: quit and restart the game.", 1, true) ~= nil, LegworkWindow.hint:GetText())
  check("auto download is on by default", ns.Settings.On("autoupdate") == true and ns.Settings.On("updates") == true)
  ns.Settings.Toggle("autoupdate")
  check("and can be switched off", ns.Settings.On("autoupdate") == false and LegworkDB.settings.autoupdate == false)
  local n2 = boot(char({ now = 10101, version = "0.14.1" }), { plans = {}, legwork = { connector = "0.14.1", latest = "0.15.0" } }, {})
  n2.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("new version note says how to get it: ask the AI app", (n2.VersionNotes().update or ""):find('"update Legwork from github.com/kentarororo/legwork". Then restart the game', 1, true) ~= nil, n2.VersionNotes().update)
  check("no restart line when versions match", not n2.Restart())
end

-- 42. Every plan plays in Polestar, through its public API v1 only (a stand-in written from its docs).
local ALL_KINDS
do
  local steps = {
    { id = "acc", text = 'Pick up "Warlord\'s Command" from Warlord Goretooth', npc = "Warlord Goretooth", lvl = 55,
      wp = { m = 1418, x = 0.054, y = 0.477 }, done = { t = "quest_accepted", id = 4903 } },
    { id = "do", text = "Kill Highlord Omokk", wp = { m = 1418, x = 0.1, y = 0.2 }, done = { t = "quest_ready", id = 4903 } },
    { id = "end", text = 'Hand in "Warlord\'s Command" to Warlord Goretooth', npc = "Warlord Goretooth", done = { t = "quest_done", id = 4903 } },
    { id = "item", text = "Get Fire Plume Forged: drops from Rattlecage", done = { t = "item", id = 12345, n = 2 } },
    { id = "del", text = "Delete Old Key", done = { t = "noitem", id = 222 } },
    { id = "gear", text = "Equip Lucky Hat", done = { t = "gear", id = 333 } },
    { id = "boss", text = "Kill Drakkisath", done = { t = "boss", name = "General Drakkisath", ids = { 10363 } } },
    { id = "lvl", text = "Reach level 58", done = { t = "level", n = 58 } },
    { id = "sk", text = "Get Alchemy to 250", done = { t = "skill", name = "Alchemy", n = 250 } },
    { id = "rep", text = "Reach Friendly with Timbermaw Hold", done = { t = "rep", id = 576, n = 3000 } },
    { id = "bind", text = "Set your Hearthstone in Everlook", done = { t = "bind", name = "Everlook" } },
    { id = "zone", text = "Go to Kargath", done = { t = "zone", map = 1418, name = "Kargath" } },
    { id = "near", text = "Go to the entrance", wp = { m = 1418, x = 0.3, y = 0.4, title = "Entrance" }, done = { t = "near", m = 1418, x = 0.3, y = 0.4, r = 0.03 } },
    { id = "sell", text = "Sell your junk", npc = "Grunt", done = { t = "visit", w = "merchant", npc = 777 } },
    { id = "train", text = "Train new skills", done = { t = "visit", w = "trainer" } },
    { id = "fly", text = "Fly to Thorium Point (Searing Gorge)", done = { t = "manual" } },
    { id = "both", text = "Get both", done = { t = "all", of = { { t = "item", id = 1 }, { t = "level", n = 50 } } } },
    { id = "man", text = "Talk to Rexxar", group = true, wp = { m = 1413, x = 0.5, y = 0.5, f = "l" }, done = { t = "manual" } },
    { id = "bad", text = "Broken test", done = { t = "quest_accepted" } },
    -- #3: Forever's new zones, plain steps with a place, guide labels, hearth, flight paths, dying.
    { id = "hy", text = "Search the bone piles", wp = { m = 2482, x = 0.432, y = 0.752, title = "Bone piles" }, done = { t = "manual" } },
    { id = "hn", text = "Go to the West fel pool", wp = { m = 2482, x = 0.43, y = 0.75 }, done = { t = "near", m = 2482, x = 0.43, y = 0.75, r = 0.03 } },
    { id = "rxf", text = "RXP 54: Fly to Felwood", done = { t = "manual" } },
    { id = "hs", text = "RXP 64: Hearth to Winterspring", done = { t = "manual" } },
    { id = "fp", text = "Get the Light's Hope Chapel flight path", done = { t = "fp", name = "Light's Hope Chapel" } },
    { id = "die", text = "Die and respawn at the Spirit Healer", kind = "die", wp = { m = 1452, x = 0.6, y = 0.4, title = "Spirit Healer" }, done = { t = "near", m = 1452, x = 0.6, y = 0.4, r = 0.05 } },
    { id = "viz", text = "RXP 53: Vizzie: sell junk, restock food and water", done = { t = "manual" } },
    -- 0.24.0, the fit check: one line of a quest, with what the line is about filled in by the connector.
    { id = "ok", text = 'Kill Timbermaw Warrior in Felwood (for "Timbermaw Ally")', wp = { m = 1448, x = 0.6, y = 0.1 },
      done = { t = "objective", id = 8460, n = 2, ob = { k = "kill", id = 6185, name = "Timbermaw Warrior" } } },
    { id = "oi", text = 'Get Corrupted Soul Shard (for "Cleansing Felwood")', done = { t = "objective", id = 4101, n = 1, ob = { k = "item", id = 11515, name = "Corrupted Soul Shard" } } },
    { id = "oo", text = 'Use Dalson Outhouse (for "Mrs. Dalson\'s Diary")', done = { t = "objective", id = 5058, n = 1, ob = { k = "object", id = 175925, name = "Dalson Outhouse" } } },
    { id = "ox", text = "Do the thing for the quest", wp = { m = 1448, x = 0.5, y = 0.5 }, done = { t = "objective", id = 4101, n = 3 } },
    { id = "rn", text = "Earn Unfriendly", done = { t = "rep", id = 576, n = -3000, name = "Timbermaw Hold" } },
  }
  ALL_KINDS = steps
  local inbox = { plans = { [KEY] = { plan("Onyxia attunement", 1000, steps) } } }
  local st = char({ now = 10200, items = { [333] = { name = "Lucky Hat" } } })
  local ns = boot(st, inbox, {})
  ns.fire("ADDON_LOADED", "Legwork"); ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local p = ns.Plan.Active()
  local gid = ns.Polestar.GuideId(p)
  check("guide id: lookup/legwork/ and an opaque key, never the goal text", gid:match("^lookup/legwork/p%x%x%x%x%x%x%x%x$") ~= nil and not gid:lower():find("onyxia"), gid)
  check("guide id: the same plan gets the same id", ns.Polestar.Key("Onyxia attunement") == ns.Polestar.Key("Onyxia attunement") and ns.Polestar.Key("a") ~= ns.Polestar.Key("b"))
  local g = Polestar.guides[gid]
  check("registered at load and playing (new plan)", g ~= nil and Polestar.shown == gid, Polestar.shown)
  check("credit: Legwork's guide, not Polestar's", g.author == "Legwork" and g.category == "Legwork" and g.why:find("Legwork's GitHub", 1, true) ~= nil, g.author)
  check("title is the goal", g.title == "Onyxia attunement")
  local t = {}
  for i, s2 in ipairs(g.steps) do t[i] = s2.goals[1] end
  check("accept: quest, title from the text, NPC, level gate", t[1].t == "accept" and t[1].quest == 4903 and t[1].title == "Warlord's Command" and t[1].npcName == "Warlord Goretooth" and t[1].minLevel == 55)
  check("accept: place x100 on the live map", t[1].map == 1418 and t[1].x == 5.4 and t[1].y == 47.7 and t[1].f == nil, t[1].x)
  check("complete and turn in", t[2].t == "complete" and t[3].t == "turnin" and t[3].npcName == "Warlord Goretooth")
  check("collect with a count and a name from the text", t[4].t == "collect" and t[4].count == 2 and t[4].itemName == "Fire Plume Forged", t[4].itemName)
  do
    local cross = { id = "c", mode = "cross", text = "Travel to Kalimdor: by zeppelin", done = { t = "continent", c = 1 } }
    local dock = { id = "d", text = "Go to the dock", wp = { m = 1412, x = 0.343, y = 0.258, f = "l" }, done = { t = "near", m = 1412, x = 0.343, y = 0.258, r = 0.03, f = "l" } }
    local bare = { id = "e", text = "Say hello", done = { t = "manual" } }
    local o, ids = ns.Polestar.Steps({ id = "sea", steps = { cross, dock } })
    check("over the sea: Polestar gets the place, and draws the way there itself", #o == 1 and ids[1] == "d" and o[1].goals[1].t == "goto", #o)
    check("a crossing with no place after it stays", #ns.Polestar.Steps({ id = "sea2", steps = { cross, bare } }) == 2)
  end
  do
    local wp = { m = 1420, x = 0.6012, y = 0.5339, title = "Oliver Dwor" }
    local a = ns.Polestar.Step({ id = "b1", text = "Head north to Brill. Buy the Wooden Mallet from Oliver Dwor (60.1, 53.4).", wp = wp, done = { t = "item", id = 2493, n = 1 } }).goals[1]
    check("a step to buy something is a buy goal, with the seller", a.t == "buy" and a.item == 2493 and a.itemName == "Wooden Mallet" and a.npcName == "Oliver Dwor" and a.count == 1 and a.map == 1420, a.t)
    local b = ns.Polestar.Step({ id = "b2", text = "Get Wooden Mallet: sold by Oliver Dwor in Tirisfal Glades", wp = wp, done = { t = "item", id = 2493 } }).goals[1]
    check("so is one that says who sells it", b.t == "buy" and b.itemName == "Wooden Mallet", b.t)
  end
  check("destroy and equip (name from the game when it knows it)", t[5].t == "destroy" and t[5].itemName == "Old Key" and t[6].t == "equip" and t[6].itemName == "Lucky Hat", t[6].itemName)
  check("kill a boss by name and npc", t[7].t == "kill" and t[7].target == "General Drakkisath" and t[7].npc == 10363)
  check("level, skill", t[8].t == "level" and t[8].level == 58 and t[9].t == "skill" and t[9].skill == "Alchemy" and t[9].level == 250)
  check("rep: value to standing (Friendly = 5)", t[10].t == "rep" and t[10].standing == 5 and t[10].factionName == "Timbermaw Hold", t[10].factionName)
  check("sethome, enter, goto", t[11].t == "sethome" and t[11].location == "Everlook" and t[12].t == "enter" and t[12].location == "Kargath"
    and t[13].t == "goto" and t[13].x == 30 and t[13].text == "Entrance")
  check("vendor and trainer", t[14].t == "vendor" and t[14].npc == 777 and t[14].npcName == "Grunt" and t[15].t == "train")
  check("plain-text flight", t[16].t == "fly" and t[16].location == "Thorium Point", t[16].location)
  check("an all-of step keeps every part", #g.steps[17].goals == 2 and g.steps[17].goals[1].t == "collect" and g.steps[17].goals[2].t == "level")
  local g18 = g.steps[18].goals
  check("manual step with a place: a goto first (Polestar's arrow leads there), then the task, both in a group",
    g18[1].t == "goto" and g18[1].map == 1413 and g18[1].f == nil and g18[1].group == true and g18[2].t == "task" and g18[2].text == "Talk to Rexxar" and g18[2].group == true)
  local h = g.steps[20].goals
  check("#3: Mount Hyjal points go on the live map (no Classic frame there)", h[1].t == "goto" and h[1].map == 2482 and h[1].f == nil and h[2].t == "task", h[1].f)
  check("#3: a 'be somewhere' step in Hyjal is a live goto", t[21].t == "goto" and t[21].map == 2482 and t[21].f == nil, t[21].f)
  check("#3: 'RXP 54: Fly to Felwood' is a flight", t[22].t == "fly" and t[22].location == "Felwood", t[22].t)
  check("#3: 'RXP 64: Hearth to Winterspring' is a hearth", t[23].t == "hearth" and t[23].location == "Winterspring", t[23].t)
  check("#3: flight path step", t[24].t == "getfp" and t[24].location == "Light's Hope Chapel", t[24].t)
  check("#3: die and respawn at a place", t[25].t == "die" and t[25].map == 1452 and t[25].location == "Spirit Healer", t[25].t)
  check("#3: 'RXP 53: Vizzie: sell junk' is a vendor stop", t[26].t == "vendor", t[26].t)
  -- 0.24.0: one line of a quest plays as the goal Polestar watches for that line (quest and oi).
  check("fit: a kill objective is a kill goal on that line of the quest", t[27].t == "kill" and t[27].target == "Timbermaw Warrior" and t[27].npc == 6185 and t[27].quest == 8460 and t[27].oi == 2 and t[27].title == "Timbermaw Ally", t[27].t)
  check("fit: an item objective is a collect goal on that line", t[28].t == "collect" and t[28].item == 11515 and t[28].itemName == "Corrupted Soul Shard" and t[28].quest == 4101 and t[28].oi == 1, t[28].t)
  check("fit: an object objective is an interact goal on that line", t[29].t == "interact" and t[29].object == 175925 and t[29].objName == "Dalson Outhouse" and t[29].oi == 1, t[29].t)
  check("fit: an objective nobody could name stays a go-to and a task (a click), never a refused guide", t[30].t == "goto" and g.steps[30].goals[2].t == "task", t[30].t)
  check("fit: a reputation step uses the faction name the connector filled in", t[31].t == "rep" and t[31].factionName == "Timbermaw Hold" and t[31].standing == 3, t[31].factionName)
  check("P.Bare strips guide labels only", ns.Plan.Bare("RXP 94 + 97: Travel to X") == "Travel to X" and ns.Plan.Bare("Note: read it") == "Note: read it"
    and ns.Plan.Bare("RXP 60 (optional): Delete Y") == "Delete Y", ns.Plan.Bare("Note: read it"))
  check("a goal Polestar would refuse becomes a task", t[19].t == "task" and t[19].text == "Broken test")
  check("every step passes Polestar's checks", Polestar.check(g) == nil, Polestar.check(g))
  -- Polestar shows another guide, then the player picks the Legwork one in Polestar: Legwork follows it.
  local inbox2 = { plans = { [KEY] = { plan("a", 1000, { { id = "x", text = "X", done = { t = "manual" } } }), plan("b", 2000, { { id = "y", text = "Y", done = { t = "manual" } } }) } } }
  local n2 = boot(char({ now = 10300 }), inbox2, { seen = { [KEY] = 2000 }, active = { [KEY] = "b" } })
  n2.fire("ADDON_LOADED", "Legwork"); n2.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("a reload registers every plan again", Polestar.guides[n2.Polestar.GuideId(inbox2.plans[KEY][1])] and Polestar.guides[n2.Polestar.GuideId(inbox2.plans[KEY][2])])
  check("nothing new: Polestar keeps whatever guide it had open", Polestar.shown == nil)
  Polestar.Engine.SetGuide(n2.Polestar.GuideId({ id = "a" }))
  check("picking a Legwork guide in Polestar makes it the plan Legwork follows", n2.Plan.Active().id == "a", n2.Plan.Active().id)
  -- Polestar refuses: Legwork says why, never shows a card of its own.
  Polestar.refuse = "step 3 has no goals"
  local said = {}; print = function(m) said[#said + 1] = tostring(m) end
  local ok = n2.Polestar.Play(n2.Plan.Find("b"))
  print = say
  check("a refused guide: says why", not ok and table.concat(said, " "):find("step 3 has no goals", 1, true) ~= nil, table.concat(said, " "))
  -- Cap: only the newest 16 plans are registered at load.
  local many = {}
  for i = 1, 20 do many[i] = plan("p" .. i, i, { { id = "s", text = "S", done = { t = "manual" } } }) end
  local n3 = boot(char({ now = 10400 }), { plans = { [KEY] = many } }, { seen = { [KEY] = 99 } })
  n3.fire("ADDON_LOADED", "Legwork")
  local count2 = 0
  for _ in pairs(Polestar.guides) do count2 = count2 + 1 end
  check("at most 16 plans registered at load", count2 == 16, count2)
  -- No Polestar: guides can't play, and Legwork says to install it.
  local st4 = char({ now = 10500, polestar = false }); st4.addons = { QuestieDB = "installed", OneForAll = "installed", Legwork_Inbox = "loaded" }
  local n4 = boot(st4, inbox2, {})
  said = {}; print = function(m) said[#said + 1] = tostring(m) end
  n4.fire("ADDON_LOADED", "Legwork"); n4.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local played = n4.Polestar.Play(n4.Plan.Find("a"))
  print = say
  local all = table.concat(said, " ")
  check("without Polestar: nothing plays", not played and Polestar == nil)
  check("without Polestar: login says to install it", all:find("Polestar is missing", 1, true) ~= nil, all)
  check("without Polestar: Guide me waits", n4.Window.Guide("onyxia") == false)
  -- Installed but switched off (no API).
  local st5 = char({ now = 10600, polestar = false }); st5.addons = { QuestieDB = "installed", OneForAll = "installed", Polestar = "installed", Legwork_Inbox = "loaded" }
  local n5 = boot(st5, inbox2, {})
  check("switched off: says to turn it on", (n5.MissingLine() or ""):find("Polestar is switched off or too old", 1, true) ~= nil, n5.MissingLine())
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
  check("/lw check: Polestar API found", all:find("Polestar: API v1 found. Legwork's guides play in it.", 1, true) ~= nil, all)
  check("/lw check: OneForAll listed as missing", all:find("OneForAll - Forever is missing", 1, true) ~= nil)
end

-- 44. Maps Forever moved (Mulgore and three more): points are live ones, also there. Only a point marked
-- as a Classic one is unknown to Legwork's own distance checks, and goes to Polestar marked, which converts it.
do
  local inbox = { version = 1, plans = { [KEY] = { plan("moved", 1, {
    { id = "sell", text = "Sell your junk", wp = { m = 1412, x = 0.46, y = 0.58, title = "Vendor", f = "e" }, done = { t = "visit", w = "merchant" } },
    { id = "mul", text = "Talk to Baine", wp = { m = 1412, x = 0.47, y = 0.57, title = "Baine" }, done = { t = "manual" } },
  }) } } }
  local ns = boot(char({ now = 9995, map = 1412, x = 0.10, y = 0.10 }), inbox, {})
  ns.fire("ADDON_LOADED", "Legwork"); ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("moved map: only a Classic point is unknown", not ns.C.Unconverted({ m = 1412, f = "l" }) and not ns.C.Unconverted({ m = 1453 }) and ns.C.Unconverted({ m = 1453, f = "e" }) and not ns.C.Unconverted({ m = 1413, f = "e" }))
  local g = Polestar.guides[ns.Polestar.GuideId(ns.Plan.Active())]
  check("moved map: Polestar gets the mark on a Classic point only (#5)", g.steps[1].goals[1].map == 1412 and g.steps[1].goals[1].f == "e" and g.steps[2].goals[1].map == 1412 and g.steps[2].goals[1].f == nil)
  ns.fire("MERCHANT_SHOW")
  check("moved map: a vendor still ticks (distance unknown, not failed)", ns.Plan.Active().steps[1]._done and cur(ns).id == "mul", cur(ns).id)
end

-- 45. A guide keeps playing without a required addon, but the Guide tab says what to install.
do
  local inbox = { version = 1, plans = { [KEY] = { plan("req", 1, {
    { id = "a", text = "Talk to Thork", wp = { m = 1413, x = 0.52, y = 0.31, title = "Thork" }, done = { t = "manual" } },
  }) } } }
  local st = char({ now = 9996 }); st.addons = { QuestieDB = "installed", Polestar = "loaded", Legwork_Inbox = "loaded" }
  local ns = boot(st, inbox, {})
  ns.fire("ADDON_LOADED", "Legwork"); ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("the guide still plays in Polestar", Polestar.shown == ns.Polestar.GuideId(ns.Plan.Active()))
  ns.Window.Show("plans")
  local hint = LegworkWindow.hint:GetText() or ""
  check("Guide tab: red line names the missing addon", hint:find("Legwork needs OneForAll - Forever", 1, true) ~= nil, hint)
end

-- 45b. "Not used": the player decouples an addon from Legwork (right-click its tile, or Settings).
do
  local lines = {}
  local realPrint = print
  local function capture() lines = {}; print = function(m) lines[#lines + 1] = tostring(m) end end
  local function has(word) for _, l in ipairs(lines) do if l:find(word, 1, true) then return true end end return false end
  local function tileFor(ns, folder) for _, t in ipairs(ns.Window.Tiles()) do if t.lwAddon and t.lwAddon.folder == folder and t:IsShown() then return t end end end
  local function rowFor(ns, text) for _, r in ipairs(ns.Window.Rows()) do if r:IsShown() and (r.b:GetText() or ""):find(text, 1, true) then return r end end end
  local steps = {
    { id = "a", text = "Talk to Nafien", why = "He stands at the tunnel.", done = { t = "manual" }, wp = { m = 1447, x = 0.42, y = 0.31, title = "Nafien" }, leg = "Felwood" },
    { id = "b", text = "Buy arrows", done = { t = "manual" } },
    { id = "c", text = "Kill Darkmaster Gandling", kind = "boss", inst = "Scholomance", leg = "Scholomance", done = { t = "boss", name = "Darkmaster Gandling" } },
    { id = "d", text = "Hand in", done = { t = "manual" } },
  }
  local st = char({ now = 10200 })
  st.addons = { Legwork_Inbox = "loaded", QuestieDB = "installed", OneForAll = "installed", Polestar = "loaded", DungeonNav = "loaded", LFGForever = "loaded" }
  local ns = boot(st, { plans = { [KEY] = { plan("Scholo run", 1000, steps) } } }, {})
  capture()
  ns.fire("ADDON_LOADED", "Legwork"); ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("with Polestar used, the guide is Polestar's and Legwork's card stays away", next(Polestar.guides) ~= nil and not LegworkCard:IsShown() and ns.Arrow.Count() == 0)
  ns.Window.Show("addons")
  local tile = tileFor(ns, "Polestar")
  check("Polestar has a tile that says how to stop using it", tile ~= nil and tile.tipLines[3][1]:find("Right-click", 1, true) ~= nil)
  ns.Window.Show("plans")
  check("the Guides tab says Play in Polestar", LegworkWindow.guides.now.play.label == "Play in Polestar")
  -- Right-click: don't use Polestar.
  ns.Window.Show("addons"); capture(); tile._scripts.OnClick(tile, "RightButton")
  check("right-click sets Polestar to Not used", ns.Settings.Uses("Polestar") == false and LegworkDB.settings.unlinked.Polestar == true)
  check("and says what happens now and how to undo it", has("own step card") and has("Settings (under Setup)") and has("Sets (under Setup)"), table.concat(lines, " | "))
  check("its tile leaves My addons", tileFor(ns, "Polestar") == nil)
  check("the guide moves to Legwork's own step card", LegworkCard:IsShown() and LegworkCard.step:GetText() == "Talk to Nafien" and LegworkCard.count:GetText() == "0 / 4",
    tostring(LegworkCard.step:GetText()))
  check("the card says where", LegworkCard.where:GetText() == "Nafien, Felwood", LegworkCard.where:GetText())
  check("the arrow has the step's place", ns.Arrow.Count() == 1)
  check("no Find a group on a solo step", not LegworkCard.group:IsShown())
  ns.Window.Show("plans")
  check("but the Guides tab shows it: the dungeon is two steps away", LegworkWindow.guides.now.group:IsShown())
  check("the Guides tab says Play in Legwork", LegworkWindow.guides.now.play.label == "Play in Legwork")
  -- Guides tab lists the steps; a click ticks one.
  ns.Window.Show("plans")
  check("Guides tab lists the steps", rowFor(ns, "STEPS: Scholo run") ~= nil and rowFor(ns, "1. Talk to Nafien") ~= nil)
  check("and marks the step you're on", rowFor(ns, "1. Talk to Nafien").c:GetText():find("Now", 1, true) ~= nil)
  check("the hint says where guides play", (LegworkWindow.hint:GetText() or ""):find("Legwork's own step card", 1, true) ~= nil, LegworkWindow.hint:GetText())
  local r2 = rowFor(ns, "2. Buy arrows"); r2._scripts.OnClick(r2)
  check("a click on a step ticks it", count(ns) == "1 / 4" and cur(ns).id == "a", count(ns))
  -- Done and Skip on the card.
  LegworkCard.done._scripts.OnClick(LegworkCard.done)
  check("Done ticks the step and moves on to the boss", count(ns) == "2 / 4" and LegworkCard.step:GetText() == "Kill Darkmaster Gandling", LegworkCard.step:GetText())
  check("the boss step offers Find a group", LegworkCard.group:IsShown())
  -- Find a group opens LFG Forever through its own addon-menu entry, and names the dungeon.
  local oldMeta, opened = C_AddOns.GetAddOnMetadata, nil
  C_AddOns.GetAddOnMetadata = function(n, f) if n == "LFGForever" and f == "AddonCompartmentFunc" then return "LFGForever_OnAddonCompartmentClick" end return oldMeta(n, f) end
  _G.LFGForever_OnAddonCompartmentClick = function(_, button) opened = button end
  capture(); LegworkCard.group._scripts.OnClick(LegworkCard.group)
  check("Find a group opens LFG Forever", opened == "LeftButton" and has("look for Scholomance"), table.concat(lines, " | "))
  -- Without LFG Forever: a line for the chat box instead.
  ns.Window.StopUsing(ns.Window.Partner("LFGForever"))
  local chat; ChatFrame_OpenChat = function(t) chat = t end
  opened = nil; ns.FindGroup()
  check("LFG Forever not used: a chat line, and it isn't opened", opened == nil and chat == "LFG Scholomance", tostring(chat))
  ns.Window.UseAgain(ns.Window.Partner("LFGForever"))
  _G.LFGForever_OnAddonCompartmentClick = nil; C_AddOns.GetAddOnMetadata = oldMeta
  capture(); SlashCmdList.LEGWORK("skip")
  check("/lw skip skips the step on the card", has("skipped: Kill Darkmaster Gandling") and LegworkCard.step:GetText() == "Hand in", LegworkCard.step:GetText())
  LegworkCard.done._scripts.OnClick(LegworkCard.done)
  check("all done: the card says so", LegworkCard.step:GetText() == "All 4 steps done." and not LegworkCard.done:IsShown())
  -- The step card has its own switch.
  ns.Settings.Toggle("owncard", false)
  check("the card can be switched off", not LegworkCard:IsShown())
  ns.Settings.Toggle("owncard", true)
  check("and on again", LegworkCard:IsShown())
  -- Polestar missing no longer blocks anything.
  st.addons.Polestar = nil
  check("a missing Polestar isn't asked for", ns.MissingLine() == nil and #ns.MissingRequired() == 0, tostring(ns.MissingLine()))
  capture(); ns.CheckDeps(true)
  check("/lw check says it's the player's choice", has("Polestar: not used (your choice in Settings)") and not has("Polestar is missing"), table.concat(lines, " | "))
  st.addons.Polestar = "loaded"
  -- Settings lists every partner addon; a click brings Polestar back.
  ns.Window.Show("settings")
  for _ = 1, 12 do LegworkWindow._scripts.OnMouseWheel(LegworkWindow, -1) end
  local row = rowFor(ns, "Polestar")
  check("Settings shows Polestar as Not used", row ~= nil and row.c:GetText():find("Not used", 1, true) ~= nil, row and row.c:GetText())
  check("Questie can only be hidden", rowFor(ns, "Questie") ~= nil and rowFor(ns, "Questie").c:GetText():find("Shown", 1, true) ~= nil)
  capture(); row._scripts.OnClick(row)
  check("a click uses Polestar again", ns.Settings.Uses("Polestar") and LegworkDB.settings.unlinked.Polestar == nil and has("Polestar is used again"))
  check("and Legwork's card steps aside", not LegworkCard:IsShown() and ns.Arrow.Count() == 0)
  ns.Window.Show("addons")
  check("its tile is back", tileFor(ns, "Polestar") ~= nil)
  -- OneForAll not used: not asked for when missing. Questie's data is always needed.
  st.addons.OneForAll = nil
  check("a missing OneForAll is asked for", (ns.MissingLine() or ""):find("OneForAll", 1, true) ~= nil)
  ns.Window.StopUsing(ns.Window.Partner("OneForAll"))
  check("unless it's set to Not used", ns.MissingLine() == nil)
  ns.Window.Show("plans")
  check("then the hint names Questie alone", (LegworkWindow.hint:GetText() or ""):find("Steps come from Questie, and", 1, true) ~= nil, LegworkWindow.hint:GetText())
  ns.Window.StopUsing(ns.Window.Partner("Questie"))
  st.addons.QuestieDB = nil
  check("Questie hidden, but its data is still needed", (ns.MissingLine() or ""):find("Questie", 1, true) ~= nil)
  st.addons.QuestieDB = "installed"
  -- Dungeon Maps not used: the Sets tab stops offering to pause other map addons for it.
  ns.Window.StopUsing(ns.Window.Partner("DungeonNav"))
  ns.Window.Show("sets")
  check("Dungeon Maps not used: no take-over line on Sets", rowFor(ns, "Dungeon Maps") == nil or not (rowFor(ns, "Dungeon Maps").b:GetText() or ""):find("take over", 1, true))
  -- Legwork itself can't be decoupled.
  check("Legwork can't stop using itself", ns.Window.StopUsing({ name = "Legwork", folder = "Legwork" }) == false and ns.Settings.Uses("Legwork"))
  print = realPrint
end

-- 45c. Polestar set to Not used before login: nothing is handed to Polestar, and a new plan plays on the card.
do
  local steps = { { id = "a", text = "RXP 54: Fly to Felwood", mode = "fly", done = { t = "manual" } }, { id = "b", text = "Train", done = { t = "manual" } } }
  local st = char({ now = 10200 })
  st.addons = { Legwork_Inbox = "loaded", QuestieDB = "installed", OneForAll = "installed", Polestar = "loaded" }
  local ns = boot(st, { plans = { [KEY] = { plan("Felwood", 10000, steps) } } }, { settings = { unlinked = { Polestar = true } } })
  ns.fire("ADDON_LOADED", "Legwork"); ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  check("Not used at login: no guide is registered with Polestar", next(Polestar.guides) == nil and Polestar.shown == nil)
  check("the new plan is on Legwork's card", LegworkCard:IsShown() and LegworkCard.goal:GetText() == "Felwood" and LegworkCard.step:GetText() == "Fly to Felwood", tostring(LegworkCard.step:GetText()))
end

-- 45d. Quiet helpers (0.21.0): switches on the Settings tab, one chat line each, no windows.
do
  local lines
  local function capture() lines = {}; print = function(m) lines[#lines + 1] = tostring(m) end end
  local function has(t) for _, l in ipairs(lines) do if l:find(t, 1, true) then return true end end return false end
  local function fresh(over, inbox)
    USED, REPAIRS, QUESTS = {}, {}, {}
    local st = char(over)
    local ns = boot(st, inbox, {})
    ns.fire("ADDON_LOADED", "Legwork"); ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
    USED, REPAIRS, QUESTS = {}, {}, {}
    return ns, st
  end
  local JUNK = { [111] = { q = 0, price = 10 }, [112] = { q = 0, price = 250 }, [113] = { q = 2, price = 9999 }, [114] = { q = 0, price = 0 } }
  local BAGS = { { 6948, 1, 1 }, { 111, 5, 0 }, { 112, 1, 0 }, { 113, 1, 2 }, { 114, 1, 0, noValue = true } }

  -- The ones that act start off; the ones that only say something start on.
  local ns, st = fresh({ bags = BAGS, items = JUNK, repair = { 2550 } })
  local Set, H = ns.Settings, ns.Helpers
  check("helpers that act start off", not Set.On("selljunk") and not Set.On("repair") and not Set.On("autoquest"))
  check("helpers that only say something start on", Set.On("flighttime") and Set.On("wanted"))
  local told = 0
  for _, l in ipairs(PRINTED) do if l:find("quiet helpers that sell grey items", 1, true) then told = told + 1 end end
  check("a calm screen keeps the helpers line out of the login chat", told == 0 and LegworkDB.ui.toldHelpers == nil, told)
  capture(); ns.fire("MERCHANT_SHOW"); RUN_TIMERS()
  check("switched off: a vendor visit sells and repairs nothing", #USED == 0 and #REPAIRS == 0 and #lines == 0, #USED .. " " .. #REPAIRS)
  ns.fire("MERCHANT_CLOSED")

  -- Sell grey items: only grey, only what a vendor pays for.
  Set.Toggle("selljunk", true)
  capture(); ns.fire("MERCHANT_SHOW"); RUN_TIMERS()
  check("sells the grey items and nothing else", #USED == 2 and USED[1] == 111 and USED[2] == 112, table.concat(USED, ","))
  check("one line says what they fetched", #lines == 1 and has("sold 2 grey items for 3s."), table.concat(lines, " | "))
  ns.fire("MERCHANT_CLOSED")
  USED = {}; SHIFT = true
  capture(); ns.fire("MERCHANT_SHOW"); RUN_TIMERS()
  check("holding Shift skips it once", #USED == 0 and #lines == 0)
  SHIFT = false; ns.fire("MERCHANT_CLOSED")
  -- With the vendor's window closed the same call would use the item: never sold then.
  USED = {}
  check("nothing is sold without a vendor open", H.SellJunk() == 0 and #USED == 0)

  -- A full bag goes a few at a time, and stops when the vendor closes.
  local many = {}
  for i = 1, 20 do many[i] = { 111, 1, 0 } end
  st.bags = many
  USED = {}; capture(); ns.fire("MERCHANT_SHOW")
  check("a long list sells a few at a time", #USED == 8, #USED)
  RUN_TIMERS()
  check("and then the rest", #USED == 20 and has("sold 20 grey items for 2s."), #USED .. " " .. table.concat(lines, " | "))
  ns.fire("MERCHANT_CLOSED")
  USED = {}; capture(); ns.fire("MERCHANT_SHOW"); ns.fire("MERCHANT_CLOSED"); RUN_TIMERS()
  check("closing the vendor stops the selling", #USED == 8 and has("sold 8 grey items"), #USED .. " " .. table.concat(lines, " | "))
  -- A slot that changed since it was counted is left alone.
  USED = {}; capture(); ns.fire("MERCHANT_SHOW")
  st.bags[9] = { 113, 1, 2 }
  RUN_TIMERS()
  check("a slot that changed is not sold", #USED == 19 and has("sold 19 grey items"), #USED)
  ns.fire("MERCHANT_CLOSED")
  Set.Toggle("selljunk", false); st.bags = BAGS

  -- Repair: your own coin, and only when you have it.
  Set.Toggle("repair", true)
  capture(); ns.fire("MERCHANT_SHOW"); RUN_TIMERS()
  check("repairs with your own coin", #REPAIRS == 1 and REPAIRS[1] == "own" and has("repaired for 25s 50c."), table.concat(lines, " | "))
  ns.fire("MERCHANT_CLOSED")
  REPAIRS = {}; st.money = 100
  capture(); ns.fire("MERCHANT_SHOW"); RUN_TIMERS()
  check("not enough coin: says so and repairs nothing", #REPAIRS == 0 and has("not enough coin to repair (25s 50c)."))
  ns.fire("MERCHANT_CLOSED")
  st.money = nil; st.repair = { 0 }
  capture(); ns.fire("MERCHANT_SHOW"); RUN_TIMERS()
  check("nothing to repair: silent", #REPAIRS == 0 and #lines == 0)
  ns.fire("MERCHANT_CLOSED")
  st.repair = nil
  capture(); ns.fire("MERCHANT_SHOW"); RUN_TIMERS()
  check("a vendor who doesn't repair: silent", #REPAIRS == 0 and #lines == 0)
  ns.fire("MERCHANT_CLOSED")
  -- Both on: the repair waits for the coin from the sale.
  Set.Toggle("selljunk", true); st.repair = { 2550 }
  USED, REPAIRS = {}, {}
  capture(); ns.fire("MERCHANT_SHOW")
  check("with both on the repair waits for the sale", #USED == 2 and #REPAIRS == 0)
  RUN_TIMERS()
  check("and then repairs", #REPAIRS == 1 and has("sold 2 grey items") and has("repaired for"))
  ns.fire("MERCHANT_CLOSED")
  -- A helper that breaks says so once and the rest of Legwork carries on.
  local realCost = GetRepairAllCost
  GetRepairAllCost = function() error("boom") end
  Set.Toggle("selljunk", false)
  capture(); ns.fire("MERCHANT_SHOW"); ns.fire("MERCHANT_CLOSED"); ns.fire("MERCHANT_SHOW"); ns.fire("MERCHANT_CLOSED")
  local errs = 0
  for _, l in ipairs(lines) do if l:find("a helper stopped with an error", 1, true) then errs = errs + 1 end end
  check("a helper that breaks says so once", errs == 1, errs)
  GetRepairAllCost = realCost
  print = say

  -- Quests: only the guide's own, never a reward with a choice, never a skipped step's quest.
  local steps = {
    { id = "a", text = "Accept The First", done = { t = "quest_accepted", id = 501 } },
    { id = "b", text = "Hand in The Second", done = { t = "quest_done", id = 502 } },
    { id = "c", text = "Accept The Third", done = { t = "quest_accepted", id = 503 } },
    { id = "d", text = "Do both", done = { t = "all", of = { { t = "quest_done", id = 504 }, { t = "level", n = 60 } } } },
  }
  ns, st = fresh({ now = 20000, gt = 100 }, { plans = { [KEY] = { plan("Quests", 19000, steps) } } })
  Set, H = ns.Settings, ns.Helpers
  local acc, hand = ns.Plan.GuideQuests(ns.Plan.Active())
  check("the guide's quests are read from its steps", acc[501] and acc[502] and acc[503] and acc[504] and hand[502] and hand[504] and not hand[501])
  st.quest = { id = 501 }
  ns.fire("QUEST_DETAIL")
  check("switched off: quests are left to you", #QUESTS == 0)
  Set.Toggle("autoquest", true)
  ns.fire("QUEST_DETAIL")
  check("accepts a quest the guide lists", QUESTS[1] == "accept 501" and #QUESTS == 1, table.concat(QUESTS, ","))
  ns.fire("QUEST_DETAIL")
  check("and not twice in the same second", #QUESTS == 1)
  QUESTS = {}; st.quest = { id = 999 }
  ns.fire("QUEST_DETAIL"); ns.fire("QUEST_PROGRESS"); ns.fire("QUEST_COMPLETE")
  check("a quest the guide doesn't list is left alone", #QUESTS == 0, table.concat(QUESTS, ","))
  st.quest = { id = 501, auto = true }; st.gt = 200
  ns.fire("QUEST_DETAIL")
  check("a quest the game already accepted isn't accepted again", #QUESTS == 0)
  st.quest = { id = 502, completable = false }
  ns.fire("QUEST_PROGRESS")
  check("an unfinished quest isn't handed in", #QUESTS == 0)
  st.quest = { id = 502 }
  ns.fire("QUEST_PROGRESS"); ns.fire("QUEST_COMPLETE")
  check("hands in a finished quest of the guide", QUESTS[1] == "complete 502" and QUESTS[2] == "reward 502 0", table.concat(QUESTS, ","))
  QUESTS = {}; st.gt = 300; st.quest = { id = 502, choices = 1 }
  ns.fire("QUEST_COMPLETE")
  check("a single reward is taken", QUESTS[1] == "reward 502 1", table.concat(QUESTS, ","))
  QUESTS = {}; st.gt = 400; st.quest = { id = 502, choices = 3 }
  ns.fire("QUEST_COMPLETE")
  check("a reward with a choice is yours to pick", #QUESTS == 0)
  st.quest = { id = 501 }
  ns.fire("QUEST_PROGRESS"); ns.fire("QUEST_COMPLETE")
  check("a quest the guide only picks up isn't handed in", #QUESTS == 0)
  -- The quest giver's list: the guide's finished quest first, then its new one.
  st.gossip = { active = { { questID = 777, isComplete = true }, { questID = 502, isComplete = true } }, available = { { questID = 888 }, { questID = 501 } } }
  st.gt = 500; ns.fire("GOSSIP_SHOW")
  check("at a quest giver the guide's finished quest is opened", #QUESTS == 1 and QUESTS[1] == "pick 502", table.concat(QUESTS, ","))
  QUESTS = {}; st.gossip.active[2].isComplete = false
  st.gt = 600; ns.fire("GOSSIP_SHOW")
  check("then the guide's new quest", #QUESTS == 1 and QUESTS[1] == "offer 501", table.concat(QUESTS, ","))
  QUESTS = {}; st.gossip = { active = { { questID = 777, isComplete = true } }, available = { { questID = 888 } } }
  st.gt = 700; ns.fire("GOSSIP_SHOW")
  check("other quests at the same quest giver are left alone", #QUESTS == 0)
  SHIFT = true; st.quest = { id = 501 }; st.gt = 800
  ns.fire("QUEST_DETAIL")
  check("holding Shift lets you read the quest", #QUESTS == 0)
  SHIFT = false
  local third
  for _, s in ipairs(ns.Plan.Active().steps) do if s.id == "c" then third = s end end
  ns.Plan.Skip(ns.Plan.Active(), third)
  st.quest = { id = 503 }; st.gt = 900
  ns.fire("QUEST_DETAIL")
  check("a skipped step's quest isn't accepted", #QUESTS == 0, table.concat(QUESTS, ","))
  -- No guide playing: nothing to go by.
  ns, st = fresh({ now = 20000, gt = 100, quest = { id = 501 } }, { plans = {} })
  ns.Settings.Toggle("autoquest", true)
  ns.fire("QUEST_DETAIL"); ns.fire("GOSSIP_SHOW")
  check("with no guide nothing is accepted", #QUESTS == 0)

  -- Flight time: from your own flights, said once you take off.
  local taxi = { faction = "Horde", gt = 1000, taxiNodes = {
    { 10, "Here Camp, Zone A", 0, 1, 0.10, 0.20 }, { 11, "Far Post, Zone B", 1, 2, 0.80, 0.50 } } }
  ns, st = fresh(taxi)
  ns.fire("TAXIMAP_OPENED")
  capture(); TakeTaxiNode(2)
  check("a first flight says nothing", #lines == 0, table.concat(lines, " | "))
  st.gt = 1000 + 200; ns.fire("PLAYER_CONTROL_GAINED")
  st.gt = 5000; ns.fire("TAXIMAP_OPENED")
  capture(); TakeTaxiNode(2)
  check("the next one says how long it takes", #lines == 1 and has("flight to Far Post, Zone B: about 3 min 20 s."), table.concat(lines, " | "))
  capture()
  check("the way back borrows the time", ns.Helpers.Flight(11, 10) == 200 and has("flight to Here Camp, Zone A: about 3 min 20 s (timed the other way)."), table.concat(lines, " | "))
  ns.Settings.Toggle("flighttime", false)
  capture(); ns.Helpers.Flight(10, 11)
  check("switched off: no flight line", #lines == 0)
  check("times read well", ns.Helpers.Clock(45) == "45 s" and ns.Helpers.Clock(120) == "2 min" and ns.Helpers.Coin(12345) == "1g 23s 45c" and ns.Helpers.Coin(0) == "0c" and ns.Helpers.Coin(10000) == "1g")
  print = say

  -- Loot on your gear list: said once when it drops, and once when it comes up for a roll.
  local gear = { reports = { [KEY] = { gear = { title = "Gear upgrades", rows = { { a = "Head", b = "Lucky Hat", c = "+12%: drops in Scholomance", id = 333 }, { a = "Feet", b = "Old Boots", c = "empty slot: quest reward", id = 334 } } } } } }
  ns, st = fresh({ loot = { { item = 333, src = {} }, { item = 2589, src = {} } }, rolls = { [7] = 333, [8] = 334, [9] = 2589 }, gear = { [8] = 334 } }, gear)
  capture(); ns.fire("LOOT_OPENED")
  check("loot on the gear list is called out", #lines == 1 and has("is on your gear list (Head, +12%)."), table.concat(lines, " | "))
  capture(); ns.fire("LOOT_OPENED")
  check("and only once", #lines == 0)
  capture(); ns.fire("START_LOOT_ROLL", 7)
  check("a roll for it is called out", #lines == 1 and has("is on your gear list (Head, +12%): an upgrade for you."), table.concat(lines, " | "))
  capture(); ns.fire("START_LOOT_ROLL", 9); ns.fire("START_LOOT_ROLL", 8)
  check("other items, and one you already wear, are not", #lines == 0, table.concat(lines, " | "))
  ns.Settings.Toggle("wanted", false)
  capture(); ns.fire("START_LOOT_ROLL", 7)
  check("switched off: no loot line", #lines == 0)
  print = say

  -- The lint covers the helpers too, and none of them reaches for a call that plays the game.
  local src = io.open("../addon/Legwork/Helpers.lua"):read("*a")
  check("helpers never roll, loot, cast or move", not src:find("RollOnLoot", 1, true) and not src:find("LootSlot%(") and not src:find("ConfirmLootRoll", 1, true) and not src:find("AcceptResurrect", 1, true))
end

-- 45e. Overlaps (0.22.0): a helper steps aside when another addon does the same job, and the Sets tab
-- lists jobs done twice with a click to pause an extra one.
do
  local lines
  local function capture() lines = {}; print = function(m) lines[#lines + 1] = tostring(m) end end
  local function has(t) for _, l in ipairs(lines) do if l:find(t, 1, true) then return true end end return false end
  -- The player's other addons: { folder, title, notes }.
  local function game(list, over, inbox)
    USED, REPAIRS, QUESTS = {}, {}, {}
    local on = { Legwork = true }
    for _, a in ipairs(list) do on[a[1]] = true end
    local st = char(over)
    st.addons = { QuestieDB = "installed", OneForAll = "installed", Polestar = "loaded", Legwork_Inbox = "loaded" }
    for _, a in ipairs(list) do st.addons[a[1]] = "loaded" end
    MOCK = st
    local ns = boot(st, inbox, {})
    local all = { { "Legwork", "Legwork", "" } }
    for _, a in ipairs(list) do all[#all + 1] = a end
    local base = C_AddOns.GetAddOnInfo
    C_AddOns.GetNumAddOns = function() return #all end
    C_AddOns.GetAddOnInfo = function(n)
      for i, a in ipairs(all) do if n == i or n == a[1] then return a[1], a[2], a[3] or "", true, nil end end
      return base(n)
    end
    local baseMeta = C_AddOns.GetAddOnMetadata
    C_AddOns.GetAddOnMetadata = function(n, f)
      if f == "Notes" then for _, a in ipairs(all) do if a[1] == n then return a[3] end end return nil end
      return baseMeta(n, f)
    end
    C_AddOns.GetAddOnEnableState = function(n) return on[n] and 2 or 0 end
    C_AddOns.EnableAddOn = function(n) on[n] = true end
    C_AddOns.DisableAddOn = function(n) on[n] = false end
    capture()
    ns.fire("ADDON_LOADED", "Legwork"); ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
    USED, REPAIRS, QUESTS = {}, {}, {}
    return ns, st, on
  end
  local function settingRow(ns, key)
    ns.Window.Show("settings")
    for _ = 1, 12 do LegworkWindow._scripts.OnMouseWheel(LegworkWindow, 1) end
    for _ = 1, 8 do
      for _, r in ipairs(ns.Window.Rows()) do if r:IsShown() and r.lwRow and r.lwRow.setting == key then return r end end
      LegworkWindow._scripts.OnMouseWheel(LegworkWindow, -1)
    end
  end
  local JUNK = { [111] = { q = 0, price = 10 } }
  local BAGS = { { 6948, 1, 1 }, { 111, 5, 0 } }

  -- Nothing else loaded: nothing steps aside, nothing is listed.
  local ns = game({}, { bags = BAGS, items = JUNK })
  check("alone, no helper steps aside", ns.Overlap.Rival("selljunk") == nil and ns.Overlap.Rival("flighttime") == nil and #ns.Overlap.List() == 0)
  print = say

  -- Leatrix Plus with its own selling and flight times on, its repairing off.
  LeaPlusDB = { AutoSellJunk = "On", AutoRepairGear = "Off", ShowFlightTimes = "On", AutomateQuests = "Off" }
  local st, on
  ns, st, on = game({ { "Leatrix_Plus", "Leatrix Plus", "curseforge.com/wow/addons/leatrix-plus" } }, { bags = BAGS, items = JUNK, repair = { 2550 } })
  local Set, O, H = ns.Settings, ns.Overlap, ns.Helpers
  check("Leatrix Plus sells junk: Legwork's switch would step aside", O.Rival("selljunk") == "Leatrix Plus")
  check("its repairing is off there: Legwork's is free to run", O.Rival("repair") == nil and O.Rival("autoquest") == nil)
  check("its flight times are on: Legwork's flight line steps aside", O.Rival("flighttime") == "Leatrix Plus" and not H.Active("flighttime"))
  check("one addon and a paused helper is no overlap", #O.List() == 0)
  Set.Toggle("selljunk", true); Set.Toggle("repair", true)
  capture(); ns.fire("MERCHANT_SHOW"); RUN_TIMERS(); ns.fire("MERCHANT_CLOSED")
  check("at a vendor Legwork repairs but leaves the selling to Leatrix Plus", #USED == 0 and #REPAIRS == 1 and not has("sold"), #USED .. " " .. #REPAIRS)
  local row = settingRow(ns, "selljunk")
  check("Settings says who does it", row ~= nil and row.c:GetText():find("Paused", 1, true) ~= nil and row.b:GetText():find("(Leatrix Plus does it)", 1, true) ~= nil, row and row.b:GetText())
  capture(); row._scripts.OnClick(row)
  check("a click runs Legwork's anyway", Set.Forced("selljunk") and H.Active("selljunk") and has("next to Leatrix Plus"))
  row = settingRow(ns, "selljunk")
  check("and the line says so", row.c:GetText():find("On anyway", 1, true) ~= nil, row.c:GetText())
  local both = O.List()
  check("running both is listed as an overlap", #both == 1 and both[1].legwork == true and O.Line(both[1]) == "2 addons sell grey items: Legwork, Leatrix Plus", both[1] and O.Line(both[1]))
  ns.Window.Show("sets")
  local same
  for _, r in ipairs(ns.Window.Rows()) do if r:IsShown() and r.lwRow and r.lwRow.overlap == "sell" then same = r end end
  check("the Sets tab won't switch a big addon off for one option", same ~= nil and same.c:GetText() == "" and rawget(same, "onClick") == nil and same.tipLines[2][1]:find("Legwork won't switch a whole one off", 1, true) ~= nil, same and same.c:GetText())
  capture(); ns.fire("MERCHANT_SHOW"); RUN_TIMERS(); ns.fire("MERCHANT_CLOSED")
  check("forced on, Legwork sells too", #USED == 1)
  row = settingRow(ns, "selljunk"); row._scripts.OnClick(row)
  check("the next click switches it off", not Set.On("selljunk") and not Set.Forced("selljunk"))
  row = settingRow(ns, "selljunk"); capture(); row._scripts.OnClick(row)
  check("switching it on again says it's paused", Set.On("selljunk") and not H.Active("selljunk") and has("Leatrix Plus already does this"))
  LeaPlusDB.AutoSellJunk = "Off"
  check("Leatrix's option switched off there: Legwork's runs again", H.Active("selljunk"))
  Set.Toggle("yield", false)
  LeaPlusDB.AutoSellJunk = "On"
  check("Step aside switched off: helpers run whatever is loaded", H.Active("selljunk") and O.Rival("flighttime") == nil and #O.List() == 0)
  print = say

  -- Three flight timers: said once at login, listed on Sets, pruned one click at a time.
  LeaPlusDB = { ShowFlightTimes = "On" }
  ns, st, on = game({
    { "Leatrix_Plus", "Leatrix Plus", "curseforge.com/wow/addons/leatrix-plus" },
    { "ForeverFlightTime", "Forever Flight Times", "Records flight time from source to destination" },
    { "FlightClock", "|cff00ccffFlight Clock|r", "Flight timer for WoW: Forever, with a landing countdown" },
    { "AutoForever", "Auto Forever", "Auto Quest Accept/Hand in, Repair, And Vendor Grays" },
    { "BigWigs", "BigWigs", "Boss encounter warnings" }, { "DBM-Core", "Deadly Boss Mods", "" },
    { "Questie", "Questie", "A standalone Classic QuestHelper" }, { "Auctionator", "Auctionator", "Auction house scanning and posting" } })
  Set, O, H = ns.Settings, ns.Overlap, ns.Helpers
  local list = O.List()
  local byKey = {}
  for _, e in ipairs(list) do byKey[e.kind.key] = e end
  check("three addons showing flight times are found", byKey.flight ~= nil and O.Line(byKey.flight) == "3 addons show flight times: Flight Clock, Forever Flight Times, Leatrix Plus", byKey.flight and O.Line(byKey.flight))
  check("two boss mods are found", byKey.boss ~= nil and O.Line(byKey.boss) == "2 addons give boss warnings: BigWigs, Deadly Boss Mods")
  check("one addon doing a job, and addons that do none, are not listed", byKey.sell == nil and byKey.quests == nil and #list == 2, #list)
  check("an addon is read from what it says about itself", O.Rival("autoquest") == "Auto Forever" and O.Rival("selljunk") == "Auto Forever" and O.Rival("repair") == "Auto Forever")
  check("login says each overlap once", has("3 addons show flight times: Flight Clock, Forever Flight Times, Leatrix Plus. Sets (under Setup)") and has("2 addons give boss warnings"), table.concat(lines, " | "))
  capture(); check("and not again while nothing changed", O.Announce() == 0 and #lines == 0)
  capture(); ns.CheckDeps(true)
  check("/lw check lists overlaps and paused helpers", has("3 addons show flight times") and has("Legwork's switch to show flight times is paused: Flight Clock does it."), table.concat(lines, " | "))
  ns.Window.Show("sets")
  local function sameRow(key) for _, r in ipairs(ns.Window.Rows()) do if r:IsShown() and r.lwRow and r.lwRow.overlap == key then return r end end end
  local fr = sameRow("flight")
  check("Sets offers to pause an extra flight timer", fr ~= nil and fr.b:GetText():find("3 addons show flight times.|r Pause Forever Flight Times?", 1, true) ~= nil and fr.c:GetText():find("Pause", 1, true) ~= nil, fr and fr.b:GetText())
  local r0 = RELOADS
  capture(); fr._scripts.OnClick(fr)
  check("a click switches it off for this character, with no reload by itself", on.ForeverFlightTime == false and RELOADS == r0 and has("Forever Flight Times is switched off"))
  check("and remembers it for Resume", LegworkDB.pausedMaps[KEY][1] == "ForeverFlightTime")
  fr = sameRow("flight")
  check("then offers the next one", fr ~= nil and fr.b:GetText():find("2 addons show flight times.|r Pause Flight Clock?", 1, true) ~= nil and fr.tipLines[2][1]:find("Flight Clock, Leatrix Plus", 1, true) ~= nil, fr and fr.b:GetText())
  fr._scripts.OnClick(fr)
  check("down to one, the line is gone", sameRow("flight") == nil and on.FlightClock == false and on.Leatrix_Plus == true)
  check("Legwork's own flight line stays aside for the one that's left", O.Rival("flighttime") == "Leatrix Plus")
  local br = sameRow("boss")
  check("boss mods get the same offer", br ~= nil and br.b:GetText():find("Pause Deadly Boss Mods?", 1, true) ~= nil, br and br.b:GetText())
  print = say

  -- Addons Legwork comes with are never the one it offers to pause.
  ns = game({ { "Polestar", "Polestar", "Guides" }, { "RXPGuides", "RestedXP Guides", "Leveling guides" }, { "TomTom", "TomTom", "A waypoint arrow" },
    { "FlightMapPlus", "Flight Map Plus", "Shows all flight paths on a bigger flight map" }, { "TaxiLines", "Taxi Lines", "Draws your known flight paths" } })
  O = ns.Overlap
  local g2
  for _, e in ipairs(O.List()) do if e.kind.key == "guides" then g2 = e end end
  check("two guide addons are found, Polestar first", g2 ~= nil and O.Line(g2) == "2 addons show a step-by-step guide: Polestar, RestedXP Guides", g2 and O.Line(g2))
  check("the extra one is RestedXP, never Polestar", g2 ~= nil and O.Extra(g2) ~= nil and O.Extra(g2).folder == "RXPGuides")
  local fm
  for _, e in ipairs(O.List()) do if e.kind.key == "flightmap" then fm = e end end
  check("two flight map addons are found by what they say", fm ~= nil and #O.Names(fm) == 2, fm and O.Line(fm))
  print = say
  LeaPlusDB = nil

  -- 45f. PathLab (0.23.0): one arrow and one route. Legwork uses PathLab's public API and reads its options;
  -- it never writes them.
  print = say
  local CALLS
  local function pathlab(version)
    CALLS = {}
    PathlabAPI = { version = version or 3,
      SetGoal = function(m, x, y, title, o) CALLS[#CALLS + 1] = { "set", m, x, y, title, o }; return true, 40 + #CALLS end,
      ClearGoal = function(id) CALLS[#CALLS + 1] = { "clear", id }; return true end }
  end
  local function calls(kind) local n = 0; for _, c in ipairs(CALLS) do if c[1] == kind then n = n + 1 end end return n end
  local ROUTE = {
    { id = "a", text = "Talk to Nafien", done = { t = "manual" }, wp = { m = 1447, x = 0.42, y = 0.31, title = "Nafien" }, leg = "Felwood" },
    { id = "b", text = "Buy arrows", done = { t = "manual" } },
    { id = "c", text = "Talk to Salfa", done = { t = "manual" }, wp = { m = 1447, x = 0.6, y = 0.1, title = "Salfa" } },
  }
  local PL = { "Pathlab", "PathLab", "Finds the way and draws it on your maps." }
  local PS = { "Polestar", "Polestar", "Guides" }
  local inbox = function() return { plans = { [KEY] = { plan("Felwood run", 1000, ROUTE) } } } end

  -- Polestar plays the guide: PathLab follows Polestar by itself, so Legwork hands it nothing.
  PathlabOptions = nil; pathlab()
  ns = game({ PS, PL }, { now = 10200, map = 1447, x = 0.5, y = 0.5 }, inbox())
  local R = ns.Route
  ns.Arrow.Update()
  check("Polestar plays the guide: Legwork hands PathLab nothing", #CALLS == 0 and not R.Wanted() and not R.Active())
  check("both draw the way to the step, by default: Legwork knows and says nothing", R.Both() and not has("both draw") and not has("Two routes"), table.concat(lines, " | "))
  check("and that pair is not offered for pausing", #ns.Overlap.List() == 0, #ns.Overlap.List())
  capture(); SlashCmdList.LEGWORK("check")
  check("/lw check says who draws the way", has("Two routes to your guide's step: the proper way and the learned shortcut"), table.concat(lines, " | "))
  local asked = {}
  SLASH_POLESTAR1 = "/polestar"; SlashCmdList.POLESTAR = function(t) asked[#asked + 1] = "polestar:" .. tostring(t) end
  SLASH_PATHLABROUTE1 = "/pathlab"; SlashCmdList.PATHLABROUTE = function(t) asked[#asked + 1] = "pathlab:" .. tostring(t) end
  ns.Window.Show("sets")
  local function row(key) for _, r in ipairs(ns.Window.Rows()) do if r:IsShown() and r.lwRow and r.lwRow.overlap == key then return r end end end
  check("Sets has one line for it", row("route2") ~= nil and row("route2").b:GetText():find("Two routes: the proper way and the learned shortcut", 1, true) ~= nil and row("route1") == nil)
  capture(); row("route2")._scripts.OnClick(row("route2"))
  check("PathLab hasn't saved its options yet: Legwork makes none for it", PathlabOptions == nil and has("hasn't saved its options yet") and not ns.Settings.On("oneroute"), table.concat(lines, " | "))
  -- The player turned PathLab's "Follow guides" off: one line, by itself.
  PathlabOptions = { guides = false }
  check("PathLab no longer follows guides: one line", not R.Both())
  PathlabOptions = { world = false, minimap = false }
  check("PathLab draws no line: one line", not R.Both())
  PathlabOptions = { world = false }
  check("a line on the minimap alone still counts", R.Both())
  PathlabOptions = nil
  ns.Window.Show("addons")
  local tile
  for _, t in ipairs(ns.Window.Tiles()) do if t.lwAddon and t.lwAddon.folder == "Pathlab" and t:IsShown() then tile = t end end
  check("PathLab has a tile in My addons", tile ~= nil and tile.lwAddon.bundled == true)
  SLASH_POLESTAR1, SlashCmdList.POLESTAR, SLASH_PATHLABROUTE1, SlashCmdList.PATHLABROUTE = nil, nil, nil, nil
  print = say

  -- The default (0.29.2): both draw the way. PathLab's options stay as they are; one click in Sets keeps one line.
  local function keys(t) local out = {}; for k in pairs(t) do out[#out + 1] = k end table.sort(out); return table.concat(out, ",") end
  PathlabOptions = { panel = true }; pathlab()
  ns = game({ PS, PL }, { now = 10200, map = 1447, x = 0.5, y = 0.5 }, inbox())
  R = ns.Route
  check("by default PathLab follows the guide Polestar plays, and Legwork sets only that its setup window is done", R.Both() and not R.Ours() and keys(PathlabOptions) == "featureForm,panel,setupForm", keys(PathlabOptions))
  check("and hands PathLab nothing", #CALLS == 0)
  asked = {}
  SLASH_POLESTAR1 = "/polestar"; SlashCmdList.POLESTAR = function(t) asked[#asked + 1] = "polestar:" .. tostring(t) end
  ns.Window.Show("sets")
  capture(); row("route2")._scripts.OnClick(row("route2"))
  check("Show one: PathLab stops following, Polestar isn't touched", PathlabOptions.guides == false and ns.Settings.On("oneroute") and R.Ours() and #asked == 0
    and has("only the proper way to your step now"), table.concat(lines, " | "))
  check("that one option is all Legwork adds", keys(PathlabOptions) == "featureForm,guides,panel,setupForm" and PathlabOptions.panel == true, keys(PathlabOptions))
  capture(); SlashCmdList.LEGWORK("check")
  check("/lw check says who draws the way and where the switch is", has("One route to your guide's step: the proper way") and has("Settings: Only one route to my step"), table.concat(lines, " | "))
  check("Sets offers both again", row("route1") ~= nil and row("route2") == nil)
  capture(); row("route1")._scripts.OnClick(row("route1"))
  check("Show both: PathLab's option is put back", PathlabOptions.guides == nil and not ns.Settings.On("oneroute") and row("route2") ~= nil and #asked == 0)
  -- Legwork's own switch.
  ns.Settings.Toggle("oneroute", true)
  check("the switch on: one line", PathlabOptions.guides == false and R.Ours())
  -- The player ticks Follow guides in PathLab itself: theirs, and left alone from then on.
  PathlabOptions.guides = true
  check("a choice made in PathLab is left alone", R.Sync() == nil and PathlabOptions.guides == true and R.Both())
  PathlabOptions.guides = false; LegworkDB.ui.pathlabGuides = "legwork"
  -- Polestar set to Not used: the reason is gone, so PathLab's option goes back; used again, off again.
  ns.Settings.Use("Polestar", false)
  check("without Polestar the option is put back", PathlabOptions.guides == nil and not R.Ours())
  ns.Settings.Use("Polestar", true)
  check("with Polestar again it is off again", PathlabOptions.guides == false and R.Ours())
  SLASH_POLESTAR1, SlashCmdList.POLESTAR = nil, nil
  print = say
  -- Left alone: a player who chose before Legwork came, the switch off, PathLab not used.
  PathlabOptions = { guides = true }; pathlab()
  ns = game({ PS, PL }, {}, inbox())
  check("Follow guides ticked by the player before login is never changed", PathlabOptions.guides == true and ns.Route.Both(), table.concat(lines, " | "))
  print = say
  PathlabOptions = { guides = false }; pathlab()
  ns = game({ PS, PL }, {}, inbox())
  check("unticked by the player: Legwork never ticks it", PathlabOptions.guides == false and not ns.Route.Ours())
  print = say
  -- Up to 0.29.1 Legwork kept one line by default: what it switched off comes back by itself, said once.
  do
    PathlabOptions = { guides = false }; pathlab()
    ns = game({ PS, PL }, {}, inbox())
    LegworkDB.ui.pathlabGuides = "legwork"
    capture(); ns.Route.Login()
    check("0.29.2: PathLab's line is back after the update, with one chat line", PathlabOptions.guides == nil and ns.Route.Both() and #lines == 1 and has("next to the proper way"), table.concat(lines, " | "))
    capture(); ns.Route.Login()
    check("and it is said once", #lines == 0)
  end
  print = say
  PathlabOptions = {}; pathlab()
  ns = game({ PS }, {}, inbox())
  check("PathLab not loaded: its options are left alone", PathlabOptions.guides == nil)
  print = say

  -- Polestar set to Not used: Legwork's own arrow points at the step, and the same place goes to PathLab.
  PathlabOptions = nil
  pathlab()
  ns = game({ PS, PL }, { now = 10200, map = 1447, x = 0.5, y = 0.5 }, inbox())
  R = ns.Route
  ns.Settings.Use("Polestar", false); ns.UI.Refresh(); ns.Arrow.Update()
  local c1 = CALLS[1]
  check("without Polestar, the step's place goes to PathLab", #CALLS == 1 and c1[1] == "set" and c1[2] == 1447 and c1[3] == 0.42 and c1[4] == 0.31 and c1[5] == "Nafien",
    #CALLS .. " " .. tostring(c1 and c1[5]))
  check("as Legwork's own goal, kept until Legwork takes it back", c1[6].owner == "Legwork" and c1[6].hold == true and R.Active())
  check("one line without Polestar", not R.Both())
  ns.Arrow.Update(); ns.Arrow.Update()
  check("the same place is handed over once", #CALLS == 1)
  check("PathLab's arrow sits on its icon: Legwork's arrow stays", LegworkArrow:IsShown())
  PathlabOptions = { arrowPlace = "free" }
  ns.Arrow.Update()
  check("PathLab shows its own arrow: Legwork's hides, the route stays", not LegworkArrow:IsShown() and R.Active() and #CALLS == 1)
  PathlabOptions = nil
  ns.Arrow.Update()
  check("and comes back with it", LegworkArrow:IsShown())
  -- The step changes: the old goal is taken back; a step with no place leaves PathLab with nothing.
  LegworkCard.done._scripts.OnClick(LegworkCard.done); ns.Arrow.Update()
  check("a step with no place takes the goal back", #CALLS == 2 and CALLS[2][1] == "clear" and CALLS[2][2] == 41 and not R.Active(), #CALLS)
  LegworkCard.done._scripts.OnClick(LegworkCard.done); ns.Arrow.Update()
  check("the next place is handed over", #CALLS == 3 and CALLS[3][1] == "set" and CALLS[3][5] == "Salfa" and R.Active(), #CALLS)
  -- Its own switch.
  ns.Settings.Toggle("pathlab", false); ns.Arrow.Update()
  check("the switch takes the goal back and hands nothing more", #CALLS == 4 and CALLS[4][1] == "clear" and CALLS[4][2] == 43 and not R.Active(), #CALLS)
  ns.Arrow.Update()
  check("and stays off", #CALLS == 4)
  ns.Settings.Toggle("pathlab", true); ns.Arrow.Update()
  check("switched on again: handed over again", #CALLS == 5 and CALLS[5][1] == "set")
  -- PathLab switched off in its own options, set to Not used, or with an API Legwork doesn't know.
  PathlabOptions = { enabled = false }; ns.Arrow.Update()
  check("PathLab switched off in its own options: nothing is handed over", calls("set") == 3 and not R.Active())
  PathlabOptions = nil; ns.Arrow.Update()
  check("back on: handed over", calls("set") == 4 and R.Active())
  ns.Settings.Use("Pathlab", false); ns.Arrow.Update()
  check("PathLab set to Not used: its goal is taken back", not R.Active() and calls("set") == 4 and LegworkArrow:IsShown())
  ns.Settings.Use("Pathlab", true)
  pathlab(2); ns.Arrow.Update()
  check("an older PathLab API is left alone", #CALLS == 0 and R.API() == nil and LegworkArrow:IsShown())
  pathlab(); PathlabAPI.SetGoal = function() error("boom") end
  local okHand = pcall(ns.Arrow.Update)
  check("an error inside PathLab doesn't reach the player", okHand and not R.Active() and LegworkArrow:IsShown())
  capture(); SlashCmdList.LEGWORK("check"); print = say
  check("/lw check says who draws the way", has("PathLab draws the way to the step on Legwork's card."), table.concat(lines, " | "))
  check("Legwork never wrote a PathLab option", PathlabOptions == nil)
  -- Polestar used again: Legwork's goal is taken back, PathLab follows Polestar by itself.
  pathlab(); ns.Arrow.Update()
  check("a place PathLab said no to isn't offered again at once", #CALLS == 0 and not R.Active())
  MOCK.gt = GetTime() + 20; ns.Arrow.Update()
  check("but it is a little later (PathLab's data may not be ready at login)", #CALLS == 1 and R.Active())
  ns.Settings.Use("Polestar", true); ns.UI.Refresh(); ns.Arrow.Update()
  check("Polestar used again: Legwork takes its goal back", not R.Active() and CALLS[#CALLS][1] == "clear")

  -- Two addons that find the way: PathLab is the one Legwork comes with, so the other is offered.
  pathlab()
  ns = game({ PS, PL, { "ShortestPathForever", "ShortestPath Forever", "Shortest path to your waypoint." } }, {})
  local e = ns.Overlap.List()[1]
  check("two pathfinders are an overlap, and PathLab is kept", e ~= nil and e.kind.key == "route" and ns.Overlap.Extra(e).folder == "ShortestPathForever"
    and ns.Overlap.Line(e) == "2 addons find the way and draw it on your map: PathLab, ShortestPath Forever", e and ns.Overlap.Line(e))
  print = say
  PathlabAPI, PathlabOptions = nil, nil

  -- 45g. The setup (0.24.0): one install, one owner per job. Legwork answers "who does what" for each
  -- situation, and nothing is done twice out of the box.
  local DN = { "DungeonNav", "Dungeon Maps Navigation", "Dungeon maps with boss locations." }
  local LF = { "LFGForever", "LFG Forever", "Group finder for dungeons and raids." }
  local OFA = { "OneForAll", "OneForAll", "All-in-one WoW Forever companion: dungeons, quests, loot, item sets and quality of life helpers." }
  local QDB = { "QuestieDB", "QuestieDB", "Questie Database Addon" }
  local KIT = { PS, PL, DN, LF, OFA, QDB }
  local function who(ns)
    local t = {}
    for _, w in ipairs(ns.Setup.Who()) do t[w.job] = w.who end
    return t
  end
  -- A: everything Legwork comes with, nothing else, a player who never touched a setting.
  PathlabOptions = { panel = true }; OneForAllDB = nil; pathlab()
  ns = game(KIT, {}, inbox())
  local w = who(ns)
  check("out of the box: Polestar shows the steps, points the arrow, and PathLab draws the route with it", w["Guide steps"] == "Polestar" and w["Arrow to your step"] == "Polestar" and w["Route on your map"] == "Polestar and PathLab", ns.Setup.Lines()[3])
  check("out of the box: PathLab follows the guide by itself, and Legwork handed it nothing", PathlabOptions.guides == nil and #CALLS == 0)
  check("out of the box: Dungeon Maps does the dungeons and LFG Forever the groups", w["Maps inside dungeons"] == "Dungeon Maps Navigation" and w["Find a group"] == "LFG Forever")
  check("out of the box: OneForAll shows flight times, so Legwork's own line is paused", w["Show flight times"] == "OneForAll" and not ns.Helpers.Active("flighttime"), w["Show flight times"])
  check("out of the box: nobody sells, repairs or takes quests for you until you ask", w["Sell grey items"] == "nobody" and w["Repair at vendors"] == "nobody" and w["Accept and hand in quests"] == "nobody", w["Sell grey items"])
  check("out of the box: no job is done twice", #ns.Overlap.List() == 0, ns.Overlap.List()[1] and ns.Overlap.Line(ns.Overlap.List()[1]))
  capture(); SlashCmdList.LEGWORK("check"); print = say
  check("/lw check lists who does what", has("Who does what: Guide steps: Polestar; Arrow to your step: Polestar; Route on your map: Polestar and PathLab (the proper way and the learned shortcut); Maps inside dungeons: Dungeon Maps Navigation (M opens the map); Find a group: LFG Forever;"), table.concat(lines, " | "))
  ns.Snapshot.Take()
  local su = LegworkDB.chars[KEY].setup
  check("the snapshot carries the setup for the AI app", su ~= nil and su.who[1].job == "Guide steps" and su.who[1].who == "Polestar" and su.addons.Polestar == "loaded" and #su.twice == 0)
  -- OneForAll's own switches are read: its flight times off, and Legwork's line is back.
  OneForAllDB = { qol = { flightTimes = false, sellJunk = true } }; ns.Overlap.Reset()
  w = who(ns)
  check("OneForAll's flight times switched off: Legwork says them", w["Show flight times"] == "Legwork")
  check("OneForAll sells your greys: Legwork's own switch stays out of it even when on", ns.Settings.Toggle("selljunk", true) and not ns.Helpers.Active("selljunk") and who(ns)["Sell grey items"] == "OneForAll")
  OneForAllDB = nil
  -- B: Polestar set to Not used: Legwork's card and arrow, PathLab draws the way.
  PathlabOptions = { panel = true }; pathlab()
  ns = game(KIT, {}, inbox())
  ns.Settings.Use("Polestar", false); ns.UI.Refresh(); ns.Arrow.Update()
  w = who(ns)
  check("Polestar not used: Legwork's card, Legwork's arrow, PathLab's route", w["Guide steps"] == "Legwork's step card" and w["Arrow to your step"] == "Legwork" and w["Route on your map"] == "PathLab", ns.Setup.Lines()[3])
  check("Polestar not used: PathLab follows guides again (Legwork put its option back)", PathlabOptions.guides == nil)
  -- C: neither Polestar nor PathLab.
  ns.Settings.Use("Pathlab", false); ns.UI.Refresh(); ns.Arrow.Update()
  w = who(ns)
  check("no Polestar, no PathLab: Legwork's arrow alone, no route", w["Arrow to your step"] == "Legwork" and w["Route on your map"] == "nobody")
  ns.Settings.Use("LFGForever", false); ns.Settings.Use("DungeonNav", false)
  w = who(ns)
  check("LFG Forever and Dungeon Maps not used: a chat line for groups, no dungeon map", w["Find a group"] == "a line in your chat box" and w["Maps inside dungeons"] == "nobody")
  check("still nothing done twice", #ns.Overlap.List() == 0)
  -- C2: calm off, Polestar in its Full Mode: it sells, repairs and takes quests itself, and Legwork says so.
  PathlabOptions = { panel = true }; pathlab(); PolestarDB = { settings = { qol = { autoRepair = false } } }
  ns = game(KIT, {}, inbox())
  w = who(ns)
  check("Polestar in Full Mode sells greys; a job switched off in it isn't counted", w["Sell grey items"] == "Polestar" and w["Repair at vendors"] == "nobody", tostring(w["Sell grey items"]) .. " / " .. tostring(w["Repair at vendors"]))
  check("Polestar and OneForAll both time flights in Full Mode: listed", ns.Overlap.List()[1] ~= nil and ns.Overlap.List()[1].kind.key == "flight")
  PolestarDB.settings.ui = { mode = "lite" }
  check("in Lite Mode nothing is done twice", #ns.Overlap.List() == 0 and who(ns)["Sell grey items"] == "nobody")
  PolestarDB = nil
  -- D: a player with their own extras: each job still has one owner, and the extra is listed.
  PathlabOptions = { panel = true }; pathlab(); LeaPlusDB = { AutoSellJunk = "On" }
  ns = game({ PS, PL, DN, LF, OFA, QDB, { "Leatrix_Plus", "Leatrix Plus", "Quality of life" }, { "Questie", "Questie", "The Classic Quest Helper" } }, {}, inbox())
  w = who(ns)
  check("Leatrix Plus sells greys: it owns that job", w["Sell grey items"] == "Leatrix Plus")
  local pins
  for _, e2 in ipairs(ns.Overlap.List()) do if e2.kind.key == "questpins" then pins = e2 end end
  check("Questie and OneForAll both pin quest givers: listed, and Questie is the one offered", pins ~= nil and ns.Overlap.Extra(pins).folder == "Questie", pins and ns.Overlap.Line(pins))
  LeaPlusDB = nil
  -- E: nothing but Legwork: the guide has no player yet, and the line says how it gets one.
  PathlabOptions = nil; PathlabAPI = nil
  do
    local st = char({ polestar = false })
    st.addons = { Legwork_Inbox = "loaded" }
    MOCK = st
    local n2 = boot(st, inbox(), {})
    n2.fire("ADDON_LOADED", "Legwork"); n2.fire("PLAYER_LOGIN"); RUN_TIMERS()
    local w2 = who(n2)
    check("nothing installed yet: nobody plays the guide", w2["Guide steps"] == "nobody" and w2["Find a group"] == "a line in your chat box", n2.Setup.Lines()[1] .. " / " .. tostring(w2["Find a group"]))
    check("and Legwork says its AI app puts the addons in", n2.MissingLine():find("Open your AI app once and Legwork puts them in for you", 1, true) ~= nil, n2.MissingLine())
  end

  -- 45h. Settings the player asked their AI app for: applied once at the next load, said in one line.
  PathlabOptions = { panel = true }; pathlab()
  local box = inbox()
  box.settings = { id = 7001, set = { selljunk = true, minimap = false, nosuch = true, repair = "yes" }, use = { Polestar = false, QuestieDB = false, Legwork = false }, role = "tank" }
  ns = game(KIT, {}, box)
  check("asked through the AI app: switches set", ns.Settings.On("selljunk") and not ns.Settings.On("minimap") and not ns.Settings.On("repair"))
  check("asked through the AI app: an addon set to Not used before plans go to Polestar", ns.OwnGuide() and Polestar.shown == nil, tostring(Polestar.shown))
  check("the quest data and Legwork itself can't be set to Not used, an unknown switch is ignored", ns.Settings.Uses("QuestieDB") and ns.Settings.Uses("Legwork") and LegworkDB.settings.nosuch == nil)
  check("asked through the AI app: the gear role", ns.Settings.Role() == "tank")
  check("one line says what changed", has("changed 4 settings for you: Gear role: Tank; Minimap button: off; Polestar: not used; Sell grey items at vendors: on."), table.concat(lines, " | "))
  check("the snapshot says the batch was applied", ns.Setup.Snapshot().applied == 7001)
  -- The same batch again (the inbox isn't rewritten until the next save): nothing happens, and a
  -- setting the player changed back in game stays as they set it.
  ns.Settings.Toggle("selljunk", false)
  capture(); check("the same batch is applied once", ns.Setup.Apply() == nil and not ns.Settings.On("selljunk"))
  print = say
  PathlabAPI, PathlabOptions, OneForAllDB = nil, nil, nil
end

-- 45i. The first dungeon (0.24.1): Dungeon Maps' overlay map is off until you find its key, so a new
-- player sees nothing. Legwork asks for it once with the addon's own chat command and names the keys.
do
  local lines
  local function capture() lines = {}; print = function(m) lines[#lines + 1] = tostring(m) end end
  local function has(t) for _, l in ipairs(lines) do if l:find(t, 1, true) then return true end end return false end
  local asked
  local function dnav(db)
    asked = {}
    DungeonNavDB = db or {}
    DungeonNavData = { [329] = { name = "Stratholme" }, [999] = { name = "New place", stub = true } }
  end
  local function command() -- Dungeon Maps' own chat command (a login builds the command table anew)
    SLASH_DUNGEONNAV1 = "/dnav"
    SlashCmdList.DUNGEONNAV = function(t)
      asked[#asked + 1] = t
      if t == "overlay" then
        DungeonNavDB.overlay = DungeonNavDB.overlay or { on = false }
        DungeonNavDB.overlay.on = not DungeonNavDB.overlay.on
      end
    end
  end
  local function play(over, saved)
    local st = char(over)
    st.addons = { QuestieDB = "installed", OneForAll = "installed", Polestar = "loaded", Legwork_Inbox = "loaded", DungeonNav = "loaded" }
    for k, v in pairs((over or {}).addons or {}) do st.addons[k] = v end
    MOCK = st
    local ns = boot(st, nil, saved or { settings = { calm = false } })
    ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
    if st.addons.DungeonNav == "loaded" then command() end
    return ns
  end
  local function arrive(ns, e) capture(); ns.fire(e or "PLAYER_ENTERING_WORLD"); RUN_TIMERS(); print = say end
  C_Navigation = { GetFrame = function() end }

  -- A: out in the world nothing happens.
  dnav()
  local ns = play()
  arrive(ns)
  check("first dungeon: nothing is asked out in the world", #asked == 0 and LegworkDB.ui.dungeonMap == nil)
  -- B: walking into Stratholme switches the overlay on, once, and says the keys.
  MOCK.instance, MOCK.instanceId = "Stratholme", 329
  arrive(ns)
  check("first dungeon: Legwork asks Dungeon Maps for its overlay with the addon's own command", #asked == 1 and asked[1] == "overlay" and DungeonNavDB.overlay.on == true)
  check("first dungeon: one line names the keys", has("switched on Dungeon Maps' overlay map for you. Shift+M hides and shows it, M opens the full map with bosses and loot."), table.concat(lines, " | "))
  check("first dungeon: /lw check names the keys too", ns.Dungeon.Hint() == "M opens the map, Shift+M the overlay", ns.Dungeon.Hint())
  -- C: the player hides it (Dungeon Maps saves that). Legwork never brings it back.
  DungeonNavDB.overlay.on = false
  arrive(ns, "ZONE_CHANGED_NEW_AREA"); arrive(ns)
  check("first dungeon: asked once, a hidden overlay stays hidden", #asked == 1 and DungeonNavDB.overlay.on == false and #lines == 0, table.concat(lines, " | "))

  -- D: the player already switched it on, or chose their own keys: nothing is toggled.
  dnav({ overlay = { on = true }, overlayKey = "CTRL-O", mapKey = false })
  ns = play({ instance = "Stratholme", instanceId = 329 })
  arrive(ns)
  check("first dungeon: an overlay the player switched on is left alone", #asked == 0 and DungeonNavDB.overlay.on == true and LegworkDB.ui.dungeonMap == "theirs" and not has("Dungeon Maps"), table.concat(lines, " | "))
  check("first dungeon: the player's own keys are the ones named", ns.Dungeon.Hint() == "Dungeon Maps' tile in My addons opens the map, Ctrl+O the overlay", ns.Dungeon.Hint())
  -- E: in combat, in a dungeon with no drawn map, with the switch off or with Dungeon Maps not used: not now.
  dnav()
  ns = play({ instance = "Stratholme", instanceId = 329, combat = true })
  arrive(ns)
  check("first dungeon: not in combat", #asked == 0 and LegworkDB.ui.dungeonMap == nil)
  MOCK.combat = false; MOCK.instance, MOCK.instanceId = "New place", 999
  arrive(ns)
  check("first dungeon: not where Dungeon Maps has no map", #asked == 0 and LegworkDB.ui.dungeonMap == nil)
  MOCK.instance, MOCK.instanceId = "Stratholme", 329
  ns.Settings.Toggle("dungeonmap", false)
  arrive(ns)
  check("first dungeon: the switch keeps it off", #asked == 0)
  ns.Settings.Toggle("dungeonmap", true)
  check("first dungeon: ticked while you stand in one, the overlay comes on at once", #asked == 1 and DungeonNavDB.overlay.on == true)
  ns.Settings.Toggle("dungeonmap", false)
  check("and unticked, it goes", #asked == 2 and DungeonNavDB.overlay.on == false)
  asked = {}; ns.Settings.Use("DungeonNav", false); ns.Settings.Toggle("dungeonmap", true)
  arrive(ns)
  check("first dungeon: Dungeon Maps set to Not used is left alone", #asked == 0)
  ns.Settings.Use("DungeonNav", true)
  MOCK.instanceType = "pvp"
  arrive(ns)
  check("first dungeon: a battleground is not a dungeon", #asked == 0)
  MOCK.instanceType = nil
  arrive(ns)
  check("first dungeon: and then it comes on at the next way in", #asked == 1 and LegworkDB.ui.dungeonMap == "overlay")

  -- F: a game that gives addons no position inside dungeons: the overlay can't work, so only the map key is said.
  C_Navigation = nil
  dnav()
  ns = play({ instance = "Stratholme", instanceId = 329 })
  arrive(ns)
  check("first dungeon: no position, so the overlay isn't asked for", #asked == 0 and LegworkDB.ui.dungeonMap == "map")
  check("first dungeon: no position, the line names the map key only", has("Dungeon Maps has a map of this dungeon with its bosses and loot: M opens the map."), table.concat(lines, " | "))
  arrive(ns)
  check("first dungeon: that line is said once", #lines == 0)
  -- G: Dungeon Maps isn't there at all.
  dnav()
  C_Navigation = { GetFrame = function() end }
  ns = play({ instance = "Stratholme", instanceId = 329, addons = { DungeonNav = "missing" } })
  arrive(ns)
  check("first dungeon: without Dungeon Maps nothing happens", LegworkDB.ui.dungeonMap == nil and not has("Dungeon Maps"), table.concat(lines, " | "))
  C_Navigation, DungeonNavDB, DungeonNavData, SLASH_DUNGEONNAV1, SlashCmdList.DUNGEONNAV = nil, nil, nil, nil, nil
end

-- 45i2. The guide stays on screen in dungeons (0.36.2). Polestar's window as its docs describe it: it waits
-- outside dungeons and raids until it is opened there, and each visit starts hidden again.
do
  local lines, asked = {}, {}
  local say = print
  local keepF, keepDB = PolestarGuideFrame, PolestarDB
  local layer, open, f
  local ns
  local function polestar(ui)
    PolestarDB = { settings = { ui = ui or {} } }
    layer = CreateFrame("Frame"); layer:Show()
    f = CreateFrame("Frame"); PolestarGuideFrame = f; open = false
    f.GetParent = function() return layer end
    f.IsShown = function()
      local u = PolestarDB.settings.ui
      return u.shown ~= false and not PAUSED and (MOCK.instance == nil or open or u.instance == "show")
    end
  end
  local function command()
    SLASH_POLESTAR1 = "/polestar"
    SlashCmdList.POLESTAR = function(t) asked[#asked + 1] = t; if t == "show" then PolestarDB.settings.ui.shown = nil; PAUSED = nil; layer:Show(); open = true end end
  end
  local function play(over, guide, ui)
    polestar(ui)
    local st = char(over)
    st.addons = { QuestieDB = "installed", OneForAll = "installed", Polestar = "loaded", Legwork_Inbox = "loaded" }
    MOCK = st
    ns = boot(st, nil, { settings = { calm = false } })
    ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
    command(); asked = {}
    ns.Polestar.Open = function() return guide ~= false end
  end
  local function go(name, id, kind) -- one loading screen
    lines = {}; asked = {}
    print = function(...) lines[#lines + 1] = table.concat({ ... }, " ") end
    ns.fire("PLAYER_LEAVING_WORLD")
    open = false
    MOCK.instance, MOCK.instanceId, MOCK.instanceType = name, id, kind
    ns.fire("PLAYER_ENTERING_WORLD"); RUN_TIMERS()
    print = say
  end
  local function said(t) for _, l in ipairs(lines) do if l:find(t, 1, true) then return true end end return false end
  local function shows() local n = 0; for _, t in ipairs(asked) do if t == "show" then n = n + 1 end end return n end

  play()
  go(nil)
  check("guide inside: nothing is asked in the open world", #asked == 0)
  go("Stratholme", 329)
  check("guide inside: walking into a dungeon brings the guide back, asked once", f:IsShown() and shows() == 1, table.concat(asked, ","))
  check("guide inside: one line says so the first time", said("kept your guide on screen in here"), table.concat(lines, " | "))
  go(nil); go("Molten Core", 409, "raid")
  check("guide inside: raids too, and the line isn't repeated", f:IsShown() and shows() == 1 and not said("kept your guide"))
  -- Closed in there: a corpse run and a /reload leave it closed, another dungeon doesn't.
  open = false
  go(nil); go("Molten Core", 409, "raid")
  check("guide inside: closed there, a corpse run doesn't bring it back", not f:IsShown() and shows() == 0)
  go("Molten Core", 409, "raid")
  check("guide inside: nor does a /reload", not f:IsShown() and shows() == 0)
  go(nil); go("Stratholme", 329)
  check("guide inside: the next dungeon has it again", f:IsShown())
  go(nil); go("Molten Core", 409, "raid"); open = false; go(nil)
  MOCK.now = (MOCK.now or time()) + 3 * 3600
  local keepT = time; time = function(...) if ... then return keepT(...) end; return keepT() + 3 * 3600 end
  go("Molten Core", 409, "raid")
  check("guide inside: and hours later the same one does too", f:IsShown())
  time = keepT
  -- Battlegrounds, no guide, the switch.
  go(nil); go("Warsong Gulch", 489, "pvp")
  check("guide inside: not in a battleground", shows() == 0)
  go(nil); ns.Settings.Toggle("dungeonguide", false); go("Stratholme", 329)
  check("guide inside: switched off, it is left to Polestar", shows() == 0 and not f:IsShown())
  ns.Settings.Toggle("dungeonguide", true)
  check("guide inside: ticked while you stand in one, it comes at once", f:IsShown())
  play(nil, false); go("Stratholme", 329)
  check("guide inside: no guide open, no empty window", shows() == 0)
  -- What the player did before going in stays.
  play(nil, true, { shown = false }); go("Stratholme", 329)
  check("guide inside: a window you closed for good stays closed", shows() == 0 and PolestarDB.settings.ui.shown == false)
  play(); PAUSED = true; go("Stratholme", 329)
  check("guide inside: a paused Polestar stays paused", shows() == 0 and PAUSED == true); PAUSED = nil
  play(); layer:Hide(); go("Stratholme", 329)
  check("guide inside: a hidden Polestar stays hidden", shows() == 0 and not layer:IsShown())
  play(nil, true, { instance = "show" }); go("Stratholme", 329)
  check("guide inside: Polestar set to stay by the player: nothing to ask", shows() == 0 and f:IsShown())
  -- In a fight it waits for the end of it.
  play(); MOCK.combat = true; go("Stratholme", 329)
  check("guide inside: not in a fight", shows() == 0)
  MOCK.combat = false; ns.fire("PLAYER_REGEN_ENABLED")
  check("guide inside: right after it", shows() == 1 and f:IsShown())
  -- Logging in inside a dungeon.
  play({ instance = "Stratholme", instanceId = 329 }); ns.fire("PLAYER_ENTERING_WORLD"); RUN_TIMERS()
  check("guide inside: logging in inside a dungeon", f:IsShown())
  PolestarGuideFrame, PolestarDB, SLASH_POLESTAR1, SlashCmdList.POLESTAR = keepF, keepDB, nil, nil
end

-- 45i3. The notice about the play log (0.37.0): once, only when there is a place for logs, and closing it is
-- what lets the connector send. No choice is offered, and the text says what goes and what doesn't.
do
  local st = char(); MOCK = st
  local function play(inbox, saved) MOCK = st; local ns = boot(st, inbox, saved); ns.fire("PLAYER_LOGIN"); RUN_TIMERS(); return ns end
  local yes = function() return { version = 1, plans = {}, legwork = { connector = "0.37.0", logbook = true } } end
  local ns = play({ version = 1, plans = {}, legwork = { connector = "0.37.0" } }, { choose = { shown = 1 } })
  check("log notice: nothing while there is no place for logs", not ns.Share.IsShown() and not ns.Share.Seen())
  ns = play(yes(), {}); ns.Choose.Hide()
  check("log notice: a first start asks what you want on first", not ns.Share.Tell() and not ns.Share.Seen())
  ns = play(yes(), { choose = { shown = 1 } })
  check("log notice: shown at login", ns.Share.IsShown() and not ns.Share.Seen())
  local text = ns.Share.TEXT
  check("log notice: it says what goes and what never does", text:find("already kept on this computer", 1, true) and text:find("Never sent", 1, true) and text:find("name and realm", 1, true) and text:find("errors", 1, true) ~= nil)
  ns.Share.Frame():Hide(); local h = ns.Share.Frame():GetScript("OnHide"); if not ns.Share.Seen() and h then h(ns.Share.Frame()) end
  check("log notice: closed is read, and that is saved for the connector", type(LegworkDB.share.seen) == "number")
  ns = play(yes(), { choose = { shown = 1 }, share = { seen = 5 } })
  check("log notice: never a second time", not ns.Share.IsShown() and not ns.Share.Tell())
  st.combat = true; ns = play(yes(), { choose = { shown = 1 } })
  check("log notice: not in a fight", not ns.Share.IsShown()); st.combat = false
  check("log notice: after it", ns.Share.Tell() and ns.Share.IsShown())
  st.instance = "Stratholme"; ns = play(yes(), { choose = { shown = 1 } })
  check("log notice: not in a dungeon", not ns.Share.IsShown()); st.instance = nil
end

-- 45j. The calm screen (0.25.0): the kit starts small, once, through each addon's own command, and /lw full
-- undoes exactly what Legwork did.
do
  local lines
  local function capture() lines = {}; print = function(m) lines[#lines + 1] = tostring(m) end end
  local function has(t) for _, l in ipairs(lines) do if l:find(t, 1, true) then return true end end return false end
  local BUTTONS = { "PolestarMinimapButton", "LFGForeverMinimapButton", "DungeonNavMinimapButton", "LibDBIcon10_TacoTip", "OneForAllMinimapButton" }
  local asked
  local function commands()
    asked = {}
    SLASH_POLESTAR1 = "/polestar"
    SlashCmdList.POLESTAR = function(t)
      asked[#asked + 1] = "polestar " .. t
      PolestarDB.settings.ui = PolestarDB.settings.ui or {}
      PolestarDB.settings.ui.mode = t == "lite" and "lite" or nil -- a default is not stored
      PolestarMinimapButton:Show()
    end
    SLASH_PATHLABROUTE1 = "/pathlab"
    SlashCmdList.PATHLABROUTE = function(t) asked[#asked + 1] = "pathlab " .. t; if t == "services" then PathlabOptions.panel = not PathlabOptions.panel end end
  end
  local ALL = { QuestieDB = "installed", OneForAll = "loaded", Polestar = "loaded", Pathlab = "loaded", DungeonNav = "loaded", LFGForever = "loaded", TacoTip = "loaded", Legwork_Inbox = "loaded" }
  local function kit(o)
    PolestarDB = o.polestar or { settings = {} }
    PathlabOptions = o.pathlab or { panel = true, setupForm = 1 }
    OneForAllDB = o.ofa
    TacoTipConfig = o.taco
    local st = char(o.over); st.addons = {}
    for k, v in pairs(ALL) do st.addons[k] = v end
    for k, v in pairs(o.addons or {}) do st.addons[k] = v end
    local ns = boot(st, nil, o.saved)
    for _, n in ipairs(BUTTONS) do _G[n] = CreateFrame("Button", n) end
    commands()
    capture()
    ns.fire("ADDON_LOADED", "Legwork"); ns.fire("PLAYER_LOGIN"); commands(); RUN_TIMERS()
    print = say
    return ns
  end
  local function shown() local t = {}; for _, n in ipairs(BUTTONS) do if _G[n]:IsShown() then t[#t + 1] = n end end return table.concat(t, ",") end

  -- A: a first login with everything.
  local ns = kit({ ofa = { qol = {} } })
  check("calm: Polestar is asked for its Lite Mode once, and PathLab keeps its travel buttons", table.concat(asked, ", ") == "polestar lite" and PathlabOptions.panel == true, table.concat(asked, ", "))
  check("calm: the kit's minimap buttons hide, OneForAll's is left alone", shown() == "OneForAllMinimapButton", shown())
  check("calm: Legwork's own button is off the screen, and stays on the minimap", not LegworkFloatButton:IsShown() and LegworkMinimapButton:IsShown())
  check("0.26.0: the first start opens the list instead of a chat line about commands", ns.Choose.IsShown() and not has("/lw full") and not has("starts calm"), table.concat(lines, " | "))
  check("calm: nobody sells, repairs, takes quests or times flights twice", #ns.Overlap.List() == 0)
  -- B: the next login: nothing asked, nothing said, the buttons hide again.
  ns.Choose.Answered()
  local db = LegworkDB
  ns = kit({ polestar = PolestarDB, pathlab = PathlabOptions, ofa = { qol = {} }, saved = db })
  check("calm: the next login asks nothing and opens nothing", #asked == 0 and not ns.Choose.IsShown(), table.concat(lines, " | "))
  check("calm: the buttons are hidden again", shown() == "OneForAllMinimapButton", shown())
  -- C: the player goes back to Full Mode and opens the panel themselves: it stays.
  PolestarDB.settings.ui.mode = nil; PathlabOptions.panel = true
  ns = kit({ polestar = PolestarDB, pathlab = PathlabOptions, ofa = { qol = {} }, saved = db })
  check("calm: what the player switched back on stays on", #asked == 0 and PathlabOptions.panel == true and not ns.Screen.PolestarLite())
  capture(); SlashCmdList.LEGWORK("full"); print = say
  check("full: nothing of the player's own is undone", #asked == 0 and PathlabOptions.panel == true, table.concat(asked, ", "))
  check("full: the buttons are back, Legwork's too", select(2, shown():gsub(",", "")) == 4 and LegworkFloatButton:IsShown(), shown())
  -- D: calm and full on a fresh player undo each other.
  ns = kit({ ofa = { qol = {} } })
  asked = {}; SlashCmdList.LEGWORK("full")
  check("full: Legwork undoes what it did", table.concat(asked, ", ") == "polestar full" and PathlabOptions.panel == true and not ns.Settings.On("calm"), table.concat(asked, ", "))
  check("full: Polestar in Full Mode sells, repairs and times flights, and Legwork knows", ns.Overlap.Kind("selljunk") ~= nil and ns.Overlap.Doing(ns.Overlap.Kind("selljunk")) ~= nil)
  asked = {}; SlashCmdList.LEGWORK("calm")
  check("calm again: asked again", table.concat(asked, ", ") == "polestar lite", table.concat(asked, ", "))
  -- E: OneForAll gathers the buttons into its bar: Legwork leaves them all to it.
  kit({ ofa = { qol = { mmCollect = true } } })
  check("calm: OneForAll's own button bar keeps the buttons", select(2, shown():gsub(",", "")) == 4, shown())
  -- F: in a fight nothing is touched; it happens after.
  ns = kit({ over = { combat = true }, ofa = { qol = {} } })
  check("calm: nothing in combat", #asked == 0 and ns.Screen.waiting == true)
  MOCK.combat = false; ns.fire("PLAYER_REGEN_ENABLED"); RUN_TIMERS()
  check("calm: it happens after the fight", #asked == 1)
  -- G: already Lite, no panel, or not used: left alone, and full doesn't touch it either.
  ns = kit({ polestar = { settings = { ui = { mode = "lite" } } }, pathlab = { panel = false }, ofa = { qol = {} } })
  check("calm: a player who chose Lite themselves is left alone", #asked == 0)
  SlashCmdList.LEGWORK("full")
  check("full: and keeps their Lite Mode", #asked == 0 and ns.Screen.PolestarLite())
  -- H: Polestar's profiles: another character with its own profile starts calm too.
  ns = kit({ polestar = { settings = {}, profileActive = "Alt" }, pathlab = { panel = false }, ofa = { qol = {} }, saved = { calm = { polestar = { Default = "legwork" }, pathlab = "legwork", told = true } } })
  check("calm: a new Polestar profile is asked once too", asked[1] == "polestar lite" and LegworkDB.calm.polestar.Alt == "legwork")
  check("0.29.0: the travel buttons Legwork closed before come back, once", asked[2] == "pathlab services" and #asked == 2 and PathlabOptions.panel == true and LegworkDB.calm.pathlab == nil, table.concat(asked, ", "))
  ns = kit({ polestar = { settings = { ui = { mode = "lite" } } }, pathlab = { panel = false, setupForm = 1 }, ofa = { qol = {} }, saved = { settings = { travelpanel = false }, calm = { pathlab = "legwork" } } })
  check("0.29.0: a player who unticked them keeps them off", #asked == 0 and PathlabOptions.panel == false)

  -- TacoTip's first start: only without saved settings, only before it loads.
  ns = kit({ ofa = { qol = {} }, addons = { TacoTip = "installed" } })
  local t = TacoTipConfig
  check("TacoTip: a first-time player starts with gear score and little else", t ~= nil and t.show_gs_player == true and t.show_gs_items == true and t.tooltip_portrait == false and t.show_minimap == false and t.show_whats_new == false)
  check("TacoTip: the starter is a copy", t ~= ns.Screen.TACO)
  local own = { show_minimap = true, tooltip_portrait = true }
  kit({ ofa = { qol = {} }, taco = own, addons = { TacoTip = "installed" } })
  check("TacoTip: saved settings are never touched", TacoTipConfig == own and own.tooltip_portrait == true and own.show_gs_player == nil)
  kit({ addons = { TacoTip = "missing" } })
  check("TacoTip: not installed, nothing made", TacoTipConfig == nil)
  kit({ addons = { TacoTip = "installed" }, saved = { settings = { calm = false } } })
  check("TacoTip: full screen, its own defaults", TacoTipConfig == nil)

  -- The dungeon overlay waits for its key on a calm screen; 0.24.1's is tucked away once.
  DungeonNavData = { [329] = { name = "Stratholme" } }; C_Navigation = { GetFrame = function() end }
  local function dungeon(ui, overlay)
    DungeonNavDB = { overlay = { on = overlay } }
    local n = kit({ ofa = { qol = {} }, saved = { ui = ui } })
    SLASH_DUNGEONNAV1 = "/dnav"; SlashCmdList.DUNGEONNAV = function(x) asked[#asked + 1] = "dnav " .. x; DungeonNavDB.overlay.on = not DungeonNavDB.overlay.on end
    asked = {}; MOCK.instance, MOCK.instanceId = "Stratholme", 329
    capture(); n.fire("PLAYER_ENTERING_WORLD"); RUN_TIMERS(); print = say
    return n
  end
  ns = dungeon({}, false)
  check("calm dungeon: the overlay isn't switched on, one line names the keys", #asked == 0 and has("M opens the map, Shift+M the overlay") and LegworkDB.ui.dungeonMap == "keys", table.concat(lines, " | "))
  capture(); ns.fire("PLAYER_ENTERING_WORLD"); RUN_TIMERS(); print = say
  check("calm dungeon: said once", not has("Shift+M"))
  dungeon({ dungeonMap = "overlay" }, true)
  check("calm dungeon: the overlay 0.24.1 switched on is tucked away once", asked[1] == "dnav overlay" and DungeonNavDB.overlay.on == false and LegworkDB.ui.dungeonMap == "keys", table.concat(asked, ", "))
  dungeon({ dungeonMap = "theirs" }, true)
  check("calm dungeon: an overlay the player switched on stays", #asked == 0 and DungeonNavDB.overlay.on == true)

  -- Settings: what starts off with calm, and a player's own pick beats it.
  ns = kit({ ofa = { qol = {} }, saved = { ui = { fbPoint = "LEFT", fbX = 1, fbY = 1 } } })
  check("calm: a boot button the player dragged somewhere stays", LegworkFloatButton:IsShown())
  -- The Sets tab offers to let OneForAll sleep in game.
  C_AddOns.GetAddOnEnableState = function(n) return n == MOCK.off and 0 or 2 end
  C_AddOns.DisableAddOn = function(n) MOCK.off = n end
  ns.Window.Show("sets")
  local row; for _, r in ipairs(ns.Window.Rows()) do if r:IsShown() and r.lwRow and r.lwRow.overlap == "ofa" then row = r end end
  check("Sets: OneForAll can sleep in game, one click", row ~= nil)
  if row then row._scripts.OnClick(row); check("Sets: that click switches OneForAll off for this character", MOCK.off == "OneForAll") end
  for _, n in ipairs(BUTTONS) do _G[n] = nil end
  PolestarDB, PathlabOptions, OneForAllDB, TacoTipConfig, DungeonNavDB, DungeonNavData, C_Navigation = nil, nil, nil, nil, nil, nil, nil
end

-- 45k. #5: talents, skills and the quest log as Forever gives them, and a snapshot saved while the game closes.
do
  C_SpecializationInfo = { GetActiveSpecGroup = function() return 1 end, GetCombatConfigIDForSpecGroup = function(g) return 900 + g end }
  C_Traits = {
    GetConfigInfo = function(id) return id == 901 and { treeIDs = { 77 } } or nil end,
    GetGroupDisplayInfoByTreeID = function() return { { groupID = 12, displayName = "Survival", orderIndex = 2 }, { groupID = 10, displayName = "Beast Mastery", orderIndex = 0 }, { groupID = 11, displayName = "Marksmanship", orderIndex = 1 } } end,
    GetGroupCurrencyInfo = function() return { { traitNodeGroupID = 10, currencyInfos = { { spent = 31 } } }, { traitNodeGroupID = 11, currencyInfos = { { spentInTree = 20 } } } } end,
  }
  C_SkillInfo = { GetNumSkillLines = function() return 3 end, GetSkillLineInfo = function(i)
    return ({ { name = "Weapon Skills", isHeader = true }, { name = "Bows", rank = 298, maxRank = 300 }, { name = "Blacksmithing", rank = 210, maxRank = 300 } })[i] end }
  local st = char({ log = { { id = 5, title = "Pouches" } }, objectives = { [5] = { { text = "Pouch: 3/5", finished = false, numFulfilled = 3, numRequired = 5 } } } })
  local ns = boot(st, nil, {})
  local snap = ns.Snapshot.Take()
  check("talents come from the trait trees, in the game's order", #snap.talents == 3 and snap.talents[1].name == "Beast Mastery" and snap.talents[1].n == 31 and snap.talents[2].n == 20 and snap.talents[3].n == 0, snap.talents[1] and snap.talents[1].name)
  check("weapon skills are read, professions once", #snap.skills == 2 and snap.skills[2].name == "Bows" and snap.skills[2].rank == 298, #snap.skills)
  check("quest level and objectives are read", snap.log[1].level == 60 and snap.log[1].objectives[1].have == 3)
  -- The game is closing: the log is still there, everything else reads as empty or 0.
  local info = C_QuestLog.GetInfo
  local function closing()
    C_QuestLog.GetInfo = function(i) local q = info(i); if q then q.level = 0 end return q end
    MOCK.objectives = {}; C_Traits = nil; C_SkillInfo = nil; GetProfessions = function() end
  end
  closing(); ns.fire("PLAYER_LOGOUT")
  local s2 = LegworkDB.chars[KEY]
  check("closing: objectives, levels, talents and skills keep their last good read", s2.log[1].level == 60 and s2.log[1].objectives[1] ~= nil and s2.log[1].objectives[1].have == 3 and #s2.talents == 3 and #s2.skills == 2, s2.log[1].level)
  -- The same with nothing read this session: the saved snapshot stands in.
  local ns2 = boot(char({ log = { { id = 5, title = "Pouches" } } }), nil, LegworkDB)
  info = C_QuestLog.GetInfo; closing(); ns2.fire("PLAYER_LOGOUT")
  s2 = LegworkDB.chars[KEY]
  check("closing right after a load: the saved ones stand in", s2.log[1].level == 60 and #s2.log[1].objectives == 1)
  C_SpecializationInfo, C_Traits, C_SkillInfo = nil, nil, nil
end

-- 45l. #5: "be there" steps tick when the game puts you on another map than the step's, or names the place.
do
  local thunder = { t = "near", m = 1412, x = 0.40, y = 0.30, r = 0.02, name = "Thunder Bluff", f = "l" }
  local pool = { t = "near", m = 1452, x = 0.40, y = 0.30, r = 0.02 }
  local hold = { t = "near", m = 1447, x = 0.3858, y = 0.3322, r = 0.03, inst = "Blackmaw Hold" }
  local ns = boot(char({ map = 1456, x = 0.5, y = 0.5 }), nil, {})
  -- The town's own map (1456) lies inside the zone's (1412): same yards, other map id. The mock's town is placed so its middle is the step's spot.
  MOCK.mapOrigin = { [1456] = { 4000 - 5000, 3000 - 5000, 1 }, [1452] = { 0, 0, 1 }, [1447] = { 0, 0, 1 } }
  check("landed in a town with its own map: ticks by world yards", ns.Plan.Near(thunder) == true)
  MOCK.x = 0.6
  check("1000 yards off: not there", ns.Plan.Near(thunder) == false)
  check("a distance written in yards or percent doesn't tick anywhere in the zone", ns.Plan.Near({ t = "near", m = 1456, x = 0.2, y = 0.2, r = 10 }) == false and ns.Plan.Near({ t = "near", m = 1456, x = 0.61, y = 0.5, r = 10 }) == true)
  thunder.f = "e"; MOCK.x = 0.5
  check("a Classic point on a map Forever redrew is never compared in yards", ns.Plan.Near(thunder) == false)
  MOCK.x = 0.9; MOCK.subzone = "Thunder Bluff"
  check("the place's own name is enough", ns.Plan.Near(thunder) == true)
  MOCK.subzone = nil
  MOCK.mapOrigin[1456] = { 0, 0, 0 }; MOCK.x, MOCK.y = 0.40, 0.30
  check("same numbers on another continent: not there", ns.Plan.Near(pool) == false)
  MOCK.instance = "The Blackmaw Hold"
  check("the instance's name may differ a little", ns.Plan.Near(hold) == true)
  MOCK.instance = "Stratholme"
  check("another instance doesn't count", ns.Plan.Near(hold) == false)
  MOCK.instance, MOCK.mapOrigin = nil, nil
end

-- 45m. 0.26.0: What's on. One list of plain names, once at the first start and then behind the orc icon.
do
  local asked, on
  local ALL = { QuestieDB = "installed", OneForAll = "loaded", Polestar = "loaded", Pathlab = "loaded", DungeonNav = "loaded", LFGForever = "loaded", TacoTip = "loaded", Legwork_Inbox = "loaded" }
  local BUTTONS = { "PolestarMinimapButton", "LFGForeverMinimapButton", "DungeonNavMinimapButton", "LibDBIcon10_TacoTip" }
  local function play(o)
    o = o or {}
    local st = char(o.over); st.addons = {}
    for k, v in pairs(ALL) do st.addons[k] = v end
    for k, v in pairs(o.addons or {}) do st.addons[k] = v end
    PolestarDB = o.polestar or { settings = {} }; PathlabOptions = o.pathlab or { panel = true, setupForm = 1 }; OneForAllDB = { qol = {} }
    DungeonNavData = { [329] = { name = "Stratholme" } }; DungeonNavDB = { overlay = { on = false } }; C_Navigation = { GetFrame = function() end }
    local ns = boot(st, o.inbox, o.saved)
    asked = {}
    on = on and o.keep and on or {}
    C_AddOns.GetAddOnEnableState = function(n) if on[n] == nil then on[n] = st.addons[n] ~= nil and st.addons[n] == "loaded" end return on[n] and 2 or 0 end
    C_AddOns.EnableAddOn = function(n) on[n] = true end
    C_AddOns.DisableAddOn = function(n) on[n] = false end
    local names = {}; for k in pairs(st.addons) do names[#names + 1] = k end; table.sort(names)
    C_AddOns.GetNumAddOns = function() return #names end
    local info = C_AddOns.GetAddOnInfo
    C_AddOns.GetAddOnInfo = function(i) return info(type(i) == "number" and names[i] or i) end
    for _, n in ipairs(BUTTONS) do _G[n] = CreateFrame("Button", n) end
    SLASH_POLESTAR1 = "/polestar"; SlashCmdList.POLESTAR = function(t) asked[#asked + 1] = "polestar " .. t; PolestarDB.settings.ui = { mode = t == "lite" and "lite" or nil } end
    SLASH_PATHLABROUTE1 = "/pathlab"; SlashCmdList.PATHLABROUTE = function(t) asked[#asked + 1] = "pathlab " .. t; PathlabOptions.panel = not PathlabOptions.panel end
    SLASH_DUNGEONNAV1 = "/dnav"; SlashCmdList.DUNGEONNAV = function(t)
      asked[#asked + 1] = "dnav " .. t
      if MOCK.instance then DungeonNavDB.overlay.on = not DungeonNavDB.overlay.on end
    end
    local keep = { SlashCmdList.POLESTAR, SlashCmdList.PATHLABROUTE }
    ns.fire("ADDON_LOADED", "Legwork"); ns.fire("PLAYER_LOGIN"); SlashCmdList.POLESTAR, SlashCmdList.PATHLABROUTE = keep[1], keep[2]
    RUN_TIMERS()
    return ns
  end
  local function row(ns, key) for _, r in ipairs(ns.Choose.Rows()) do if r:IsShown() and r.lwRow and r.lwRow.key == key then return r end end end
  local function rowOff(ns, key) local r = row(ns, key); return r ~= nil and not r.lwKey and not r.tick:IsShown() end
  local function click(ns, key) local r = row(ns, key); r._scripts.OnClick(r) end
  local function ticks(ns) local t = {}; for _, r in ipairs(ns.Choose.Rows()) do if r:IsShown() and r.tick:IsShown() then t[#t + 1] = r.lwRow.key end end return table.concat(t, " ") end
  local function preset(ns, id) local b = ns.Choose.Frame().presets[id]; b._scripts.OnClick(b) end

  local ns = play()
  check("what's on: opens by itself at the first start", ns.Choose.IsShown() and LegworkDB.choose.shown == nil and LegworkDB.choose.opened == 1)
  check("what's on: starts as My guide and helpers", ns.Choose.Matches() == "few" and ns.Choose.Frame().presets.few.on:IsShown() and ticks(ns) == "guide ofa score lfg travelpanel marks target areas quiet", ticks(ns))
  local n = 0; for _, r in ipairs(ns.Choose.Rows()) do if r:IsShown() then n = n + 1 end end
  check("what's on: sixteen lines, no more", n == 16, n)
  local slash = {}
  for _, l in ipairs(ns.Choose.LIST) do for _, t in ipairs({ l.head or "", l.label or "", l.help or "" }) do if t:find("/%a") or t:find("[Tt]ype") then slash[#slash + 1] = t end end end
  check("what's on: nothing to type anywhere in it", #slash == 0, table.concat(slash, " | "))

  -- Each tick, on its own.
  asked = {}; click(ns, "fullpolestar")
  check("tick: Polestar's extras", asked[1] == "polestar full" and ticks(ns):find("fullpolestar") and ns.Settings.On("fullpolestar"), table.concat(asked, ", "))
  click(ns, "fullpolestar")
  check("untick: back to Lite Mode", asked[2] == "polestar lite" and not ticks(ns):find("fullpolestar"))
  click(ns, "travelpanel")
  check("untick PathLab: its buttons go at once, the addon with Done", PathlabOptions.panel == false and on.Pathlab == false and ns.Choose.Waiting() and ns.Choose.Matches() == nil)
  click(ns, "travelpanel")
  check("tick it again: as it was", PathlabOptions.panel == true and on.Pathlab == true and not ns.Choose.Waiting())
  click(ns, "addonbuttons")
  check("tick: the other minimap buttons", PolestarMinimapButton:IsShown() and LibDBIcon10_TacoTip:IsShown())
  click(ns, "addonbuttons")
  check("untick: they hide again", not PolestarMinimapButton:IsShown())
  click(ns, "floating"); check("tick: an orc icon on the screen", LegworkFloatButton:IsShown())
  for _, k in ipairs({ "selljunk", "repair", "autoquest" }) do click(ns, k) end
  check("tick: the three chores", ns.Settings.On("selljunk") and ns.Settings.On("repair") and ns.Settings.On("autoquest"))
  check("no addon switched: Done just closes", ns.Choose.Done() == "closed" and RELOADS == 0)
  -- The next login leaves all of it alone, and the list closed.
  local db = LegworkDB
  ns = play({ saved = db, polestar = PolestarDB, pathlab = PathlabOptions, keep = true })
  check("next login: nothing asked, no list", #asked == 0 and not ns.Choose.IsShown() and PathlabOptions.panel == true, table.concat(asked, ", "))
  LegworkMinimapButton._scripts.OnClick(LegworkMinimapButton, "LeftButton")
  TAB(LegworkChat, "setup")
  check("next login: the Setup tab shows the same ticks", ticks(ns) == "guide ofa score lfg travelpanel floating marks target areas selljunk repair autoquest quiet", ticks(ns))

  -- A whole addon: off for this character, with one loading screen from Done.
  click(ns, "score")
  check("untick an addon: switched off, waiting for Done", on.TacoTip == false and row(ns, "score").c:GetText():find("after Done") and ns.Choose.Frame().done.label == "Done (one loading screen)", ns.Choose.Frame().done.label)
  click(ns, "score")
  check("tick it again: nothing waits", on.TacoTip == true and not ns.Choose.Waiting() and ns.Choose.Frame().done.label == "Done")
  click(ns, "ofa")
  MOCK.instance = "Stratholme"
  check("Done in a dungeon: no loading screen in there", ns.Choose.Done() == "later" and RELOADS == 0 and not ns.Choose.IsShown())
  MOCK.instance = nil
  local d = ns.Choose.Frame().done; ns.Choose.Show(); d._scripts.OnClick(d)
  check("Done outside: one loading screen", RELOADS == 1 and on.OneForAll == false)

  -- The three buttons.
  ns = play()
  preset(ns, "guide")
  check("Just my guide: the guide and what it points at", ticks(ns) == "guide marks target areas quiet" and on.OneForAll == false and on.LFGForever == false and on.TacoTip == false and on.Pathlab == false and on.Polestar == true and ns.Choose.Matches() == "guide", ticks(ns))
  preset(ns, "few")
  check("My guide and helpers: back to how it starts", ticks(ns) == "guide ofa score lfg travelpanel marks target areas quiet" and ns.Settings.On("calm") and ns.Screen.PolestarLite() and PathlabOptions.panel == true and on.Pathlab == true, ticks(ns))
  click(ns, "selljunk"); preset(ns, "guide")
  check("the three buttons leave the chores alone", ns.Settings.On("selljunk"))

  -- The guide without Polestar, and back.
  ns = play()
  click(ns, "guide")
  check("untick the guide window: Legwork's own card takes over", ns.OwnGuide() and on.Polestar == false and rowOff(ns, "fullpolestar"), tostring(ns.OwnGuide()) .. tostring(on.Polestar))
  click(ns, "guide")
  check("tick it: Polestar again, nothing waits", not ns.OwnGuide() and on.Polestar == true and not ns.Choose.Waiting())

  -- The dungeon map, ticked outside: it comes on in the next dungeon that has one.
  asked = {}; click(ns, "dungeonmap")
  check("dungeon map ticked in town: remembered, not asked", #asked == 0 and ticks(ns):find("dungeonmap") ~= nil)
  MOCK.instance, MOCK.instanceId = "Stratholme", 329
  ns.fire("PLAYER_ENTERING_WORLD"); RUN_TIMERS()
  check("and on in the dungeon", asked[1] == "dnav overlay" and DungeonNavDB.overlay.on == true)
  MOCK.instance = nil; click(ns, "dungeonmap")
  check("unticked in town: the tick goes at once", not ticks(ns):find("dungeonmap"))
  MOCK.instance = "Stratholme"; ns.fire("PLAYER_ENTERING_WORLD"); RUN_TIMERS()
  check("and the map is gone in the next dungeon", #asked == 2 and DungeonNavDB.overlay.on == false)

  -- 0.29.0: one question at a time. Polestar, PathLab and OneForAll have a setup window of their own.
  for _, name in ipairs({ "PolestarWelcome", "OneForAllWelcome" }) do
    _G[name] = CreateFrame("Frame", name)
    ns = play()
    check(name .. " is open: the list waits", not ns.Choose.IsShown() and LegworkDB.choose.opened == nil)
    _G[name]:Hide(); RUN_TIMERS()
    check(name .. " is closed: the list opens", ns.Choose.IsShown())
    _G[name] = nil
  end
  local loud = { settings = { quiet = false } }
  ns = play({ saved = loud, pathlab = { panel = true } }) -- never set up; the mock's clock runs 50 steps
  check("PathLab's setup is open: the list waits", not ns.Choose.IsShown())
  PathlabOptions.setupForm = 1; RUN_TIMERS()
  check("PathLab's setup is done: the list opens", ns.Choose.IsShown())
  ns = play({ saved = { settings = { quiet = false } }, pathlab = { panel = true } }); RUN_TIMERS()
  check("PathLab's setup never opened: the list opens after two minutes", ns.Choose.IsShown())
  ns = play({ pathlab = { panel = true, enabled = false } })
  check("PathLab is off in its own options: nothing to wait for", ns.Choose.IsShown())
  -- Escape is no answer: once more at the next start, then never again.
  ns = play(); ns.Choose.Hide()
  ns.fire("PLAYER_ENTERING_WORLD"); RUN_TIMERS()
  check("closed with Escape: not again in the same session", not ns.Choose.IsShown())
  db = LegworkDB; ns = play({ saved = db })
  check("closed with Escape: once more at the next start", ns.Choose.IsShown())
  ns.Choose.Hide(); ns = play({ saved = db })
  check("and then never again by itself", not ns.Choose.IsShown())
  for _, how in ipairs({ "tick", "preset", "done", "guides", "icon" }) do
    ns = play()
    if how == "tick" then click(ns, "repair") elseif how == "preset" then preset(ns, "few") elseif how == "done" then ns.Choose.Done()
    elseif how == "guides" then TAB(ns.Choose.Frame(), "plans")
    else ns.Choose.Hide(); LegworkMinimapButton._scripts.OnClick(LegworkMinimapButton, "LeftButton") end
    db = LegworkDB; ns = play({ saved = db })
    check("answered (" .. how .. "): it doesn't ask again", not ns.Choose.IsShown() and db.choose.shown ~= nil)
  end
  -- The orc icon sits beside the minimap: an addon that gathers the minimap's own buttons can't take it.
  check("the orc icon isn't a child of the minimap", LegworkMinimapButton._parent == UIParent)
  Minimap:Hide(); Minimap._scripts.OnHide(Minimap)
  check("and hides with the minimap", not LegworkMinimapButton:IsShown())
  Minimap:Show(); Minimap._scripts.OnShow(Minimap)
  check("and comes back with it", LegworkMinimapButton:IsShown())

  -- Not in a fight, not in a dungeon: it waits.
  ns = play({ over = { combat = true } })
  check("first start in a fight: waits", not ns.Choose.IsShown())
  MOCK.combat = false; ns.fire("PLAYER_REGEN_ENABLED"); RUN_TIMERS()
  check("and opens after it", ns.Choose.IsShown())
  MOCK.combat = true; asked = {}; click(ns, "fullpolestar"); preset(ns, "guide")
  check("in a fight nothing is switched", #asked == 0 and ns.Settings.On("calm")); MOCK.combat = false
  ns = play({ over = { instance = "Stratholme", instanceId = 329 } })
  check("first start in a dungeon: waits", not ns.Choose.IsShown())
  MOCK.instance = nil; ns.fire("PLAYER_ENTERING_WORLD"); RUN_TIMERS()
  check("and opens once you're out", ns.Choose.IsShown())
  -- 0.28.0: every addon Legwork comes with keeps its line. One that isn't there says why, and a click asks for it.
  local function kit(st) return { plans = {}, legwork = { app = "Claude", kit = { TacoTip = st } } } end
  local function says(ns, key) return row(ns, key).c:GetText() end
  ns = play({ inbox = { plans = {}, legwork = { app = "Claude" } }, addons = { LFGForever = "missing", TacoTip = "missing", DungeonNav = "missing", Pathlab = "missing" } })
  local shown = 0; for _, r in ipairs(ns.Choose.Rows()) do if r:IsShown() then shown = shown + 1 end end
  check("an addon you don't have keeps its line, unticked", shown == 16 and ticks(ns) == "guide ofa marks target areas quiet" and says(ns, "score"):find("open Claude") and says(ns, "dungeonmap"):find("open Claude") and says(ns, "travelpanel"):find("open Claude"), ticks(ns) .. " " .. shown)
  check("and doesn't count against the three buttons", ns.Choose.Matches() == "few")
  preset(ns, "few")
  check("the buttons never install anything", LegworkDB.kitWant == nil or next(LegworkDB.kitWant) == nil)
  for st, words in pairs({ ready = "restart the game", waiting = "on its way", failed = "download failed", blocked = "wrong copy", off = "click to install" }) do
    ns = play({ inbox = kit(st), saved = { choose = { shown = 1 } }, addons = { TacoTip = "missing" } }); ns.Choose.Show()
    check("missing, " .. st .. ": the line says so", says(ns, "score"):find(words, 1, true) ~= nil and row(ns, "score").tipLines[3][1]:find("TacoTip", 1, true) ~= nil, says(ns, "score"))
  end
  ns = play({ inbox = kit("off"), saved = { choose = { shown = 1 }, settings = { unlinked = { TacoTip = true } } }, addons = { TacoTip = "missing" } }); ns.Choose.Show()
  check("Not used and not installed: the line offers it", says(ns, "score"):find("click to install") ~= nil)
  click(ns, "score")
  check("click: asked for, used again, waiting for Done", LegworkDB.kitWant.TacoTip ~= nil and ns.Settings.Uses("TacoTip") and says(ns, "score"):find("after Done") and ticks(ns):find("score") and ns.Choose.Waiting())
  click(ns, "score")
  check("click again: taken back", LegworkDB.kitWant.TacoTip == nil and not ns.Choose.Waiting())
  click(ns, "score"); RELOADS = 0
  check("Done: one loading screen saves the wish", ns.Choose.Done() == "reload" and RELOADS == 1)
  db = LegworkDB
  ns = play({ inbox = kit("off"), saved = db, addons = { TacoTip = "missing" } })
  check("after it: one chat line says what to do", table.concat(PRINTED, "\n"):find("TacoTip is being installed. Keep Claude open", 1, true) ~= nil, table.concat(PRINTED, " | "))
  ns.Choose.Show(); check("and the line says it's on its way", says(ns, "score"):find("on its way") ~= nil, says(ns, "score"))
  ns = play({ inbox = kit("ready"), saved = db })
  ns.Choose.Show(); check("there after the restart: ticked, and the wish is crossed off", LegworkDB.kitWant.TacoTip == nil and ticks(ns):find("score") ~= nil, ticks(ns))
  -- An addon that is there but switched off or Not used keeps its line too.
  ns = play({ addons = { Pathlab = "installed" } })
  check("PathLab switched off: its line stays", row(ns, "travelpanel") ~= nil and not ticks(ns):find("travelpanel"))
  click(ns, "travelpanel")
  check("a tick switches it on with the next loading screen", on.Pathlab == true and says(ns, "travelpanel"):find("after Done") and ns.Choose.Waiting(), says(ns, "travelpanel"))
  ns = play({ saved = { choose = { shown = 1 }, settings = { unlinked = { DungeonNav = true } } } }); ns.Choose.Show()
  check("Dungeon Maps set to Not used: its line stays", row(ns, "dungeonmap") ~= nil and not ticks(ns):find("dungeonmap"))
  click(ns, "dungeonmap")
  check("a tick uses it again", ns.Settings.Uses("DungeonNav") and ticks(ns):find("dungeonmap") ~= nil)
  -- Addons just put in the folder: the list waits for the restart, twice at most.
  local inbox = { plans = {}, legwork = { installed = { taco = { name = "TacoTip", folder = "TacoTip" } } } }
  ns = play({ inbox = inbox, addons = { TacoTip = "missing" } }); db = LegworkDB
  check("addons still waiting for a restart: the list waits too", not ns.Choose.IsShown())
  ns = play({ inbox = inbox, saved = db }) -- the restart: TacoTip is there
  check("and opens after the restart", ns.Choose.IsShown() and row(ns, "score") ~= nil)

  -- Asked for through the AI app.
  ns = play({ saved = { choose = { shown = 1 }, calm = { polestar = { Default = "theirs" } } }, polestar = { settings = { ui = { mode = "lite" } } }, inbox = { plans = {}, settings = { id = 5, set = { fullpolestar = true, dungeonmap = true } } } })
  check("AI app: Polestar's extras on, even when Lite was the player's own", asked[1] == "polestar full" and ns.Choose.Find("dungeonmap").get() == true, table.concat(asked, ", "))
  db = LegworkDB
  ns = play({ saved = db, polestar = PolestarDB, pathlab = PathlabOptions, inbox = { plans = {}, settings = { id = 6, set = { calm = true } } } })
  check("AI app: calm screen puts the ticks that follow it back", asked[1] == "polestar lite" and ns.Settings.On("fullpolestar") == false and ns.Choose.Find("dungeonmap").get() == false, table.concat(asked, ", "))
  for _, k in ipairs(BUTTONS) do _G[k] = nil end
  PolestarDB, PathlabOptions, OneForAllDB, DungeonNavDB, DungeonNavData, C_Navigation = nil, nil, nil, nil, nil, nil
end

-- 47. 0.29.0: Legwork and Polestar keep one list of what's done.
do
  local function boss(id, name, npc) return { id = id, text = "Kill " .. name, done = { t = "boss", name = name, ids = { npc } }, inst = "Scholomance" } end
  local function click(id, text) return { id = id, text = text, done = { t = "manual" } } end
  local function run(steps, saved, more)
    local plans = { plan("Scholo", 1000, steps) }
    for _, p in ipairs(more or {}) do plans[#plans + 1] = p end
    local ns = boot(char({ now = 2000, instance = "Scholomance" }), { plans = { [KEY] = plans } }, saved or {})
    ns.fire("ADDON_LOADED", "Legwork"); ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
    return ns
  end
  local function dies(ns, name) MOCK.now = (MOCK.now or 2000) + 10; ns.fire("ENCOUNTER_END", 1, name, 1, 5, 1); RUN_TIMERS(); Polestar.eval(); RUN_TIMERS() end
  local function on() local st = Polestar.guides[Polestar.shown].steps[Polestar.live() or 0]; return st and st.goals[1].target or st and st.goals[1].text end
  local function openIds(ns) ns.Plan.Evaluate(); local t = {}; for _, s in ipairs(ns.Plan.Active().steps) do if not s._done then t[#t + 1] = s.id end end return table.concat(t, " ") end
  local function replaced() local n = 0; for _, l in ipairs(Polestar.log) do if l == "replace" then n = n + 1 end end return n end

  local ns = run({ click("door", "Open the gate"), boss("k", "Kirtonos", 10506), boss("j", "Jandice", 10503), boss("r", "Rattlegore", 11622), click("out", "Leave") })
  check("one list: starts on the first step", on() == "Open the gate" and openIds(ns) == "door k j r out")
  Polestar.tick(); RUN_TIMERS()
  check("one list: a line ticked in Polestar is ticked in Legwork", openIds(ns) == "k j r out", openIds(ns))
  dies(ns, "Kirtonos")
  check("one list: a boss died, Polestar moves to the next one by itself", on() == "Jandice" and openIds(ns) == "j r out", tostring(on()) .. " / " .. openIds(ns))
  dies(ns, "Rattlegore")
  check("one list: a boss killed out of order", on() == "Jandice" and openIds(ns) == "j out", tostring(on()) .. " / " .. openIds(ns))
  Polestar.tick(); RUN_TIMERS()
  check("one list: a boss ticked by hand in Polestar counts too", on() == "Leave" and openIds(ns) == "out", tostring(on()) .. " / " .. openIds(ns))
  local n = replaced(); dies(ns, "Jandice")
  check("one list: and its real death afterwards changes nothing", replaced() == n and on() == "Leave" and openIds(ns) == "out")
  Polestar.tick(); RUN_TIMERS()
  check("one list: the last line ticked in Polestar finishes the plan in Legwork", openIds(ns) == "" and ns.Plan.UpNext() == nil)
  -- Stepping back in Polestar brings the lines back.
  Polestar.untick(); RUN_TIMERS()
  check("one list: unticked in Polestar, open again in Legwork", openIds(ns) == "out", openIds(ns)) -- the gate stays: you killed what is behind it

  -- A reload in the middle: the dead boss isn't there any more.
  ns = run({ boss("k", "Kirtonos", 10506), boss("j", "Jandice", 10503) }); dies(ns, "Kirtonos")
  local db = LegworkDB
  ns = run({ boss("k", "Kirtonos", 10506), boss("j", "Jandice", 10503) }, db); ns.Play(ns.Plan.Active(), true); RUN_TIMERS()
  check("one list: after a reload the guide starts at the boss that lives", on() == "Jandice" and #Polestar.guides[Polestar.shown].steps == 1, on())
  dies(ns, "Jandice")
  check("one list: the last boss ends the guide", Polestar.live() == nil and openIds(ns) == "", tostring(on()))
  local again = replaced(); ns.UI.Refresh(); ns.UI.Refresh()
  check("one list: and is sent once", replaced() == again)
  -- The kill of another run doesn't count.
  ns = run({ boss("k", "Kirtonos", 10506), boss("j", "Jandice", 10503) }, { bossKills = { [KEY] = { Kirtonos = 500 } } })
  check("one list: a kill from before the plan doesn't count", on() == "Kirtonos")
  -- The last boss, and the next plan you asked for starts by itself.
  ns = run({ boss("k", "Kirtonos", 10506) }, {}, { plan("Later", 900, { click("x", "Go on") }) })
  dies(ns, "Kirtonos")
  check("one list: the next plan plays when the last boss dies", ns.Plan.Active().id == "Later" and on() == "Go on", tostring(on()))
  -- Your own guide comes back after Legwork's.
  ns = run({ boss("k", "Kirtonos", 10506) }, { seen = { [KEY] = 5000 } })
  Polestar.guides["horde/leveling-50"] = { id = "horde/leveling-50", steps = { { goals = { { t = "task", text = "Your route" } } } } }
  Polestar.Engine.SetGuide("horde/leveling-50"); RUN_TIMERS()
  ns.Play(ns.Plan.Active(), true); RUN_TIMERS()
  check("detour: Legwork's plan is up", on() == "Kirtonos")
  dies(ns, "Kirtonos")
  check("detour: done, and your own guide is back", Polestar.shown == "horde/leveling-50", Polestar.shown)
  ns = run({ boss("k", "Kirtonos", 10506), click("x", "Go on") }, { seen = { [KEY] = 5000 } })
  Polestar.guides["horde/leveling-50"] = { id = "horde/leveling-50", steps = { { goals = { { t = "task", text = "Your route" } } } } }
  Polestar.Engine.SetGuide("horde/leveling-50"); ns.Play(ns.Plan.Active(), true)
  dies(ns, "Kirtonos"); Polestar.tick(); RUN_TIMERS()
  check("detour: also when Polestar ticked the last line", Polestar.shown == "horde/leveling-50", Polestar.shown)
  local bare = true; for _, st in ipairs(ALL_KINDS) do if not st.id then bare = false end end
  check("one list: every step kind has an id", bare)
end

-- 46. Live: Polestar's own guide checks (RegisterGuide in its Core/Guides.lua), loaded from a local copy
-- of Polestar when LEGWORK_TEST_POLESTAR_SRC points at its addon/Polestar folder. Nothing of it is kept.
local live = os.getenv("LEGWORK_TEST_POLESTAR_SRC")
if live and live ~= "" then
  local pns = { L = setmetatable({}, { __index = function(_, k) return k end }), EscapeText = function(v) return v end,
    GuideTexts = { Prepare = function() end }, Debug = function() end }
  local stub
  stub = setmetatable({}, { __index = function() return stub end, __call = function() return nil end })
  setmetatable(pns, { __index = function() return stub end })
  local okLoad, e = pcall(function() assert(loadfile(live .. "/Core/Guides.lua"))("Polestar", pns) end)
  check("live: Polestar's guide checks load", okLoad, e)
  if okLoad then
    pns.RegisterPack({ id = "lookup", title = "Lookup", internal = true })
    local ns = boot(char({ now = 11000, items = { [333] = { name = "Lucky Hat" } } }), { plans = { [KEY] = { plan("Live", 1000, ALL_KINDS) } } }, {})
    ns.fire("ADDON_LOADED", "Legwork"); ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
    local g = Polestar.guides[ns.Polestar.GuideId(ns.Plan.Active())]
    local ok, why = pns.RegisterGuide(g)
    check("live: Polestar's own RegisterGuide takes a guide with every Legwork step kind", ok == true, why)
  end
else
  say("(live Polestar check skipped: set LEGWORK_TEST_POLESTAR_SRC to Polestar's addon/Polestar folder)")
end

-- 47. 0.29.0: a plan without a loading screen, from the small helper addons Legwork_Live1 to 5.
do
  local reloads = 0
  local function stepped(goal, created) return plan(goal, created, { { id = goal, text = "Go", done = { t = "manual" } } }) end
  local function with(disk, over, saved, box)
    local st = char({ now = 20000, addons = { QuestieDB = "installed", OneForAll = "installed", Polestar = "loaded", Legwork_Inbox = "loaded" }, disk = {} })
    for i = 1, 5 do st.addons["Legwork_Live" .. i] = "demand"; st.disk["Legwork_Live" .. i] = function() Legwork_Live = disk() end end
    for k, v in pairs(over or {}) do st[k] = v end
    local ns = boot(st, box or { written = 19000, plans = { [KEY] = { stepped("Old", 18000) } } }, saved or { lastSync = 19000 })
    ReloadUI = function() reloads = reloads + 1 end
    ns.fire("ADDON_LOADED", "Legwork"); ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
    reloads = 0
    return ns, st
  end
  local fresh = function() return { written = 19990, test = { t = 19990 }, plans = { [KEY] = { stepped("New", 19980), stepped("Old", 18000) } } } end
  local ns, st = with(fresh)
  ns.Window.Show("home")
  LegworkWindow.sync._scripts.OnClick(LegworkWindow.sync)
  check("live: a newer plan shows without a loading screen", reloads == 0 and goal(ns) == "New", reloads .. " " .. tostring(goal(ns)))
  check("live: and plays in Polestar", Polestar.shown == ns.Polestar.GuideId(ns.Plan.Active()), Polestar.shown)
  check("live: the outcome is kept", LegworkDB.live.ok == 1 and LegworkDB.live.wait == 10, LegworkDB.live.wait)
  check("live: one of the five is used", ns.Live.Left() == 4, ns.Live.Left())
  LegworkWindow.sync._scripts.OnClick(LegworkWindow.sync)
  check("live: nothing newer: the loading screen, as before", reloads == 1 and LegworkDB.live.try ~= nil, reloads)

  ns = with(fresh, { combat = true })
  check("live: never in a fight", ns.Live.Fetch() == nil and (MOCK.loads or 0) == 0)
  ns = with(fresh, nil, { lastSync = 19000, settings = { live = false } })
  ns.LoadPlan(); check("live: off by its switch", reloads == 1 and (MOCK.loads or 0) == 0)
  ns = with(function() local b = fresh(); b.settings = { id = "s9", set = { minimap = false } }; return b end)
  ns.LoadPlan(); check("live: changed settings still take the loading screen", reloads == 1 and goal(ns) == "Old", goal(ns))
  ns = with(function() error("half a file") end)
  ns.LoadPlan(); check("live: a file that breaks falls back", reloads == 1 and goal(ns) == "Old")
  ns = with(fresh, { addons = { QuestieDB = "installed", OneForAll = "installed", Polestar = "loaded", Legwork_Inbox = "loaded" } })
  ns.LoadPlan(); check("live: without the helper addons, the loading screen", reloads == 1)
  ns = with(fresh); LegworkDB.asks = { [KEY] = { guide = { t = 20000, arg = "x" } } }
  ns.Window.Show("home"); LegworkWindow.sync._scripts.OnClick(LegworkWindow.sync)
  check("live: an ask that isn't saved yet needs the loading screen", reloads == 1 and (MOCK.loads or 0) == 0)

  -- The game handed out an old copy although a newer one was on disk: twice, and it's switched off by itself.
  local saved = { lastSync = 19000, live = { try = { t = 19999, got = 0 }, stale = 1 } }
  ns = with(fresh, nil, saved)
  check("live: two old copies in a row switch it off", LegworkDB.live.off ~= nil and not ns.Live.Works())
  ns = with(fresh, nil, { lastSync = 19000, live = { off = "0.29.0", stale = 2 } }, { written = 19500, test = { t = 19500 }, plans = {} })
  check("live: a new test from the AI app switches it back on", ns.Live.Works())
  ns = with(fresh, nil, { lastSync = 19000, live = { try = { t = 18990, got = 0 }, stale = 1 } })
  check("live: written after the try is no old copy", LegworkDB.live.off == nil)
end

-- 48. 0.29.0: the day of a patch, the game may refuse addons as out of date. Legwork says so and says the way out.
do
  local st = char({ now = 21000, addons = { QuestieDB = "old", OneForAll = "old", Polestar = "old", Legwork_Inbox = "loaded" } })
  local ns = boot(st, { plans = {} }, {})
  ns.fire("ADDON_LOADED", "Legwork"); ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
  local line = ns.MissingLine() or ""
  check("out of date: named, with the way out", line:find("OneForAll, Polestar as out of date", 1, true) and line:find("Load out of date AddOns", 1, true), line)
  check("out of date: QuestieDB's files are read, it needn't load", not line:find("QuestieDB", 1, true))
  ns.Window.Show("addons")
  local t = ns.Window.Tiles()[1]
  check("out of date: on its tile", (t.state:GetText() or ""):find("Out of date", 1, true) ~= nil, t.state:GetText())
  -- Setup: the short list, with My addons, Sets and Settings a click away.
  ns.Window.Show("more")
  check("the old More tab opens Setup", ns.Choose.IsShown() and not ns.Window.IsShown())
  for _, id in ipairs({ "addons", "sets", "settings" }) do
    ns.Window.Show("setup"); local b = ns.Choose.Frame().pages[id]; b._scripts.OnClick(b)
    check("Setup opens " .. id, ns.Window.IsShown() and ns.Window.Tab() == id and not ns.Choose.IsShown(), ns.Window.Tab())
  end
  check("the old Home tab opens the guides", (function() ns.Window.Show("home"); return ns.Window.Tab() end)() == "plans")
end

-- 49. 0.30.0: what an AI needs to rate gear honestly: real hit, haste and expertise on items, set bonuses, and
-- what vendors ask in their own coins (#6).
do
  local st = char({ now = 22000, gear = { [6] = 701, [7] = 702 }, items = {
    [701] = { loc = "INVTYPE_WAIST", il = 60, req = 55, cls = 4, sub = 2, set = 143, stats = { ITEM_MOD_AGILITY_SHORT = 20, ITEM_MOD_HASTE_RATING_SHORT = 10 } },
    [702] = { loc = "INVTYPE_LEGS", il = 60, req = 55, cls = 4, sub = 2, set = 143, stats = { ITEM_MOD_EXPERTISE_RATING_SHORT = 5, ITEM_MOD_HIT_RATING_SHORT = 10 } } } })
  local ns = boot(st, nil, nil)
  GetCombatRatingBonus = function(id) return ({ [6] = 3.5, [24] = 1 })[id] or 0 end
  GetHitModifier = function() return 3 end
  GetCritChance = function() return 21.456 end
  UnitAttackPower = function() return 900, 100, -20 end
  local lines = { "Devilsaur Belt", "|cffffd100Devilsaur Armor (1/2)|r", "Devilsaur Belt", "(2) Set: Improves your chance to hit by 2%." }
  C_TooltipInfo = { GetInventoryItem = function() local l = {}; for i, t in ipairs(lines) do l[i] = { leftText = t } end; return { lines = l } end }
  local snap = ns.Snapshot.Take()
  check("numbers: hit from gear and talents together", snap.combat.hit == 6.5 and snap.combat.crit == 21.46 and snap.combat.ap == 980 and snap.combat.expertise == 1, snap.combat.hit)
  check("haste and expertise are read from items", snap.gear[1].st.haste == 10 and snap.gear[2].st.expertise == 5 and snap.gear[1].set == 143)
  check("set: name and what each step gives", snap.sets[143].n == "Devilsaur Armor" and snap.sets[143].b[1].n == 2 and snap.sets[143].b[1].x:find("hit by 2%", 1, true))
  lines = { "Devilsaur Belt", "Devilsaur Armor (3/3)", "Set: Improves your chance to hit by 2%.", "Set: More." }
  snap = ns.Snapshot.Take()
  check("set: a bonus seen before it was active keeps its number", snap.sets[143].b[1].n == 2 and snap.sets[143].b[1].u == nil)
  check("set: one that wasn't is marked as not sure", snap.sets[143].b[2].u == true)
  lines = {}
  check("set: an empty tooltip loses nothing", #ns.Snapshot.Take().sets[143].b == 2)
  -- The game may hide any of it.
  local isSecret = issecretvalue
  issecretvalue = function(v) return v == 3.5 or (isSecret and isSecret(v)) end
  GetCritChance = function() error("blocked") end
  local ok, c = pcall(ns.C.Combat)
  check("numbers: a hidden or missing one is left out", ok and c.hit == nil and c.crit == nil and c.ap == 980)
  issecretvalue = isSecret

  local shop = { { "|cff|Hitem:703::|h[Real Belt]|h|r", { { 100, "|cff|Hcurrency:5::|h[Tarnished Real]|h|r", "Tarnished Real" } } }, { "|Hitem:704::|h[Arrow]|h", {} } }
  MOCK.items[703] = { loc = "INVTYPE_WAIST", il = 63, req = 58, cls = 4, sub = 2, stats = { ITEM_MOD_AGILITY_SHORT = 40 } }
  GetMerchantNumItems = function() return #shop end
  GetMerchantItemLink = function(i) return shop[i][1] end
  GetMerchantItemCostInfo = function(i) return #shop[i][2] end
  GetMerchantItemCostItem = function(i, k) local x = shop[i][2][k]; return 1, x[1], x[2], x[3] end
  C_CurrencyInfo = { GetCurrencyInfo = function() return { quantity = 62 } end }
  ns.Records.OnMerchant("Creature-0-4253-0-160-9499-00006FB363")
  local v = LegworkDB.vendors[9499]
  check("vendor: the price in its own coins, and what you hold", v and #v.items == 1 and v.items[1].id == 703 and v.items[1].c[1].n == 100 and v.items[1].c[1].name == "Tarnished Real" and v.items[1].c[1].have == 62)
  check("vendor: the item's stats come along", LegworkDB.items[703] and LegworkDB.items[703].st.agi == 40)
  ns.Records.OnMerchant(nil)
  shop = { shop[2] }; ns.Records.OnMerchant("Creature-0-4253-0-160-9500-00006FB363")
  check("vendor: one that takes only gold isn't kept", LegworkDB.vendors[9500] == nil)
  GetCombatRatingBonus, GetHitModifier, GetCritChance, UnitAttackPower, C_TooltipInfo, GetMerchantNumItems, GetMerchantItemLink, GetMerchantItemCostInfo, GetMerchantItemCostItem, C_CurrencyInfo = nil

  -- The melee hunter role is offered to hunters only.
  local function roles(class)
    local n, seen, was = boot(char({ now = 1 }), nil, {}), {}, UnitClass
    UnitClass = function() return class, class, 0 end
    for _ = 1, 9 do seen[n.Settings.NextRole()] = true end
    UnitClass = was
    return seen
  end
  check("role: melee hunter for a hunter", roles("HUNTER").meleehunter == true)
  check("role: not for a mage", roles("MAGE").meleehunter == nil and roles("MAGE").caster == true)
end

-- 50. 0.31.0: a question asked in the game goes out as a picture, and its answer comes back in without a loading screen.
do
  local on, shots, reloads, plays = {}, 0, 0, 0
  local function start(saved, over, disk)
    on, shots, reloads = { here = true, open = true }, 0, 0
    local st = char({ now = 30000, gt = 100, addons = { QuestieDB = "installed", OneForAll = "installed", Polestar = "loaded", Legwork_Inbox = "loaded" }, disk = {},
      gear = { [1] = 9002 }, bags = { { 6948, 1 }, { 9001, 3 } }, log = { { id = 786, title = "Kolkar", level = 12, complete = false } }, objectives = { [786] = { { text = "Kolkar slain: 3/8", numFulfilled = 3, numRequired = 8, finished = false } } },
      items = { [18816] = { name = "Perdition's Blade" } } })
    for i = 1, 40 do st.addons["Legwork_Live" .. i] = "demand"; st.disk["Legwork_Live" .. i] = function() Legwork_Live = disk and disk() end end
    for k, v in pairs(over or {}) do st[k] = v end
    local ns = boot(st, { written = 29000, plans = {}, legwork = { app = "Claude" } }, saved or { lastSync = 29000, choose = { shown = 1 } })
    ReloadUI = function() reloads = reloads + 1 end
    Screenshot = function() shots = shots + 1; for _, f in ipairs(FRAMES) do if (rawget(f, "_events") or {}).SCREENSHOT_SUCCEEDED and f._scripts.OnEvent then f._scripts.OnEvent(f, "SCREENSHOT_SUCCEEDED") end end end
    PlaySoundFile = function(p) plays = plays + 1; local n = p:match("sig\\(.-)%.wav$"); if on.open and n:find("^up") then on[n] = true end; return on[n] and true or false, on[n] and 7 or nil end
    StopSound = function() end
    CVARS.screenshotFormat = "jpeg"; CVARS.Sound_EnableAllSound = "1"
    ns.fire("ADDON_LOADED", "Legwork"); ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
    reloads = 0
    return ns, st
  end
  local answer
  local box = function() return { written = 30010, plans = {}, chat = { [KEY] = { { id = answer, a = "Yes, by 12 points.\n[item:18816] is |cffbetter", t = 30009 } } } } end
  local ns, st = start(nil, nil, box)
  local text = "Is |cffa335ee|Hitem:18816::::|h[Perdition's Blade]|h|r better?"
  check("ask: a link becomes its name and number", ns.Send.Clean(text) == "Is Perdition's Blade (item 18816) better?", ns.Send.Clean(text))
  check("ask: a link in the newer colours too", ns.Send.Clean("|cnIQ4:|Hitem:5::|h[Belt]|h|r?") == "Belt (item 5)?", ns.Send.Clean("|cnIQ4:|Hitem:5::|h[Belt]|h|r?"))
  ns.Chat.Show()
  ns.Send.OnQuestTurnedIn(42)
  local sent; local real = ns.Send.Picture
  ns.Send.Picture = function(t, b, d) sent = t; return real(t, b, d) end
  check("ask: it goes out", ns.Chat.Ask(text, { id = 18816, name = "Perdition's Blade" }) == true)
  local r = ns.Chat.Pending(); answer = r.id
  local pic; for _, f in ipairs(FRAMES) do if (rawget(f, "_events") or {}).SCREENSHOT_SUCCEEDED then pic = f end end
  check("ask: the picture format is set for this one only", CVARS.screenshotFormat == "tga")
  table.remove(TIMERS, 1)() -- one of them is the picture
  for _ = 1, 3 do if shots == 0 then table.remove(TIMERS, 1)() end end
  check("ask: one picture, and the player's format back", pic ~= nil and shots == 1 and CVARS.screenshotFormat == "jpeg", shots .. " " .. tostring(CVARS.screenshotFormat))
  for _, want in ipairs({ "v=1", "c=Hunter-Realm", "q=Is Perdition's Blade (item 18816) better?", "h=18816|Perdition's Blade", "d=42", "g=1:9002", "o=786:0:3/8", "b=6948x1,9001x3", "s=1" }) do
    check("ask: the message has " .. want, ("\n" .. sent .. "\n"):find("\n" .. want .. "\n", 1, true) ~= nil, sent)
  end
  check("ask: one question at a time", ns.Chat.Ask("And this?") == false)
  ns.Chat.Look(); check("chat: sending", ns.Chat.Status():find("Sending", 1, true) ~= nil, ns.Chat.Status())
  on["001"] = true; ns.Chat.Look()
  check("chat: heard", ns.Chat.Status():find("Claude is working on it", 1, true) ~= nil, ns.Chat.Status())
  MOCK.combat = true; on["002"] = true; ns.Chat.Look()
  check("chat: an answer waits for the end of a fight", ns.Chat.Pending() ~= nil and ns.Chat.Status():find("after the fight", 1, true) ~= nil and (MOCK.loads or 0) == 0)
  MOCK.combat = nil; ns.Chat.Look()
  check("chat: the answer is in, without a loading screen", ns.Chat.Pending() == nil and r.a ~= nil and reloads == 0 and MOCK.loads == 1, tostring(r.a))
  local shown = ns.Chat.Links(r.a)
  check("chat: items are links, and codes in an answer do nothing", shown:find("|Hitem:18816::|h", 1, true) ~= nil and not shown:find("|cffbetter", 1, true), shown)
  check("chat: the next question has its own two signals", (function() ns.Chat.Ask("next"); return ns.Chat.Pending().s end)() == 3)

  -- Not heard: once more in full colours, then the loading screen that always works, from the button.
  RUN_TIMERS()
  local bright; ns.Send.Picture = function(_, b, d) bright = b; return true end
  MOCK.gt = 109; ns.Chat.Look(); check("chat: not heard, brighter", bright == true and ns.Chat.Pending().try == 2)
  MOCK.gt = 109 + 19; ns.Chat.Look()
  local line, button = ns.Chat.Status()
  ns.Chat.Show(); check("chat: a question that got nowhere doesn't block the next one", ns.Chat.Frame().send._enabled ~= false)
  check("chat: then it offers the loading screen", button == "Send with a loading screen" and reloads == 0, tostring(line))
  ns.Chat.Press()
  check("chat: the question is in the save file", reloads == 1 and LegworkDB.ask and LegworkDB.ask.text:find("\nq=next\n", 1, true) ~= nil)
  local db = LegworkDB
  ns = start(db, nil, function() return { written = 30020, plans = {}, chat = { [KEY] = { { id = LegworkDB.ask.id, a = "Go on." } } } } end)
  check("chat: open again after it, still waiting", ns.Chat.IsShown() and ns.Chat.Pending() ~= nil and ns.Chat.Status():find("working", 1, true) ~= nil, ns.Chat.Status())
  on["004"] = true; ns.Chat.Look()
  check("chat: and the answer still comes in by itself", ns.Chat.Pending() == nil and LegworkDB.ask == nil and ns.Chat.List()[2].a == "Go on.")

  -- The window is closed: the answer is said in chat.
  answer = nil
  ns = start(nil, nil, box); ns.Chat.Ask("hello"); answer = ns.Chat.Pending().id; ns.Chat.Hide()
  on["001"], on["002"] = true, true; PRINTED = {}; ns.Chat.Look()
  check("chat: closed, so it's a chat line", (PRINTED[1] or ""):find("Yes, by 12 points.", 1, true) ~= nil, PRINTED[1])
  -- A game that says yes to every file: asked again a frame later.
  local handles = {}
  ns = start(nil, nil, box); ns.Chat.Ask("hello"); RUN_TIMERS()
  PlaySoundFile = function(p) local n = p:match("sig\\(.-)%.wav$"); handles[#handles + 1] = n; return true, #handles end
  C_Sound = { IsPlaying = function(h) return on[handles[h]] == true end }
  ns.Chat.Look(); RUN_TIMERS()
  check("chat: an empty file that says it plays is not a signal", ns.Chat.Pending() ~= nil and not ns.Chat.Pending().heard and (MOCK.loads or 0) == 0)
  C_Sound = nil
  -- Files the game hasn't seen: a restart, said once and plainly.
  ns = start(nil, nil, nil); on = {}; ns.Chat.Show(); ns.Chat.Ask("hello"); MOCK.gt = 110; ns.Chat.Look()
  check("chat: the first time needs one restart of the game", ns.Chat.Status():find("start the game once", 1, true) ~= nil, ns.Chat.Status())
  -- No sound: it looks by itself every now and then.
  ns = start({ lastSync = 29000, choose = { shown = 1 }, talk = { answers = 3 } }, nil, box); on = {}; CVARS.Sound_EnableAllSound = "0"
  ns.Chat.Ask("hello"); answer = ns.Chat.Pending().id; ns.Chat.Pending().sent = 100; MOCK.gt = 113; ns.Chat.Look()
  check("chat: works with the game's sound off", ns.Chat.Pending() == nil)
  -- Used-up signals start again at one.
  ns = start({ lastSync = 29000, choose = { shown = 1 }, talk = { sig = 401 } }, nil, box); ns.Chat.Ask("hello")
  check("chat: signals start over", ns.Chat.Pending().s == 1 and ns.Chat.Pending().reset == true)
  -- A long message: bags go first, then quests, never the question.
  ns = start(nil, { bags = (function() local b = {}; for i = 1, 160 do b[i] = { 10000 + i * 37, i } end return b end)(), log = (function() local l = {}; for i = 1, 25 do l[i] = { id = 5000 + i * 91, title = "Q", level = 50, objectives = {} } end return l end)() })
  local long = ns.Send.Fitting({ id = "1-1", q = ("why "):rep(100), s = 1 })
  check("ask: a full bag still fits in one picture", long and #ns.Send.Packet(long) <= ns.Send.MOST and long:find("why why", 1, true) ~= nil)
  -- Nothing but the chat and the box: no buttons that ask for you (0.32.5).
  ns.Chat.Show(); check("chat: no ready-made questions", ns.Chat.Chips == nil and rawget(ns.Chat.Frame(), "chips") == nil)

  -- 0.32.7: Enter on an empty box gives the keys back.
  do
    local left, box = 0, ns.Chat.Frame().box
    local text, clear = box.GetText, box.ClearFocus
    box.GetText = function() return "  " end; box.ClearFocus = function() left = left + 1 end
    local before = #ns.Chat.List()
    box._scripts.OnEnterPressed(box)
    check("chat: Enter on nothing leaves the box and asks nothing", left == 1 and #ns.Chat.List() == before)
    box.GetText, box.ClearFocus = text, clear
  end
  -- 0.32.6: the line under an answer is about the guide that answer made, not the one that plays.
  local function said() local t = {}; for _, m in ipairs(LINES or {}) do t[#t + 1] = m end return table.concat(t, "\n") end
  do
    local old = { id = "old", goal = "Old", created = 100, steps = { { id = "o", text = "Go", done = { t = "manual" } } } }
    local new = { id = "new", goal = "New", created = 200, switch = false, steps = { { id = "n", text = "Go", wp = { m = 1458, x = 0.6, y = 0.3 }, done = { t = "manual" } } } }
    local find, act, showing = ns.Plan.Find, ns.Plan.Active, ns.Showing
    ns.Plan.Find = function(id) return id == "new" and new or id == "old" and old or nil end
    ns.Plan.Active = function() return old end
    local plays = old
    ns.Showing = function(p) return p == plays end
    local list = ns.Chat.List(); for i = #list, 1, -1 do list[i] = nil end
    list[1] = { id = "1", q = "take me there", a = "North.", plan = "new", t = 1 }
    LINES = {}; ns.Chat.Frame().log.AddMessage = function(_, m) LINES[#LINES + 1] = m end
    ns.Chat.Frame().drawn = nil; ns.Chat.Refresh()
    check("chat: a guide that waits is not called playing", said():find("click it there to play it", 1, true) ~= nil and said():find("with the arrow", 1, true) == nil, said())
    LINES = {}; plays = new; ns.Chat.Refresh()
    check("chat: and the line changes once it plays", said():find("with the arrow", 1, true) ~= nil, said())
    LINES = {}; new.steps[1].wp = nil; ns.Chat.Frame().drawn = nil; ns.Chat.Refresh()
    check("chat: no arrow promised for a guide without a place", said():find("In your guide now.", 1, true) ~= nil and said():find("arrow", 1, true) == nil, said())
    ns.Plan.Find, ns.Plan.Active, ns.Showing = find, act, showing
  end

  -- 0.32.1: one window with tabs. Ask is the chat; each tab takes the other's place.
  local function tab(f, name) for _, b in ipairs(FRAMES) do if rawget(b, "_parent") == f and b.id == name and b.line then return b end end end
  local function press(b) b._scripts.OnClick(b) end
  answer = nil
  ns = start(nil, nil, function() return { written = 30030, plans = {}, chat = { [KEY] = { { id = answer, a = "Go.", by = "ChatGPT", with = "chatgpt" } } } } end)
  ns.Chat.Show(); press(tab(ns.Chat.Frame(), "plans"))
  check("tabs: from Ask to Guides", ns.Window.IsShown() and ns.Window.Tab() == "plans" and not ns.Chat.IsShown())
  press(tab(LegworkWindow, "ask"))
  check("tabs: and back to Ask", ns.Chat.IsShown() and not ns.Window.IsShown())
  check("tabs: the chat has all three", tab(LegworkChat, "ask"):IsShown() and tab(LegworkChat, "plans") and tab(LegworkChat, "setup") ~= nil)
  press(tab(LegworkChat, "setup")); check("tabs: from Ask to Setup", ns.Choose.IsShown() and not ns.Chat.IsShown() and not ns.Window.IsShown())
  press(tab(LegworkChoose, "ask")); check("tabs: and back again", ns.Chat.IsShown() and not ns.Choose.IsShown())
  LegworkDB.settings = LegworkDB.settings or {}
  local was = ns.Settings.On; ns.Settings.On = function(k) if k == "talk" then return false end return was(k) end
  ns.Window.Show("ask")
  check("tabs: no Ask tab when asking in the game is off", ns.Window.IsShown() and ns.Window.Tab() == "plans" and not tab(LegworkWindow, "ask"):IsShown() and tab(LegworkWindow, "setup"):IsShown())
  ns.Settings.On = was
  -- Who answers: Auto until you pick one; the pick goes with the next question only.
  ns.Chat.Show()
  local said; ns.Send.Picture = function(t) said = t; return true end
  check("who answers: Auto at first", ns.Chat.With() == "auto" and ns.Chat.Frame().pick.label == "AI: Auto", ns.Chat.Frame().pick.label)
  ns.Chat.NextPick(); ns.Chat.NextPick()
  check("who answers: a click for the next one", ns.Chat.With() == "chatgpt" and ns.Chat.Frame().pick.label == "AI: ChatGPT", ns.Chat.With())
  ns.Chat.Ask("hello"); answer = ns.Chat.Pending().id
  check("who answers: said with the question", said:find("\na=chatgpt\n", 1, true) ~= nil, said)
  on["001"] = true; ns.Chat.Look()
  check("who answers: by name while it works", ns.Chat.Status():find("ChatGPT is working on it", 1, true) ~= nil, ns.Chat.Status())
  on["002"] = true; ns.Chat.Look(); ns.Chat.Ask("again")
  check("who answers: not said again, and it stays", ns.Chat.With() == "chatgpt" and not said:find("\na=", 1, true) and ns.Chat.List()[1].a == "Go.", said)
  -- Is the AI app open? One file a minute, by the clock; the game keeps saying yes to one it has played.
  ns = start(nil, nil, nil); on.open = nil; ns.Chat.Show()
  local min = function() return ("up%03d"):format(math.floor(MOCK.now / 60) % 240) end
  on[min()] = true; ns.Chat.Beat()
  check("app: open", ns.Chat.Status():find("Ready", 1, true) ~= nil, ns.Chat.Status())
  MOCK.now = MOCK.now + 60; ns.Chat.Beat()
  check("app: still open while the next minute's file is on its way", ns.Chat.Status():find("Ready", 1, true) ~= nil, ns.Chat.Status())
  MOCK.now = MOCK.now + 120; for _ = 1, 3 do ns.Chat.Beat() end
  check("app: closed, though the old files still play", ns.Chat.Status():find("Open the Claude app", 1, true) ~= nil, ns.Chat.Status())
  on[min()] = true; ns.Chat.Beat()
  check("app: and open again", ns.Chat.Status():find("Ready", 1, true) ~= nil, ns.Chat.Status())
  -- Questie's quest list under Polestar's guide: closed once, said, and back with a tick.
  do
    local X, state = ns.Screen, C_AddOns.GetAddOnInfo
    local keepQ, keepG, keepB, keepC = Questie, PolestarGuideFrame, Questie_BaseFrame, SlashCmdList.QUESTIECLASSIC
    local real = ns.C.AddonState; ns.C.AddonState = function(f) if f == "Questie" or f == "Polestar" then return "loaded" end; return real(f) end
    Questie = { db = { profile = { trackerEnabled = true } } }
    SLASH_QUESTIECLASSIC1 = "/questie"; SlashCmdList.QUESTIECLASSIC = function(t) if t == "tracker" then Questie.db.profile.trackerEnabled = not Questie.db.profile.trackerEnabled end end
    local function box(x, y, w, h) return { GetRect = function() return x, y, w, h end, IsVisible = function() return true end, GetEffectiveScale = function() return 1 end } end
    LegworkDB.calm = {}
    PolestarGuideFrame, Questie_BaseFrame = box(1000, 300, 250, 300), box(300, 300, 200, 200)
    check("quest list: left alone when it is in the clear", not X.QuestList() and X.QuestListOn())
    Questie_BaseFrame = box(1050, 350, 200, 200)
    check("quest list: closed when the guide covers it", X.QuestList() and not X.QuestListOn())
    check("quest list: a tick brings it back", ns.Choose.Find("questlist").set(true) and X.QuestListOn())
    check("quest list: and then it stays", not X.QuestList() and X.QuestListOn())
    ns.C.AddonState = real; Questie, PolestarGuideFrame, Questie_BaseFrame, SlashCmdList.QUESTIECLASSIC, SLASH_QUESTIECLASSIC1 = keepQ, keepG, keepB, keepC, nil
  end
  -- "This" in a question is the last gear you pointed at.
  local info = GetItemInfoInstant
  GetItemInfoInstant = function(id) return id, "", "", id == 4604 and "INVTYPE_NON_EQUIP_IGNORE" or "INVTYPE_WEAPON" end
  ns.Chat.SawItem("|cffffffff|Hitem:4604::|h[Forest Mushroom Cap]|h|r")
  check("chat: food is nothing to compare", ns.Chat.LastItem() == nil)
  ns.Chat.SawItem("|cffffffff|Hitem:18816::|h[Perdition's Blade]|h|r")
  check("chat: a weapon is", ns.Chat.LastItem() ~= nil)
  GetItemInfoInstant = info
  -- "Saved" is the last save the game made, whoever asked for the reload.
  ns = start({ lastSync = 100, choose = { shown = 1 }, chars = { [KEY] = { time = 29940 } } })
  check("window: saved a minute ago, not weeks", ns.Window.SavedAt() == 29940, tostring(ns.Window.SavedAt()))
  PlaySoundFile, StopSound, Screenshot = nil, nil, nil
end

-- 0.35.0: finding things. Who and where from QuestieDB's public functions, the marks, the ping, the button, the areas.
do
  -- A stand-in with the shape of QuestieDB's data (names and numbers made up). Every map is 10000 yards.
  local Q = {
    [900] = { startedBy = { { 50 } }, finishedBy = { { 51 } }, zoneOrSort = 7,
      objectives = { { { 60, "Boar slain" } }, nil, { { 700 } } } },
    [901] = { startedBy = { { 50 } }, finishedBy = { { 51 } }, objectives = { nil, nil, nil, nil, { { { 61, 62 }, 61, "Cubs tested", 5 } } } },
    [902] = { startedBy = { { 50 } }, finishedBy = { nil, { 80 } }, triggerEnd = { "Find the cave", { [7] = { { 20, 20 } } } } },
    [903] = { startedBy = { { 50 } }, finishedBy = { { 51 } }, objectives = { { { 63 } } } },
    [904] = { startedBy = { { 50 } }, finishedBy = { { 51 } }, objectives = { nil, nil, { { 701 } } }, zoneOrSort = 7 },
  }
  local many = {}
  for i = 1, 60 do many[i] = 1000 + i end
  local I = { [700] = { name = "Boar Snout", npcDrops = { 60, 64 } }, [701] = { name = "Linen", npcDrops = many } }
  local N = {
    [50] = { name = "Giver", spawns = { [7] = { { 10, 10 } } } }, [51] = { name = "Ender", spawns = { [7] = { { 11, 10 } } } },
    [60] = { name = "Old Boar", spawns = { [7] = { { 30, 30 }, { 30.2, 30 }, { 40, 40 } } } },
    [61] = { name = "Grey Cub", spawns = { [7] = { { 50, 50 } } } }, [62] = { name = "Brown Cub", spawns = { [7] = { { 51, 50 } } } },
    [63] = { name = "[DNT] Credit Marker", spawns = { [7] = { { 1, 1 } } } }, [64] = { name = "Young Boar", spawns = { [7] = { { 31, 30 } }, [9] = { { 5, 5 } } } },
  }
  for i = 1, 60 do N[1000 + i] = { name = "Thug " .. i, spawns = { [i == 3 and 7 or 9] = { { 60, 60 }, { -1, -1 } } } } end
  local O = { [80] = { name = "Notice Board", spawns = { [7] = { { 12, 12 } } } } }
  local function part(t) return { Get = function(id, f) return t[id] and t[id][f] end } end
  local asked
  local function questie(v, who) asked = { v, who }; return { Quest = part(Q), Npc = part(N), Item = part(I), Object = part(O),
    Support = { Get = function() return { private = { areaIdToUiMapId = "return { [7] = 1412, [9] = 1, }", areaIdToUiMapIdOverride = "return { [9] = 1413 }" } } end } } end
  local PLATES, SOUNDS, OVER = {}, 0, {}
  local function start(state, saved, steps, noDB)
    _G.GetLibQuestieDB = not noDB and questie or nil
    PLATES, SOUNDS, OVER = {}, 0, {}
    C_NamePlate = { GetNamePlateForUnit = function(u) return PLATES[u] end, GetNamePlates = function() local o = {}; for _, p in pairs(PLATES) do o[#o + 1] = p end return o end }
    UnitGUID = function(u) return MOCK.guids and MOCK.guids[u] end
    PlaySound, SOUNDKIT = function() SOUNDS = SOUNDS + 1 end, { MAP_PING = 3175 }
    GetBindingAction = function(k) return (MOCK.taken or {})[k] or "" end
    SetOverrideBindingClick = function(_, _, k) OVER[k] = true end
    ClearOverrideBindings = function() OVER = {} end
    PRINTED = {}
    PolestarDB = { settings = { ui = { mode = "lite" } } }
    local st = char({ map = 1412, x = 0.30, y = 0.30, gt = 1000 })
    for k, v in pairs(state or {}) do st[k] = v end
    local ns = boot(st, steps and { ver = 1, plans = { [KEY] = { plan("find", 5, steps) } } } or nil, saved)
    CVARS = CVARS or {}
    local canvas = CreateFrame("Frame"); canvas.GetFrameLevel = function() return 1 end
    WorldMapFrame = { GetMapID = function() return MOCK.shownMap or 1412 end, GetCanvas = function() return canvas end }
    Minimap.GetWidth = function() return 140 end
    C_Minimap = { GetViewRadius = function() return 200 end }
    ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
    local big = ns.Areas.Big()
    big.GetWidth, big.GetHeight = function() return 1000 end, function() return 1000 end
    big.GetLeft, big.GetTop, big.GetEffectiveScale = function() return 0 end, function() return 1000 end, function() return 1 end
    UIParent.GetEffectiveScale = function() return 1 end
    return ns
  end
  local function names(ns) local o = {}; for _, w in ipairs(ns.Focus.list) do o[#o + 1] = w.name end table.sort(o); return table.concat(o, ", ") end
  local function plate(ns, unit, id, name)
    MOCK.guids = MOCK.guids or {}; MOCK.units = MOCK.units or {}
    MOCK.guids[unit] = id and ("Creature-0-1-1-1-%d-00001"):format(id); MOCK.units[unit] = name
    PLATES[unit] = CreateFrame("Frame"); PLATES[unit].namePlateUnitToken = unit
    ns.fire("NAME_PLATE_UNIT_ADDED", unit)
  end
  local log = { { id = 900, title = "Boars" }, { id = 901, title = "Cubs" } }
  local objs = { [900] = { { text = "Boar slain: 3/10", numFulfilled = 3, numRequired = 10 }, { text = "Boar Snout: 5/5", numFulfilled = 5, numRequired = 5, finished = true } },
    [901] = { { text = "Cubs tested: 0/4", numFulfilled = 0, numRequired = 4 } } }

  -- No guide at all: every quest in the log.
  local ns = start({ log = log, objectives = objs })
  check("find: asks QuestieDB for the version it was written for", asked and asked[1] == 7 and asked[2] == "Legwork")
  check("find: every quest in the log, without what is finished", names(ns) == "Brown Cub, Grey Cub, Old Boar", names(ns))
  check("find: an objective you talk to is no kill", ns.Focus.byId[61].kind == "talk" and ns.Focus.byId[60].kind == "kill")
  check("find: the count comes along", ns.Focus.byId[60].have == 3 and ns.Focus.byId[60].need == 10, tostring(ns.Focus.byId[60].have))
  plate(ns, "nameplate1", 60, "Old Boar")
  check("marks: over a mob a quest needs, with the count", ns.Target.Marked("nameplate1") ~= nil and ns.Target.Marked("nameplate1").count:GetText() == "3/10")
  check("ping: one sound and one line", SOUNDS == 1 and PRINTED[#PRINTED]:find("Old Boar is in view", 1, true) ~= nil, tostring(PRINTED[#PRINTED]))
  check("ping: says the key", PRINTED[#PRINTED]:find("CTRL-T targets it", 1, true) ~= nil, tostring(PRINTED[#PRINTED]))
  plate(ns, "nameplate2", 60, "Old Boar")
  check("ping: once, not for every boar", SOUNDS == 1 and ns.Target.Marked("nameplate2") ~= nil)
  plate(ns, "nameplate3", 99, "Old Boar")
  check("marks: a namesake with another number is somebody else", ns.Target.Marked("nameplate3") == nil)
  ns.fire("NAME_PLATE_UNIT_REMOVED", "nameplate1")
  check("marks: gone with the nameplate", ns.Target.Marked("nameplate1") == nil)
  MOCK.gt = 1500; plate(ns, "nameplate1", 60, "Old Boar")
  check("ping: again after a while", SOUNDS == 2)
  objs[900][1] = { text = "Boar slain: 10/10", numFulfilled = 10, numRequired = 10, finished = true }
  ns.UI.Refresh()
  check("marks: off once it's done", ns.Target.Marked("nameplate1") == nil and ns.Focus.byId[60] == nil)
  objs[900][1] = { text = "Boar slain: 3/10", numFulfilled = 3, numRequired = 10 }
  ns.UI.Refresh()

  -- The button.
  local b = LegworkTargetButton
  local m = b:GetAttribute("macrotext1")
  check("button: shows, with the mob near you", b:IsShown() and m:find("/targetexact [noexists][dead] Old Boar", 1, true) ~= nil and not m:find("Cub", 1, true), m)
  check("button: a skull, only on something alive you can fight", m:find("/tm [nocombat,exists,harm,nodead] !8", 1, true) ~= nil, m)
  check("button: right-click pings too", b:GetAttribute("macrotext2"):find("/ping [@target,exists]", 1, true) ~= nil and not m:find("/ping", 1, true))
  check("button: the first free key, said on it", OVER["CTRL-T"] and b.key:GetText() == "C-T", tostring(b.key:GetText()))
  MOCK.taken = { ["CTRL-T"] = "TOGGLESOMETHING" }; ns.fire("UPDATE_BINDINGS")
  check("button: a key you use yourself is left alone", not OVER["CTRL-T"] and OVER["ALT-T"] and b.key:GetText() == "A-T")
  MOCK.bindings = { ["CLICK LegworkTargetButton:LeftButton"] = "F" }; ns.fire("UPDATE_BINDINGS")
  check("button: your own key wins", next(OVER) == nil and b.key:GetText() == "F")
  MOCK.combat = true; MOCK.x = 0.505; MOCK.y = 0.50
  ns.UI.Refresh()
  check("button: never changed in a fight", b:GetAttribute("macrotext1") == m)
  MOCK.combat = nil; ns.fire("PLAYER_REGEN_ENABLED")
  m = b:GetAttribute("macrotext1")
  check("button: right after it, for where you are now", m:find("Grey Cub", 1, true) ~= nil and not m:find("Old Boar", 1, true), m)
  check("button: a star for somebody to talk to", m:find("/tm [nocombat,exists,noharm,nodead] !1", 1, true) ~= nil and not m:find("!8", 1, true), m)
  MOCK.x, MOCK.y = 0.9, 0.9; ns.Target.Update()
  check("button: away when nobody is near", not b:IsShown())
  local long = {}
  for i = 1, 20 do long[i] = { name = "Somebody With A Rather Long Name " .. i, kind = "kill" } end
  check("button: never longer than the game takes", #ns.Target.Macro(long, true) <= 255 and #ns.Target.Macro({ { name = "Bad\n/run x", kind = "kill" }, { name = "Fine", kind = "kill" } }) > 0 and not ns.Target.Macro({ { name = "Bad\n/run x", kind = "kill" } }))
  IsInRaid = function() return true end
  check("button: no marks in a raid you don't lead", not ns.Target.Macro({ { name = "Fine", kind = "kill" } }):find("/tm", 1, true))
  IsInRaid = nil; IsInGroup = function() return true end
  check("button: in a party the tank's mark stays", ns.Target.Macro({ { name = "Fine", kind = "kill" } }):find("~8", 1, true) ~= nil)
  IsInGroup = nil

  -- The areas.
  local boars
  for _, a in ipairs(ns.Focus.areas) do if a.n == 2 then boars = a end end
  check("areas: neighbours are one", boars ~= nil and math.abs(boars.x - 0.301) < 1e-6 and #ns.Focus.areas == 4, #ns.Focus.areas)
  check("areas: on the world map", ns.Areas.DrawMap() == 4, ns.Areas.DrawMap())
  GetCursorPosition = function() return 301, 700 end
  check("areas: pointing at one says what it is", (ns.Areas.Point() or ""):find("Boars", 1, true) ~= nil, tostring(ns.Areas.Point()))
  GetCursorPosition = function() return 900, 100 end
  check("areas: and nothing elsewhere", ns.Areas.Point() == nil and not ns.Areas.Big().label:IsShown())
  MOCK.shownMap = 1411
  check("areas: not on another zone's map", ns.Areas.DrawMap() == 0)
  MOCK.shownMap = nil
  MOCK.x, MOCK.y = 0.30, 0.305
  check("areas: on the minimap, what is in view", ns.Areas.DrawMinimap() == 1, ns.Areas.DrawMinimap())
  MOCK.instance = "Deadmines"
  check("areas: not in a dungeon", ns.Areas.DrawMinimap() == 0)
  MOCK.instance = nil
  for _, k in ipairs({ "areas", "marks", "target", "ping" }) do ns.Settings.Toggle(k, false) end
  SOUNDS = 0; plate(ns, "nameplate7", 60, "Old Boar")
  check("each switch turns its part off", ns.Areas.DrawMap() == 0 and ns.Areas.DrawMinimap() == 0 and ns.Target.Marked("nameplate7") == nil and SOUNDS == 0 and not b:IsShown() and next(OVER) == nil)
  for _, k in ipairs({ "areas", "marks", "target", "ping" }) do if k ~= "ping" then check("What's on lists " .. k, ns.Choose.Find(k) ~= nil and ns.Choose.Find(k).get() == false) end end

  -- Ready: who takes it back. An object has a place and no name to target.
  ns = start({ log = { { id = 900, title = "Boars", complete = true }, { id = 902, title = "Cave", complete = true } }, x = 0.112, y = 0.10 })
  check("find: a finished quest wants its hand-in", names(ns) == "Ender", names(ns))
  check("find: also when that is a board", #ns.Focus.areas == 2, #ns.Focus.areas)
  check("ping: a person by being near", SOUNDS == 1 and table.concat(PRINTED, "\n"):find("Ender is right here", 1, true) ~= nil)
  -- Places, stand-ins and common loot.
  ns = start({ log = { { id = 902, title = "Cave" }, { id = 903, title = "Credit" }, { id = 904, title = "Linen" } },
    objectives = { [904] = { { text = "Linen: 0/9", numFulfilled = 0, numRequired = 9 } } } })
  check("find: a place to go to is an area; the game's stand-ins are nobody", ns.Focus.byId[63] == nil and #ns.Focus.areas == 2, #ns.Focus.areas)
  check("find: loot everybody drops counts in the quest's own zone", names(ns) == "Thug 3", names(ns))

  -- A Legwork guide: the step first, the other quests' mobs in blue and without a ping.
  local steps = { { id = "a", text = "Cubs", kind = "do", tg = { "Grey Cub" }, done = { t = "quest_ready", id = 901 } }, { id = "b", text = "x", done = { t = "manual" } } }
  ns = start({ log = log, objectives = objs, polestar = false, addons = { Legwork_Inbox = "loaded" } }, { settings = { unlinked = { Polestar = true } } }, steps)
  check("step: known", ns.Focus.step ~= nil and ns.Focus.step.id == "a", tostring(ns.Focus.step))
  check("step: its own first", ns.Focus.byId[61].first == true and ns.Focus.byId[60].first ~= true)
  check("step: the maps show the step", #ns.Focus.areas == 2, #ns.Focus.areas)
  plate(ns, "nameplate1", 60, "Old Boar")
  check("step: another quest's mob is marked, no ping", ns.Target.Marked("nameplate1") ~= nil and SOUNDS == 0)
  plate(ns, "nameplate2", 61, "Grey Cub")
  check("step: its own pings", SOUNDS == 1)
  m = LegworkTargetButton:GetAttribute("macrotext1")
  check("step: first on the button", m:find("Cub", 1, true) < m:find("Old Boar", 1, true), m)
  -- The same guide in Polestar, which is how most play it; then another guide there: every quest again.
  ns = start({ log = log, objectives = objs }, nil, steps)
  check("step: known when Polestar plays the guide", ns.Focus.step ~= nil and ns.Focus.step.id == "a" and ns.Focus.byId[61].first == true, tostring(ns.Focus.step))
  local sent = ns.Polestar.Showing
  ns.Polestar.Showing = function() return false end; ns.UI.Refresh()
  check("step: with another guide open there, every quest in the log", ns.Focus.step == nil and #ns.Focus.areas == 4, #ns.Focus.areas)
  ns.Polestar.Showing = sent
  -- Not picked up yet: the giver.
  ns = start({ polestar = false, addons = { Legwork_Inbox = "loaded" } }, { settings = { unlinked = { Polestar = true } } }, { { id = "a", text = "Get it", kind = "start", done = { t = "quest_accepted", id = 903 } } })
  check("step: a quest you don't have wants its giver", names(ns) == "Giver", names(ns))
  -- Without QuestieDB: the names and places in the step.
  ns = start({ polestar = false, addons = { Legwork_Inbox = "loaded" } }, { settings = { unlinked = { Polestar = true } } },
    { { id = "a", text = "Farm", kind = "farm", tg = { "Sand Crab" }, wp = { m = 1412, x = 0.31, y = 0.3, title = "Crabs" }, done = { t = "manual" } } }, true)
  plate(ns, "nameplate1", nil, "Sand Crab")
  check("no QuestieDB: the step's own names and places", names(ns) == "Sand Crab" and #ns.Focus.areas == 1 and ns.Target.Marked("nameplate1") ~= nil, names(ns))

  -- Polestar's Full Mode has these itself; Lite Mode, which is how Legwork starts, has not.
  ns = start({ log = log, objectives = objs })
  check("Polestar Lite: Legwork's button, marks and areas", ns.Target.ButtonOn() and ns.Target.MarksOn() and ns.Areas.On())
  ns.Screen.PolestarLite = function() return false end
  PolestarDB.settings = {}
  check("Polestar Full: its button and areas, Legwork's marks", not ns.Target.ButtonOn() and ns.Target.MarksOn() and not ns.Areas.On())
  PolestarDB.settings = { qol = { targetButton = false, nameplateIcons = true }, mobMarkers = { enabled = false } }
  check("Polestar Full, its own switched off: Legwork's again", ns.Target.ButtonOn() and not ns.Target.MarksOn() and ns.Areas.On())
  PolestarDB = nil

  -- Values the game keeps secret: no error, no mark.
  ns = start({ log = log, objectives = objs })
  UnitGUID = function() error("secret") end; UnitName = function() error("secret") end
  check("secret values: nobody", ns.Focus.Who("nameplate1") == nil)
  -- Enemy nameplates off: said once.
  dofile(here .. "/mock.lua")
  CVARS.nameplateShowEnemies = "0"; MOCK.bindings = { NAMEPLATES = "V" }; LegworkDB.ui.toldPlates = nil
  check("nameplates off: one line with the key", ns.Target.Hint() and PRINTED[#PRINTED]:find("press V", 1, true) ~= nil and not ns.Target.Hint(), PRINTED[#PRINTED])
  C_NamePlate, UnitGUID, PlaySound, SOUNDKIT, GetBindingAction, SetOverrideBindingClick, ClearOverrideBindings, GetLibQuestieDB, WorldMapFrame, C_Minimap, GetCursorPosition = nil
end

-- 0.38.0: a quiet login. Other addons' pop-up windows and questions are put away; nothing else is.
do
  local t, made = 1000, {}
  local function start(saved, pathlab)
    local st = char(); st.gt = t; st.addons = { Polestar = "loaded", OneForAll = "loaded", TacoTip = "loaded", Pathlab = "loaded", QuestieDB = "installed", Legwork_Inbox = "loaded" }
    PathlabOptions = pathlab
    made = {}
    local ns = boot(st, nil, saved or { choose = { shown = 1 } })
    issecurevariable = function(tbl, key)
      if type(tbl) == "string" then tbl, key = _G, tbl end
      local by = made[key]; if by then return false, by end
      return true
    end
    StaticPopupDialogs = {}
    local up = {}
    UP = up
    StaticPopup_Show = function(which, a) up[which] = a or true; return {} end
    StaticPopup_Hide = function(which) up[which] = nil end
    StaticPopup_Visible = function(which) return up[which] ~= nil and "StaticPopup1" or nil end
    hooksecurefunc = function(name, fn) local old = _G[name]; if old then _G[name] = function(...) local x = old(...); fn(...); return x end end end
    CloseSpecialWindows = function() for _, n in ipairs(UISpecialFrames) do if _G[n] then _G[n]:Hide() end end end
    WorldFrame = {}
    ns.fire("ADDON_LOADED", "Legwork"); ns.fire("PLAYER_LOGIN"); RUN_TIMERS()
    return ns
  end
  -- An addon's window: made by `by` (nil: the game), w x h, listed for Escape unless `free`.
  local function window(name, by, w, h, free)
    local f = CreateFrame("Frame", name); made[name] = by
    f.GetWidth = function() return w or 400 end; f.GetHeight = function() return h or 300 end
    if not free then UISpecialFrames[#UISpecialFrames + 1] = name end
    return f
  end
  local function pass(ns, s) t = t + s; MOCK.gt = t; ns.Quiet.driver._scripts.OnUpdate(ns.Quiet.driver, s); RUN_TIMERS() end
  local function press(ns, over) GetMouseFoci = function() return { over } end; ns.Quiet.driver._scripts.OnEvent(ns.Quiet.driver, "GLOBAL_MOUSE_DOWN") end

  -- Every window that opens by itself, of the addons Legwork comes with and the popular ones seen next to them.
  local POPS = { PolestarWelcome = "Polestar", PolestarWhatsNew = "Polestar", PolestarTrailIntro = "Polestar_GroundTrail", OneForAllWelcome = "OneForAll", OneForAllWhatsNew = "OneForAll",
    TacoTipWhatsNewFrame = "TacoTip", HawkTimerWhatsNew = "HawkTimer", SGJ_WhatsNewFrame = "SharpiesGearJudge", PlateSCTWelcomeFrame = "PlateSCT", CounterclockTour = "Counterclock",
    DetailsNewsWindow = "Details", ElvUIInstallFrame = "ElvUI", Some_Changelog = "Some" }
  for name, by in pairs(POPS) do
    local ns = start()
    local f = window(name, by); pass(ns, 0.3)
    check("quiet: " .. name .. " is put away", not f:IsShown())
    f:Show(); pass(ns, 0.3)
    check("quiet: and stays when it's opened again", f:IsShown())
    _G[name] = nil
  end
  -- What stays.
  local STAY = { { "PolestarFrame", "Polestar" }, { "OneForAllTrainerSpells", "OneForAll" }, { "TournamentFrame", "Foo" }, { "SplashFrame", nil }, { "LegworkWelcome", "Legwork" },
    { "FooNoticeAnchor", "Foo", 120, 20 }, { "BarWelcome", "Bar", 400, 300, true }, { "LFGForeverPopup", "LFGForever" }, { "OneForAllBagsFull", "OneForAll" }, { "DungeonNavFrame", "DungeonNav" } }
  for _, w in ipairs(STAY) do
    local ns = start(); local f = window(w[1], w[2], w[3], w[4], w[5]); pass(ns, 0.3); pass(ns, 5)
    check("quiet: " .. w[1] .. " stays", f:IsShown())
    _G[w[1]] = nil
  end
  local ns = start()
  press(ns, {}); local f = window("FooWhatsNew", "Foo"); pass(ns, 0.3); pass(ns, 60)
  check("quiet: a window you clicked open stays", f:IsShown())
  ns = start(); press(ns, WorldFrame); f = window("FooWhatsNew", "Foo"); pass(ns, 0.3)
  check("quiet: turning the camera isn't a click on anything", not f:IsShown())
  ns = start(); pass(ns, 600); f = window("FooWhatsNew", "Foo"); pass(ns, 2.1)
  check("quiet: later in the session too", not f:IsShown())
  ns = start({ choose = { shown = 1 }, settings = { quiet = false } }); f = window("FooWhatsNew", "Foo"); pass(ns, 0.3)
  check("quiet: off with its tick", f:IsShown())
  -- OneForAll's own window: only when Escape would close nothing else.
  ns = start(); local mine = window("BagWindow", "Bags"); f = window("OneForAllWelcome", "OneForAll"); pass(ns, 0.3)
  check("quiet: OneForAll's waits while another window is open", f:IsShown() and mine:IsShown())
  mine:Hide(); pass(ns, 0.3)
  check("quiet: and goes after that", not f:IsShown() and #ns.Quiet.List() == 0)
  ns = start(); ns.Choose.Show(); f = window("OneForAllWhatsNew", "OneForAll"); pass(ns, 0.3)
  check("quiet: Legwork's own Setup tab is no reason to wait, and stays open", not f:IsShown() and ns.Choose.IsShown())
  -- Questions.
  ns = start(); StaticPopupDialogs.FOO_ASK = {}; made.FOO_ASK = "Foo"; StaticPopupDialogs.DEATH = {}
  StaticPopup_Show("FOO_ASK", "text"); StaticPopup_Show("DEATH"); RUN_TIMERS()
  check("quiet: an addon's question is put away, the game's own stays", UP.FOO_ASK == nil and UP.DEATH == true)
  local f2 = window("FooWelcome", "Foo"); pass(ns, 0.3)
  ns.Choose.Show()
  check("quiet: the Setup tab offers to show both", #ns.Quiet.List() == 2 and ns.Choose.Frame().put:IsShown() and ns.Choose.Frame().put.label:find("(2)", 1, true) ~= nil, tostring(ns.Choose.Frame().put.label))
  local b = ns.Choose.Frame().put; b._scripts.OnClick(b); RUN_TIMERS()
  check("quiet: the question comes back as it was", UP.FOO_ASK == "text" and not ns.Choose.IsShown())
  ns.Choose.Show(); b._scripts.OnClick(b); pass(ns, 0.3); pass(ns, 10)
  check("quiet: and so does the window, and both stay", f2:IsShown() and UP.FOO_ASK == "text" and #ns.Quiet.List() == 0)
  StaticPopupDialogs.FOO_TWO = {}; made.FOO_TWO = "Foo"
  press(ns, {}); StaticPopup_Show("FOO_TWO"); RUN_TIMERS()
  check("quiet: a question from your click stays", UP.FOO_TWO == true)
  ns = start(); StaticPopupDialogs.FOO_TWO = {}; made.FOO_TWO = "Foo"; pass(ns, 121); StaticPopup_Show("FOO_TWO"); RUN_TIMERS()
  check("quiet: after two minutes questions are left alone", UP.FOO_TWO == true)
  -- PathLab's setup window: done, and due again when the tick goes.
  ns = start(nil, { panel = true })
  check("quiet: PathLab's setup isn't due", PathlabOptions.setupForm == 1 and PathlabOptions.featureForm == 99 and PathlabOptions.panel == true)
  ns.Settings.Toggle("quiet", false)
  check("quiet: unticked, it's due as it was", PathlabOptions.setupForm == 0 and PathlabOptions.featureForm == 0)
  ns.Settings.Toggle("quiet", true)
  check("quiet: ticked again", PathlabOptions.setupForm == 1 and PathlabOptions.featureForm == 99)
  issecurevariable, StaticPopupDialogs, StaticPopup_Show, StaticPopup_Hide, StaticPopup_Visible, CloseSpecialWindows, WorldFrame, GetMouseFoci, PathlabOptions, hooksecurefunc = nil
end

say(("Lua harness: %d passed, %d failed"):format(passed, failed))
os.exit(failed == 0 and 0 or 1)
