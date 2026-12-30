-- Legwork: the way to your step.
-- PathLab (by JomDarbert) comes with Legwork as its author's own release. Legwork talks to it through
-- its public API (the PathlabAPI table) and reads the options the player set in /pathlab.
--   - Polestar plays your guide (the default): Polestar draws its route lines, and PathLab follows the
--     same guide by itself (its option "Follow guides") and draws the way it finds. Players like to see
--     both, so both stay on and Legwork touches nothing. For one line there is a switch ("oneroute",
--     off until the player wants it; Sets, under Setup, has it in a click): Legwork then switches
--     PathLab's "Follow guides" off, never against a choice the player made in PathLab, and puts it
--     back when the switch goes off. That is the only option of PathLab's that Legwork sets.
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

-- ---------- Polestar plays the guide: both routes, or one when the player wants that ----------
local function ui()
  LegworkDB = LegworkDB or {}
  LegworkDB.ui = LegworkDB.ui or {}
  return LegworkDB.ui
end
-- PathLab's saved options, once PathLab has made them (Legwork never makes that table itself).
local function saved()
  local d = _G.PathlabOptions
  return type(d) == "table" and d or nil
end
function R.PolestarPlays()
  return not (ns.OwnGuide ~= nil and ns.OwnGuide()) and C.AddonState("Polestar") == "loaded"
end
-- Legwork is the reason PathLab doesn't follow guides right now.
function R.Ours()
  local d = saved()
  return d ~= nil and d.guides == false and ui().pathlabGuides == "legwork"
end
-- Keeps PathLab's "Follow guides" in step with Legwork's switch. Returns "off" when it switched it
-- off, "on" when it put it back, nil when it left it alone. It only ever touches an option the
-- player hasn't set (nil), or one it set itself.
function R.Sync()
  local d = saved()
  if not d or not R.Loaded() then return nil end
  local u = ui()
  if Set.On("oneroute") and R.PolestarPlays() then
    if d.guides == nil then d.guides = false; u.pathlabGuides = "legwork"; return "off" end
  elseif d.guides == false and u.pathlabGuides == "legwork" then
    d.guides = nil; u.pathlabGuides = nil
    return "on"
  end
  return nil
end
-- From a click in Sets (under Setup): PathLab stops following guides, whatever it was set to.
function R.Unfollow()
  local d = saved()
  if not d then return false end
  d.guides = false
  ui().pathlabGuides = "legwork"
  return true
end
R.ONE = "One route to your guide's step: the proper way. PathLab still goes where you send it"
R.BOTH = "Two routes to your guide's step: the proper way and the learned shortcut"
-- At login: says so when a line comes or goes.
function R.Login()
  local did = R.Sync()
  if did then
    print("|cffffd14dLegwork:|r " .. (did == "off" and R.ONE .. ". For both, see Sets (under Setup) in the Legwork window."
      or "Your map shows the learned shortcut to your guide's step again, next to the proper way. For one line, see Sets (under Setup) in the Legwork window."))
  end
  return did ~= nil
end
-- True while PathLab follows guides and draws, and Polestar plays the guide. (Whether the player switched
-- Polestar's own "Route lines" off can't be read through its API.)
function R.Both()
  return R.PolestarPlays() and R.Draws() and R.Opt("guides") ~= false
end
