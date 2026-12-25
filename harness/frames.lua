-- A permissive frame mock: every method exists; text and shown state are recorded so tests can read them.
FRAMES = {}
REGISTERED = {} -- every event any frame registered (the lint checks forbidden ones)
local function mock(kind)
  local o = { _kind = kind, _scripts = {}, _shown = true }
  return setmetatable(o, { __index = function(t, k)
    if k == "SetScript" then return function(self, ev, fn) self._scripts[ev] = fn end end
    if k == "GetScript" then return function(self, ev) return self._scripts[ev] end end
    if k == "RegisterEvent" then return function(self, ev) local e = rawget(self, "_events") or {}; rawset(self, "_events", e); e[ev] = true; REGISTERED[ev] = true end end
    if k == "UnregisterEvent" then return function(self, ev) local e = rawget(self, "_events") or {}; e[ev] = nil; REGISTERED[ev] = nil end end
    if k == "SetText" then return function(self, v) self._text = v end end
    if k == "GetText" then return function(self) return self._text end end
    if k == "Show" then return function(self) self._shown = true end end
    if k == "Hide" then return function(self) self._shown = false end end
    if k == "IsShown" then return function(self) return self._shown end end
    if k == "IsVisible" then return function(self) return self._shown end end
    if k == "HookScript" then return function(self, ev, fn) local old = self._scripts[ev]; self._scripts[ev] = function(...) if old then old(...) end fn(...) end end end
    if k == "SetShown" then return function(self, v) self._shown = not not v end end
    if k == "GetStringHeight" then return function(self) local _, n = tostring(self._text or ""):gsub("\n", ""); return 12 * (n + 1) end end
    if k == "SetAttribute" then return function(self, a, v) local at = rawget(self, "_attr") or {}; rawset(self, "_attr", at); at[a] = v end end
    if k == "GetAttribute" then return function(self, a) local at = rawget(self, "_attr") or {}; return at[a] end end
    if k == "SetAlpha" then return function(self, v) rawset(self, "_alpha", v) end end
    if k == "GetAlpha" then return function(self) return rawget(self, "_alpha") or 1 end end
    if k == "GetRight" then return function() return 600 end end
    if k == "GetTop" then return function() return 700 end end
    if k == "GetPoint" then return function() return "TOP", nil, "TOP", 0, -120 end end
    if k:match("^Create") then return function(self, ...) return mock(k) end end
    if k:match("^Get") or k:match("^Is") then return function() return nil end end
    return function() return t end
  end })
end
function CreateFrame(kind, name, parent) local f = mock(kind); rawset(f, "_parent", parent); FRAMES[#FRAMES + 1] = f; if name then _G[name] = f end; return f end
TIMERS = {}
C_Timer = { After = function(_, fn) TIMERS[#TIMERS + 1] = fn end }
function RUN_TIMERS() local n = 0; while #TIMERS > 0 do local fn = table.remove(TIMERS, 1); fn(); n = n + 1; if n > 50 then break end end end
UIParent = mock("UIParent"); GameTooltip = mock("GameTooltip"); RaidWarningFrame = mock("rw")
function RaidNotice_AddMessage() end
SlashCmdList = {}
RELOADS = 0
function ReloadUI() RELOADS = RELOADS + 1 end
function GetTime() return MOCK and MOCK.gt or os.time() end
SHIFT = false
function IsShiftKeyDown() return SHIFT end
CHAT = nil
function ChatFrame_OpenChat(text) CHAT = text end
PRINTED = {}
function print(...) PRINTED[#PRINTED + 1] = table.concat({ ... }, " ") end
ARROWS = {}
-- The game's own map pin (C_Map user waypoint): what Legwork uses for the map now that TomTom is gone.
C_Map = C_Map or {}
C_Map.CanSetUserWaypointOnMap = function() return true end
C_Map.SetUserWaypoint = function(pt) ARROWS[#ARROWS + 1] = { m = pt.m, x = pt.x, y = pt.y } end
C_Map.ClearUserWaypoint = function() ARROWS = {} end
UiMapPoint = { CreateFromCoordinates = function(m, x, y) return { m = m, x = x, y = y } end }
Minimap = mock("Minimap")
UISpecialFrames = {}
