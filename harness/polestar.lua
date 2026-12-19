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
-- SetGuide: shows a registered guide; GUIDE_CHANGED when the active guide changes.
function PS.Engine.SetGuide(id)
  PS.log[#PS.log + 1] = "set"
  if not PS.guides[id] then return false end
  if PS.shown ~= id then PS.shown = id; fire("GUIDE_CHANGED", id) end
  return true
end
PS.fire = fire
Polestar = PS
