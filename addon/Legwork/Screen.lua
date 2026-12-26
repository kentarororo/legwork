-- Legwork: the calm screen. One install brings a whole kit, and every addon in it puts its own things on
-- your screen: a button on the minimap, a panel, pop-ups, a map over the dungeon. Each is fine alone;
-- together they are too much. With the switch "calm" on (the default) the kit starts small: your guide and
-- its arrow, your dungeon tracker, one Legwork button. Everything else is one tick away in the What's on
-- list behind the orc icon (Choose.lua). calm is the starting point; the switches fullpolestar,
-- addonbuttons, dungeonmap and floating follow it until the player ticks one of them.
--
-- What it does, each thing once, so a choice you make afterwards stays:
--   Polestar     asks it for its own Lite Mode with its own command, /polestar lite (guide window, arrow,
--                routes, dungeons and attunements stay; its extras rest). /polestar full brings them back.
--   PathLab      stays on, with its services panel: PathLab is part of Legwork's start. Its own switch,
--                travelpanel, closes the panel with PathLab's command, /pathlab services.
--   minimap      hides the buttons of Polestar, LFG Forever, Dungeon Maps and TacoTip while you play. Only
--                hidden, never changed: they are back the moment calm is off. OneForAll's button is left
--                alone (its author asks other addons not to touch its frames), and when OneForAll already
--                gathers the minimap buttons into its own bar, Legwork leaves all of them to it.
--   TacoTip      a first-time player starts with gear score, item level and talents on tooltips, and without
--                its portrait, bars, pop-ups and sounds. Only when TacoTip has no saved settings at all:
--                a player who has used it before keeps every setting (see X.TacoTip).
--   Questie      its quest list and Polestar's guide window both start under the minimap, one on top of the other,
--                and the guide shows the same counts. When they really overlap, the list is closed once, with
--                Questie's own command (/questie tracker), and Legwork says so. A tick in What's on brings it back.
--   Legwork      the boot button stays off your screen unless you put it there, and the dungeon overlay map
--                waits for its key (Dungeon.lua).
-- Switching calm off undoes what Legwork did, and nothing you did yourself. Never in combat.
local ADDON, ns = ...
local C, Set = ns.C, ns.Settings
local X = {}
ns.Screen = X

local L = "|cffffd14dLegwork:|r "

-- What Legwork did, so it can undo it and never does it twice. Not in LegworkDB.ui: /lw reset clears that.
local function did()
  LegworkDB = LegworkDB or {}
  LegworkDB.calm = LegworkDB.calm or {}
  return LegworkDB.calm
end
local function loaded(folder) return Set.Uses(folder) and C.AddonState(folder) == "loaded" end
local function num(v) return type(v) == "number" and not C.Secret(v) end
local function busy() return InCombatLockdown ~= nil and InCombatLockdown() and true or false end
-- Types an addon's own chat command. True when it has one and it didn't fail.
local function command(slash, text)
  local fn = ns.Window and ns.Window.SlashFor(slash)
  return fn ~= nil and (pcall(fn, text)) or false
end

function X.On() return Set.On("calm") end

-- The three parts this file looks after. A tick by the player is a wish: it is carried out whatever the
-- addon looked like before, while the switch following calm only undoes what Legwork itself did.
X.PARTS = { fullpolestar = true, travelpanel = true, addonbuttons = true }
function X.Want(key, on)
  local d = did()
  d.wish = d.wish or {}
  d.wish[key] = on
end
local function wish(key)
  local w = did().wish
  if type(w) == "table" then return w[key] end
end
function X.Pick(key, on) X.Want(key, on and true or false); return X.Sync() end

-- ---------- Polestar: its own Lite Mode ----------
-- Read from Polestar's saved settings, never written there. A setting at its default isn't stored.
function X.PolestarLite()
  local d = type(_G.PolestarDB) == "table" and _G.PolestarDB.settings
  local u = type(d) == "table" and d.ui
  return type(u) == "table" and u.mode == "lite"
end
-- Polestar keeps its settings in profiles, so "asked once" is once per profile.
local function profile()
  local p = type(_G.PolestarDB) == "table" and _G.PolestarDB.profileActive
  return type(p) == "string" and p or "Default"
