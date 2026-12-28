-- Legwork: finding the mob or the person your quest needs, while you play.
--   Marks    a golden marker over every mob your quests still need, with the count ("3/10"), as soon as its
--            nameplate shows. Nothing to press.
--   Ping     a sound and one chat line when somebody your step needs comes into view: a mob by its nameplate,
--            a quest giver when you get near.
--   Button   one button, and a key, that targets the nearest of them and puts the game's own icon on it (a
--            skull on a mob, a star on a person). Right-click also pings it for your group.
-- An addon can't target anything by itself: the game does it when YOU press the button or the key, which run
-- a macro the game itself carries out. The macro can only change out of combat, so a change waits for the
-- end of the fight. Who is needed comes from Focus.lua.
-- Polestar's Full Mode has a target button of its own, and Questie its own icons on nameplates: whichever of
-- the two is on, Legwork's stays away, so nothing shows twice.
local ADDON, ns = ...
local C, F, Set = ns.C, ns.Focus, ns.Settings
local T = {}
ns.Target = T

local L = "|cffffd14dLegwork:|r "
T.ART = "Interface\\AddOns\\Legwork\\Mark.tga" -- made for Legwork
T.MAX = 255           -- a macro's limit
T.NEAR_YD = 400       -- another quest's mobs go on the button only this close
T.PERSON_YD = 35      -- "is right here", for people
T.AGAIN = 180         -- seconds before the same name pings again
-- Tried in this order when you never picked a key: the first one nothing else uses. Never written into your
-- key bindings: it only counts while Legwork runs.
T.KEYS = { "CTRL-T", "ALT-T", "CTRL-G", "ALT-G" }

local BINDING = "CLICK LegworkTargetButton:LeftButton"
_G["BINDING_NAME_" .. BINDING] = "Target what my quest needs"

local function fighting() return InCombatLockdown ~= nil and InCombatLockdown() and true or false end
local function inside() return IsInInstance ~= nil and (IsInInstance()) and true or false end

-- ---------- who else does this ----------
local function saved(name) local d = _G[name]; return type(d) == "table" and d or nil end
-- A setting of Polestar's, read only: nil when it is at its default.
local function polestar(group, key)
  local d = saved("PolestarDB")
  local g = d and type(d.settings) == "table" and d.settings[group]
  if type(g) == "table" then return g[key] end
end
function T.PolestarFull()
  return Set.Uses("Polestar") and C.AddonState("Polestar") == "loaded" and not (ns.Screen and ns.Screen.PolestarLite())
end
local function questie(key)
  local q = Set.Uses("Questie") and C.AddonState("Questie") == "loaded" and type(_G.Questie) == "table" and _G.Questie.db
  local p = type(q) == "table" and q.profile
  if type(p) == "table" and p.enabled ~= false then return p[key] end
end
function T.ButtonOn() return Set.On("target") and not (T.PolestarFull() and polestar("qol", "targetButton") ~= false) end
function T.MarksOn()
  return Set.On("marks") and not (T.PolestarFull() and polestar("qol", "nameplateIcons") == true) and questie("nameplateEnabled") ~= true
end

-- ---------- the key ----------
local btn
function T.Key()
  local k = GetBindingKey and GetBindingKey(BINDING)
  if type(k) == "string" and k ~= "" then return k end
  return T.auto
end
-- Your own key wins. Otherwise the first free one of T.KEYS.
function T.BindKey()
  if not btn or fighting() then T.pending = true; return end
  local own = GetBindingKey and GetBindingKey(BINDING)
  if own == T.auto then own = nil end -- the game may count our own key
  local want
  if T.ButtonOn() and not own and GetBindingAction and SetOverrideBindingClick then
    for _, k in ipairs(T.KEYS) do
      local ok, act = pcall(GetBindingAction, k)
      if ok and (act == nil or act == "") then want = k; break end
    end
  end
  if want == T.auto then return end
  if ClearOverrideBindings then pcall(ClearOverrideBindings, btn) end
  T.auto = nil
  if want and pcall(SetOverrideBindingClick, btn, false, want, "LegworkTargetButton", "LeftButton") then T.auto = want end
end
-- You changed a key somewhere: the free one may be taken now.
function T.Keys()
  if T.busy then return end -- our own change
  T.busy = true
  T.BindKey()
  T.busy = nil
  if btn then btn.key:SetText(T.KeyText(T.Key())) end
end
local function keyText(k)
  if not k then return "" end
  return (k:gsub("CTRL%-", "C-"):gsub("ALT%-", "A-"):gsub("SHIFT%-", "S-"))
end
T.KeyText = keyText

