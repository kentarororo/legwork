-- Legwork: the way to your step, drawn by PathLab.
-- PathLab (by JomDarbert) comes with Legwork as its author's own release. Legwork talks to it only
-- through its public API (the PathlabAPI table) and reads, never writes, the options the player set
-- in /pathlab. One arrow and one route at a time:
--   - Polestar plays your guide (the default): Legwork hands PathLab nothing. PathLab follows the step
--     of a Polestar guide by itself (its own option "Follow guides"). Polestar draws route lines too, so
--     the two draw the same way twice until the player turns one off. Neither has a command for that,
--     and Legwork doesn't change another addon's settings, so it says so once and the Sets tab opens
--     each addon's own switch (R.Double).
--   - Polestar set to Not used: Legwork hands the place its own arrow points at to PathLab (R.Hand),
--     and takes it back when the step changes. Legwork's arrow hides while PathLab shows its own
--     free arrow.
local ADDON, ns = ...
local C, Set = ns.C, ns.Settings
local R = {}
ns.Route = R
R.FOLDER = "Pathlab"
R.OWNER = "Legwork"

-- What PathLab does when the player never touched an option.
local UNSET = { enabled = true, world = true, minimap = true, guides = true, arrowPlace = "icon" }
function R.Opt(key)
  local d = _G.PathlabOptions
  if type(d) == "table" and d[key] ~= nil then return d[key] end
  return UNSET[key]
end

function R.Loaded() return Set.Uses(R.FOLDER) and C.AddonState(R.FOLDER) == "loaded" end
-- PathLab's API, when it is the version Legwork knows (3 or newer).
function R.API()
  local api = _G.PathlabAPI
  if not R.Loaded() or type(api) ~= "table" or type(api.version) ~= "number" or api.version < 3 then return nil end
  if type(api.SetGoal) ~= "function" or type(api.ClearGoal) ~= "function" then return nil end
  return api
end
-- Does PathLab draw a way on a map at all?
function R.Draws()
  return R.Loaded() and R.Opt("enabled") ~= false and (R.Opt("world") ~= false or R.Opt("minimap") ~= false)
end

-- ---------- Legwork's own guide: PathLab draws the way to the step ----------
function R.Wanted()
  return ns.OwnGuide ~= nil and ns.OwnGuide() and Set.On("owncard") and Set.On("pathlab") and R.Opt("enabled") ~= false and R.API() ~= nil
end

local goal -- { key = place, id = PathLab's id for it (nil when PathLab said no), at = when it was asked }
local AGAIN = 15 -- seconds before a place PathLab said no to is offered again (its data may not be ready at login)
local function clear()
  local g = goal
  goal = nil
  local api = _G.PathlabAPI
  if g and g.id and type(api) == "table" and type(api.ClearGoal) == "function" then pcall(api.ClearGoal, g.id) end
end
-- p = the place to go ({ m = map, x, y from 0 to 1, title }), or nil for none. A place PathLab already
-- has is left alone, so a goal the player set over it by hand stays until the step's place changes.
function R.Hand(p)
  if not (p and p.m and p.x and p.y and R.Wanted()) then clear(); return false end
  local key = ("%d:%.4f:%.4f"):format(p.m, p.x, p.y)
  local now = GetTime and GetTime() or 0
  if goal and goal.key == key and (goal.id ~= nil or now - goal.at < AGAIN) then return goal.id ~= nil end
  clear()
  local ok, set, id = pcall(R.API().SetGoal, p.m, p.x, p.y, p.title, { owner = R.OWNER, hold = true })
  goal = { key = key, id = ok and set and id or nil, at = now }
  return goal.id ~= nil
end
function R.Clear() clear() end
function R.Active() return goal ~= nil and goal.id ~= nil end
-- PathLab shows its own arrow on screen (its option "Direction arrow" set to the one you can drag).
function R.OwnArrow() return R.Active() and R.Opt("arrowPlace") == "free" end

-- ---------- Polestar plays the guide: the same way, drawn twice ----------
local function ui()
  LegworkDB = LegworkDB or {}
  LegworkDB.ui = LegworkDB.ui or {}
  return LegworkDB.ui
end
-- True while PathLab is set to follow guides and draw, and Polestar plays the guide. Polestar's own
-- "Route lines" switch can't be read through its API, so the player says when it is sorted (R.Sorted).
function R.Double()
  if not Set.On("yield") or (ns.OwnGuide ~= nil and ns.OwnGuide()) then return false end
  if C.AddonState("Polestar") ~= "loaded" or not R.Draws() or R.Opt("guides") == false then
    ui().routeSorted = nil
    return false
  end
  return true
end
function R.Sorted() return ui().routeSorted == true end
function R.SetSorted(on) ui().routeSorted = on and true or nil end
R.DOUBLE = "PathLab and Polestar both draw the way to your step"
