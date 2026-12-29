-- Legwork: every guide plays in Polestar. Legwork finds the steps (OneForAll, Questie or your AI app)
-- and hands each plan to Polestar as a guide; Polestar shows the steps, the arrow and the map pins and
-- ticks the steps as you play. (A player can set Polestar to Not used in Settings: then nothing here
-- runs and Legwork's own step card and arrow show the guide.)
-- Only Polestar's public API v1 is used (docs/API.md in Polestar's repository):
--   Lookup.RegisterPlanner, Lookup.BuildGuide, RegisterGuide, Engine.SetGuide, API.ReplaceSteps and On.
-- Both keep one list of what's done:
--   Legwork to Polestar   Polestar leaves a boss kill for you to tick. Legwork sees the boss die, and gives
--                         Polestar the guide again without that step (B.Follow).
--   Polestar to Legwork   what you tick or skip in Polestar's window counts in Legwork too (B.Seen).
-- Legwork's code here is its own: no Polestar code, data, art or text is copied.
local ADDON, ns = ...
local C, P = ns.C, ns.Plan
local B = {}
ns.Polestar = B

B.KIND = "legwork"   -- Polestar's guide ids for Legwork plans: lookup/legwork/<key>
B.CAP = 16           -- the newest plans registered at each load
B.WHY = "Made by Legwork from your OneForAll and Questie data. Report problems on Legwork's GitHub."
B.CURSEFORGE = "curseforge.com/wow/addons/polestar"
local L = "|cffffd14dLegwork:|r "
local function say(msg) print(L .. msg) end

-- Polestar with the public API v1 and every call Legwork uses, or nil.
function B.API()
  local ps = _G.Polestar
  local api = type(ps) == "table" and ps.API
  if not (type(api) == "table" and api.version == 1) then return nil end
  local lk, en = ps.Lookup, ps.Engine
  if not (type(lk) == "table" and type(lk.RegisterPlanner) == "function" and type(lk.BuildGuide) == "function"
    and type(ps.RegisterGuide) == "function" and type(en) == "table" and type(en.SetGuide) == "function") then return nil end
  return ps
end

-- Why guides can't play right now, or nil when Polestar is ready.
function B.Problem()
  if B.API() then return nil end
  if C.AddonState("Polestar") == "missing" then
    local lw = _G.Legwork_Inbox and _G.Legwork_Inbox.legwork
    for _, a in pairs(lw and type(lw.installed) == "table" and lw.installed or {}) do
      if type(a) == "table" and a.folder == "Polestar" then return "Polestar is installed. Quit and start the game once, then your guides show in it." end
    end
    return "Legwork needs Polestar to show guides. Open your AI app once and Legwork puts it in for you; then restart the game. (Or set Polestar to Not used on Legwork's Settings tab.)"
  end
  return "Polestar is switched off or too old for Legwork. Turn it on in the AddOns list (or update it), then restart the game."
end