-- ---------- the macro ----------
-- The game's own word for its marker command: "/tm" where there is one, else the shortest.
local function markWord()
  local best
  for i = 1, 4 do
    local w = _G["SLASH_TARGET_MARKER" .. i]
    if type(w) == "string" and w ~= "" then
      if w == "/tm" then return w end
      if not best or #w < #best then best = w end
    end
  end
  return best or "/tm"
end
-- Alone, or leading or assisting: "!8" keeps the skull on however often you press. In a party without lead:
-- "~8", so a mob the tank already marked keeps its mark. In a raid without lead or assist: no mark.
function T.MarkLine(kind)
  local raid = IsInRaid and IsInRaid()
  local group = raid or (IsInGroup and IsInGroup())
  local lead = (UnitIsGroupLeader and UnitIsGroupLeader("player")) or (UnitIsGroupAssistant and UnitIsGroupAssistant("player"))
  if raid and not lead then return nil end
  local how = (not group or lead) and "!" or "~"
  if kind == "talk" then return markWord() .. " [nocombat,exists,noharm,nodead] " .. how .. "1" end
  return markWord() .. " [nocombat,exists,harm,nodead] " .. how .. "8"
end
-- A name that is safe in a macro line.
local function safe(n) return type(n) == "string" and n ~= "" and not n:find("[%c;%[%]/]") and #n <= 60 end

