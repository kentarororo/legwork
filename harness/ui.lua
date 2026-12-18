-- Smoke test: build the UI and run Core's login/refresh path against a permissive frame mock.
local dir, sv, inbox = arg[1], arg[2], arg[3]
MOCK = { name = "Paladin", realm = "Realm", class = "PALADIN", classId = 2, race = "Undead", raceFile = "Scourge", raceId = 5,
  faction = "Horde", level = 56, zone = "Orgrimmar", completed = { 4903, 4941 },
  log = { { id = 4974, title = "For The Horde!", complete = true } }, bags = {} }
dofile("/home/user/wow/harness/mock.lua")
local calls = {}
local function mock(name)
  local o = { _name = name, _scripts = {} }
  return setmetatable(o, { __index = function(t, k)
    if k == "SetScript" then return function(self, ev, fn) self._scripts[ev] = fn end end
    if k == "GetScript" then return function(self, ev) return self._scripts[ev] end end
    if k == "RegisterEvent" then return function(self, ev) calls[#calls+1] = ev end end
    if k:match("^Create") then return function(self, ...) return mock(k) end end
    if k:match("^Get") or k:match("^Is") then return function() return nil end end
    return function(...) return t end
  end })
end
FRAMES = {}
function CreateFrame(kind, name) local f = mock(kind); FRAMES[#FRAMES+1] = f; if name then _G[name] = f end; return f end
C_Timer = { After = function(_, fn) fn() end }
UIParent = mock("UIParent"); GameTooltip = mock("GameTooltip"); RaidNotice_AddMessage = function() end
RaidWarningFrame = mock("rw"); ChatTypeInfo = { RAID_WARNING = {} }; DEFAULT_CHAT_FRAME = mock("chat")
SlashCmdList = {}; function InCombatLockdown() return false end; function ReloadUI() print("ReloadUI() called") end
function GetTime() return os.time() end; function IsShiftKeyDown() return false end
function print(...) io.write(table.concat({...}, " "), "\n") end
TomTom = { AddWaypoint = function(self, m, x, y, o) print(("TomTom arrow -> map %d %.3f,%.3f %s"):format(m, x, y, o.title)); return {} end, RemoveWaypoint = function() end }
dofile(sv); dofile(inbox)
local ns = {}
for _, f in ipairs({ "Compat.lua", "Snapshot.lua", "Plan.lua", "UI.lua", "Core.lua" }) do assert(loadfile(dir .. "/" .. f))("Legwork", ns) end
-- Find the event frame Core made and fire login.
local ev
for _, f in ipairs(FRAMES) do if f._scripts.OnEvent then ev = f end end
print("events registered:", table.concat(calls, ","))
if ev then ev._scripts.OnEvent(ev, "PLAYER_LOGIN") else print("no event frame exposed; calling slash") end
SlashCmdList.LEGWORK("")
ev._scripts.OnEvent(ev, "QUEST_LOG_UPDATE")
local bar = _G.LegworkBar; if bar._scripts.OnClick then bar._scripts.OnClick(bar, "RightButton") end
SlashCmdList.LEGWORK("next")
SlashCmdList.LEGWORK("goal onyxia")
SlashCmdList.LEGWORK("sync")
print("OK: UI and Core ran without errors")
