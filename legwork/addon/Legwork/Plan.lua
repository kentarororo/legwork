-- Legwork: plans from the inbox and step completion. (Polestar shows the steps; see Polestar.lua.)
local ADDON, ns = ...
local C = ns.C
local P = {}
ns.Plan = P

local WHERE_LATE = { zone = true, near = true, continent = true }
local log, test

local function db()
  LegworkDB = LegworkDB or {}
  LegworkDB.progress = LegworkDB.progress or {}
  LegworkDB.active = LegworkDB.active or {}
  LegworkDB.seen = LegworkDB.seen or {}
  return LegworkDB
end

-- All plans the connector wrote for this character, newest first.
function P.Plans()
  local inbox = _G.Legwork_Inbox
  local list = inbox and inbox.plans and inbox.plans[C.CharKey()] or {}
  table.sort(list, function(a, b) return (a.created or 0) > (b.created or 0) end)
  return list
end

-- Progress for plans the connector no longer lists (archived or replaced) is dropped, so the saved
-- file doesn't grow forever. Only when the inbox is loaded and lists this character.
function P.Prune()
  local inbox = _G.Legwork_Inbox
  local key = C.CharKey()
  local list = inbox and inbox.plans and inbox.plans[key]
  if type(list) ~= "table" then return 0 end
  local keep, n = {}, 0
  for _, p in ipairs(list) do if p.id then keep[p.id] = true end end
  -- Set aside to make room, not removed: their ticks wait for them.
  for _, id in ipairs(type(inbox.aside) == "table" and type(inbox.aside[key]) == "table" and inbox.aside[key] or {}) do keep[id] = true end
  local pr = db().progress[key] or {}
  for id in pairs(pr) do if not keep[id] then pr[id] = nil; n = n + 1 end end
  return n
end

function P.Find(planId)
  for _, p in ipairs(P.Plans()) do if p.id == planId then return p end end
end

function P.Active()
  local d, plans = db(), P.Plans()
  local key = C.CharKey()
  local p = d.active[key] and P.Find(d.active[key])
  if not p and plans[1] then p = plans[1]; d.active[key] = p.id end
  return p
end

function P.SetActive(planId)
  local d = db()
  d.active[C.CharKey()] = planId
  d.activeAt = d.activeAt or {}
  d.activeAt[C.CharKey()] = time()
  P.activeStep = nil
end

-- When the plan you follow became the one you follow: picked, or saved (whichever is later).
function P.ActiveSince()
  local d, plan = db(), P.Active()
  if not plan then return nil end
  return math.max((d.activeAt or {})[C.CharKey()] or 0, plan.created or 0)
end

