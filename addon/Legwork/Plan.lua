-- Legwork: plans from the inbox, step completion, and the TomTom arrow.
local ADDON, ns = ...
local C = ns.C
local P = {}
ns.Plan = P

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
  db().active[C.CharKey()] = planId
  P.activeStep = nil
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
  return d.progress[key][plan.id]
end

-- Evaluate one step's completion test against live game state.
local log
local function test(t, plan)
  t = t or {}
  local kind, id = t.t, t.id
  if kind == "all" then
    for _, sub in ipairs(t.of or {}) do if not test(sub, plan) then return false end end
    return #(t.of or {}) > 0
  end
  if kind == "quest_done" then return C.IsQuestDone(id)
  elseif kind == "quest_accepted" then return C.IsQuestDone(id) or (log[id] ~= nil)
  elseif kind == "quest_ready" then return C.IsQuestDone(id) or (log[id] and log[id].complete) or false
  elseif kind == "item" then return C.ItemCount(id) >= (t.n or 1)
  elseif kind == "gear" then return (IsEquippedItem and IsEquippedItem(id)) or C.ItemCount(id) >= 1
  elseif kind == "boss" then
    -- Killed since this plan was saved (an older kill was another run).
    local at = ns.Records and ns.Records.KilledAt(t.name)
    return at ~= nil and at >= ((plan and plan.created) or 0)
  elseif kind == "level" then return (UnitLevel("player") or 0) >= (t.n or 0)
  elseif kind == "skill" then return C.SkillRank(t.name) >= (t.n or 0)
  elseif kind == "zone" then local m = C.Position(); return m == t.map
  elseif kind == "continent" then local c = C.PlayerWorld(); return c ~= nil and c == t.c
  elseif kind == "near" then
    if t.inst and C.InstanceName() == t.inst then return true end
    local m, x, y = C.Position()
    if m and x and m == t.m then
      local dx, dy = x - (t.x or 0), y - (t.y or 0)
      return math.sqrt(dx * dx + dy * dy) <= (t.r or 0.02)
    end
    return false
  end
  return false -- "manual" and unknown tests wait for a click
end

function P.IsDone(plan, step)
  local pr = progress(plan)
  if pr.manual[step.id] or pr.skipped[step.id] then return true end
  local ok = test(step.done, plan)
  -- "Be somewhere" steps stay ticked once you've been there.
  if ok and step.done and (step.done.t == "near" or step.done.t == "continent") then pr.manual[step.id] = true end
  return ok
end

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

-- Can this step be done now? Earlier steps of its quest are done and its prerequisite quests are finished.
function P.Unblocked(plan, index)
  local step = plan.steps[index]
  if not step.q then return false end
  for i = 1, index - 1 do
    local s = plan.steps[i]
    if s.q == step.q and not s._done then return false end
  end
  for _, q in ipairs(step.pre or {}) do if not C.IsQuestDone(q) then return false end end
  return true
end

-- A step you could do now that is much closer than the current one (same map, under half the distance).
function P.Closer(plan, cur)
  if not (plan and cur) then return nil end
  local m, x, y = C.Position()
  if not (m and x) then return nil end
  local function d(s)
    local wp = s.wp
    if wp and wp.m == m then local dx, dy = wp.x - x, wp.y - y; return math.sqrt(dx * dx + dy * dy) end
  end
  local limit = d(cur)
  limit = limit and limit * 0.5 or 0.25
  local best, bestD
  for i, s in ipairs(plan.steps or {}) do
    if s ~= cur and not s._done and s.wp and s.wp.m == m then
      local ds = d(s)
      if ds and ds < limit and (not bestD or ds < bestD) and P.Unblocked(plan, i) then best, bestD = s, ds end
    end
  end
  return best
end

-- The step the card shows, for notes and the target button.
function P.CurrentStepId(plan)
  local pr = plan and progress(plan)
  return pr and pr.cur
end

-- Replan: a flag the connector sees in the snapshot ("the player asked to replan this plan").
function P.RequestReplan()
  local plan = P.Active()
  if not plan then return false end
  local d = db()
  d.replan = d.replan or {}
  d.replan[C.CharKey()] = { plan = plan.id, t = time() }
  if ns.Journal then ns.Journal.Add("replan", { plan = plan.id, step = P.CurrentStepId(plan) }) end
  return true
end

function P.ReplanPending()
  local d = db()
  local r = d.replan and d.replan[C.CharKey()]
  if not r then return nil end
  local plan = P.Find(r.plan)
  -- Done once a newer version of that plan has arrived.
  if plan and (plan.created or 0) > (r.t or 0) then d.replan[C.CharKey()] = nil; return nil end
  return r
end

-- Recompute done flags; returns plan, doneCount, total, firstOpenIndex.
function P.Evaluate()
  local plan = P.Active()
  if not plan then return nil, 0, 0 end
  log = C.QuestLog()
  local done, first = 0, nil
  local pr = progress(plan)
  pr.doneAt = pr.doneAt or {}
  local starting = not pr.started
  for i, step in ipairs(plan.steps or {}) do
    step._done = P.IsDone(plan, step)
    if step._done then
      done = done + 1
      if not pr.doneAt[step.id] then
        pr.doneAt[step.id] = time()
        if not starting and ns.Journal then
          local how = pr.skipped[step.id] and "skip" or pr.manual[step.id] and step.done and step.done.t ~= "near" and step.done.t ~= "continent" and "manual" or "auto"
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

-- The arrow: Legwork owns exactly one waypoint, for the current step.
-- TomTom if it's there; otherwise the game's own map pin.
local wpHandle, pinned
function P.ClearWaypoint()
  if wpHandle and TomTom and TomTom.RemoveWaypoint then pcall(TomTom.RemoveWaypoint, TomTom, wpHandle) end
  wpHandle = nil
  if pinned and C_Map and C_Map.ClearUserWaypoint then pcall(C_Map.ClearUserWaypoint) end
  pinned = nil
end

function P.PointAt(step)
  P.ClearWaypoint()
  if ns.Settings and not ns.Settings.On("arrow") then return false end
  local wp = step and step.wp
  if not (wp and wp.m and wp.x and wp.y) then return false end
  if TomTom and TomTom.AddWaypoint then
    local ok, uid = pcall(TomTom.AddWaypoint, TomTom, wp.m, wp.x, wp.y, {
      title = "Legwork: " .. (wp.title or step.text or ""),
      persistent = false, minimap = true, world = true, crazy = true, from = "Legwork",
    })
    if ok and uid then
      wpHandle = uid
      if TomTom.SetCrazyArrow then pcall(TomTom.SetCrazyArrow, TomTom, uid, 15, wp.title or "Legwork") end
      return true
    end
  end
  if C_Map and C_Map.SetUserWaypoint and UiMapPoint and C_Map.CanSetUserWaypointOnMap and C_Map.CanSetUserWaypointOnMap(wp.m) then
    pcall(C_Map.SetUserWaypoint, UiMapPoint.CreateFromCoordinates(wp.m, wp.x, wp.y))
    if C_SuperTrack and C_SuperTrack.SetSuperTrackedUserWaypoint then pcall(C_SuperTrack.SetSuperTrackedUserWaypoint, true) end
    pinned = true
    return true
  end
  return false
end

-- Yards to the arrow's target, if TomTom can tell.
function P.Distance()
  if wpHandle and TomTom and TomTom.GetDistanceToWaypoint then
    local ok, d = pcall(TomTom.GetDistanceToWaypoint, TomTom, wpHandle)
    if ok and type(d) == "number" then return math.floor(d + 0.5) end
  end
end
