-- A stand-in for Polestar's public API v1, written from Polestar's docs (docs/API.md, and the guide
-- table and goal verbs in docs/PACK_FORMAT.md). No Polestar code: it does what those pages say.
-- Load it after MOCK is set; MOCK.polestar = false leaves Polestar out.
if MOCK and MOCK.polestar == false then Polestar = nil; return end
local PS = { API = { version = 1 }, Lookup = {}, Engine = {}, Compat = {}, guides = {}, shown = nil, handlers = {}, log = {}, refuse = nil }
local planners = {}

local function fire(msg, ...)
  for _, fn in ipairs(PS.handlers[msg] or {}) do fn(...) end
end
function PS.On(msg, fn)
  PS.handlers[msg] = PS.handlers[msg] or {}
  table.insert(PS.handlers[msg], fn)
  return #PS.handlers[msg]
end
function PS.Off() end

function PS.Lookup.RegisterPlanner(kind, build)
  if type(kind) == "string" and kind:match("^%a+$") and type(build) == "function" then planners[kind] = build end
end
-- BuildGuide: id lookup/<kind>/<id>, pack lookup, category Lookup unless given, lookup = { kind, id };
-- Polestar writes its own name as the author.
function PS.Lookup.BuildGuide(kind, id)
  if id == nil or not planners[kind] then return nil, "unknown" end
  local def, why = planners[kind](id)
  if not def then return nil, why end
  if type(def.steps) ~= "table" or #def.steps == 0 then return nil, "noguide" end
  def.id = "lookup/" .. kind .. "/" .. tostring(id)
  def.pack = "lookup"
  def.category = def.category or "Lookup"
  def.author = "Polestar"
  def.lookup = { kind = kind, id = id }
  return def
end

local function n(v) return type(v) == "number" end
local function s(v) return type(v) == "string" and v ~= "" end
-- The verbs and their required fields, as PACK_FORMAT.md's goal table lists them.
local VERBS = {
  accept = { quest = n, title = s }, turnin = { quest = n, title = s }, complete = { quest = n, title = s },
  abandon = { quest = n, title = s }, destroy = { item = n, itemName = s }, equip = { item = n, itemName = s },
  kill = { target = s }, collect = { item = n, itemName = s }, ["goto"] = {}, talk = { npc = n, npcName = s },
  interact = { object = n, objName = s }, use = { item = n, itemName = s }, sethome = {}, hearth = { location = s },
  getfp = { location = s }, fly = { location = s }, enter = { location = s }, train = {}, buy = { item = n, itemName = s },
  vendor = {}, level = { level = n }, money = { money = n }, task = { text = s }, note = { text = s },
  skill = { skill = s, level = n }, rep = { faction = n, factionName = s, standing = n }, wait = { seconds = n },
  die = { location = s, map = n, x = n, y = n },
}
function PS.check(def)
  if type(def) ~= "table" or not s(def.id) then return "missing id" end
  if not s(def.pack) then return "no pack" end
  if not s(def.title) then return "missing title" end
  if type(def.steps) ~= "table" or #def.steps == 0 then return "no steps" end
  for i, st in ipairs(def.steps) do
    if type(st.goals) ~= "table" or #st.goals == 0 then return ("step %d has no goals"):format(i) end
    if st.when ~= nil and type(st.when) ~= "table" then return ("step %d: bad when"):format(i) end
    for _, g in ipairs(st.goals) do
      local need = VERBS[g.t]
      if not need then return "unknown verb " .. tostring(g.t) end
      for k, ok in pairs(need) do if not ok(g[k]) then return g.t .. " needs " .. k end end
      if g.x ~= nil or g.y ~= nil then
        if not (n(g.map) and n(g.x) and n(g.y)) then return "coordinates need map, x and y" end
        if g.x < 0 or g.x > 100 or g.y < 0 or g.y > 100 then return "coordinates outside 0-100" end
      end
      if g.f ~= nil and g.f ~= "e" then return "unknown frame " .. tostring(g.f) end
      if g.text ~= nil and type(g.text) ~= "string" then return "bad text" end
      if g.t == "goto" and not (n(g.map) and n(g.x) and n(g.y)) then return "goto needs map, x, y" end
      if g.t == "sethome" and not s(g.location) then return "sethome needs location" end
      if g.t == "rep" and (g.standing < 1 or g.standing > 8) then return "standing outside 1-8" end
    end
  end