-- list: { { name, kind } }, the most wanted first. Out of combat your old target is let go first, so a press
-- always looks for the quest's mob; in a fight you keep the one you're on. The first name found in range wins.
function T.Macro(list, ping)
  local head, tail, kinds = { "/cleartarget [nocombat]" }, {}, {}
  for _, w in ipairs(list) do kinds[w.kind == "talk" and "talk" or "kill"] = true end
  if ping then tail[#tail + 1] = "/ping [@target,exists]" end
  for _, k in ipairs({ "kill", "talk" }) do
    local m = kinds[k] and T.MarkLine(k)
    if m then tail[#tail + 1] = m end
  end
  local size = #table.concat(head, "\n") + #table.concat(tail, "\n") + 1
  local n = 0
  for _, w in ipairs(list) do
    if safe(w.name) then
      local l = "/targetexact [noexists][dead] " .. w.name
      if size + #l + 1 > T.MAX then break end
      head[#head + 1] = l
      size = size + #l + 1
      n = n + 1
    end
  end
  if n == 0 then return nil end
  for _, l in ipairs(tail) do head[#head + 1] = l end
  return table.concat(head, "\n"), n
end

-- ---------- the button ----------
local wanted, wantedPing, applied, names = nil, nil, false, {}
function T.Names() return names end
function T.Button() return btn end

-- The button's place: where you dragged it; else beside the window that shows your guide. It is never hung on
-- another addon's window, only put next to it, so that window stays free to move in a fight.
local function place()
  local ui = LegworkDB and LegworkDB.ui or {}
  btn:ClearAllPoints()
  if ui.targetPoint then btn:SetPoint(ui.targetPoint, UIParent, ui.targetPoint, ui.targetX or 0, ui.targetY or 0); return end
  local by = ns.OwnGuide and ns.OwnGuide() and ns.Card and ns.Card.Frame() or _G.PolestarGuideFrame
  if type(by) == "table" and by.IsShown and by:IsShown() then
    local ok, left, top, scale = pcall(function() return by:GetLeft(), by:GetTop(), by:GetEffectiveScale() end)
    local mine = UIParent:GetEffectiveScale()
    if ok and type(left) == "number" and type(top) == "number" and type(scale) == "number" and type(mine) == "number" and mine > 0 then
      local x, y = left * scale / mine, top * scale / mine
      if x > 60 then btn:SetPoint("TOPRIGHT", UIParent, "BOTTOMLEFT", x - 8, y - 4); return end
    end
  end
  btn:SetPoint("RIGHT", UIParent, "RIGHT", -330, 60)
end

function T.Build()
  if btn then return btn end
  if fighting() then T.pending = true; return nil end -- the game lets nobody set up such a button in a fight
  btn = CreateFrame("Button", "LegworkTargetButton", UIParent, "SecureActionButtonTemplate")
  btn:SetSize(40, 40)
  btn:SetFrameStrata("MEDIUM"); btn:SetClampedToScreen(true)
  btn:SetMovable(true); btn:RegisterForDrag("LeftButton")
  btn:RegisterForClicks("AnyUp", "AnyDown")
  btn:SetAttribute("type1", "macro"); btn:SetAttribute("type2", "macro")
  local K = ns.UI.COLORS
  if ns.UI.Skin then ns.UI.Skin(btn) end
  btn.icon = btn:CreateTexture(nil, "ARTWORK")
  btn.icon:SetPoint("CENTER", 0, 3); btn.icon:SetSize(26, 26)
  btn.icon:SetTexture(T.ART)
  btn.name = ns.UI.Font(btn, "GameFontNormalSmall", K.GOLD, "RIGHT")
  btn.name:SetPoint("TOPRIGHT", btn, "BOTTOMRIGHT", 0, -2)
  btn.key = ns.UI.Font(btn, "GameFontDisableSmall", K.WHITE, "RIGHT")
  btn.key:SetPoint("BOTTOMRIGHT", -3, 2)
  btn:SetScript("OnDragStart", function(self) if not fighting() then self:StartMoving(); self.moving = true end end)
  btn:SetScript("OnDragStop", function(self)
    if not self.moving then return end
    self.moving = nil
    self:StopMovingOrSizing()
    local p, _, _, x, y = self:GetPoint()
    LegworkDB.ui = LegworkDB.ui or {}
    LegworkDB.ui.targetPoint, LegworkDB.ui.targetX, LegworkDB.ui.targetY = p, x, y
  end)
  btn:SetScript("OnEnter", function(self)
    local lines = { "Target what my quest needs" }
    for i, w in ipairs(names) do
      if i > 8 then break end
      lines[#lines + 1] = { w.name .. (w.need and ("  %d/%d"):format(w.have or 0, w.need) or "") .. (w.quest and ("  |cff999999" .. w.quest .. "|r") or ""), 1, 1, 1 }
    end
    lines[#lines + 1] = { "Click: target the first one in range and mark it. Right-click: ping it for your group too. Drag: move.", 0.7, 0.7, 0.7, true }
    local k = T.Key()
    lines[#lines + 1] = { k and ("Key: " .. k .. ". Change it in Options, Keybindings, AddOns, Legwork.") or "Give it a key in Options, Keybindings, AddOns, Legwork.", 0.7, 0.7, 0.7, true }
    ns.UI.Tip(self, lines)
  end)
  btn:SetScript("OnLeave", function() GameTooltip:Hide() end)
  btn:Hide()
  return btn
end

-- The names for the button: your step's first, each group nearest first.
function T.Sort(m, x, y, memo)
  local out = {}
  for i, w in ipairs(F.list) do
    local d = F.Yards(w, m, x, y, memo)
    local nowhere = not (w.spots and #w.spots > 0) -- no place known: it could be right here
    if w.first or nowhere or d and d <= T.NEAR_YD then out[#out + 1] = { w = w, d = d or 1e6, i = i } end
  end
  table.sort(out, function(a, b)
    local p, q = a.w.first == true, b.w.first == true
    if p ~= q then return p end
    if a.d ~= b.d then return a.d < b.d end
    return a.i < b.i
  end)
  for i, e in ipairs(out) do out[i] = e.w end
  return out
end

function T.Apply()
  if not btn then return end
  if fighting() then T.pending = true; return end
  T.pending = false
  T.BindKey()
  if wanted ~= applied then
    btn:SetAttribute("macrotext1", wanted or ""); btn:SetAttribute("macrotext2", wantedPing or "")
    applied = wanted
  end
  if wanted and T.ButtonOn() then
    if not btn.moving then place() end
    btn:Show()
  else
    btn:Hide()
  end
end

-- Called after every change in your quests or your step, and every second for the distances.
local last = {}
function T.Update()
  if not T.Build() then return end
  local m, x, y = C.Position()
  -- Standing still with nothing new: nothing to work out.
  if last.round == F.round and last.m == m and last.x == x and last.y == y and not T.pending then return end
  last.round, last.m, last.x, last.y = F.round, m, x, y
  local memo = {}
  names = T.ButtonOn() and T.Sort(m, x, y, memo) or {}
  wanted = T.Macro(names)
  wantedPing = T.Macro(names, true)
  local first = names[1]
  btn.name:SetText(first and first.name or "")
  btn.key:SetText(keyText(T.Key()))
  T.Apply()
  T.People(m, x, y, memo)
end

-- ---------- marks over mobs ----------
local plates, spare = {}, {} -- unit -> our marker on its nameplate; markers not in use
local function plateOf(unit)
  if not (C_NamePlate and C_NamePlate.GetNamePlateForUnit) then return nil end
  local ok, p = pcall(C_NamePlate.GetNamePlateForUnit, unit)
  return ok and type(p) == "table" and p or nil
end
local function clear(unit)
  local f = plates[unit]
  if not f then return end
  plates[unit] = nil
  f:Hide(); f:SetParent(UIParent); f:ClearAllPoints()
  spare[#spare + 1] = f
end
local function mark(unit, who)
  local plate = who and plateOf(unit)
  if not plate then clear(unit); return false end
  local f = plates[unit] or table.remove(spare)
  if not f then
    f = CreateFrame("Frame")
    f:SetSize(26, 26)
    f.icon = f:CreateTexture(nil, "OVERLAY"); f.icon:SetAllPoints(true); f.icon:SetTexture(T.ART)
    f.count = f:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
    f.count:SetPoint("LEFT", f, "RIGHT", 0, 2)
  end
  plates[unit] = f
  f:SetParent(plate); f:ClearAllPoints(); f:SetPoint("BOTTOM", plate, "TOP", 0, 2)
  -- The step's own in full gold, your other quests' in a quieter blue.
  if who.first or not F.step then f.icon:SetVertexColor(1, 1, 1) else f.icon:SetVertexColor(0.55, 0.8, 1) end
  f.count:SetText(who.need and who.need > 1 and ("%d/%d"):format(who.have or 0, who.need) or "")
  f:Show()
  return true
end
function T.Marked(unit) return plates[unit] end

-- ---------- the ping ----------
local pinged = {}
local function ping(who, how)
  if not Set.On("ping") or fighting() or inside() then return false end
  if F.step and not who.first then return false end
  local now = GetTime and GetTime() or 0
  if pinged[who.name] and now - pinged[who.name] < T.AGAIN then pinged[who.name] = now; return false end
  pinged[who.name] = now
  local k = T.ButtonOn() and T.Key()
  print(L .. who.name .. " " .. how .. "." .. (k and (" " .. k .. " targets " .. (who.kind == "talk" and "them." or "it.")) or ""))
  if PlaySound and SOUNDKIT and SOUNDKIT.MAP_PING then pcall(PlaySound, SOUNDKIT.MAP_PING) end
  return true
end
-- People seldom have a nameplate, so they count by how close you are to where they stand.
function T.People(m, x, y, memo)
  if inside() then return end
  for _, w in ipairs(F.list) do
    if w.kind == "talk" and (w.first or not F.step) then
      local d = F.Yards(w, m, x, y, memo)
      if d and d <= T.PERSON_YD then ping(w, "is right here") end
    end
  end
end

function T.PlateAdded(unit)
  local who = F.Who(unit)
  if not who then clear(unit); return end
  if T.MarksOn() then mark(unit, who) else clear(unit) end
  local ok, dead = pcall(UnitIsDead or function() end, unit)
  if not (ok and not C.Secret(dead) and dead) then ping(who, "is in view") end
end
function T.PlateRemoved(unit) clear(unit) end
-- Your quests moved on: every nameplate on screen again.
function T.Plates()
  local seen = {}
  if C_NamePlate and C_NamePlate.GetNamePlates then
    local ok, list = pcall(C_NamePlate.GetNamePlates)
    for _, p in ipairs(ok and type(list) == "table" and list or {}) do
      local unit = type(p) == "table" and (p.namePlateUnitToken or type(p.UnitFrame) == "table" and p.UnitFrame.unit)
      if type(unit) == "string" and not C.Secret(unit) then
        seen[unit] = true
        local who = T.MarksOn() and F.Who(unit) or nil
        mark(unit, who)
      end
    end
  end
  for unit in pairs(plates) do if not seen[unit] then clear(unit) end end
end

-- Once: marks need the game's enemy nameplates, and yours are off. (V is the game's own key for them.)
function T.Hint()
  local ui = LegworkDB and LegworkDB.ui
  if not ui or ui.toldPlates or not T.MarksOn() or #F.list == 0 then return false end
  local ok, on = pcall(GetCVar or function() end, "nameplateShowEnemies")
  if not ok or tostring(on) ~= "0" then return false end
  ui.toldPlates = true
  local k = GetBindingKey and GetBindingKey("NAMEPLATES")
  print(L .. "your enemy nameplates are off. With them on" .. (type(k) == "string" and " (press " .. k .. ")" or "") .. ", the mobs your quests need get a golden marker.")
  return true
end

-- ---------- all of it ----------
function T.Refresh()
  last.round = nil
  T.Update()
  T.Plates()
end
-- A fight begins: the button may not be moved from here on, so let go of it.
function T.FightStarts()
  if btn and btn.moving then btn:GetScript("OnDragStop")(btn) end
end
function T.Login()
  T.Refresh()
  if C_Timer and C_Timer.NewTicker then C_Timer.NewTicker(1, function() pcall(T.Update) end) end
end
