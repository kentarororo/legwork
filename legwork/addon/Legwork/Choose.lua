-- Legwork: the Setup tab. One list of plain names with a tick each: what you want on your screen, and
-- which chores Legwork may do for you. It is the setup for every addon Legwork comes with: their own setup
-- windows are put away (Quiet.lua). It opens by itself once, the first time you play with it, and from then
-- on it is a tab of the Legwork window. Nothing to type.
--
-- Two buttons on top fill in the ticks: Just my guide, and My guide and helpers (how Legwork starts).
-- They never touch the chores: those act for you, so each one is yours to tick.
--
-- A tick is no new switch: it uses the ones Legwork has. Polestar's extras, PathLab's panel and the minimap
-- buttons go through Screen.lua, the dungeon map through Dungeon.lua, the chores are Settings, and a whole
-- addon goes on or off for this character the way the game's own AddOns list does it (Sets.lua). Only that
-- last kind needs a loading screen, which the Done button makes. Never in combat.
--
-- Every addon Legwork comes with keeps its line, also when it isn't in the AddOns folder: the line then says
-- why and what to do, and a click asks for it (Kit.lua).
local ADDON, ns = ...
local C, UI, Set, Sets, Kit = ns.C, ns.UI, ns.Settings, ns.Sets, ns.Kit
local Ch = {}
ns.Choose = Ch

local L = "|cffffd14dLegwork:|r "
-- As big as the Guides tab, so the tabs swap in place. Two columns.
local W, H, PAD, ROW_H, GAP = 500, 446, 12, 22, 12
local COL = (W - 2 * PAD - GAP) / 2
local frame, tabs, rows, heads = nil, {}, {}, {}

local function busy() return InCombatLockdown ~= nil and InCombatLockdown() and true or false end
local function inside() return IsInInstance ~= nil and IsInInstance() and true or false end
local function here(folder) local st = C.AddonState(folder); return st ~= "missing" and st ~= "unknown" end
local function loaded(folder) return Set.Uses(folder) and C.AddonState(folder) == "loaded" end

-- A tick that switches a whole addon.
local function addon(key, folder, name, label, help)
  return { key = key, folder = folder, who = name, label = label, help = help,
    has = function() return here(folder) end,
    get = function() return Set.Uses(folder) and Sets.IsOn(folder) end,
    set = function(on)
      if on then
        if not Set.Uses(folder) then Set.Use(folder, true) end
        return Sets.IsOn(folder) or Sets.Switch(folder, true)
      end
      return not Sets.IsOn(folder) or Sets.Pause(folder)
    end }
end
-- A tick that is one of Legwork's own switches. OnChange does the rest.
local function switch(key, who, label, help, has)
  return { key = key, who = who, label = label, help = help, has = has or function() return true end,
    get = function() return Set.On(key) end, set = function(on) Set.Toggle(key, on); return true end }
end

local guide = addon("guide", "Polestar", "Polestar", "Guide window and arrow",
  "Your steps, the arrow and the route on your map, in Polestar. Off: Legwork shows the step you're on in one small card with its own arrow.")
do
  local set = guide.set
  guide.set = function(on)
    local ok = set(on)
    -- Legwork's own card takes over at once, and hands back at once.
    if ok and not on then Set.Use("Polestar", false) end
    if ok and on and loaded("Polestar") and ns.Polestar then ns.Polestar.RegisterAll() end
    return ok
  end
end
local extras = switch("fullpolestar", "Polestar", "Polestar's extras",
  "Everything else Polestar does, such as its own selling, repairs and flight timer. Off: only the guide, arrow, routes and dungeons.", function() return here("Polestar") end)
extras.get = function() return loaded("Polestar") and not ns.Screen.PolestarLite() end
extras.of = "Polestar"
extras.can = function() return loaded("Polestar") and Sets.IsOn("Polestar") end
-- PathLab is on for everyone until the player unticks it: its buttons go at once, the addon with Done.
local routes = addon("travelpanel", "Pathlab", "PathLab", "Routes and travel buttons",
  "PathLab draws the learned shortcut to your guide's step, and the way to any place you click on your map, on paths you can walk. Its buttons take you to the nearest vendor, trainer, mailbox and more. Off: the whole addon rests.")
do
  local set = routes.set
  routes.set = function(on)
    local ok = set(on)
    if ok then Set.Toggle("travelpanel", on) end
    return ok
  end
end
local overlay = switch("dungeonmap", "Dungeon Maps", "Map on screen inside dungeons",
  "A see-through map that follows you, with the bosses. Off: your map key still opens the full dungeon map.",
  function() return loaded("DungeonNav") and ns.Dungeon.Position() end)
