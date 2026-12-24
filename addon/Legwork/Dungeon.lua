-- Legwork: the first dungeon. One install brings Dungeon Maps Navigation, but its overlay map (a
-- see-through map on your screen) stays off until you find its key, so a new player walks into a
-- dungeon and sees nothing new. The first time you walk into a dungeon it has a map for, Legwork says the
-- keys in one chat line. With the switch "dungeonmap" on (or the calm screen off) it also asks Dungeon
-- Maps for that overlay, once, with the addon's own chat command. After that Dungeon Maps remembers what
-- you chose, and Legwork never asks again.
--
-- Nothing of Dungeon Maps is copied or changed here: Legwork reads whether the overlay is on and which
-- key it has, and types the addon's own "/dnav overlay" for you. It stays out of the way in combat, and
-- where the game gives addons no position inside dungeons it only names the map key.
local ADDON, ns = ...
local C, Set = ns.C, ns.Settings
local D = {}
ns.Dungeon = D

D.FOLDER = "DungeonNav"
local L = "|cffffd14dLegwork:|r "

local function ui()
  LegworkDB = LegworkDB or {}
  LegworkDB.ui = LegworkDB.ui or {}
  return LegworkDB.ui
end

local function theirs() return type(DungeonNavDB) == "table" and DungeonNavDB or {} end

function D.Loaded() return Set.Uses(D.FOLDER) and C.AddonState(D.FOLDER) == "loaded" end

-- In a dungeon or raid (not a battleground or the open world).
function D.Inside()
  local inside, kind = false, nil
  if IsInInstance then inside, kind = IsInInstance() end
  return inside and (kind == "party" or kind == "raid") or false
end

-- Dungeon Maps has a drawn map for where you are (it lists a dungeon it has no map for as a stub).
function D.HasMap()
  if type(DungeonNavData) ~= "table" or not GetInstanceInfo then return false end
  local id = select(8, GetInstanceInfo())
  local map = id and DungeonNavData[id]
  return type(map) == "table" and not map.stub
end

-- The overlay follows where you stand, which the game has to give addons.
function D.Position() return type(C_Navigation) == "table" and C_Navigation.GetFrame ~= nil end

function D.OverlayOn()
  local o = theirs().overlay
  return type(o) == "table" and o.on == true
end

-- "SHIFT-M" as a player reads it: "Shift+M".
local MODS = { SHIFT = "Shift", CTRL = "Ctrl", ALT = "Alt", META = "Cmd" }
local function keyText(chord)
  if type(chord) ~= "string" or chord == "" then return nil end
  local out = {}
  for part in chord:gmatch("[^%-]+") do out[#out + 1] = MODS[part] or part end
  if chord:sub(-1) == "-" then out[#out + 1] = "-" end -- the minus key itself
  return table.concat(out, "+")
end

-- The key that opens the full map: your own map key, unless you told Dungeon Maps to leave it alone.
function D.MapKey()
  if theirs().mapKey == false then return nil end
  local ok, key = pcall(function() return GetBindingKey and GetBindingKey("TOGGLEWORLDMAP") end)
  return keyText(ok and key or nil) or "M"
end

-- The overlay's key: the one you chose in Dungeon Maps' settings, else its own Shift+M. false: no key.
function D.OverlayKey()
  local chord = theirs().overlayKey
  if chord == false then return nil end
  return keyText(type(chord) == "string" and chord or "SHIFT-M")
end

-- "M opens the map, Shift+M the overlay", for the chat line and /lw check.
function D.Hint()
  local map, over = D.MapKey(), D.OverlayKey()
  local a = map and (map .. " opens the map") or "Dungeon Maps' tile on Legwork's Home opens the map"
  if not D.Position() then return a end
  return a .. ", " .. (over and (over .. " the overlay") or "and the kick icon's list has the overlay")
end

local function ask()
  local cmd = SlashCmdList and SlashCmdList.DUNGEONNAV
  if type(cmd) ~= "function" then return false end
  return (pcall(cmd, "overlay"))
end

-- What the player asked for in the What's on list (or Settings, or through their AI app). Dungeon Maps can
-- only be asked inside a dungeon, so a wish made outside waits for the next one.
function D.Want(on) ui().dungeonWish = on and true or false end
function D.Pick(on) D.Want(on); return D.Settle() end
function D.Settle()
  local u = ui()
  local wish = u.dungeonWish
  if wish == nil then return nil end
  if wish == D.OverlayOn() then u.dungeonWish = nil; u.dungeonMap = wish and "overlay" or "keys"; return nil end
  if not (D.Loaded() and D.Inside() and D.HasMap() and D.Position()) or (InCombatLockdown and InCombatLockdown()) then return nil end
  if not ask() or D.OverlayOn() ~= wish then return nil end
  u.dungeonWish = nil; u.dungeonMap = wish and "overlay" or "keys"
  return wish and "on" or "off"
end
-- Is the overlay on, or will it be at the next dungeon?
function D.Shown()
  local u = ui()
  if u.dungeonWish ~= nil then return u.dungeonWish end
  return D.OverlayOn() or (u.dungeonMap == nil and Set.On("dungeonmap"))
end

-- Called a few seconds after you arrive somewhere. Returns what it did, for the tests.
function D.Enter()
  if ui().dungeonWish ~= nil then return D.Settle() end
  if not (D.Loaded() and D.Inside()) or (LegworkDB.settings or {}).dungeonmap == false then return nil end
  local u, want = ui(), Set.On("dungeonmap")
  -- 0.24.1 switched the overlay on for everyone. On a calm screen it goes back to waiting for its key, once.
  if u.dungeonMap == "overlay" and not want and D.OverlayOn() and D.OverlayKey() and not (InCombatLockdown and InCombatLockdown()) then
    if not ask() then return nil end
    u.dungeonMap = "keys"
    print(L .. "tucked Dungeon Maps' overlay map away. " .. D.Hint() .. ".")
    return "tucked"
  end
  if u.dungeonMap then return nil end -- once: from here on Dungeon Maps remembers by itself
  if not D.HasMap() then return nil end -- no map for this one: the next dungeon
  if InCombatLockdown and InCombatLockdown() then return nil end
  if not D.Position() then
    u.dungeonMap = "map"
    print(L .. "Dungeon Maps has a map of this dungeon with its bosses and loot: " .. D.Hint() .. ".")
    return "map"
  end
  if D.OverlayOn() then u.dungeonMap = "theirs"; return "theirs" end -- you already switched it on yourself
  if not want then
    u.dungeonMap = "keys"
    print(L .. "Dungeon Maps has a map of this dungeon, with its bosses and loot: " .. D.Hint() .. ".")
    return "keys"
  end
  if not ask() or not D.OverlayOn() then return nil end
  u.dungeonMap = "overlay"
  local over = D.OverlayKey()
  print(L .. "switched on Dungeon Maps' overlay map for you. " .. (over or "The kick icon's list") .. " hides and shows it, "
    .. (D.MapKey() or "its tile on Home") .. " opens the full map with bosses and loot. It stays the way you leave it.")
  return "overlay"
end