end
function X.Polestar()
  if not loaded("Polestar") then return nil end
  local d = did()
  d.polestar = d.polestar or {}
  local key = profile()
  local w = wish("fullpolestar")
  if type(w) == "boolean" then
    if X.PolestarLite() == w then command("/polestar", w and "full" or "lite") end
    if X.PolestarLite() ~= w then X.Want("fullpolestar", nil); d.polestar[key] = (not w) and "legwork" or nil end
    return nil
  end
  if not Set.On("fullpolestar") then
    if d.polestar[key] then return nil end
    if X.PolestarLite() then d.polestar[key] = "theirs"; return nil end
    if command("/polestar", "lite") and X.PolestarLite() then d.polestar[key] = "legwork"; return "calm" end
  elseif d.polestar[key] then
    local ours = d.polestar[key] == "legwork"
    d.polestar[key] = nil
    if ours and X.PolestarLite() and command("/polestar", "full") then return "full" end
  end
end

-- ---------- PathLab: its services panel ----------
local function panelOpen()
  local o = _G.PathlabOptions
  return type(o) == "table" and o.panel == true
end
function X.PanelOpen() return loaded("Pathlab") and panelOpen() end
function X.Pathlab()
  if not loaded("Pathlab") or type(_G.PathlabOptions) ~= "table" then return nil end
  local d = did()
  local w = wish("travelpanel")
  if type(w) == "boolean" then
    if panelOpen() ~= w then command("/pathlab", "services") end
    if panelOpen() == w then X.Want("travelpanel", nil); d.pathlab = (not w) and "legwork" or nil end
    return nil
  end
  if not Set.On("travelpanel") then
    if d.pathlab then return nil end
    if not panelOpen() then d.pathlab = "theirs"; return nil end
    if command("/pathlab", "services") and not panelOpen() then d.pathlab = "legwork"; return "off" end
  elseif d.pathlab then
    local ours = d.pathlab == "legwork"
    d.pathlab = nil
    if ours and not panelOpen() and command("/pathlab", "services") then return "full" end
  end
end

-- ---------- minimap buttons ----------
X.BUTTONS = {
  { "Polestar", "PolestarMinimapButton" }, { "LFGForever", "LFGForeverMinimapButton" },
  { "DungeonNav", "DungeonNavMinimapButton" }, { "TacoTip", "LibDBIcon10_TacoTip" },
}
-- OneForAll's own "Collect minimap buttons" (on from its first start): the buttons sit in its bar already.
function X.Collected()
  if C.AddonState("OneForAll") ~= "loaded" then return false end
  local q = type(_G.OneForAllDB) == "table" and _G.OneForAllDB.qol
  return type(q) == "table" and q.mmCollect == true
end
-- Are there any buttons for Legwork to hide or show? (Not when OneForAll looks after them.)
function X.HasButtons()
  if X.Collected() then return false end
  for _, b in ipairs(X.BUTTONS) do if loaded(b[1]) and type(_G[b[2]]) == "table" then return true end end
  return false
end
local hidden = {} -- button name -> true, this session: what Legwork hid
function X.Buttons()
  local n = 0
  if not Set.On("addonbuttons") and not X.Collected() then
    for _, b in ipairs(X.BUTTONS) do
      local f = loaded(b[1]) and _G[b[2]]
      if type(f) == "table" and f.IsShown and f:IsShown() then
        if pcall(f.Hide, f) then hidden[b[2]] = true; n = n + 1 end
      end
    end
  else
    for name in pairs(hidden) do
      local f = _G[name]
      if type(f) == "table" and f.Show then pcall(f.Show, f) end
      hidden[name] = nil
    end
  end
  return n
end

-- ---------- Questie's quest list under Polestar's guide ----------
local function questie()
  local q = loaded("Questie") and type(_G.Questie) == "table" and _G.Questie.db
  local p = type(q) == "table" and q.profile
  return type(p) == "table" and p or nil
end
function X.HasQuestList() return questie() ~= nil end
function X.QuestListOn() local p = questie(); return p ~= nil and p.trackerEnabled ~= false end
function X.SetQuestList(on)
  if busy() then print(L .. "not in combat. Try again after the fight."); return false end
  if X.QuestListOn() ~= on then command("/questie", "tracker") end
  did().questlist = on and "theirs" or "off"
  return X.QuestListOn() == on