overlay.of = "DungeonNav"
overlay.get = function() return ns.Dungeon.Shown() end

local list = { key = "questlist", who = "Questie", label = "Quest list", help = "All your quests with their counts, on your screen. Your guide's window shows the ones you're on.",
  has = function() return ns.Screen.HasQuestList() end, get = function() return ns.Screen.QuestListOn() end, set = function(on) return ns.Screen.SetQuestList(on) end,
  own = true } -- yours to tick: the two buttons leave it

-- few: ticked in "My guide and helpers", which is how Legwork starts. find: part of the guide, so in both.
Ch.LIST = {
  { head = "ON MY SCREEN" },
  guide,
  addon("ofa", "OneForAll", "OneForAll", "Dungeon tracker and loot feed", "OneForAll's windows: bosses and quests while you're in a dungeon, what you looted, and more on tooltips. Off: the whole addon rests. Guide me still uses its quest chains."),
  addon("score", "TacoTip", "TacoTip", "Gear score on tooltips", "Point at a player to see gear score, item level and talents."),
  addon("lfg", "LFGForever", "LFG Forever", "Group finder", "Find a dungeon or raid group from the game's own Group Finder window. Off: Find a group puts a line in your chat box instead."),
  routes, overlay, list, extras,
  switch("addonbuttons", "all of them", "Other addons' minimap buttons", "The minimap buttons of Polestar, LFG Forever, Dungeon Maps and TacoTip. Off: you open them from Legwork's own window.",
    function() return ns.Screen.HasButtons() end),
  switch("floating", "Legwork", "Orc icon on my screen", "A second orc icon that you can drag anywhere. The one by the minimap stays."),
  { head = "FIND MY QUEST'S MOBS AND PEOPLE", column = 2 },
  switch("marks", "Legwork", "Arrow over mobs I need, and a ping", "A golden arrow and the count over every mob your quests still need, for every quest in your log, and one sound and chat line when one comes into view. The ping alone is in Legwork's Settings."),
  switch("target", "Legwork", "Target button and key", "One press targets the nearest one and puts a skull or star on it. The button shows its key, and only when there is somebody to target."),
  switch("areas", "Legwork", "Areas on my maps", "Where they are, as soft circles on the world map and minimap."),
  { head = "DO IT FOR ME" },
  switch("selljunk", "Legwork", "Sell my grey items", "At a vendor, Legwork sells the grey items in your bags. Only grey ones. Hold Shift to skip it once."),
  switch("repair", "Legwork", "Repair my gear", "At a vendor who repairs, with your own gold. Hold Shift to skip it once."),
  switch("autoquest", "Legwork", "Take and hand in my guide's quests", "Only the quests of the guide you're playing. You always pick the reward yourself. Hold Shift to skip it once."),
  { head = "KEEP IT QUIET" },
  switch("quiet", "Legwork", "Put away other addons' pop-ups", "What's new, welcome and setup windows, and the questions addons ask when you log in. Legwork closes them the way Escape does and answers nothing for you. Anything you open yourself stays."),
}
guide.few = true
for _, r in ipairs(Ch.LIST) do
  if r.key == "ofa" or r.key == "score" or r.key == "lfg" or r.key == "travelpanel" then r.few = true end
  if r.key == "marks" or r.key == "target" or r.key == "areas" then r.few, r.find = true, true end
  if r.key == "selljunk" or r.key == "repair" or r.key == "autoquest" then r.chore = true end
  if r.key == "quiet" then r.own = true end
end
Ch.PRESETS = {
  { id = "guide", label = "Just my guide", want = function(r) return r == guide or r.find == true end },
  { id = "few",   label = "My guide and helpers", want = function(r) return r.few == true end },
}

-- ---------- ticks ----------
function Ch.Find(key) for _, r in ipairs(Ch.LIST) do if r.key == key then return r end end end
local function can(r) return not r.can or r.can() and true or false end
-- Its addon isn't in the AddOns folder. (Polestar has two lines: only the first one says so.)
local function gone(r) local f = r.folder or r.of; return f ~= nil and r ~= extras and Kit.Missing(f) and f or nil end
-- The dungeon map, when its addon is switched off or set to Not used: the tick
-- switches the addon on too.
local function asleep(r)
  if not r.of or r == extras then return nil end
  local st = C.AddonState(r.of)
  return (st == "installed" or st == "loaded" and not Set.Uses(r.of)) and r.of or nil
