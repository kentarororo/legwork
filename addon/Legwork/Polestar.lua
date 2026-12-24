-- Legwork: every guide plays in Polestar. Legwork finds the steps (OneForAll, Questie or your AI app)
-- and hands each plan to Polestar as a guide; Polestar shows the steps, the arrow and the map pins and
-- ticks the steps as you play. (A player can set Polestar to Not used in Settings: then nothing here
-- runs and Legwork's own step card and arrow show the guide.)
-- Only Polestar's public API v1 is used (docs/API.md in Polestar's repository):
--   Lookup.RegisterPlanner, Lookup.BuildGuide, RegisterGuide, Engine.SetGuide and On.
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
  destroy = { item = num, itemName = str }, equip = { item = num, itemName = str }, collect = { item = num, itemName = str },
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

function B.Steps(plan)
  local out = {}
  for _, s in ipairs(plan.steps or {}) do
    if type(s) == "table" then out[#out + 1] = B.Step(s) end
  end
  return out
end

-- Polestar calls this with a plan's key: the guide, built from the plan in the inbox (no quest state
-- read here, so the same plan builds the same guide at every load).
function B.Build(key)
  local plan = planFor(key)
  if not plan then return nil, "Legwork has no plan for this guide any more" end
  local steps = B.Steps(plan)
  if #steps == 0 then return nil, "noguide" end
  local title = tostring(plan.goal or "Legwork guide"):sub(1, 64)
  return { title = title, steps = steps, category = "Legwork", why = B.WHY }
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
        local plan = B.PlanOf(guideId)
        if plan and P.Active() and P.Active().id ~= plan.id then P.SetActive(plan.id) end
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
  local ok, res = pcall(B.API().Engine.SetGuide, gid)
  if not (ok and res) then
    say(("Polestar couldn't open %s. Is Polestar's guide pack switched on?"):format(goal))
    return false
  end
  P.SetActive(plan.id)
  LegworkDB.polestar = { plan = plan.id, guide = gid, t = time() }
  if not quiet then say(("playing %s in Polestar (type /polestar to show or hide it)."):format(goal)) end
  return true
end

-- Hooked as this file loads: Polestar is an OptionalDep, so it's loaded already.
B.Hook()