end
function PS.RegisterGuide(def)
  PS.log[#PS.log + 1] = "register"
  if PS.refuse then return false, PS.refuse end
  local err = PS.check(def)
  if err then return false, err end
  PS.guides[def.id] = def
  return true
end
-- What the docs say about ticks, in small: a step is done when its goals are. Quest and level goals read the
-- game; a bare kill, a task and a stop are ticked by the player (PS.tick) or skipped. The step shown is the
-- first one not done. PS.view is the player looking at another step.
local inside = false
local function send(msg, ...) inside = true; local ok, e = pcall(fire, msg, ...); inside = false; if not ok then error(e, 0) end end
local ticks = {} -- guide id -> goal key -> true
local function key(st) local g = st.goals[1]; return table.concat({ g.t, tostring(g.quest or g.target or g.item or g.location or g.text or g.level or "") }, ":") end
local function has(list, id) for _, q in ipairs(list or {}) do if q == id then return true end end return false end
local function done(id, st)
  if (ticks[id] or {})[key(st)] then return true end
  for _, g in ipairs(st.goals) do
    local ok = false
    if g.t == "turnin" then ok = has(MOCK.completed, g.quest)
    elseif g.t == "accept" then ok = has(MOCK.completed, g.quest); for _, q in ipairs(MOCK.log or {}) do if q.id == g.quest then ok = true end end
    elseif g.t == "level" then ok = (MOCK.level or 0) >= g.level end
    if not ok then return false end
  end
  return true
end
local function live(id) for i, st in ipairs(PS.guides[id].steps) do if not done(id, st) then return i end end end
local seen = {}
function PS.eval()
  local id = PS.shown
  if not id then return end
  local now = live(id)
  if seen[id] ~= (now or 0) then
    seen[id] = now or 0
    send("STEP_CHANGED", now); send("TABS_CHANGED", { { guideId = id, stepIndex = now } }, 1)
  end
end
function PS.tick(id) id = id or PS.shown; ticks[id] = ticks[id] or {}; ticks[id][key(PS.guides[id].steps[live(id)])] = true; PS.eval() end
function PS.untick(id) ticks[id or PS.shown] = {}; PS.eval() end
function PS.live() return PS.shown and live(PS.shown) end
-- SetGuide: shows a registered guide; GUIDE_CHANGED when the active guide changes.
function PS.Engine.SetGuide(id)
  PS.log[#PS.log + 1] = "set"
  if not PS.guides[id] then return false end
  if PS.shown ~= id then PS.shown = id; seen[id] = nil; send("GUIDE_CHANGED", id); PS.eval() end
  return true
end
-- ReplaceSteps: same guide, new steps. Done steps before the live one that the new list leaves out stay on top.
function PS.API.ReplaceSteps(id, steps)
  PS.log[#PS.log + 1] = "replace"
  if inside then return false, "busy" end
  local g = PS.guides[id]
  if not g then return false, "unknown guide" end
  if type(steps) ~= "table" or #steps == 0 then return false, "no steps" end
  local err = PS.check({ id = id, pack = "lookup", title = "x", steps = steps })
  if err then return false, err end
  local new, all = {}, {}
  for _, st in ipairs(steps) do new[key(st)] = true end
  for i = 1, (live(id) or #g.steps + 1) - 1 do if not new[key(g.steps[i])] then all[#all + 1] = g.steps[i] end end
  for _, st in ipairs(steps) do all[#all + 1] = st end
  g.steps = all
  if PS.shown == id then seen[id] = nil; send("GUIDE_CHANGED", id); PS.eval() end
  return true
end
PS.fire = send
Polestar = PS