end
local function awake(folder) return Set.Uses(folder) and Sets.IsOn(folder) end
-- Switched in this list, and the game needs a loading screen to follow.
local function waits(r) local f = r.folder or asleep(r); return f ~= nil and Sets.Waits(f) end
function Ch.Waiting()
  if Kit.Waiting() then return true end
  for _, r in ipairs(Ch.LIST) do if r.key and (r.has() or asleep(r)) and waits(r) then return true end end
  return false
end

function Ch.Tick(key, on)
  local r = Ch.Find(key)
  local missing, off = r and gone(r), r and asleep(r)
  if not (r and (missing or off or r.has() and can(r))) then return false end
  if busy() then print(L .. "not in a fight. Try again after it."); return false end
  Ch.Answered()
  if missing then
    local ok = Kit.Ask(missing)
    if ok and r.of then Set.Toggle(r.key, true) end -- ticked: it is on when the addon arrives
    UI.Refresh(); Ch.Refresh()
    return ok
  end
  if off then
    local start = not awake(off)
    if not Set.Uses(off) then Set.Use(off, true) end
    Sets.Switch(off, start); Set.Toggle(r.key, start)
    UI.Refresh(); Ch.Refresh()
    return true
  end
  if on == nil then on = not r.get() end
  local ok = r.set(on)
  UI.Refresh(); Ch.Refresh()
  return ok and true or false
end

function Ch.Preset(id)
  if busy() then print(L .. "not in a fight. Try again after it."); return false end
  local p
  for _, x in ipairs(Ch.PRESETS) do if x.id == id then p = x end end
  if not p then return false end
  Ch.Answered()
  -- The switch behind it all: a new addon Legwork comes with starts the way the player likes it.
  if not Set.On("calm") then Set.Toggle("calm", true) end
  for _, r in ipairs(Ch.LIST) do
    if r.key and not r.chore and not r.own and r.has() and can(r) and (r.get() and true or false) ~= p.want(r) then r.set(p.want(r)) end
  end
  UI.Refresh(); Ch.Refresh()
  return true
end
-- Which of the two the ticks match right now, or nil for the player's own mix.
function Ch.Matches()
  for _, p in ipairs(Ch.PRESETS) do
    local same = true
    for _, r in ipairs(Ch.LIST) do
      if r.key and not r.chore and not r.own and r.has() and can(r) and (r.get() and true or false) ~= p.want(r) then same = false end
    end
    if same then return p.id end
  end
end

-- Done: closes the list, with one loading screen when an addon was switched on or off.
function Ch.Done()
  Ch.Answered()
  if not Ch.Waiting() then Ch.Hide(); return "closed" end
  if busy() or inside() then
    Ch.Hide()
    print(L .. "saved. " .. (inside() and "Once you're out of here" or "After the fight") .. ", open Legwork's Setup tab and press Done again: it takes one loading screen.")
    return "later"
  end
  Ch.Hide()
  ns.Sync()
  return "reload"
end

-- ---------- the list itself ----------
local function tickRow()
  local r = CreateFrame("Button", nil, frame)
  r:SetSize(COL, ROW_H)
  local hl = r:CreateTexture(nil, "HIGHLIGHT"); hl:SetAllPoints(); hl:SetColorTexture(1, 1, 1, 0.06)
  r.box = CreateFrame("Frame", nil, r); r.box:SetSize(14, 14); r.box:SetPoint("LEFT", 4, 0)
  UI.Outline(r.box, { 0.6, 0.53, 0.36, 1 })
  r.tick = r:CreateTexture(nil, "OVERLAY"); r.tick:SetSize(22, 22); r.tick:SetPoint("CENTER", r.box, "CENTER", 1, 0)
  r.tick:SetTexture("Interface\\Buttons\\UI-CheckBox-Check")
  r.c = UI.Font(r, "GameFontDisableSmall", UI.COLORS.GREY, "RIGHT"); r.c:SetPoint("RIGHT", -2, 0); r.c:SetWordWrap(false)
  r.b = UI.Font(r, "GameFontHighlightSmall", UI.COLORS.WHITE); r.b:SetPoint("LEFT", 26, 0); r.b:SetPoint("RIGHT", r.c, "LEFT", -4, 0); r.b:SetWordWrap(false)
  r:SetScript("OnClick", function(self) if self.lwKey then Ch.Tick(self.lwKey) end end)
  r:SetScript("OnEnter", function(self) if self.tipLines then UI.Tip(self, self.tipLines) end end)
  r:SetScript("OnLeave", function() GameTooltip:Hide() end)
  return r
end