function P.Cycle(dir)
  local plans, cur = P.Plans(), P.Active()
  if #plans < 2 or not cur then return end
  for i, p in ipairs(plans) do
    if p.id == cur.id then
      local nxt = plans[((i - 1 + dir) % #plans) + 1]
      P.SetActive(nxt.id)
      return
    end
  end
end

local function progress(plan)
  local d, key = db(), C.CharKey()
  d.progress[key] = d.progress[key] or {}
  d.progress[key][plan.id] = d.progress[key][plan.id] or { manual = {}, skipped = {} }
  local pr = d.progress[key][plan.id]
  pr.passed = pr.passed or {}
  return pr
end

-- What Polestar showed as behind you, for the steps nothing in the game can test (you ticked or skipped them
-- in Polestar's window). Set whole each time, so stepping back in Polestar brings them back here too.
function P.Follow(plan, ids)
  progress(plan).there = ids and next(ids) and ids or nil
end
-- Is this one test true right now? For the bridge to Polestar.
function P.Test(plan, t)
  log = log or C.QuestLog()
  return test(t, plan) and true or false
end
local function marked(pr, step)
  return pr.manual[step.id] or pr.skipped[step.id] or pr.passed[step.id] or (type(pr.there) == "table" and pr.there[step.id]) or false
end

-- How many steps of a plan are still open, without ticking anything ("be somewhere" steps count as open
-- unless they were already ticked). Only for plans other than the one you follow.
function P.OpenSteps(plan)
  if not plan then return 0 end
  log = log or C.QuestLog()
  local pr, n = progress(plan), 0
  for _, step in ipairs(plan.steps or {}) do
    local t = step.done and step.done.t
    if not marked(pr, step) and (WHERE_LATE[t] or not test(step.done, plan)) then n = n + 1 end
  end
  return n
end

-- The plan to follow when the one you follow is done: the newest other plan with steps left.
function P.UpNext()
  local cur = P.Active()
  for _, p in ipairs(P.Plans()) do
    if (not cur or p.id ~= cur.id) and P.OpenSteps(p) > 0 then return p end
  end
end

-- A plan that just arrived: it becomes the one you follow, unless it's a side plan (switch = false, like the
-- connector's own Up next) and the plan you follow still has steps left. Then it waits in the list.
function P.Arrived(plan)
  local cur = P.Active()
  if cur and cur.id ~= plan.id and plan.switch == false and P.OpenSteps(cur) > 0 then return false end
  P.SetActive(plan.id)
  return true
end

-- The plan you follow is done. The first time, a plan the player asked for carries on by itself;
-- the connector's suggestion (auto) waits for a click in the Legwork window. Returns the plan it moved to.
function P.Finished(plan)
  local pr = progress(plan)
  -- Keyed to when the plan was saved: an Up next plan rebuilt under the same id can finish again.
  if pr.finished == (plan.created or 0) then return nil end
  pr.finished = plan.created or 0
  if ns.Journal then ns.Journal.Add("plan_done", { plan = plan.id }) end
  local nxt = P.UpNext()
  if nxt and not nxt.auto then P.SetActive(nxt.id); return nxt end
  return nil, nxt -- the connector's suggestion: offered, not started
end

-- Are you at a "near" test's place? By instance (you zoned in), by the place's name (Everlook, Thunder
-- Bluff), by the same map, or by world yards when the game puts you on another map than the step's: a
-- town with a map of its own (Thunder Bluff) sits inside its zone's map (Mulgore), and those steps
-- waited for a click (#5).
local function plain(s) return ((type(s) == "string" and not (issecretvalue and issecretvalue(s)) and s or ""):lower():gsub("^the ", ""):gsub("[^%w]", "")) end
function P.Near(t)
  if t.inst then
    local a, b = plain(C.InstanceName()), plain(t.inst)
    if a ~= "" and b ~= "" and (a == b or (#a >= 5 and #b >= 5 and (a:find(b, 1, true) or b:find(a, 1, true)))) then return true end
  end
  if t.name then
    local want = plain(t.name)
    for _, f in ipairs({ GetSubZoneText or false, GetMinimapZoneText or false, GetRealZoneText or false }) do
      if f and want ~= "" and plain(f()) == want then return true end
    end
  end
  local m, x, y = C.Position()
  if not (m and x) then return false end
  local r = t.r or 0.02
  if r > 0.25 then r = 0.03 end -- a share of the map; a plan saved with yards here ticked anywhere in the zone
  if m == t.m then
    local dx, dy = x - (t.x or 0), y - (t.y or 0)
    if math.sqrt(dx * dx + dy * dy) <= r then return true end
  end
  if m == t.m or C.Unconverted(t) or not (t.m and t.x and t.y) then return false end
  -- How many yards r is on the step's own map, then the same distance in the world.
  local c1, x1, y1 = C.WorldPos(t.m, t.x, t.y)
  local c2, x2, y2 = C.WorldPos(t.m, t.x + (t.x + r <= 1 and r or -r), t.y)
  local c, px, py = C.PlayerWorld()
  if not (c1 and c2 and c) or c1 ~= c then return false end
  local reach = math.max(40, math.sqrt((x1 - x2) ^ 2 + (y1 - y2) ^ 2))
  return math.sqrt((x1 - px) ^ 2 + (y1 - py) ^ 2) <= reach
end

-- Evaluate one step's completion test against live game state.
local reps
-- "Be somewhere" tests: they only count for the step you're on, never for one further down the list.
local WHERE = { zone = true, near = true, continent = true }
P.WHERE = WHERE
function test(t, plan)
  t = t or {}
  local kind, id = t.t, t.id
  if kind == "all" then
    for _, sub in ipairs(t.of or {}) do if not test(sub, plan) then return false end end
    return #(t.of or {}) > 0
  end
  if kind == "quest_done" then return C.IsQuestDone(id)
  elseif kind == "quest_accepted" then return C.IsQuestDone(id) or C.OnQuest(id, log)
  elseif kind == "quest_ready" then return C.IsQuestDone(id) or (C.OnQuest(id, log) and C.QuestReady(id, log)) or false
  elseif kind == "item" then return C.ItemCount(id) >= (t.n or 1)
  elseif kind == "noitem" then return C.BagCount(id) == 0
  elseif kind == "gear" then return (IsEquippedItem and IsEquippedItem(id)) or C.ItemCount(id) >= 1
  elseif kind == "boss" then
    -- Killed since this plan was saved (an older kill was another run).
    local at = ns.Records and ns.Records.KilledAt(t.name)
    return at ~= nil and at >= ((plan and plan.created) or 0)
  elseif kind == "level" then return (UnitLevel("player") or 0) >= (t.n or 0)
  elseif kind == "skill" then return C.SkillRank(t.name) >= (t.n or 0)
  elseif kind == "zone" then
    local m = C.Position()
    if m == nil or m ~= t.map then return false end
    if not t.name then return true end
    -- Named place: the zone itself or a town in it (a town shares its zone's map).
    local function n(s) return (s or ""):lower():gsub("[^%w]", "") end
    local want = n(t.name)
    return want == "" or n(GetZoneText and GetZoneText()) == want or n(GetSubZoneText and GetSubZoneText()) == want
      or n(GetMinimapZoneText and GetMinimapZoneText()) == want or n(GetRealZoneText and GetRealZoneText()) == want
  elseif kind == "objective" then
    -- One objective of a quest (1 = the first line in the quest log).
    if C.IsQuestDone(id) then return true end
    local q = log[id]
    if not q then return false end
    if q.complete then return true end
    local o = q.objectives and q.objectives[t.n or 1]
    return o ~= nil and o.done == true
  elseif kind == "bind" then
    local b = GetBindLocation and GetBindLocation()
    return type(b) == "string" and t.name ~= nil and b:lower():find(tostring(t.name):lower(), 1, true) ~= nil
  elseif kind == "rep" then
    reps = reps or C.RepValues()
    local v = reps[id]
    return type(v) == "number" and v >= (t.n or 0)
  elseif kind == "fp" then
    -- A flight path: the flight master's map lists it (recorded when the map opens).
    local d = LegworkDB and LegworkDB.chars and LegworkDB.chars[C.CharKey()]
    local want = type(t.name) == "string" and t.name:lower() or nil
    if not (want and d and d.taxi) then return false end
    for _, n in ipairs(d.taxi) do
      if type(n) == "string" and n:lower():find(want, 1, true) then return true end
    end
    return false
  elseif kind == "continent" then local c = C.PlayerWorld(); return c ~= nil and c == t.c
  elseif kind == "near" then return P.Near(t)
  end
  return false -- "manual" and unknown tests wait for a click
end

-- current: this step is the first open one, so "be somewhere" tests may count.
function P.IsDone(plan, step, current)
  local pr = progress(plan)
  if marked(pr, step) then return true end
  local t = step.done and step.done.t
  if WHERE[t] and not current then return false end
  local ok = test(step.done, plan)
  -- "Be somewhere" steps stay ticked once you've been there.
  if ok and WHERE[t] then pr.manual[step.id] = true end
  return ok
end

-- Steps that wait for a click or for "being somewhere". A later step finishing by itself passes them:
-- if you handed in the quest, you went there and bought what you needed.
local function passable(step)
  local t = step.done and step.done.t
  return t == nil or t == "manual" or WHERE[t] or t == "bind" or t == "visit"
end
P.Passable = passable

-- A step's text without a guide's own label: "RXP 54: Fly to Felwood" reads "Fly to Felwood", and
-- "RXP 53: Vizzie: sell junk" reads "sell junk", so the step's kind is found (#3).
function P.Bare(text)
  local t = type(text) == "string" and not (issecretvalue and issecretvalue(text)) and text or ""
  t = t:gsub("^%s+", "")
  local label, rest = t:match("^([^:]-):%s*(.+)$")
  if label and #label <= 24 and label:find("%d") then t = rest end
  local npc, after = t:match("^(%u[%w' %-]-):%s*(.+)$")
  if npc and #npc <= 20 and not npc:find("%d") then
    local a = after:lower()
    for _, w in ipairs({ "sell", "vendor", "buy", "repair", "restock", "purchase", "train", "learn", "fly", "hearth" }) do
      if a:sub(1, #w) == w then t = after; break end
    end
  end
  return t
end

-- What a step waits for you to do, when no quest or item test can see it: "merchant" (sell, buy,
-- repair), "trainer" or "fly". Plain text works too, so plans saved by older versions tick the same way.
local function starts(text, words)
  for _, w in ipairs(words) do
    if text:sub(1, #w) == w and not text:sub(#w + 1, #w + 1):match("%w") then return true end
  end
end
function P.StopKind(step)
  local d = step and step.done or {}
  if d.t == "visit" then return d.w end
  if step.mode == "fly" then return "fly" end
  if d.t ~= nil and d.t ~= "manual" and not WHERE[d.t] then return nil end
  local text = P.Bare(step.text):lower()
  if starts(text, { "hearth", "use your hearthstone" }) then return "hearth" end
  if starts(text, { "fly", "take the flight", "take a flight", "take the flight path" }) then return "fly" end
  if starts(text, { "sell", "vendor", "buy", "repair", "restock", "purchase" }) then return "merchant" end
  if starts(text, { "train", "learn" }) then return "trainer" end
end

-- The first open steps of a plan, from the last evaluation.
local function openSteps(plan, n)
  local open = {}
  for _, s in ipairs(plan.steps or {}) do
    if not s._done then open[#open + 1] = s; if #open == n then break end end
  end
  return open
end

-- Taking off on a flight ticks one flight step: the current one, or the one right after a click or
-- "be somewhere" step before it (that one is passed: you clearly moved on). One flight ticks
-- one step: the latch clears only once you're back on the ground.
local flown = false
local function checkFlight(plan, pr)
  local air = UnitOnTaxi and UnitOnTaxi("player")
  if not air then flown = false; return end
  if flown then return end
  local open = openSteps(plan, 2)
  for i, s in ipairs(open) do
    if P.StopKind(s) == "fly" then
      for j = 1, i - 1 do pr.passed[open[j].id] = true end
      pr.manual[s.id] = true
      flown = true
      return s
    end
    if not passable(s) then return end
  end
end

-- The UI's GUID for an NPC ("Creature-0-1-2-3-<npc>-<spawn>") as an npc id; nil when secret.
local function npcOf(guid)
  if type(guid) ~= "string" or (issecretvalue and issecretvalue(guid)) then return nil end
  local kind, id = guid:match("^(%a+)%-%d+%-%d+%-%d+%-%d+%-(%d+)")
  if kind == "Creature" then return tonumber(id) end
end
P.NpcOf = npcOf

-- Within yards of a map point, measured in world yards. nil when either position is unknown.
local function within(wp, yards)
  if not wp or C.Unconverted(wp) then return nil end
  local c1, x1, y1 = C.WorldPos(wp.m, wp.x, wp.y)
  local c2, x2, y2 = C.PlayerWorld()
  if not (c1 and c2) or c1 ~= c2 then return nil end
  local dx, dy = x1 - x2, y1 - y2
  return math.sqrt(dx * dx + dy * dy) <= yards
end

-- You opened a vendor ("merchant") or a trainer: tick the current step if it waits for one. Only the
-- current step, once per window. When the step names its NPC and the game says who you're talking to,
-- they must match; else you must be within 40 yards of the step's place (or it names no place).
-- Returns the step it ticked.
function P.Visited(kind, guid)
  local plan = P.Active()
  if not plan then return nil end
  P.Evaluate()
  local s = openSteps(plan, 1)[1]
  if not s or P.StopKind(s) ~= kind then return nil end
  local want, npc = s.done and tonumber(s.done.npc), npcOf(guid)
  if s.done and s.done.any then
  elseif want and npc then
    if want ~= npc then return nil end
  elseif s.wp and within(s.wp, 40) == false then
    return nil
  end
  progress(plan).manual[s.id] = true
  return s
end

-- Only finishing a quest step proves you went somewhere. Dinging a level, a rep tick or a skill-up
-- can happen anywhere, so they never pass the steps before them.
local PROVES = { quest_done = true, quest_ready = true, quest_accepted = true, objective = true, boss = true, item = true, all = true }

-- Objectives of a quest in the log: { { text, done, have, need } }
function P.Objectives(questId)
  local q = log and questId and log[questId]
  return q and q.objectives or {}
end

-- The quest a step works on, if it's a single-quest step.
function P.StepQuest(step)
  if step.q then return step.q end
  local t = step.done or {}
  if t.t == "quest_ready" or t.t == "quest_accepted" or t.t == "quest_done" then return t.id end
end

-- The quests a plan is about, as two sets of quest ids: the ones to pick up and the ones to hand in,
-- from the steps you haven't skipped. For the helper that accepts and hands in the guide's own quests.
function P.GuideQuests(plan)
  local accept, handIn = {}, {}
  if not plan then return accept, handIn end
  local pr = progress(plan)
  local function add(t)
    if type(t) ~= "table" then return end
    if t.t == "all" then
      for _, sub in ipairs(t.of or {}) do add(sub) end
    elseif type(t.id) == "number" then
      if t.t == "quest_accepted" or t.t == "quest_ready" or t.t == "quest_done" then accept[t.id] = true end
      if t.t == "quest_done" then handIn[t.id] = true end
    end
  end
  for _, step in ipairs(plan.steps or {}) do
    if not pr.skipped[step.id] then add(step.done) end
  end
  return accept, handIn
end

-- Does a step need other players? Returns true and where: a dungeon's name ("Scholomance"), or the
-- step's leg for a group quest. Dungeon steps carry inst (boss kills, "enter" steps, drops in there).
function P.StepGroup(step)
  if type(step) ~= "table" then return false end
  local d = type(step.done) == "table" and step.done or {}
  local inst = (type(step.inst) == "string" and step.inst ~= "" and step.inst) or (type(d.inst) == "string" and d.inst ~= "" and d.inst) or nil
  if inst then return true, inst end
  if d.t == "boss" or step.kind == "boss" or step.group then return true, type(step.leg) == "string" and step.leg ~= "" and step.leg or nil end
  return false
end
-- The plan's next few open steps: does one of them need a group? (So the button shows on the way there.)
function P.NeedsGroup(plan, ahead)
  local n = 0
  for _, s in ipairs(plan and plan.steps or {}) do
    if not s._done then
      local need, where = P.StepGroup(s)
      if need then return true, where end
      n = n + 1
      if n >= (ahead or 3) then break end
    end
  end
  return false
end

-- Can this step be done now? Earlier steps of its quest are done and its prerequisite quests are finished.
function P.Unblocked(plan, index)
  local step = plan.steps[index]
  if not step.q then return false end
  for i = 1, index - 1 do
    local s = plan.steps[i]
    if s.q == step.q and not s._done then return false end
  end
  for _, q in ipairs(step.pre or {}) do if not C.IsQuestDone(q) then return false end end
  if step.lvl and (UnitLevel("player") or 0) < step.lvl then return false end
  return true
end

-- The first open step, for notes.
function P.CurrentStepId(plan)
  local pr = plan and progress(plan)
  return pr and pr.cur
end

-- Recompute done flags; returns plan, doneCount, total, firstOpenIndex.
function P.Evaluate()
  local plan = P.Active()
  if not plan then return nil, 0, 0 end
  log = C.QuestLog()
  reps = nil
  local done, first = 0, nil
  local pr = progress(plan)
  pr.doneAt = pr.doneAt or {}
  checkFlight(plan, pr)
  local starting = not pr.started
  local steps = plan.steps or {}
  -- A step that finished by its own test passes the open click/travel steps before it.
  local lastAuto = 0
  for i, step in ipairs(steps) do
    local t = step.done and step.done.t
    if PROVES[t] and not pr.manual[step.id] and not pr.skipped[step.id] and test(step.done, plan) then lastAuto = i end
  end
  pr.keep = pr.keep or {}
  for i = 1, lastAuto - 1 do
    local step = steps[i]
    if passable(step) and not pr.manual[step.id] and not pr.skipped[step.id] and not pr.passed[step.id] and not pr.keep[step.id] then
      pr.passed[step.id] = true
      if not starting and ns.Journal then ns.Journal.Add("step", { plan = plan.id, step = step.id, how = "passed" }) end
      pr.doneAt[step.id] = pr.doneAt[step.id] or time()
    end
  end
  for i, step in ipairs(steps) do
    step._done = P.IsDone(plan, step, first == nil)
    if step._done then
      done = done + 1
      if not pr.doneAt[step.id] then
        pr.doneAt[step.id] = time()
        if not starting and ns.Journal then
          local how = pr.skipped[step.id] and "skip" or (pr.passed[step.id] or type(pr.there) == "table" and pr.there[step.id]) and "passed" or pr.manual[step.id] and not (step.done and WHERE[step.done.t]) and "manual" or "auto"
          ns.Journal.Add("step", { plan = plan.id, step = step.id, how = how, secs = pr.curSince and (time() - pr.curSince) or nil })
        end
      end
    elseif not first then first = i end
  end
  if starting then
    pr.started = time()
    if ns.Journal then ns.Journal.Add("plan", { plan = plan.id, goal = plan.goal, steps = #(plan.steps or {}), done = done }) end
  end
  local curId = first and plan.steps[first].id
  if curId ~= pr.cur then pr.cur, pr.curSince = curId, time() end
  return plan, done, #(plan.steps or {}), first
end

function P.ToggleManual(plan, step)
  local pr = progress(plan)
  if type(pr.there) == "table" then pr.there[step.id] = nil end
  if pr.passed[step.id] or pr.skipped[step.id] then
    -- Unticking a passed or skipped step brings it back.
    pr.passed[step.id], pr.skipped[step.id], pr.manual[step.id] = nil, nil, nil
    pr.keep = pr.keep or {}; pr.keep[step.id] = true
    pr.doneAt = pr.doneAt or {}; pr.doneAt[step.id] = nil
    if ns.Journal then ns.Journal.Add("untick", { plan = plan.id, step = step.id }) end
    return
  end
  pr.manual[step.id] = not pr.manual[step.id] or nil
  if not pr.manual[step.id] then
    pr.doneAt = pr.doneAt or {}; pr.doneAt[step.id] = nil
    if ns.Journal then ns.Journal.Add("untick", { plan = plan.id, step = step.id }) end
  end
end

function P.Skip(plan, step)
  progress(plan).skipped[step.id] = true
end

function P.IsNew(plan)
  local d, key = db(), C.CharKey()
  return (d.seen[key] or 0) < (plan.created or 0)
end

function P.MarkSeen(plan)
  db().seen[C.CharKey()] = plan.created or 0
end
