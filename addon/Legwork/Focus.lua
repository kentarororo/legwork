-- Legwork: who and what your quests need right now, and where that is.
-- Everything that points at things in the world reads this one list: the marks over mobs, the ping, the
-- target button (Target.lua) and the areas on your maps (Areas.lua).
--
-- It works for every quest in your log, whoever's guide you follow or none at all:
--   1. The step you're on, when a Legwork guide plays. Those come first.
--   2. Every other quest in your log: its open objectives, or who takes it back once it's ready.
-- Who and where comes from QuestieDB, the quest data addon Legwork comes with, through its public function
-- GetLibQuestieDB, so a quest you picked up a second ago counts at once. Without it (switched off, or too
-- old) the step's own names and places stand in, which the AI app wrote into the guide.
local ADDON, ns = ...
local C, P = ns.C, ns.Plan
local F = {}
ns.Focus = F

F.CONTRACT = 7      -- the version of QuestieDB's public functions this was written against
F.MANY = 40         -- an item more creatures drop than this is a zone's common loot: only the quest's own zone counts
F.POINTS = 400      -- places kept for one line of a quest
F.CAMP_YD = 45      -- spawns this close together are one area
F.AREAS = 60        -- areas kept for one map, the biggest first

local function str(v) return type(v) == "string" and v ~= "" and not C.Secret(v) end
local function at(v, k) if type(v) == "table" then return v[k] end end
local function low(s) return s:lower() end

-- ---------- QuestieDB ----------
local lib, asked = nil, false
function F.DB()
  if not ns.Settings.Uses("QuestieDB") then return nil end
  if asked then return lib end
  if type(_G.GetLibQuestieDB) ~= "function" then return nil end
  asked = true
  -- The third argument takes QuestieDB's version warnings: Legwork keeps the two in step itself.
  local ok, got = pcall(_G.GetLibQuestieDB, F.CONTRACT, ADDON, function() end)
  lib = ok and type(got) == "table" and got.Quest and got.Npc and got or nil
  return lib
end
local function get(kind, id, field)
  local e = lib and lib[kind]
  if not (e and id) then return nil end
  local ok, v = pcall(e.Get, id, field)
  if ok then return v end
end

-- QuestieDB's zone numbers to the game's map numbers.
local maps
local function mapOf(area)
  if not maps then
    maps = {}
    local ok, z = pcall(function() return lib.Support.Get("ZoneDB").private end)
    for _, k in ipairs({ "areaIdToUiMapId", "areaIdToUiMapIdOverride" }) do
      local t = ok and type(z) == "table" and z[k]
      if type(t) == "string" then
        for a, m in t:gmatch("%[(%d+)%]%s*=%s*(%d+)") do maps[tonumber(a)] = tonumber(m) end
      elseif type(t) == "table" then
        for a, m in pairs(t) do maps[a] = m end
      end
    end
  end
  local m = maps[area]
  return m and m > 0 and m or nil
end