function Ch.Build()
  if frame then return frame end
  local K = UI.COLORS
  frame = CreateFrame("Frame", "LegworkChoose", UIParent)
  frame:SetSize(W, H)
  frame:SetFrameStrata("DIALOG")
  tabs = ns.Window.Top(frame, function() Ch.Hide() end)
  if UISpecialFrames then table.insert(UISpecialFrames, "LegworkChoose") end -- Escape closes it
  frame.who:SetText("What you want on your screen, and what Legwork may do for you.")
  frame.sub = UI.Font(frame, "GameFontHighlightSmall", { 0.75, 0.73, 0.68 })
  frame.sub:SetPoint("TOPLEFT", PAD + 2, -83); frame.sub:SetPoint("RIGHT", frame, "RIGHT", -PAD, 0); frame.sub:SetWordWrap(false)
  frame.sub:SetText("Pick one and you're done: the addons Legwork comes with follow it. Or tick your own.")
  frame.presets = {}
  for i, p in ipairs(Ch.PRESETS) do
    local b = UI.Button(frame, p.label, function() Ch.Preset(p.id) end, nil, 26)
    b:SetWidth(COL); b:SetPoint("TOPLEFT", PAD + (i - 1) * (COL + GAP), -101)
    b.on = b:CreateTexture(nil, "BORDER"); b.on:SetAllPoints(); b.on:SetColorTexture(1, 0.82, 0.3, 0.22); b.on:Hide()
    frame.presets[p.id] = b
  end
  -- What was put away this session, one click each to see it after all.
  frame.put = UI.Button(frame, "", function() ns.Quiet.Again(); Ch.Refresh() end, "Opens the next window Legwork put away since you logged in, so you can read or answer it.", 20)
  frame.put:Hide()
  frame.hint = UI.Font(frame, "GameFontDisableSmall", K.GREY)
  frame.hint:SetPoint("BOTTOMLEFT", PAD + 2, 40); frame.hint:SetPoint("RIGHT", frame, "RIGHT", -PAD, 0); frame.hint:SetWordWrap(false)
  -- The pages most players never need.
  frame.pages = {}
  local last
  for _, p in ipairs({ { "addons", "My addons", "Every addon you have as a button: open it, or stop using it." },
                       { "sets", "Sets", "Name what's on now and switch back to it with one click. Also turns single addons on or off." },
                       { "settings", "Settings", "Every switch Legwork has. Your AI app can change them for you too." } }) do
    local b = UI.Button(frame, p[2], function() Ch.Answered(); ns.Window.Show(p[1]) end, p[3], 24)
    if last then b:SetPoint("LEFT", last, "RIGHT", 6, 0) else b:SetPoint("BOTTOMLEFT", PAD, 10) end
    last, frame.pages[p[1]] = b, b
  end
  frame.done = UI.Button(frame, "Done", function() Ch.Done() end, nil, 24)
  frame.done:SetPoint("BOTTOMRIGHT", -PAD, 10)
  frame:Hide()
  return frame
end

function Ch.Refresh()
  if not (frame and frame:IsShown()) then return end
  ns.Window.Light(frame, tabs, "setup")
  local TOP = -132
  local x, y, n, h = PAD, TOP, 0, 0
  for _, l in ipairs(Ch.LIST) do
    if l.head then
      if l.column == 2 then x, y = PAD + COL + GAP, TOP end
      h = h + 1
      local t = heads[h] or UI.Font(frame, "GameFontNormalSmall", UI.COLORS.GOLD)
      heads[h] = t
      t:ClearAllPoints(); t:SetPoint("TOPLEFT", x + 2, y - 6); t:SetText(l.head)
      y = y - 22
    elseif l.has() or gone(l) or asleep(l) then
      n = n + 1
      local r = rows[n] or tickRow()
      rows[n] = r
      local missing, off = gone(l), asleep(l)
      local ok = missing ~= nil or off ~= nil or can(l)
      local on = false
      if missing then on = Kit.Fresh(missing) elseif off then on = awake(off) else on = l.get() end
      r:ClearAllPoints(); r:SetPoint("TOPLEFT", x, y); r:Show()
      r.lwKey, r.lwRow = ok and l.key or false, l
      r.tick:SetShown(ok and on and true or false)
      r.b:SetText(l.label); r.b:SetTextColor(unpack(ok and UI.COLORS.WHITE or UI.COLORS.GREY))
      -- Another addon already does this chore: Legwork's own stays out of the way (Overlap.lua).
      local rival = l.chore and on and ns.Overlap and ns.Overlap.Kind(l.key) and not Set.Forced(l.key) and ns.Overlap.Rival(l.key)
      r.c:SetText(waits(l) and "|cffffd14dafter Done|r" or rival and (rival .. " does it") or "")
      r.tipLines = { l.label, { l.help, 1, 1, 1 }, { "From: " .. l.who, 0.6, 0.6, 0.6 } }
      if missing then
        local short, long = Kit.Say(missing)
        r.b:SetTextColor(unpack(UI.COLORS.GREY))
        r.c:SetText(short)
        r.tipLines[4] = { long, 1, 0.82, 0.3 }
      elseif off and not on then
        r.tipLines[4] = { l.who .. " is switched off. A tick switches it on.", 1, 0.82, 0.3 }
      end
      y = y - ROW_H
    end
  end
  for i = n + 1, #rows do rows[i]:Hide(); rows[i].lwKey, rows[i].lwRow = false, nil end
  local put = #ns.Quiet.List()
  frame.put:SetShown(put > 0)
  if put > 0 then
    frame.put:SetLabel(put == 1 and "Show the one it put away" or ("Show what it put away (%d)"):format(put))
    frame.put:ClearAllPoints(); frame.put:SetPoint("TOPLEFT", x + 24, y - 2)
  end
  frame.hint:SetText(ns.Window.Status() or "Point at a line to read what it does.")
  local match = Ch.Matches()
  for id, b in pairs(frame.presets) do b.on:SetShown(id == match) end
  frame.done:SetLabel(Ch.Waiting() and "Done (one loading screen)" or "Done")