-- A plan's key in Polestar: short, the same for the same plan every time, and never the goal you typed
-- (Polestar's party share sends guide ids to your group). Starts with a letter.
function B.Key(planId)
  local s, h = tostring(planId or ""), 5381
  for i = 1, #s do h = (h * 33 + s:byte(i)) % 4294967296 end
  return ("p%08x"):format(h)
end
function B.GuideId(plan) return "lookup/" .. B.KIND .. "/" .. B.Key(plan.id) end

local function planFor(key)
  for _, p in ipairs(P.Plans()) do if p.id and B.Key(p.id) == key then return p end end
end
-- The Legwork plan behind a Polestar guide id, or nil for any other guide.
function B.PlanOf(guideId)
  if type(guideId) ~= "string" then return nil end
  local key = guideId:match("^lookup/" .. B.KIND .. "/(p%x+)$")
  return key and planFor(key) or nil
end

-- ---------- steps to goals ----------
local function str(v) return type(v) == "string" and v ~= "" and not (issecretvalue and issecretvalue(v)) end
local function num(v) return type(v) == "number" end
local function round(v) return math.floor(v * 100 + 0.5) / 100 end

-- What each goal needs, as Polestar's guide format lists it (docs/PACK_FORMAT.md, "Goals").
local NEEDS = {
  accept = { quest = num, title = str }, turnin = { quest = num, title = str }, complete = { quest = num, title = str },
  destroy = { item = num, itemName = str }, equip = { item = num, itemName = str }, collect = { item = num, itemName = str }, buy = { item = num, itemName = str },
  kill = { target = str }, ["goto"] = { map = num, x = num, y = num }, enter = { location = str },
  sethome = { location = str }, fly = { location = str }, hearth = { location = str }, getfp = { location = str },
  die = { location = str, map = num, x = num, y = num }, level = { level = num }, skill = { skill = str, level = num },
  rep = { faction = num, factionName = str, standing = num }, vendor = {}, train = {}, task = { text = str },
  interact = { object = num, objName = str },
}
function B.Valid(g)
  local need = type(g) == "table" and NEEDS[g.t]
  if not need then return false end
  for k, ok in pairs(need) do if not ok(g[k]) then return false end end
  if g.x ~= nil or g.y ~= nil then
    if not (num(g.map) and num(g.x) and num(g.y)) or g.x < 0 or g.x > 100 or g.y < 0 or g.y > 100 then return false end
  end
  if g.t == "rep" and (g.standing < 1 or g.standing > 8) then return false end
  return true
end

-- The step's place, in Polestar's 0-100 coordinates. Questie's and OneForAll's Forever points are on the
-- live maps, also on the four Forever redrew: on all four they match the places in Polestar's own guides.
-- Sent as Classic points ("e") they were moved a second time and the arrow led to the wrong spot (#5).
-- Only a point that says it's a Classic one goes as "e".
-- Forever's new zones (Mount Hyjal and the others) only exist on the live map: there's no Classic frame
-- to convert from, so their points always go as live ones (#3: Hyjal steps had no arrow).
B.FOREVER_MAPS = { [2482] = true, [2548] = true, [2652] = true }
function B.Live(m, f)
  if B.FOREVER_MAPS[m] or (num(m) and m >= 2400) then return true end
  return f ~= "e"
end
local function place(g, wp)
  if not (type(wp) == "table" and num(wp.m) and num(wp.x) and num(wp.y)) then return g end
  local x, y = wp.x * 100, wp.y * 100
  if x < 0 or x > 100 or y < 0 or y > 100 then return g end
  g.map, g.x, g.y = wp.m, round(x), round(y)
  if not B.Live(wp.m, wp.f) then g.f = "e" end
  return g
end

local function questTitle(id, text)
  local q = type(text) == "string" and text:match('"(.-)"')
  if str(q) then return q end
  if C_QuestLog and C_QuestLog.GetTitleForQuestID then
    local ok, t = pcall(C_QuestLog.GetTitleForQuestID, id)
    if ok and str(t) then return t end
  end
  return "Quest " .. tostring(id)
end
local function itemName(id, text)
  if GetItemInfo then
    local ok, n = pcall(GetItemInfo, id)
    if ok and str(n) and n ~= "Item" then return n end
  end
  text = type(text) == "string" and text or ""
  local n = text:match("^Get (.-):") or text:match("^Have (.+)$") or text:match("^Delete (.+)$")
    or text:match("^Equip (.+)$") or text:match("^Buy %d+ (.+)$")
    or text:match("[Bb]uy the (.-) from ") or text:match("[Bb]uy (.-) from ")
  if str(n) then return (n:gsub("%.$", "")) end
  return "Item " .. tostring(id)
end
-- Reputation value to Polestar's standing (1 Hated ... 8 Exalted).
local STANDING = { { 42000, 8 }, { 21000, 7 }, { 9000, 6 }, { 3000, 5 }, { 0, 4 }, { -3000, 3 }, { -6000, 2 } }
local function standing(v)
  for _, s in ipairs(STANDING) do if v >= s[1] then return s[2] end end
  return 1
end
local function factionName(id, text, known)
  if str(known) then return known end
  if C_Reputation and C_Reputation.GetFactionDataByID then
    local ok, f = pcall(C_Reputation.GetFactionDataByID, id)
    if ok and type(f) == "table" and str(f.name) then return f.name end
  end
  if GetFactionInfoByID then
    local ok, n = pcall(GetFactionInfoByID, id)
    if ok and str(n) then return n end
  end
  return type(text) == "string" and text:match(" with (.-)%.?$") or nil
end

-- One Legwork completion test as a Polestar goal (nil when there's no matching verb).
local function trim(s) return (s:gsub("^%s+", ""):gsub("%s+$", "")) end
local function flight(step)
  local text = P.Bare(step.text)
  local to = text:match("^[Ff]ly to ([^%.,%(]+)") or text:match("^[Ff]ly from .- to ([^%.,%(]+)")
    or text:match("^[Tt]ake the flight to ([^%.,%(]+)")
  if to then return { t = "fly", location = trim(to) } end
end
-- "Hearth to Everlook", "Use your Hearthstone to go to Orgrimmar".
local function hearth(step)
  local text = P.Bare(step.text)
  local lower = text:lower()
  if not (lower:find("^hearth") or lower:find("^use your hearthstone")) then return nil end
  local to = text:match(" to ([^%.,%(]+)")
  if not to then return nil end
  to = trim(to):gsub("^go to ", ""):gsub("^the ", "")
  return { t = "hearth", location = to }
end
local function goalOf(step, d)
  d = type(d) == "table" and d or {}
  local t, id, text = d.t, d.id, step.text
  -- A flight first: its test is where you land, but Polestar's fly goal knows the flight itself.
  if step.mode == "fly" or (P.StopKind and P.StopKind(step) == "fly") then
    local f = flight(step)
    if f then return f end
  end
  if t == "quest_accepted" then
    return { t = "accept", quest = id, title = questTitle(id, text), npcName = str(step.npc) and step.npc or nil, minLevel = num(step.lvl) and step.lvl or nil }
  elseif t == "quest_ready" then return { t = "complete", quest = id, title = questTitle(id, text) }
  elseif t == "quest_done" then return { t = "turnin", quest = id, title = questTitle(id, text), npcName = str(step.npc) and step.npc or nil }
  elseif t == "item" and str(text) and (text:find("^Buy ") or text:find("[%.,] [Bb]uy ") or text:find(": sold by ", 1, true)) then
    local who = type(step.wp) == "table" and str(step.wp.title) and step.wp.title or nil
    return { t = "buy", item = id, itemName = itemName(id, text), npcName = str(step.npc) and step.npc or who, count = num(d.n) and d.n > 1 and d.n or 1 }
  elseif t == "item" then return { t = "collect", item = id, itemName = itemName(id, text), count = num(d.n) and d.n > 1 and d.n or nil }
  elseif t == "noitem" then return { t = "destroy", item = id, itemName = itemName(id, text) }
  elseif t == "gear" then return { t = "equip", item = id, itemName = itemName(id, text) }
  elseif t == "boss" then return { t = "kill", target = d.name, npc = type(d.ids) == "table" and num(d.ids[1]) and d.ids[1] or nil }
  elseif t == "level" then return { t = "level", level = d.n }
  elseif t == "skill" then return { t = "skill", skill = d.name, level = d.n }
  elseif t == "rep" then
    return num(id) and num(d.n) and { t = "rep", faction = id, factionName = factionName(id, text, d.name), standing = standing(d.n) } or nil
  elseif t == "objective" then
    -- One line of a quest: Polestar watches that line (quest and oi) when it knows what the line is
    -- about. The connector's fit check fills that in (ob: a kill, an item or an object, with its name).
    local ob = type(d.ob) == "table" and d.ob or nil
    if not (ob and num(id) and str(ob.name)) then return nil end
    local oi = num(d.n) and d.n >= 1 and d.n or 1
    local title = questTitle(id, text:match('%(for (".-")%)') or "")
    if ob.k == "kill" then
      return { t = "kill", target = ob.name, npc = num(ob.id) and ob.id or nil, quest = id, oi = oi, title = title }
    elseif ob.k == "item" and num(ob.id) then
      return { t = "collect", item = ob.id, itemName = ob.name, quest = id, oi = oi, title = title }
    elseif ob.k == "object" and num(ob.id) then
      return { t = "interact", object = ob.id, objName = ob.name, quest = id, oi = oi, title = title }
    end
    return nil
  elseif t == "bind" then return { t = "sethome", location = d.name }
  elseif t == "zone" then
    if str(d.name) then return { t = "enter", location = d.name } end
    return place({ t = "goto", text = text }, step.wp)
  elseif t == "near" then
    local at = { m = d.m, x = d.x, y = d.y, f = d.f or (step.wp and step.wp.f) }
    if step.kind == "die" then
      return place({ t = "die", location = (step.wp and str(step.wp.title)) and step.wp.title or "Spirit Healer" }, at)
    end
    return place({ t = "goto", text = (step.wp and str(step.wp.title)) and step.wp.title or text }, at)
  elseif t == "fp" then
    return str(d.name) and { t = "getfp", location = d.name } or nil
  end
  if t == nil or t == "manual" or step.mode == "hearth" then
    local h = hearth(step)
    if h then return h end
  end
  -- Stops with no test of their own (also old plain-text plans): a flight, a vendor, a trainer.
  local stop = P.StopKind and P.StopKind(step)
  if stop == "merchant" or stop == "trainer" then
    return { t = stop == "trainer" and "train" or "vendor", npc = num(tonumber(d.npc)) and tonumber(d.npc) or nil, npcName = str(step.npc) and step.npc or nil }
  end
end

-- A Legwork step as a Polestar step: its goals, the place on the first one, and the step's reason as
-- the note. A goal Polestar would refuse becomes a task with the step's text, so a guide is never refused.
function B.Step(step)
  local d = step.done or {}
  local goals = {}
  local subs = d.t == "all" and type(d.of) == "table" and d.of or { d }
  for _, sub in ipairs(subs) do
    local g = goalOf(step, sub)
    if g and B.Valid(g) then goals[#goals + 1] = g end
  end
  if #goals == 0 or (d.t == "all" and #goals < #subs) then
    goals = { { t = "task", text = str(step.text) and step.text or "Step" } }
    -- A plain step with a place: Polestar's arrow leads to goals it goes to, not to tasks, so a goto
    -- leads there first and the task is ticked by hand after (#3).
    local wp = step.wp
    if type(wp) == "table" and num(wp.m) and num(wp.x) and num(wp.y) then
      local go = place({ t = "goto", text = str(wp.title) and wp.title or nil }, wp)
      if B.Valid(go) then table.insert(goals, 1, go) end
    end
  end
  local first = goals[1]
  if first.map == nil then place(first, step.wp) end
  if not B.Valid(first) then first.map, first.x, first.y, first.f = nil, nil, nil, nil end
  if step.group then for _, g in ipairs(goals) do g.group = true end end
  return { goals = goals, note = str(step.why) and step.why or nil }
end

-- A step that waits for a boss, and the boss is dead (since the plan was saved).
local function slain(plan, s)
  local d = type(s.done) == "table" and s.done or {}
  local boss = d.t == "boss"
  for _, sub in ipairs(d.t == "all" and type(d.of) == "table" and d.of or {}) do
    if type(sub) == "table" and sub.t == "boss" then boss = true end
  end
  if not boss then return false end
  local ok, dead = pcall(P.Test, plan, d)
  return ok and dead == true
end

-- The steps for Polestar and, in the same order, the ids of the plan's steps they stand for. Steps whose boss
-- is dead are left out, except the ones in keep. When nothing is left, one step stays that is done already
-- (being level 1 or more), so the guide ends by itself: Polestar takes no empty list. That is the third value.
function B.Steps(plan, keep)
  local out, ids, last = {}, {}, nil
  local all = plan.steps or {}
  for i, s in ipairs(all) do
    if type(s) == "table" then
      local to = s.mode == "cross" and type(all[i + 1]) == "table" and type(all[i + 1].wp) == "table"
      -- "Travel to Kalimdor": left out when the next step has a place, for Polestar then draws the whole way there,
      -- with the right zeppelin or boat. The bare line had no arrow.
      if to and not (keep and keep[s.id]) then -- left out
      elseif slain(plan, s) and not (keep and keep[s.id]) then last = s
      else out[#out + 1] = B.Step(s); ids[#ids + 1] = s.id or false end
    end
  end
  if #out > 0 or not last then return out, ids, false end
  return { { goals = { { t = "level", level = 1, text = str(last.text) and last.text or nil } } } }, { last.id or false }, true
end

-- Polestar calls this with a plan's key: the guide, built from the plan in the inbox.
function B.Build(key)
  local plan = planFor(key)
  if not plan then return nil, "Legwork has no plan for this guide any more" end
  local steps, ids, over = B.Steps(plan)
  if #steps == 0 then return nil, "noguide" end
  B.sent[B.GuideId(plan)], B.over[B.GuideId(plan)] = ids, over
  local title = tostring(plan.goal or "Legwork guide"):sub(1, 64)
  return { title = title, steps = steps, category = "Legwork", why = B.WHY }
end

-- ---------- one list of what's done ----------
B.sent = {}      -- guide id -> the ids of the plan's steps, in the order Polestar has them
local shown      -- the guide in Polestar's active tab
local at = {}    -- guide id -> { i = the step it shows (its place in B.sent), ids = that list }, this session
B.over = {}      -- guide id -> true: Polestar was told that nothing is left
local soon = false
-- Is any guide open in Polestar, Legwork's or its own?
function B.Open() return shown ~= nil end
-- Does Polestar show this plan? false: another guide is on. Otherwise true (or nil when it hasn't said yet)
-- and the plan's step it is on, when that is known.
function B.Showing(plan)
  if not shown then return nil end
  local gid = plan and plan.id and B.GuideId(plan)
  if shown ~= gid then return false end
  local on = at[gid]
  local id = on and on.ids and on.ids[on.i]
  for _, s in ipairs(id and plan.steps or {}) do if type(s) == "table" and s.id == id and not s._done then return true, s end end
  return true
end
-- Polestar allows no changes from inside its own messages, so whatever follows happens a moment later.
local function later()
  if soon then return end
  soon = true
  C_Timer.After(0, function() soon = false; if ns.UI and ns.UI.Refresh then ns.UI.Refresh() end end)
end

-- Legwork to Polestar: a boss of the guide died, so the guide goes to Polestar again without that step. A boss
-- step you ticked there yourself is behind you and stays where it is. Called from Legwork's own events.
function B.Follow(plan)
  if ns.OwnGuide and ns.OwnGuide() then return false end
  local ps = plan and plan.id and B.API()
  local gid = ps and B.GuideId(plan)
  local had = gid and B.sent[gid]
  if not had or type(ps.API.ReplaceSteps) ~= "function" then return false end
  local behind = {}
  for i = 1, math.min(((at[gid] or {}).i or 1) - 1, #had) do behind[had[i]] = true end
  local steps, ids, over = B.Steps(plan, behind)
  local same = #ids == #had
  for i, id in ipairs(ids) do if had[i] ~= id then same = false end end
  if #steps == 0 or same and not over or over and B.over[gid] then return false end
  B.sent[gid] = ids -- first: Polestar answers with its messages while it does this
  local ok, res, why = pcall(ps.API.ReplaceSteps, gid, steps)
  if ok and res then B.over[gid] = over; return true end
  B.sent[gid] = had
  if ok and why == "busy" then later() end
  return false
end

-- Polestar to Legwork: the step Polestar shows. Every step before it that no event can prove (a stop, a
-- walk, a plain line, a boss) was ticked or skipped there. Quest steps keep their own tests.
function B.Seen(gid, index)
  local plan = B.PlanOf(gid)
  local ids = plan and B.sent[gid]
  if not ids then return false end
  if type(index) ~= "number" then
    -- No step: the guide is done, but only when it showed one before (at login it shows none for a moment).
    if at[gid] == nil then return false end
    index = #ids + 1
  end
  if at[gid] and at[gid].i == index and at[gid].ids == ids then return false end
  at[gid] = { i = index, ids = ids }
  local by, there = {}, {}
  for _, s in ipairs(plan.steps or {}) do if type(s) == "table" and s.id then by[s.id] = s end end
  for i = 1, math.min(index - 1, #ids) do
    local s = by[ids[i]]
    if s and (P.Passable(s) or type(s.done) == "table" and s.done.t == "boss") then there[s.id] = true end
  end
  P.Follow(plan, there)
  return true
end

-- The guide you had open before Legwork's took its tab comes back when Legwork's is done.
function B.Back()
  local m = LegworkDB and LegworkDB.polestar
  local back = type(m) == "table" and m.back
  if not back then return false end
  m.back = nil
  local ps = B.API()
  if not ps or shown ~= m.guide then return false end -- you moved on by yourself
  local ok, res = pcall(ps.Engine.SetGuide, back)
  return ok and res and true or false
end

-- ---------- registering and playing ----------
local planned = false
function B.Hook()
  local ps = B.API()
  if not ps then return false end
  if not planned then
    planned = true
    pcall(ps.Lookup.RegisterPlanner, B.KIND, B.Build)
    if type(ps.On) == "function" then
      -- The guide Polestar shows: when it's a Legwork plan, that plan is the one Legwork follows too.
      pcall(ps.On, "GUIDE_CHANGED", function(guideId)
        shown = guideId
        local plan = B.PlanOf(guideId)
        if plan and P.Active() and P.Active().id ~= plan.id then P.SetActive(plan.id) end
        later() -- the marks and areas follow the guide you look at
      end)
      pcall(ps.On, "STEP_CHANGED", function(index)
        if shown and B.Seen(shown, index) then later() end
      end)
      pcall(ps.On, "TABS_CHANGED", function(tabs, active)
        local t = type(tabs) == "table" and tabs[active]
        if type(t) ~= "table" then return end
        shown = t.guideId
        if type(t.stepIndex) == "number" and B.Seen(t.guideId, t.stepIndex) then later() end
      end)
    end
  end
  return true
end

-- Builds and registers one plan's guide. Returns its id, or nil and why.
function B.Register(plan)
  local ps = B.API()
  if not ps then return nil, B.Problem() end
  if not (plan and plan.id) then return nil, "no plan" end
  B.Hook()
  local ok, guide, why = pcall(ps.Lookup.BuildGuide, B.KIND, B.Key(plan.id))
  if not ok then return nil, tostring(guide) end
  if type(guide) ~= "table" then return nil, tostring(why or "noguide") end
  guide.author, guide.category, guide.why = "Legwork", "Legwork", B.WHY
  local ok2, res, why2 = pcall(ps.RegisterGuide, guide)
  if not ok2 then return nil, tostring(res) end
  if not res then return nil, tostring(why2 or "refused") end
  return guide.id
end

-- At every load: the newest plans become Polestar guides again (Polestar keeps nothing of them across a
-- reload), so a guide Polestar had open comes back with its ticks.
function B.RegisterAll()
  if not B.Hook() then return 0 end
  local n = 0
  for i, p in ipairs(P.Plans()) do
    if i > B.CAP then break end
    if B.Register(p) then n = n + 1 end
  end
  return n
end

-- Shows a plan in Polestar's guide window. quiet: no chat line.
function B.Play(plan, quiet)
  if not plan then return false end
  local problem = B.Problem()
  if problem then say(problem); return false end
  local goal = plan.goal or "your guide"
  local gid, err = B.Register(plan)
  if not gid then
    say(("Polestar couldn't take %s (%s). Please tell us on Legwork's GitHub."):format(goal, err or "?"))
    return false
  end
  local before = shown
  local ok, res = pcall(B.API().Engine.SetGuide, gid)
  if not (ok and res) then
    say(("Polestar couldn't open %s. Is Polestar's guide pack switched on?"):format(goal))
    return false
  end
  P.SetActive(plan.id)
  local was = type(LegworkDB.polestar) == "table" and LegworkDB.polestar or {}
  local back = was.back
  if type(before) == "string" and not B.PlanOf(before) and not before:find("^lookup/") then back = before end
  LegworkDB.polestar = { plan = plan.id, guide = gid, t = time(), back = back }
  if not quiet then say(("playing %s in Polestar."):format(goal)) end
  if ns.Screen and C_Timer then C_Timer.After(3, function() pcall(ns.Screen.QuestList) end) end -- its window may have opened over the quest list
  return true
end

function B.Shows(plan)
  local on = type(shown) == "string" and B.PlanOf(shown)
  return on and on.id == plan.id or false
end

-- Hooked as this file loads: Polestar is an OptionalDep, so it's loaded already.
B.Hook()