-- Every place of one creature or object: { m, x, y } with x and y from 0 to 1. only: just this map.
local function spread(sp, out, only)
  for area, pts in pairs(type(sp) == "table" and sp or {}) do
    local m = mapOf(area)
    if m and (not only or m == only) and type(pts) == "table" then
      for _, p in pairs(pts) do
        local x, y = at(p, 1), at(p, 2)
        -- -1, -1 means "somewhere in this dungeon".
        if type(x) == "number" and type(y) == "number" and x >= 0 and y >= 0 and #out < F.POINTS then
          out[#out + 1] = { m = m, x = x / 100, y = y / 100 }
        end
      end
    end
  end
  return out
end
local function places(kind, id, out, only) return spread(get(kind, id, "spawns"), out, only) end

-- ---------- one quest ----------
-- Stand-ins of the game's own ("PvP Mine Credit Marker"): nobody you can meet.
local function real(n)
  local l = str(n) and low(n)
  return l and not (l:find("credit") or l:find("trigger") or l:find("marker") or l:find("dnt", 1, true) or l:find("firework guy", 1, true) or l:find("%[")) or false
end
local TALK, KILL = "talk", "kill"
-- What you do there, from QuestieDB's icon numbers: 3, 4, 5 and 17 are look, use, talk and interact.
local function doing(icon) return (icon == 3 or icon == 4 or icon == 5 or icon == 17) and TALK or KILL end

-- A line: { kind, words = { what its quest log line may say }, npcs = { { id, name } }, objects = { id } }
local function line(kind) return { kind = kind, words = {}, npcs = {}, objects = {}, spots = {} } end
local function addNpc(l, id, only)
  local n = get("Npc", id, "name")
  if not real(n) then return end
  local n0 = #l.spots
  places("Npc", id, l.spots, only)
  if only and #l.spots == n0 then return end
  l.npcs[#l.npcs + 1] = { id = id, name = n }
end
local function addObject(l, id, only)
  l.objects[#l.objects + 1] = id
  places("Object", id, l.spots, only)
end
local function word(l, w) if str(w) then l.words[#l.words + 1] = low(w) end end

-- Where an item comes from: who drops it, what holds it, else who sells it, else the bag or chest it is in.
local function count(t) local n = 0; for _ in pairs(type(t) == "table" and t or {}) do n = n + 1 end return n end
local function source(l, item, zone, inner)
  local n0 = #l.npcs + #l.objects
  local function from(field, add)
    local t = get("Item", item, field)
    local n = count(t)
    if n == 0 or n > F.MANY and not zone then return end
    for _, id in pairs(t) do add(l, id, n > F.MANY and zone or nil) end
  end
  from("npcDrops", addNpc); from("objectDrops", addObject)
  if #l.npcs + #l.objects > n0 then return end
  from("vendors", addNpc)
  if #l.npcs > 0 then l.kind = TALK; return end
  local bag = get("Item", item, "itemDrops")
  if not inner and count(bag) <= F.MANY then for _, id in pairs(type(bag) == "table" and bag or {}) do source(l, id, zone, true) end end
end

local cache = {}
-- { lines = {...}, extra = {...}, giver = line, ender = line } for a quest, or nil when QuestieDB doesn't know it.
function F.Quest(id)
  if not F.DB() then return nil end
  if cache[id] ~= nil then return cache[id] or nil end
  local ob, by, to = get("Quest", id, "objectives"), get("Quest", id, "startedBy"), get("Quest", id, "finishedBy")
  if not (ob or by or to) then cache[id] = false; return nil end
  local zone = get("Quest", id, "zoneOrSort")
  zone = type(zone) == "number" and zone > 0 and mapOf(zone) or nil
  local q = { lines = {} }
  local function put(l, name) l.name = name; q.lines[#q.lines + 1] = l end
  for _, o in pairs(at(ob, 1) or {}) do
    local l = line(doing(at(o, 3)))
    addNpc(l, at(o, 1)); word(l, at(o, 2)); word(l, get("Npc", at(o, 1), "name"))
    put(l, str(at(o, 2)) and at(o, 2) or get("Npc", at(o, 1), "name"))
  end
  for _, o in pairs(at(ob, 2) or {}) do
    local l = line(TALK)
    addObject(l, at(o, 1)); word(l, at(o, 2)); word(l, get("Object", at(o, 1), "name"))
    put(l, str(at(o, 2)) and at(o, 2) or get("Object", at(o, 1), "name"))
  end
  for _, o in pairs(at(ob, 3) or {}) do
    local l, item = line(KILL), at(o, 1)
    local name = get("Item", item, "name")
    word(l, at(o, 2)); word(l, name)
    source(l, item, zone)
    put(l, name)
  end
  for _, o in pairs(at(ob, 5) or {}) do -- any one of several creatures counts
    local l = line(doing(at(o, 4)))
    for _, npc in pairs(at(o, 1) or {}) do addNpc(l, npc) end
    word(l, at(o, 3)); word(l, get("Npc", at(o, 2), "name"))
    put(l, str(at(o, 3)) and at(o, 3) or get("Npc", at(o, 2), "name"))
  end
  local go = get("Quest", id, "triggerEnd") -- a place to walk to
  if at(go, 1) and type(at(go, 2)) == "table" then
    local l = line("go")
    word(l, at(go, 1))
    spread(at(go, 2), l.spots)
    put(l, at(go, 1))
  end
  -- What the quest log doesn't list: the cannon to use, the brazier to light. index: the objective it is for.
  q.extra = {}
  for _, o in pairs(get("Quest", id, "extraObjectives") or {}) do
    local l = line(at(o, 2) == 1 and KILL or TALK)
    l.index = at(o, 4)
    if type(at(o, 1)) == "table" then spread(at(o, 1), l.spots) end
    for _, ref in pairs(type(at(o, 5)) == "table" and at(o, 5) or {}) do
      if at(ref, 1) == "monster" then addNpc(l, at(ref, 2)) elseif at(ref, 1) == "object" then addObject(l, at(ref, 2)) end
    end
    l.name = str(at(o, 3)) and at(o, 3) or l.npcs[1] and l.npcs[1].name or get("Object", l.objects[1], "name")
    q.extra[#q.extra + 1] = l
  end
  local function who(v)
    local l = line(TALK)
    for _, npc in pairs(at(v, 1) or {}) do addNpc(l, npc) end
    for _, obj in pairs(at(v, 2) or {}) do addObject(l, obj) end
    for _, item in pairs(at(v, 3) or {}) do l.kind = KILL; source(l, item, zone) end -- a quest that starts from loot
    l.name = l.npcs[1] and l.npcs[1].name or get("Object", l.objects[1], "name")
    return l
  end
  q.giver, q.ender = who(by), who(to)
  cache[id] = q
  return q
end

-- The quest log's own line for a line of QuestieDB's: by its words, or the only one there is.
local function inLog(l, objectives, alone)
  for _, w in ipairs(l.words) do
    for _, o in ipairs(objectives) do if o.text and low(o.text):find(w, 1, true) then return o end end
  end
  if alone and #objectives == 1 then return objectives[1] end
end

-- ---------- the step ----------
-- The step of a Legwork guide you're on, wherever it plays; nil with another guide on, or none.
function F.Step()
  local own = ns.OwnGuide and ns.OwnGuide()
  if own and not (ns.Settings.On("owncard")) then return nil end
  if not own and not (ns.Polestar and ns.Polestar.API()) then return nil end
  local plan = P.Active()
  if not plan then return nil end
  if not own then
    local on, step = ns.Polestar.Showing(plan)
    if on == false then return nil end
    if step then return step, plan end
  end
  for _, s in ipairs(plan.steps or {}) do if not s._done then return s, plan end end
end
local QUEST = { quest_accepted = true, quest_ready = true, quest_done = true, objective = true }
local function questsOf(step)
  local out, seen = {}, {}
  local function add(id) if type(id) == "number" and not seen[id] then seen[id] = true; out[#out + 1] = id end end
  local function walk(d)
    if type(d) ~= "table" then return end
    if QUEST[d.t] then add(d.id) end
    for _, sub in ipairs(type(d.of) == "table" and d.of or {}) do walk(sub) end
  end
  walk(step.done)
  if #out == 0 then add(step.q) end
  return out
end

-- ---------- all of it ----------
-- byId[npc id] and byName[name] = who = { name, id, kind, first, quest, have, need, spots }; list has each once.
-- spots = what the maps show: { { spots = { { m, x, y } }, kind, first, name, quest } }; areas = those, grouped.
F.byId, F.byName, F.list, F.spots, F.areas = {}, {}, {}, {}, {}

local function note(name, id, kind, first, title, o, spots)
  local who = { spots = spots, name = name, id = id, kind = kind, first = first, quest = title, have = o and o.have, need = o and o.need }
  local was = id and F.byId[id] or F.byName[low(name)]
  if was and (was.first or not first) then return was end
  if was then for i, w in ipairs(F.list) do if w == was then table.remove(F.list, i); break end end end
  if id then F.byId[id] = who end
  F.byName[low(name)] = who
  F.list[#F.list + 1] = who
  return who
end
local function take(l, first, title, o)
  for _, n in ipairs(l.npcs) do note(n.name, n.id, l.kind, first, title, o, l.spots) end
  -- With a guide on, the maps show its step; without one, every quest in your log.
  if #l.spots > 0 and (first or not F.step) then F.spots[#F.spots + 1] = { spots = l.spots, kind = l.kind, first = first, name = l.name, quest = title } end
  return #l.npcs > 0 or #l.spots > 0
end
-- One quest, by where it stands in your log. True when there was anybody or any place to show.
local function quest(id, log, first)
  local q = F.Quest(id)
  if not q then return false end
  local e = log[id]
  local title = e and e.title or nil
  if not e then return first and not C.IsQuestDone(id) and take(q.giver, first, title) or false end
  -- Some quests count as done from the start and still want something used first.
  if e.complete then
    if #q.lines == 0 then for _, l in ipairs(q.extra) do take(l, first, title) end end
    return take(q.ender, first, title)
  end
  local any = false
  for _, l in ipairs(q.lines) do
    local o = inLog(l, e.objectives or {}, #q.lines == 1)
    if not (o and o.done) then any = take(l, first, title, o) or any end
  end
  for _, l in ipairs(q.extra) do
    local o = type(l.index) == "number" and (e.objectives or {})[l.index]
    if not (o and o.done) then any = take(l, first, title) or any end
  end
  return any or #q.lines == 0 and take(q.ender, first, title)
end
-- A step without a quest QuestieDB knows (a farm, a boss, an item): the names and places in the step.
local function plain(step)
  local named = type(step.tg) == "table" and #step.tg > 0
  -- A mob for the steps that fight; a person for the rest; a place when the step names nobody.
  local FIGHT = { ["do"] = true, farm = true, boss = true, drop = true, item = true, special = true }
  local kind = not named and "go" or (step.kind == nil or FIGHT[step.kind]) and KILL or TALK
  local quest = P.StepQuest and P.StepQuest(step)
  local objs = quest and P.Objectives(quest) or {}
  local kept = {}
  for _, n in ipairs(type(step.tg) == "table" and step.tg or {}) do
    if str(n) then
      local open = true
      for _, o in ipairs(objs) do if o.text and low(o.text):find(low(n), 1, true) then open = not o.done end end
      if open then kept[#kept + 1] = n end
    end
  end
  if #kept == 0 then kept = type(step.tg) == "table" and step.tg or {} end
  local where = ns.Arrow and ns.Arrow.Places(step) or {}
  for _, n in ipairs(kept) do if str(n) then note(n, nil, kind, true, step.qn, nil, where) end end
  if #where > 0 then F.spots[#F.spots + 1] = { spots = where, kind = kind, first = true, name = where[1].title, quest = step.qn } end
end

-- Spawns next to each other become one area: { m, x, y, r = yards, n = spawns, kind, first, name, quest }.
-- Worked out once for each list of places: a finished objective doesn't move the others.
local camps = setmetatable({}, { __mode = "k" })
local function campsOf(spots, kind)
  local out = camps[spots]
  if out then return out end
  out = {}
  for _, s in ipairs(spots) do
    local w, h = ns.Arrow.Size(s.m)
    local hit
    for _, a in ipairs(out) do
      if a.m == s.m then
        local dx, dy = (s.x - a.x) * w, (s.y - a.y) * h
        if dx * dx + dy * dy <= F.CAMP_YD * F.CAMP_YD then hit = a; break end
      end
    end
    if hit then
      hit.x, hit.y = (hit.x * hit.n + s.x) / (hit.n + 1), (hit.y * hit.n + s.y) / (hit.n + 1)
      hit.n = hit.n + 1
      hit.pts[hit.n] = s
    else
      out[#out + 1] = { m = s.m, x = s.x, y = s.y, n = 1, pts = { s }, title = s.title }
    end
  end
  for _, a in ipairs(out) do
    local w, h = ns.Arrow.Size(a.m)
    local far = 0
    for _, p in ipairs(a.pts) do
      local dx, dy = (p.x - a.x) * w, (p.y - a.y) * h
      far = math.max(far, math.sqrt(dx * dx + dy * dy))
    end
    a.r = math.min(90, math.max(kind == KILL and 25 or 12, far + 15))
    a.pts = nil
  end
  camps[spots] = out
  return out
end
function F.Group(sets)
  local out = {}
  for _, set in ipairs(sets) do
    for _, a in ipairs(campsOf(set.spots, set.kind)) do
      out[#out + 1] = { m = a.m, x = a.x, y = a.y, r = a.r, n = a.n, kind = set.kind, first = set.first, name = set.name or a.title, quest = set.quest }
    end
  end
  table.sort(out, function(a, b) if a.first ~= b.first then return a.first == true end return a.n > b.n end)
  local kept, on = {}, {}
  for _, a in ipairs(out) do
    on[a.m] = (on[a.m] or 0) + 1
    if on[a.m] <= F.AREAS then kept[#kept + 1] = a end
  end
  return kept
end

-- Work it all out again. Called after quest events; the result is kept in F until the next time.
local stamp
function F.Refresh()
  F.byId, F.byName, F.list, F.spots = {}, {}, {}, {}
  F.DB()
  local log = C.QuestLog()
  local step = F.Step()
  F.step = step
  local mine = {}
  if step then
    local any = false
    for _, id in ipairs(questsOf(step)) do mine[id] = true; any = quest(id, log, true) or any end
    if not any then plain(step) end
  end
  for id in pairs(log) do if not mine[id] then quest(id, log, false) end end
  F.round = (F.round or 0) + 1
  -- The same places as last time: the same areas (grouping is the slow part).
  local mark = {}
  for i, e in ipairs(F.spots) do
    local a = e.spots[1]
    mark[i] = ("%s:%s:%s:%d:%d:%s:%s"):format(e.name or "", e.quest or "", tostring(e.first), #e.spots, a.m, a.x, a.y)
  end
  mark = table.concat(mark, "|")
  if mark ~= stamp then stamp = mark; F.areas = F.Group(F.spots); F.version = (F.version or 0) + 1 end
end

-- Who a unit is to your quests, or nil. The creature's number first (it holds in every language), then its name.
function F.Who(unit)
  local ok, guid = pcall(UnitGUID, unit)
  if ok and str(guid) then
    local kind, id = guid:match("^(%a+)%-%d+%-%d+%-%d+%-%d+%-(%d+)")
    if kind == "Player" or guid:find("^Player") or guid:find("^Pet") then return nil end
    local who = id and F.byId[tonumber(id)]
    if who then return who end
  end
  local ok2, n = pcall(UnitName, unit)
  local who = ok2 and str(n) and F.byName[low(n)] or nil
  -- A name QuestieDB gave a number to is only a match by name when the number couldn't be read.
  if who and who.id and ok and str(guid) then return nil end
  return who
end

-- Yards from (m, x, y) to the nearest place of someone, or nil when that can't be told.
-- memo: a table for one round of asking, since creatures of one objective share their places.
function F.Yards(who, m, x, y, memo)
  local spots = who.spots
  if not (m and x and spots) then return nil end
  if memo and memo[spots] ~= nil then return memo[spots] or nil end
  local best
  for _, s in ipairs(spots) do
    if s.m == m or who.first then -- another zone matters only for the step you're on
      local e, so = ns.Arrow.Vector(m, x, y, s)
      local d = e and e * e + so * so
      if d and (not best or d < best) then best = d end
    end
  end
  best = best and math.sqrt(best)
  if memo then memo[spots] = best or false end
  return best
end