end

function Ch.Show()
  Ch.Build()
  ns.Window.Hide(); ns.Chat.Hide()
  if not frame:IsShown() then ns.Window.Place(frame) end
  frame:Show()
  Ch.Refresh()
end
function Ch.Hide() if frame then frame:Hide() end end
function Ch.IsShown() return frame ~= nil and frame:IsShown() and true or false end
function Ch.Rows() return rows end
function Ch.Frame() return frame end

local function memo()
  LegworkDB.choose = type(LegworkDB.choose) == "table" and LegworkDB.choose or {}
  return LegworkDB.choose
end
-- The orc icon, wherever it was clicked. The Legwork window, the chat and this list are never open together.
function Ch.Icon(button)
  if button == "RightButton" then ns.LoadPlan(); return end
  if ns.Window.IsShown() then ns.Window.Hide(); return end
  if ns.Chat.IsShown() then ns.Chat.Hide(); return end
  if Ch.IsShown() then Ch.Hide(); return end
  -- The first time: what do you want on? From then on the chat (Setup is a tab there).
  local new = not memo().shown
  Ch.Answered()
  if new then Ch.Show() elseif Set.On("talk") then ns.Chat.Show(true) else ns.Window.Show("plans") end
end

-- ---------- the first start ----------
-- Opens by itself at a quiet moment, until the player has answered it: a click on anything in it, or on the
-- orc icon. Escape is no answer (it closes every window at once), so the list comes back at the next start,
-- one time. After that it stays behind the orc icon.
function Ch.Answered()
  local d = memo()
  d.shown = d.shown or time()
end
Ch.TIMES = 2

-- Polestar, PathLab and OneForAll each open a setup window of their own at a first start. One question at a
-- time: the list waits until the last of them is closed. PathLab's window has no name, but PathLab saves that
-- its setup is done when the window closes. (It may also never open, so PathLab is waited for two minutes.)
local EVERY, TRIES, PATHLAB = 2, 300, 60
local tries, waiting = 0, false
function Ch.Others()
  for _, name in ipairs({ "PolestarWelcome", "OneForAllWelcome" }) do
    local f = _G[name]
    if type(f) == "table" and f.IsShown and f:IsShown() then return true end
  end
  local o = _G.PathlabOptions
  return tries < PATHLAB and loaded("Pathlab") and type(o) == "table" and o.enabled ~= false and (tonumber(o.setupForm) or 0) < 1
end
local function film() return (InCinematic and InCinematic()) or (IsInCinematicScene and IsInCinematicScene()) or false end

function Ch.First()
  if type(LegworkDB) ~= "table" then return false end
  local d = memo()
  if d.shown or Ch.opened or (d.opened or 0) >= Ch.TIMES or busy() or inside() or ns.Window.IsShown() then return false end
  -- Addons just put in the folder load at the next start: the list is worth more then. (Two starts at most.)
  if ns.NewAddons and ns.NewAddons() and (d.waited or 0) < 2 then
    if not Ch.held then Ch.held = true; d.waited = (d.waited or 0) + 1 end
    return false
  end
  if film() or Ch.Others() then
    if not waiting and tries < TRIES then
      waiting, tries = true, tries + 1
      C_Timer.After(EVERY, function() waiting = false; pcall(Ch.First) end)
    end
    return false
  end
  Ch.opened = true -- once per login
  d.opened = (d.opened or 0) + 1
  Ch.Show()
  return true
end