end
-- How much of a lies under b, from 0 to 1.
local function under(a, b)
  if type(a) ~= "table" or type(b) ~= "table" or not (a.GetRect and b.GetRect and a:IsVisible() and b:IsVisible()) then return 0 end
  local ax, ay, aw, ah = a:GetRect(); local bx, by, bw, bh = b:GetRect()
  if not (num(ax) and num(aw) and num(bx) and num(bw)) or aw <= 0 or ah <= 0 then return 0 end
  local s, t = a:GetEffectiveScale(), b:GetEffectiveScale()
  ax, ay, aw, ah, bx, by, bw, bh = ax * s, ay * s, aw * s, ah * s, bx * t, by * t, bw * t, bh * t
  local w, h = math.min(ax + aw, bx + bw) - math.max(ax, bx), math.min(ay + ah, by + bh) - math.max(ay, by)
  return w > 0 and h > 0 and w * h / (aw * ah) or 0
end
function X.QuestList()
  if not X.On() or did().questlist or busy() or not loaded("Polestar") or not X.QuestListOn() then return false end
  if under(_G.Questie_BaseFrame, _G.PolestarGuideFrame) < 0.25 then return false end
  if not (command("/questie", "tracker") and not X.QuestListOn()) then return false end
  did().questlist = "legwork"
  print(L .. "Questie's quest list was under your guide, which shows the same counts, so I closed it. Orc icon, What's on, brings it back.")
  return true
end

-- ---------- TacoTip: how a first-time player starts ----------
-- The one place Legwork sets another addon's settings up front. It runs as Legwork loads, before the game
-- has loaded TacoTip (addons load by name): a player with saved TacoTip settings has theirs loaded over
-- this, whole, so only someone who never had TacoTip starts from here. TacoTip fills in the rest itself.
X.TACO = {
  show_gs_player = true, show_gs_items = true, show_avg_ilvl = true, show_item_level = true, show_talents = true,
  tooltip_portrait = false, tooltip_portrait_3d = false, show_class_icon = false, show_role_icon = false,
  show_hp_bar = false, show_power_bar = false, show_target = false,
  tooltip_border_texture = "Interface\\Tooltips\\UI-Tooltip-Border", tooltip_border_use_class = false,
  anchor_mouse_spells = false, progression_chat = false, progression_sound = false,
  show_minimap = false, show_whats_new = false,
}
function X.TacoTip()
  if not X.On() or _G.TacoTipConfig ~= nil or not Set.Uses("TacoTip") then return false end
  local st = C.AddonState("TacoTip")
  if st == "missing" or st == "unknown" or st == "loaded" then return false end
  local cfg = {}
  for k, v in pairs(X.TACO) do cfg[k] = v end
  -- OneForAll writes the same score (TacoTip's formula) in the character window: one of them is enough.
  if C.AddonState("OneForAll") ~= "missing" and ns.Sets and ns.Sets.IsOn("OneForAll") then cfg.show_gs_character = false end
  _G.TacoTipConfig = cfg
  return true
end

-- ---------- all of it ----------
-- At login, when the switch changes, and after a fight that was in the way. Returns what changed.
function X.Sync()
  if busy() then X.waiting = true; return nil end
  X.waiting = nil
  local out = {}
  if X.Polestar() then out[#out + 1] = X.On() and "Polestar plays your guide in its Lite Mode" or "Polestar is back in its Full Mode" end
  if X.Pathlab() then out[#out + 1] = Set.On("travelpanel") and "PathLab's services panel is open" or "PathLab's services panel is closed" end
  X.Buttons() -- after Polestar: switching its mode shows its button again
  if not X.On() and did().questlist == "legwork" then if not X.QuestListOn() then command("/questie", "tracker") end; did().questlist = nil end
  if ns.Window and ns.Window.UpdateFloating then ns.Window.UpdateFloating() end
  return out
end

-- At login it is quiet: the What's on list (Choose.lua) says how it works, once.
function X.Login() return X.Sync() end

-- /lw calm and /lw full.
function X.Switch(on)
  if busy() then print(L .. "not in combat. Try again after the fight."); return false end
  Set.Toggle("calm", on)
  print(L .. (on and "calm screen: your guide and a few helpers." or "everything is on.") .. " Click the orc icon to pick your own.")
  return true
end
