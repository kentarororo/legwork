-- Legwork: the addons it comes with, and where each one stands. The connector (in the player's AI app) puts
-- them in the AddOns folder and notes how that went in the inbox (legwork.kit); the game itself only knows
-- what was in the folder when it started. Together that is one plain answer per addon, so none is ever
-- just gone: the What's on list (Choose.lua) and Home (Window.lua) show a missing one with what to do.
--
-- The connector puts a missing one in by itself, unless the player set it to Not used (or switched installing
-- off). A click on such a line asks for it: the wish is saved with Legwork's own settings (LegworkDB.kitWant),
-- the connector sees it after the next loading screen, and a restart of the game loads it.
local ADDON, ns = ...
local C, Set = ns.C, ns.Settings
local K = {}
ns.Kit = K

local L = "|cffffd14dLegwork:|r "
K.NAMES = { Polestar = "Polestar", OneForAll = "OneForAll", QuestieDB = "QuestieDB", TacoTip = "TacoTip",
  LFGForever = "LFG Forever", DungeonNav = "Dungeon Maps", Pathlab = "PathLab" }

local function wants()
  LegworkDB = LegworkDB or {}
  if type(LegworkDB.kitWant) ~= "table" then LegworkDB.kitWant = {} end
  return LegworkDB.kitWant
end
local fresh = {} -- asked for since the last loading screen: not saved to disk yet

-- One of Legwork's addons that the game didn't find when it started?
function K.Missing(folder) return K.NAMES[folder] ~= nil and C.AddonState(folder) == "missing" end
function K.Fresh(folder) return fresh[folder] == true end

-- "ready" (in the folder: restart the game), "waiting" (on its way), "failed", "blocked", "off" (switched
-- off in Legwork), "asked" (clicked just now), or "none" (the connector hasn't said). Only for a missing one.
function K.State(folder)
  if fresh[folder] then return "asked" end
  local lw = _G.Legwork_Inbox and _G.Legwork_Inbox.legwork
  local st = type(lw) == "table" and type(lw.kit) == "table" and lw.kit[folder]
  if st == "ready" or st == "blocked" or st == "failed" or st == "waiting" then return st end
  if st == nil or st == false then -- a connector from before 0.28.0 only says what it put in
    for _, a in pairs(type(lw) == "table" and type(lw.installed) == "table" and lw.installed or {}) do
      if type(a) == "table" and a.folder == folder then return "ready" end
    end
  end
  if wants()[folder] then return "waiting" end
  return (st == "off" or not Set.Uses(folder) or not Set.On("companions")) and "off" or "none"
end

local function app() return ns.AppName and ns.AppName() or "your AI app" end
-- The few words on the right of its line, and the whole story for the tooltip and the chat.
function K.Say(folder)
  local st, name = K.State(folder), K.NAMES[folder] or folder
  if st == "ready" then return "|cffffd14drestart the game|r", ("%s is installed. Quit and start the game once so it loads."):format(name) end
  if st == "asked" then return "|cffffd14dafter Done|r", ("%s will be installed. Press Done, keep %s open for a minute, then quit and start the game."):format(name, app()) end
  if st == "waiting" then return "|cffffd14don its way|r", ("%s is being installed. Keep %s open for a few minutes, then quit and start the game."):format(name, app()) end
  if st == "failed" then return "|cffff7a6bdownload failed|r", ("%s couldn't be downloaded. Legwork keeps trying while %s is open. After that, quit and start the game."):format(name, app()) end
  if st == "blocked" then return "|cffff7a6bwrong copy|r", ("The %s folder in your AddOns folder is made for another version of WoW, so Legwork left it alone. If you delete that folder, Legwork installs the right one."):format(folder) end
  if st == "off" then return "|cffffd14dclick to install|r", ("%s is switched off in Legwork, so it wasn't installed. Click to have it installed."):format(name) end
  return "|cffffd14dopen " .. app() .. "|r", ("%s isn't in your AddOns folder yet. Open %s and Legwork installs it by itself; keep it open for a few minutes, then quit and start the game."):format(name, app())
end

-- A click on a missing one. Returns true when there is a new wish to save.
function K.Ask(folder)
  if not K.Missing(folder) then return false end
  local st = K.State(folder)
  if st == "asked" then -- a second click takes it back
    fresh[folder] = nil; wants()[folder] = nil
    return false
  end
  if st ~= "off" then print(L .. select(2, K.Say(folder))); return false end
  if not Set.Uses(folder) then Set.Use(folder, true) end
  if ns.Sets then ns.Sets.Switch(folder, true) end -- it was switched off for this character: on when it comes
  wants()[folder] = time()
  fresh[folder] = true
  return true
end
function K.Waiting() return next(fresh) ~= nil end

-- At login: a wish that came true is crossed off (and ticked, if the game still had it off); one that
-- hasn't is said once, with what to do.
function K.Login()
  for folder in pairs(wants()) do
    if not K.NAMES[folder] or not Set.Uses(folder) then LegworkDB.kitWant[folder] = nil
    elseif C.AddonState(folder) ~= "missing" then
      LegworkDB.kitWant[folder] = nil
      if ns.Sets and not ns.Sets.IsOn(folder) then ns.Sets.Switch(folder, true) end
    else
      print(L .. select(2, K.Say(folder)))
    end
  end
end
