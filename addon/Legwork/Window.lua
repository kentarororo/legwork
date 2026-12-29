-- Legwork: the Legwork window. Opens from the orc icon, the Escape menu, /lw or a key.
-- Tabs: Ask (the chat, Chat.lua: smaller, to keep open while you play), Home (the dashboard: you, your guide, quick
-- actions, every addon as a button), Guides, More. Ask is a frame of its own, with the same top and in the same place.
-- Every guide plays in Polestar (Polestar.lua); this window is where you ask for one and pick one.
-- A player can set any partner addon to Not used (right-click its tile, or Settings): with Polestar
-- not used, guides show on Legwork's own step card (Card.lua) and the Guides tab lists the steps.
-- Guide me needs no AI: the
-- connector finds the guide (OneForAll, then Questie) after your Sync, and it loads at the Sync after that.
-- Every reload comes from your click or key (ReloadUI only works from one).
local ADDON, ns = ...
local C, P, UI, Set = ns.C, ns.Plan, ns.UI, ns.Settings
local Win = {}
ns.Window = Win

local W, H, PAD, ROWS, ROW_H = 500, 446, 12, 12, 22
local TABS = { { id = "ask", label = "Ask" }, { id = "home", label = "Home" }, { id = "plans", label = "Guides" }, { id = "more", label = "More" } }
-- Behind More: each opens from its line there, and More stays lit.
local UNDER_MORE = { sets = true, settings = true }
local TAB_W = 94 -- the same in both sizes, so the tabs stay under your mouse
local frame, rows, tabs, offset = nil, {}, {}, 0
local K -- colours

-- The AI app's name as the connector saw it ("Claude", "ChatGPT"), or a plain fallback.
function ns.AppName()
  local lw = _G.Legwork_Inbox and _G.Legwork_Inbox.legwork
  return (lw and lw.app) or "your AI app"
end

-- When this UI loaded. The inbox was read then, and everything asked before it has reached the disk.
local loadedAt = time()
function Win.LoadedAt() return loadedAt end

-- When your character was last written to the disk: at the last reload or logout, whoever made it.
local written
function Win.Written(t) written = t end
function Win.SavedAt() local a, b = LegworkDB.lastSync, written; return a and b and math.max(a, b) or a or b end

-- An ask nobody answered in this long is dropped, so the Guides tab never waits forever.
local STALE = 15 * 60

-- ---------- asks ----------
local function asks()
  LegworkDB.asks = LegworkDB.asks or {}
  local key = C.CharKey()
  LegworkDB.asks[key] = LegworkDB.asks[key] or {}
  return LegworkDB.asks[key]
end

local function report(kind)
  local inbox = _G.Legwork_Inbox
  local r = inbox and inbox.reports and inbox.reports[C.CharKey()]
  return r and r[kind]
end

-- Is a Guide me ask still waiting for its plan? (asked after the newest plan and the last report)
function Win.Pending(kind)
  local a = asks()[kind]
  if not a or not a.t then return nil end
  local answered = math.max((report(kind) or {}).t or 0, (P.Plans()[1] or {}).created or 0)
  if answered >= (a.t or 0) then return nil end
  if time() - a.t > STALE then return nil end
  return a
end

-- Asked since the last loading screen (a guide, or an addon), so only a loading screen sends it.
function Win.Unsent()
  for _, a in pairs(asks()) do if type(a) == "table" and (a.t or 0) >= loadedAt then return true end end
  return ns.Kit ~= nil and ns.Kit.Waiting() or ns.Sets ~= nil and ns.Sets.Pending() > 0
end
-- Nothing saved for this character yet: the first press has to save it.
function Win.LoadingFirst() return LegworkDB.lastSync == nil end

-- A guide the connector couldn't find: its reason, if it's newer than the newest plan.
function Win.GuideError()
  local r = report("guide")
  if r and r.err and (r.t or 0) > ((P.Plans()[1] or {}).created or 0) then return r end
end

local function leaveOpen(tab) LegworkDB.ui = LegworkDB.ui or {}; LegworkDB.ui.reopen = tab end
local function say(msg) print("|cffffd14dLegwork:|r " .. msg) end
local function busy() return (InCombatLockdown and InCombatLockdown()) or (IsInInstance and IsInInstance()) end

-- Guide me: saved with your character, then sent by the Sync this click makes. In a fight or a dungeon
-- it waits for the Sync you press once you're out (no loading screen in there).
function Win.Ask(kind, arg)
  local t = time()
  asks()[kind] = { t = t, arg = arg }
  if ns.Journal then ns.Journal.Add("ask", { kind = kind, arg = arg }) end
  if busy() then
    say(IsInInstance and IsInInstance() and "saved. Press Load my plan once you're out of the dungeon to send it." or "saved. Press Load my plan after the fight to send it.")
    Win.Refresh(); return true
  end
  leaveOpen("plans")
  ns.Sync()
  return true
end

function Win.Tabs() local t = {} for i, x in ipairs(TABS) do t[i] = x.id end return t end

-- One line for the Guides tab: a Guide me on its way.
function Win.Waiting()
  local pend = Win.Pending("guide")
  if not pend then return nil end
  if (pend.t or 0) >= loadedAt then return "Saved. Press Load my plan to send it." end
  return "Your guide is on its way. Press Load my plan to show it."
end

-- The Load my plan button, when a loading screen is needed after all.
local function loadNow()
  leaveOpen(frame.tab)
  ns.Sync()
end

-- ---------- building blocks ----------
local function tabButton(f, t)
  local b = CreateFrame("Button", nil, f)
  b:SetSize(TAB_W, 22)
  b.text = UI.Font(b, "GameFontNormal", UI.COLORS.GREY, "CENTER"); b.text:SetAllPoints(); b.text:SetText(t.label)
  b.line = b:CreateTexture(nil, "ARTWORK"); b.line:SetColorTexture(unpack(UI.COLORS.GOLD)); b.line:SetHeight(2)
  b.line:SetPoint("BOTTOMLEFT", 8, 0); b.line:SetPoint("BOTTOMRIGHT", -8, 0)
  local hl = b:CreateTexture(nil, "HIGHLIGHT"); hl:SetAllPoints(); hl:SetColorTexture(1, 1, 1, 0.04)
  b:SetScript("OnClick", function() Win.Show(t.id) end)
  b.id = t.id
  return b
end

-- The top that the window and the chat share: logo, name, version, the line under it, the tabs. Both open in the
-- same place, and dragging one moves both. Returns the tab buttons.
function Win.Top(f, close)
  f:SetClampedToScreen(true)
  f:SetMovable(true); f:EnableMouse(true); f:RegisterForDrag("LeftButton")
  f:SetScript("OnDragStart", f.StartMoving)
  f:SetScript("OnDragStop", function(self)
    self:StopMovingOrSizing()
    local x, y = self:GetLeft(), self:GetTop()
    if x and y then LegworkDB.ui = LegworkDB.ui or {}; LegworkDB.ui.at = { x, y } end
  end)
  UI.Skin(f)
  local icon = f:CreateTexture(nil, "ARTWORK")
  icon:SetSize(20, 20); icon:SetPoint("TOPLEFT", PAD + 2, -10)
  icon:SetTexture(Win.LOGO); icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
  f.title = UI.Font(f, "GameFontNormalLarge", UI.COLORS.GOLD)
  f.title:SetPoint("LEFT", icon, "RIGHT", 8, 0); f.title:SetText("Legwork")
  f.ver = UI.Font(f, "GameFontDisableSmall", UI.COLORS.GREY)
  f.ver:SetPoint("LEFT", f.title, "RIGHT", 6, -1)
  f.close = UI.Button(f, "Close", close)
  f.close:SetPoint("TOPRIGHT", -PAD, -11)
  f.who = UI.Font(f, "GameFontHighlightSmall", UI.COLORS.GREY)
  f.who:SetPoint("TOPLEFT", PAD + 2, -36); f.who:SetPoint("RIGHT", f, "RIGHT", -PAD, 0); f.who:SetWordWrap(false)
  local rule = f:CreateTexture(nil, "ARTWORK"); rule:SetColorTexture(unpack(UI.COLORS.EDGE)); rule:SetHeight(1)
  rule:SetPoint("TOPLEFT", PAD, -75); rule:SetPoint("TOPRIGHT", -PAD, -75)
  local list = {}
  for i, t in ipairs(TABS) do list[i] = tabButton(f, t) end
  return list
end
-- Where it stands: where you dragged it, or right of the middle, clear of your character and the quest list.
function Win.Place(f)
  local at = LegworkDB and LegworkDB.ui and LegworkDB.ui.at
  f:ClearAllPoints()
  if type(at) == "table" and tonumber(at[1]) and tonumber(at[2]) then f:SetPoint("TOPLEFT", UIParent, "BOTTOMLEFT", at[1], at[2])
  else f:SetPoint("TOPLEFT", UIParent, "RIGHT", -W - 260, 230) end
end
-- Lights the tab you are on. The Ask tab is only there while asking in the game is on.
function Win.Light(f, list, on)
  local n, talk = 0, Set.On("talk")
  for _, b in ipairs(list) do
    local show, lit = b.id ~= "ask" or talk, b.id == on or b.id == "more" and UNDER_MORE[on] or false
    b:SetShown(show)
    if show then b:ClearAllPoints(); b:SetPoint("TOPLEFT", PAD + n * TAB_W, -52); n = n + 1 end
    b.text:SetTextColor(unpack(lit and UI.COLORS.GOLD or UI.COLORS.GREY)); b.line:SetShown(lit)
  end
  f.ver:SetText(C.AddonVersion() or "")
end

local function row(i)
  local r = CreateFrame("Button", nil, frame)
  r:SetSize(W - 2 * PAD, ROW_H)
  r:SetPoint("TOPLEFT", PAD, -120 - (i - 1) * ROW_H)
  r:RegisterForClicks("LeftButtonUp")
  r.check = r:CreateTexture(nil, "ARTWORK"); r.check:SetSize(14, 14); r.check:SetPoint("LEFT", 4, 0)
  r.a = UI.Font(r, "GameFontNormalSmall", K.GOLD); r.a:SetPoint("LEFT", 6, 0); r.a:SetWidth(70); r.a:SetWordWrap(false)
  r.b = UI.Font(r, "GameFontHighlightSmall", K.WHITE); r.b:SetPoint("LEFT", 80, 0); r.b:SetWidth(170); r.b:SetWordWrap(false)
  r.c = UI.Font(r, "GameFontHighlightSmall", { 0.75, 0.73, 0.68 }); r.c:SetPoint("LEFT", 258, 0); r.c:SetPoint("RIGHT", -6, 0); r.c:SetWordWrap(false)
  r.bg = r:CreateTexture(nil, "BACKGROUND"); r.bg:SetAllPoints(); r.bg:SetColorTexture(1, 1, 1, 0.03)
  local hl = r:CreateTexture(nil, "HIGHLIGHT"); hl:SetAllPoints(); hl:SetColorTexture(1, 1, 1, 0.05)
  r:SetScript("OnClick", function(self) if self.onClick then self.onClick(self) end end)
  r:SetScript("OnEnter", function(self) if self.tipLines then UI.Tip(self, self.tipLines) end end)
  r:SetScript("OnLeave", function() GameTooltip:Hide() end)
  return r
end

-- A flat text box that matches the window (the stock InputBoxTemplate draws its own chunky
-- border that sits outside the box and clashes with everything around it).
local function textBox(parent, name, multi)
  local box = CreateFrame("Button", nil, parent)
  local bg = box:CreateTexture(nil, "BACKGROUND"); bg:SetAllPoints(); bg:SetColorTexture(0, 0, 0, 0.45)
  UI.Outline(box, { 0.4, 0.37, 0.3, 0.9 })
  local e = CreateFrame("EditBox", name, box)
  e:SetPoint("TOPLEFT", 6, -4); e:SetPoint("BOTTOMRIGHT", -6, 4)
  e:SetFontObject(ChatFontNormal or GameFontHighlight)
  e:SetAutoFocus(false)
  if multi then e:SetMultiLine(true) end
  e:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
  box.edit = e
  box.hint = UI.Font(box, "GameFontDisable", K.GREY)
  if multi then box.hint:SetPoint("TOPLEFT", 7, -5) else box.hint:SetPoint("LEFT", 7, 0) end
  box.hint:SetPoint("RIGHT", -6, 0)
  local function placeholder() box.hint:SetShown((e:GetText() or "") == "" and not e:HasFocus()) end
  e:SetScript("OnEditFocusGained", placeholder); e:SetScript("OnEditFocusLost", placeholder)
  e:SetScript("OnTextChanged", function() placeholder(); if box.onChange then box.onChange() end end)
  box:SetScript("OnClick", function() e:SetFocus() end) -- the whole box takes the click, not just the text line
  box.Placeholder = placeholder
  return box
end

-- ---------- the window ----------
function Win.Build()
  if frame then return frame end
  K = UI.COLORS
  local st = LegworkDB.ui or {}
  LegworkDB.ui = st
  frame = CreateFrame("Frame", "LegworkWindow", UIParent)
  frame:SetSize(W, H)
  frame:SetFrameStrata("DIALOG")
  tabs = Win.Top(frame, function() Win.Hide() end)
  frame:EnableMouseWheel(true)
  frame:SetScript("OnMouseWheel", function(_, d)
    if frame.tab == "home" then Win.PageTiles(d) else offset = math.max(0, offset - d * 3) end
    Win.Refresh()
  end)
  if UISpecialFrames then table.insert(UISpecialFrames, "LegworkWindow") end -- Escape closes it
  frame.sync = UI.Button(frame, "Load my plan", function()
      if not (Win.Unsent() or Win.LoadingFirst()) and ns.Live.Open() then return end
      loadNow()
    end, "Shows what " .. ns.AppName() .. " made for you, and saves your character for it. Sometimes takes one short loading screen.")
  frame.sync:SetPoint("RIGHT", frame.close, "LEFT", -6, 0)
  frame.whatson = UI.Button(frame, "What's on", function() Win.Hide(); ns.Choose.Show() end,
    "One short list: tick what you want on your screen and what Legwork may do for you.")
  frame.whatson:SetPoint("RIGHT", frame.sync, "LEFT", -6, 0)

  frame.head = UI.Font(frame, "GameFontNormal", K.WHITE)
  frame.head:SetPoint("TOPLEFT", PAD + 2, -84); frame.head:SetPoint("RIGHT", frame, "RIGHT", -PAD, 0); frame.head:SetWordWrap(false)
  frame.sub = UI.Font(frame, "GameFontDisableSmall", K.GREY)
  frame.sub:SetPoint("TOPLEFT", frame.head, "BOTTOMLEFT", 0, -4); frame.sub:SetPoint("RIGHT", frame, "RIGHT", -PAD, 0); frame.sub:SetWordWrap(false)
  for i = 1, ROWS do rows[i] = row(i) end

  -- Footer: a hint line across the window, the tab's buttons under it on the right.
  frame.hint = UI.Font(frame, "GameFontDisableSmall", K.GREY)
  -- Two lines at most: a long reason wraps instead of running off the edge.
  frame.hint:SetWordWrap(true)
  if frame.hint.SetMaxLines then frame.hint:SetMaxLines(2) end
  frame.ask = UI.Button(frame, "Guide me", function() Win.AskTab() end, nil, 22)
  frame.ask:SetPoint("BOTTOMRIGHT", -PAD, 10)
  -- What the player wants a guide for, on the Guides tab's footer.
  frame.edit = textBox(frame, "LegworkWindowGuide", false)
  -- "What next?": hand-ins, quests in your log and a few pick-ups near you, from your own progress.
  frame.nextBtn = UI.Button(frame, "What next?", function() Win.Guide("what next") end,
    "A guide from where you stand: your finished hand-ins, the quests in your log and a few you can pick up nearby. No AI needed.", 22)
  frame.nextBtn:SetPoint("RIGHT", frame.ask, "LEFT", -6, 0)
  frame.edit:SetSize(W - 2 * PAD - 196, 22); frame.edit:SetPoint("BOTTOMLEFT", PAD, 10)
  frame.edit.hint:SetText("Onyxia attunement")
  frame.edit.edit:SetScript("OnEnterPressed", function(self) self:ClearFocus(); Win.AskTab() end)

  Win.BuildHome()
  frame:Hide()
  frame.tab = st.winTab or "home"
  return frame
end

-- ---------- tabs ----------
local function setRows(list)
  offset = math.min(offset, math.max(0, #list - ROWS))
  for i = 1, ROWS do
    local r, l = rows[i], list[i + offset]
    r.onClick, r.tipLines, r.lwRow = nil, nil, l
    r.check:Hide()
    r.a:SetPoint("LEFT", 6, 0)
    if not l then r:Hide() else
      r:Show()
      r.a:SetText(l.a or ""); r.b:SetText(l.b or ""); r.c:SetText(l.c or "")
      r.a:SetTextColor(unpack(l.aColor or K.GOLD))
      -- Settings lines: a wide label and On/Off on the right.
      r.b:SetWidth(l.wide and (W - 2 * PAD - 70) or 170)
      r.c:ClearAllPoints()
      if l.wide then r.c:SetPoint("RIGHT", -8, 0); r.c:SetJustifyH("RIGHT")
      else r.c:SetPoint("LEFT", 258, 0); r.c:SetPoint("RIGHT", -6, 0); r.c:SetJustifyH("LEFT") end
      r.onClick, r.tipLines = l.onClick, l.tip
      r.bg:SetShown(i % 2 == 0)
    end
  end
  return #list > ROWS
end

local function status(kind, rep)
  if ns.Restart and ns.Restart() then return "|cffff6060Legwork updated: quit and restart the game.|r" end
  local new, load
  if ns.NewAddons then new, load = ns.NewAddons() end
  if new then return ("|cffffd14d%s installed: quit and start the game once so %s.|r"):format(new, load) end
  local upd = ns.UpdatedLine and ns.UpdatedLine()
  if upd then return "|cffffd14d" .. upd .. "|r" end
  local missing = ns.MissingLine and ns.MissingLine()
  if missing then return "|cffff6060" .. missing .. "|r" end
  if C.AddonState("Legwork_Inbox") == "missing" then
    return "|cffff6060Quit and start the game once (a reload isn't enough), so Legwork can load guides.|r"
  end
  local w = Win.Waiting()
  if w then return "|cffffd14d" .. w .. "|r" end
  if rep and rep.err then return "|cffff7a6bNot found:|r " .. rep.err end
end

local function questions()
  return Set.On("talk") and "Anything else: the Ask tab." or ("Anything else: ask %s, then press Load my plan."):format(ns.AppName())
end
local DRAW = {}
function DRAW.plans()
  local plans, active = P.Plans(), P.Active()
  frame.head:SetText("What do you want to get or do?")
  frame.sub:SetText("Type it below, e.g. Onyxia attunement, Scholomance key, Summon Warhorse.")
  local list = {}
  for _, p in ipairs(plans) do
    local n = #(p.steps or {})
    local isActive = active and active.id == p.id
    list[#list + 1] = { a = isActive and (ns.Showing(p) and "Playing" or "Your guide") or "", b = p.goal or p.id, c = ("%d steps, saved %s"):format(n, UI.Ago(p.created)),
      onClick = function() ns.Play(p); UI.Refresh(); Win.Refresh() end,
      tip = { p.goal or p.id, { ("Click to play this guide in %s."):format(ns.Player()), 1, 1, 1 } } }
  end
  -- Without Polestar the steps are here (and on the step card): click one to tick or untick it.
  if ns.OwnGuide() and active then
    local _, done, total, first = P.Evaluate()
    list[#list + 1] = { wide = true, b = "|cffffd14dSTEPS: " .. (active.goal or active.id) .. "|r", c = ("%d / %d"):format(done, total) }
    for i, st in ipairs(active.steps or {}) do
      local need, where = P.StepGroup(st)
      list[#list + 1] = { wide = true, step = st.id, b = ("%s%d. %s|r"):format(st._done and "|cff888888" or "|cfff2ede0", i, P.Bare(st.text or "?")),
        c = st._done and "|cff7fd47fDone|r" or (i == first and "|cffffd14dNow|r" or (need and "|cff66ccffGroup|r" or "")),
        onClick = function() P.ToggleManual(active, st); UI.Refresh(); Win.Refresh() end,
        tip = { P.Bare(st.text or "?"), { (type(st.why) == "string" and st.why ~= "" and (st.why .. " ") or "") .. (need and ("Needs a group" .. (where and (" for " .. where) or "") .. ". ") or "")
          .. (st._done and "Click to untick." or "Click to tick it yourself."), 1, 1, 1 } } }
    end
  end
  setRows(list)
  frame.ask:SetLabel("Guide me")
  local err = Win.GuideError()
  frame.hint:SetText(status("guide", err) or ("Steps come from %s, and play in %s. %s"):format(
    Set.Uses("OneForAll") and "OneForAll, then Questie" or "Questie", ns.OwnGuide() and "Legwork's own step card" or "Polestar", questions()))
  frame.edit.Placeholder()
end

-- ---------- the addons Legwork works with ----------
-- Each opens through its own addon-menu entry or slash command (the same as clicking or typing it),
-- so Legwork reaches into no other addon's code or frames.
Win.ADDONS = {
  -- without: what Legwork does when the player sets this one to Not used (Win.StopUsing).
  { name = "Polestar", folder = "Polestar", slash = "/polestar", need = "Required", what = "Plays your guides: steps, arrow, route lines",
    without = "Your guides show on Legwork's own step card, with its arrow, and on the Guides tab" },
  { name = "Questie", folder = "Questie", slash = "/questie", need = "Required", what = "Quest data for every plan (can stay off)", data = true,
    without = "Its tile is hidden. Legwork still reads Questie's quest data files, so leave it installed (it can stay switched off)" },
  { name = "OneForAll - Forever", folder = "OneForAll", slash = "/ofa", need = "Required", what = "Ready-made chains for Guide me (can stay off)",
    without = "Guide me builds from Questie's quest chains alone" },
  -- Comes with Legwork (the connector installs the authors' own release, with their permission).
  { name = "Dungeon Maps", folder = "DungeonNav", slash = "/dnav", need = "Included", bundled = true,
    without = "Legwork won't install or update it",
    what = "Dungeon Maps Navigation by Stiven_RS, maps of the new dungeons by Santiago Reyes: every dungeon's map with bosses and loot. Inside a dungeon it opens with M" },
  { name = "LFG Forever", folder = "LFGForever", slash = "/lfg", need = "Included", bundled = true,
    without = "Legwork won't install or update it, and Find a group puts a line in your chat box instead",
    what = "LFG Forever by Artefius: find a dungeon or raid group, filtered by role, class and level, with a raid manager. Also a tab on the game's Group Finder" },
  { name = "PathLab", folder = "Pathlab", slash = "/pathlab", need = "Included", bundled = true,
    without = "Legwork won't install or update it, and hands it no steps",
    what = "PathLab by JomDarbert: finds the way to where you're going and draws it on your map and minimap. Polestar draws your guide's way, so PathLab leaves that alone unless you say otherwise in Sets (under More); without Polestar, Legwork hands it each step's place" },
  { name = "TacoTip", folder = "TacoTip", slash = "/tacotip", need = "Included", bundled = true,
    without = "Legwork won't install or update it",
    what = "TacoTip by AcidBomb, after kebabstorm's: gear score, item level and talents when you point at a player" },
  { name = "Auctionator", folder = "Auctionator", slash = "/auctionator", need = "Optional", what = "Your prices for gold plans" },
  { name = "RestedXP Guides", folder = "RXPGuides", slash = "/rxp", need = "Optional", what = "Real flight times" },
  { name = "BigWigs", folder = "BigWigs", slash = "/bw", need = "Fights", what = "Boss warnings in dungeons" },
  { name = "Deadly Boss Mods", folder = "DBM-Core", slash = "/dbm", need = "Fights", what = "Boss warnings in dungeons" },
}
-- The SlashCmdList entry a slash command belongs to (any addon's, by the game's own SLASH_ globals).
function Win.SlashFor(text)
  text = text:lower()
  for key in pairs(SlashCmdList or {}) do
    for i = 1, 9 do
      local v = _G["SLASH_" .. key .. i]
      if v == nil then break end
      if type(v) == "string" and v:lower() == text then return SlashCmdList[key] end
    end
  end
end
-- ---------- Home: the dashboard ----------
-- Who you are and where, the guide you're on, three quick actions, and every addon you have as a
-- button: click one to open it, or to switch it on (one reload). Partner addons come first, then any
-- other addon that puts itself in the game's addon menu.
local TILE_W, TILE_H, TILE_COLS, TILE_ROWS = 79, 86, 6, 2
local tiles, tilePage = {}, 0
local FALLBACK_ICON = {
  Polestar = "Interface\\Icons\\INV_Misc_Map02", Questie = "Interface\\Icons\\INV_Misc_Book_09",
  OneForAll = "Interface\\Icons\\INV_Misc_Book_11", Auctionator = "Interface\\Icons\\INV_Misc_Coin_01",
  RXPGuides = "Interface\\Icons\\Ability_Rogue_Sprint", BigWigs = "Interface\\Icons\\INV_Misc_Head_Dragon_01",
  ["DBM-Core"] = "Interface\\Icons\\INV_Misc_Head_Dragon_Black", DungeonNav = "Interface\\Icons\\INV_Misc_Map_01",
  LFGForever = "Interface\\Icons\\INV_Misc_GroupLooking", Pathlab = "Interface\\Icons\\Ability_Tracking",
  TacoTip = "Interface\\Icons\\INV_Misc_Food_09",
}
local DOT = { loaded = "Interface\\COMMON\\Indicator-Green", installed = "Interface\\COMMON\\Indicator-Yellow",
  missing = "Interface\\COMMON\\Indicator-Red" }

local function meta(name, field)
  local get = (C_AddOns and C_AddOns.GetAddOnMetadata) or GetAddOnMetadata
  if not get then return nil end
  local ok, v = pcall(get, name, field)
  return ok and v or nil
end
local function plain(s) return (tostring(s or ""):gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", ""):gsub("|T.-|t", "")) end

-- Other addons that open from the game's addon menu (their .toc names an AddonCompartmentFunc).
function Win.MenuAddons()
  local out, known = {}, {}
  for _, a in ipairs(Win.ADDONS) do known[a.folder] = true end
  known[ADDON] = true; known.Legwork_Inbox = true
  local num = (C_AddOns and C_AddOns.GetNumAddOns) or GetNumAddOns
  local info = (C_AddOns and C_AddOns.GetAddOnInfo) or GetAddOnInfo
  if not (num and info) then return out end
  for i = 1, num() or 0 do
    local ok, name, title = pcall(info, i)
    if ok and name and not known[name] and C.AddonState(name) == "loaded" then
      local fn = meta(name, "AddonCompartmentFunc")
      if fn and type(_G[fn]) == "function" then
        out[#out + 1] = { name = plain(meta(name, "Title") or title or name), folder = name, menu = fn, what = plain(meta(name, "Notes") or "") }
      end
    end
  end
  table.sort(out, function(x, y) return x.name:lower() < y.name:lower() end)
  return out
end

-- Every tile in order: partners, then the rest.
function Win.TileList()
  local list = {}
  for _, a in ipairs(Win.ADDONS) do
    local st = C.AddonState(a.folder)
    -- An addon Legwork doesn't come with has no tile until the player has it: nobody needs to go and get one.
    if Set.Uses(a.folder) and (st ~= "missing" or ns.Kit and ns.Kit.NAMES[a.folder]) then list[#list + 1] = a end
  end
  for _, a in ipairs(Win.MenuAddons()) do if Set.Uses(a.folder) then list[#list + 1] = a end end
  return list
end

-- "Don't use": the player's own choice, per addon. Legwork hides its tile, stops reminding about it,
-- hands it nothing, and the connector neither installs it nor builds from it. Nothing is deleted and
-- the addon itself isn't switched off (that's Sets (under More)). Settings brings it back.
function Win.Partner(folder)
  for _, a in ipairs(Win.ADDONS) do if a.folder == folder then return a end end
end
function Win.StopUsing(a)
  if not (a and a.folder) or a.folder == ADDON or a.folder == "Legwork_Inbox" then return false end
  Set.Use(a.folder, false)
  local partner = Win.Partner(a.folder)
  local msg = partner and partner.without and ("%s: %s. %s."):format(a.name, partner.data and "hidden" or "not used any more", partner.without)
    or ("%s is hidden from Home."):format(a.name)
  if C.AddonState(a.folder) == "loaded" and not (partner and partner.data) then
    msg = msg .. (a.folder == "Polestar" and " It still loads with the game (and keeps the guide it's showing until a loading screen)" or " It still loads with the game")
      .. ": switch it off in Sets (under More) if you don't want it at all."
  end
  say(msg .. " Bring it back in Settings (under More).")
  UI.Refresh(); Win.Refresh()
  return true
end
function Win.UseAgain(a)
  if not (a and a.folder) then return false end
  Set.Use(a.folder, true)
  if a.folder == "Polestar" and ns.Polestar then
    ns.Polestar.RegisterAll()
    say("Polestar is used again. Press Play on Home to show your guide in it.")
  else
    say(("%s is back on Home."):format(a.name))
  end
  UI.Refresh(); Win.Refresh()
  return true
end

function Win.OpenAddon(a)
  local state = C.AddonState(a.folder)
  if ns.Kit and ns.Kit.Missing(a.folder) then
    if ns.Kit.Ask(a.folder) then
      say(("%s will be installed. Press Load my plan, keep %s open for a minute, then quit and start the game."):format(a.name, ns.AppName()))
    end
    Win.Refresh()
    return false
  end
  if state == "missing" then say(("%s isn't installed. Open your AI app once and Legwork puts it in for you (CurseForge has it too), then restart the game."):format(a.name)); return false end
  if C.OutOfDate(a.folder) then say(("the game sees %s as out of date. %s"):format(a.name, C.LET_OLD)); return false end
  if state ~= "loaded" then
    -- Switched off: switch it on for this character and reload, all from this one click.
    local enable = (C_AddOns and C_AddOns.EnableAddOn) or EnableAddOn
    if not enable or (InCombatLockdown and InCombatLockdown()) then say(("%s is switched off. Tick it in the AddOns list on the character screen."):format(a.name)); return false end
    pcall(enable, a.folder, UnitName and UnitName("player") or nil)
    say(("switching %s on: one loading screen."):format(a.name))
    leaveOpen("home"); ns.Sync(); return true
  end
  -- Its addon-menu entry (what the game itself calls from the menu under the minimap), else its slash command.
  local menu = a.menu or meta(a.folder, "AddonCompartmentFunc")
  if menu and type(_G[menu]) == "function" then Win.Hide(); pcall(_G[menu], a.folder, "LeftButton"); return true end
  local fn = a.slash and Win.SlashFor(a.slash)
  if not fn then say(("%s is on, but has no %s command. Open it from its own button."):format(a.name, a.slash or "slash")); return false end
  Win.Hide(); fn(""); return true
end

local function tile(parent, i)
  local b = CreateFrame("Button", nil, parent)
  b:SetSize(TILE_W - 4, TILE_H - 4)
  local c, r = (i - 1) % TILE_COLS, math.floor((i - 1) / TILE_COLS)
  b:SetPoint("TOPLEFT", c * TILE_W, -r * TILE_H)
  b:RegisterForClicks("LeftButtonUp", "RightButtonUp")
  local bg = b:CreateTexture(nil, "BACKGROUND"); bg:SetAllPoints(); bg:SetColorTexture(1, 1, 1, 0.04)
  local hl = b:CreateTexture(nil, "HIGHLIGHT"); hl:SetAllPoints(); hl:SetColorTexture(1, 0.82, 0.3, 0.12)
  b.icon = b:CreateTexture(nil, "ARTWORK"); b.icon:SetSize(40, 40); b.icon:SetPoint("TOP", 0, -6)
  b.dot = b:CreateTexture(nil, "OVERLAY"); b.dot:SetSize(12, 12); b.dot:SetPoint("TOPRIGHT", -2, -2)
  b.label = UI.Font(b, "GameFontHighlightSmall", K.WHITE, "CENTER")
  b.label:SetPoint("BOTTOMLEFT", 2, 17); b.label:SetPoint("BOTTOMRIGHT", -2, 17); b.label:SetWordWrap(false)
  b.state = UI.Font(b, "GameFontDisableSmall", K.GREY, "CENTER")
  b.state:SetPoint("BOTTOMLEFT", 2, 5); b.state:SetPoint("BOTTOMRIGHT", -2, 5); b.state:SetWordWrap(false)
  b:SetScript("OnClick", function(self, button)
    if not self.lwAddon then return end
    if button == "RightButton" then Win.StopUsing(self.lwAddon) else Win.OpenAddon(self.lwAddon) end
  end)
  b:SetScript("OnEnter", function(self) if self.tipLines then UI.Tip(self, self.tipLines) end end)
  b:SetScript("OnLeave", function() GameTooltip:Hide() end)
  return b
end

function Win.PageTiles(d)
  local n = #Win.TileList()
  local pages = math.max(1, math.ceil(n / (TILE_COLS * TILE_ROWS)))
  tilePage = math.max(0, math.min(pages - 1, tilePage - d))
end
function Win.Tiles() return tiles end

function Win.BuildHome()
  local h = CreateFrame("Frame", nil, frame)
  h:SetPoint("TOPLEFT", PAD, -82); h:SetPoint("BOTTOMRIGHT", -PAD, 36)
  frame.home = h
  -- You.
  h.me = UI.Font(h, "GameFontNormalLarge", K.WHITE); h.me:SetPoint("TOPLEFT", 2, 0); h.me:SetPoint("RIGHT", h, "RIGHT", 0, 0); h.me:SetWordWrap(false)
  h.meSub = UI.Font(h, "GameFontDisableSmall", K.GREY); h.meSub:SetPoint("TOPLEFT", h.me, "BOTTOMLEFT", 0, -3); h.meSub:SetPoint("RIGHT", h, "RIGHT", 0, 0); h.meSub:SetWordWrap(false)
  -- The guide you're on.
  local now = CreateFrame("Button", nil, h)
  now:SetPoint("TOPLEFT", 0, -38); now:SetPoint("TOPRIGHT", 0, -38); now:SetHeight(54)
  local nbg = now:CreateTexture(nil, "BACKGROUND"); nbg:SetAllPoints(); nbg:SetColorTexture(1, 0.82, 0.3, 0.06)
  UI.Outline(now, { 0.45, 0.4, 0.28, 0.9 })
  now.kicker = UI.Font(now, "GameFontDisableSmall", K.GOLD); now.kicker:SetPoint("TOPLEFT", 8, -6); now.kicker:SetText("YOUR GUIDE")
  now.title = UI.Font(now, "GameFontNormal", K.WHITE); now.title:SetPoint("TOPLEFT", 8, -19); now.title:SetPoint("RIGHT", now, "RIGHT", -120, 0); now.title:SetWordWrap(false)
  now.step = UI.Font(now, "GameFontHighlightSmall", { 0.75, 0.73, 0.68 }); now.step:SetPoint("TOPLEFT", 8, -35); now.step:SetPoint("RIGHT", now, "RIGHT", -120, 0); now.step:SetWordWrap(false)
  now.bar = now:CreateTexture(nil, "ARTWORK"); now.bar:SetColorTexture(1, 0.82, 0.3, 0.85); now.bar:SetHeight(2)
  now.bar:SetPoint("BOTTOMLEFT", 1, 1)
  now.play = UI.Button(now, "Play in Polestar", function() Win.PlayCurrent() end, "Shows this guide: in Polestar, with its arrow and route lines, or on Legwork's own step card if you don't use Polestar.", 22)
  now.play:SetPoint("RIGHT", -8, 0)
  -- Only while the next steps need other players (a dungeon, a boss, a group quest).
  now.group = UI.Button(now, "Find a group", function() ns.FindGroup() end, "The next steps need other players. Opens LFG Forever, or puts a looking-for-group line in your chat box if you don't use it.", 22)
  now.group:SetPoint("BOTTOMRIGHT", -8, 4)
  now.group:Hide()
  h.now = now
  -- Quick actions.
  h.next = UI.Button(h, "What next?", function() Win.Guide("what next") end,
    "A guide from where you stand: your finished hand-ins, the quests in your log and a few you can pick up nearby. No AI needed.", 24)
  h.next:SetPoint("TOPLEFT", 0, -100)
  h.handin = UI.Button(h, "Hand in quests", function() Win.Guide("hand in my finished quests") end,
    "A guide to every quest in your log that's ready to hand in, in the quickest order.", 24)
  h.handin:SetPoint("LEFT", h.next, "RIGHT", 6, 0)
  h.edit = textBox(h, "LegworkHomeGuide", false)
  h.edit:SetHeight(24); h.edit:SetPoint("LEFT", h.handin, "RIGHT", 6, 0); h.edit:SetPoint("RIGHT", h, "RIGHT", -84, 0)
  h.edit.hint:SetText("Get anything: Onyxia attunement")
  local function go()
    local d = (h.edit.edit:GetText() or ""):gsub("^%s+", ""):gsub("%s+$", "")
    if d == "" then say("type what you want first, e.g. Onyxia attunement."); return end
    h.edit.edit:SetText(""); h.edit.edit:ClearFocus(); Win.Guide(d)
  end
  h.edit.edit:SetScript("OnEnterPressed", go)
  h.guide = UI.Button(h, "Guide me", go, "Builds the steps from where you are and plays them. No AI.", 24)
  h.guide:SetPoint("TOPRIGHT", 0, -100)
  -- Your addons.
  h.addonsHead = UI.Font(h, "GameFontDisableSmall", K.GOLD); h.addonsHead:SetPoint("TOPLEFT", 2, -136)
  h.addonsHead:SetText("YOUR ADDONS: CLICK TO OPEN. RIGHT-CLICK ONE TO STOP USING IT")
  h.grid = CreateFrame("Frame", nil, h); h.grid:SetPoint("TOPLEFT", 0, -152); h.grid:SetPoint("BOTTOMRIGHT", 0, 0)
  for i = 1, TILE_COLS * TILE_ROWS do tiles[i] = tile(h.grid, i) end
end

function Win.PlayCurrent()
  local plan = P.Active() or P.Plans()[1]
  if not plan then Win.Guide("what next"); return end
  ns.Play(plan)
  UI.Refresh(); Win.Refresh()
end

function DRAW.home()
  local h = frame.home
  -- You.
  local lvl = UnitLevel and UnitLevel("player") or "?"
  local cls = UnitClass and UnitClass("player") or ""
  local zone = (GetRealZoneText and GetRealZoneText()) or ""
  h.me:SetText(("Level %s %s%s"):format(tostring(lvl), cls or "", zone ~= "" and (" in " .. zone) or ""))
  local log, ready, n = C.QuestLog(), 0, 0
  for _, q in pairs(log) do n = n + 1; if q.complete then ready = ready + 1 end end
  h.meSub:SetText(("%d quest%s in your log, %d ready to hand in. Saved %s."):format(n, n == 1 and "" or "s", ready, UI.Ago(Win.SavedAt())))
  h.handin:SetLabel(ready > 0 and ("Hand in %d"):format(ready) or "Hand in quests")
  h.handin:SetEnabled(ready > 0)
  -- Your guide.
  local plan, done, total, first = P.Evaluate()
  local now = h.now
  if plan then
    now.title:SetText(plan.goal or plan.id)
    local st = first and plan.steps and plan.steps[first]
    now.step:SetText(st and ("Step %d of %d: %s"):format(first, total, P.Bare and P.Bare(st.text or "") or st.text or "") or ("All %d steps done."):format(total))
    now.bar:SetWidth(math.max(1, (W - 2 * PAD - 2) * (total > 0 and done / total or 0)))
    now.play:SetLabel(ns.OwnGuide() and "Play in Legwork" or "Play in Polestar")
  else
    now.title:SetText("No guide yet")
    now.step:SetText("Press What next?, Hand in, or type a goal below.")
    now.bar:SetWidth(1)
  end
  now.play:SetShown(plan ~= nil) -- without a guide, What next? is right under it
  local group = plan and P.NeedsGroup(plan) or false
  now.group:SetShown(group and true or false)
  now.play:ClearAllPoints()
  if group then now.play:SetPoint("TOPRIGHT", -8, -5) else now.play:SetPoint("RIGHT", -8, 0) end
  -- Your addons.
  local list = Win.TileList()
  local per = TILE_COLS * TILE_ROWS
  tilePage = math.min(tilePage, math.max(0, math.ceil(#list / per) - 1))
  for i, b in ipairs(tiles) do
    local a = list[tilePage * per + i]
    b.lwAddon = a or false
    if not a then b:Hide() else
      b:Show()
      local st = C.AddonState(a.folder)
      local icon = meta(a.folder, "IconTexture") or FALLBACK_ICON[a.folder] or "Interface\\Icons\\INV_Misc_QuestionMark"
      b.icon:SetTexture(icon); b.icon:SetDesaturated(st ~= "loaded")
      b.dot:SetTexture(DOT[st] or DOT.installed)
      b.label:SetText(a.name:gsub(" %- Forever", ""):gsub(" Guides", ""))
      b.state:SetText(st == "loaded" and "|cff66dd66Open|r" or st == "missing" and "|cffff6060Get it|r" or "|cffffd14dSwitch on|r")
      local kit = ns.Kit and ns.Kit.Missing(a.folder) and { ns.Kit.Say(a.folder) } or nil
      if kit then b.state:SetText(ns.Kit.State(a.folder) == "ready" and "|cffffd14dRestart|r" or ns.Kit.Fresh(a.folder) and "|cffffd14dLoad my plan|r" or "|cffff6060Get it|r") end
      local fresh = ns.Stale and ns.Stale(a.folder)
      if fresh then b.state:SetText("|cffffd14dRestart|r") end
      local old = C.OutOfDate(a.folder)
      if old then b.state:SetText("|cffff6060Out of date|r") end
      local action = fresh and ("Legwork updated it to %s: quit and start the game once to load that. Click to open."):format(fresh) or st == "loaded" and "Click to open." or st == "missing" and (kit and ("Comes with Legwork. " .. kit[2]) or "Not installed: click for where to get it.") or old and ("The game sees it as out of date, most likely since a patch. " .. C.LET_OLD) or "Switched off: click to switch it on (one loading screen)."
      b.tipLines = { a.name, { (a.need and (a.need .. ". ") or "") .. (a.what ~= "" and (a.what .. ". ") or "") .. action, 1, 1, 1 },
        { "Right-click: don't use it in Legwork (Settings brings it back).", 0.6, 0.6, 0.6, true } }
    end
  end
  local more = #list > per
  frame.hint:SetText(status("home", Win.GuideError()) or (more and "Scroll for more addons. " or "") .. questions())
end

function DRAW.more()
  frame.head:SetText("More")
  frame.sub:SetText("Most players only need What's on. These are for when you want to go further.")
  setRows({
    { wide = true, b = "What's on: the short list", c = "|cffffd14dOpen|r", onClick = function() Win.Hide(); ns.Choose.Show() end,
      tip = { "What's on", { "One tick per thing on your screen, and what Legwork may do for you.", 1, 1, 1 } } },
    { wide = true, goto_ = "sets", b = "Sets: save and switch combinations of addons", c = "|cffffd14dOpen|r", onClick = function() Win.Show("sets") end,
      tip = { "Sets", { "Name what's on now, and switch back to it with one click. Also turns single addons on or off.", 1, 1, 1 } } },
    { wide = true, goto_ = "settings", b = "Settings: every switch Legwork has", c = "|cffffd14dOpen|r", onClick = function() Win.Show("settings") end,
      tip = { "Settings", { ("You can also ask %s to change any of them."):format(ns.AppName()), 1, 1, 1 } } },
  })
  frame.hint:SetText(status("more") or "")
end

function DRAW.settings()
  frame.head:SetText("Settings")
  frame.sub:SetText("Click a line to turn it on or off. Applies to all your characters.")
  local list = {}
  list[#list + 1] = { wide = true, b = "Role: " .. (Set.ROLE_NAMES[Set.Role()] or Set.Role()) .. " (this character)", c = "Change",
    onClick = function() Set.NextRole(); Win.Refresh() end,
    tip = { "Role", { "Used for gear upgrades and rotation reviews. Auto goes by your class and talents.", 1, 1, 1 } } }
  for _, s in ipairs(Set.LIST) do
    if s.head then list[#list + 1] = { wide = true, b = "|cffffd14d" .. s.head .. "|r", c = "" } end
    local on = Set.On(s.key)
    -- A helper whose job another addon already does: paused, unless the player says to carry on anyway.
    local kind = ns.Overlap and ns.Overlap.Kind(s.key)
    local forced = kind and Set.Forced(s.key)
    local rival = kind and on and ns.Overlap.Rival(s.key)
    local state = on and "|cff7fd47fOn|r" or "|cff888888Off|r"
    local help, label = s.help, s.label
    if rival and forced then
      state = "|cff7fd47fOn anyway|r"
      label = label .. (" |cff888888(so does %s)|r"):format(rival)
      help = help .. (" %s does this too. Click to switch Legwork's off."):format(rival)
    elseif rival then
      state = "|cffffd14dPaused|r"
      label = label .. (" |cff888888(%s does it)|r"):format(rival)
      help = help .. (" %s already does this, so Legwork stays out of the way. Click to do it anyway (both will run), click again to switch it off."):format(rival)
    end
    list[#list + 1] = { wide = true, b = label, c = state, setting = s.key,
      onClick = function()
        local r = kind and Set.On(s.key) and ns.Overlap.Rival(s.key)
        if r and not Set.Forced(s.key) then
          Set.Force(s.key)
          say(("Legwork does this too now, next to %s. To avoid doubles, switch it off in one of them."):format(r))
        else
          local now = Set.Toggle(s.key, Set.Forced(s.key) and false or nil)
          local r2 = kind and now and ns.Overlap.Rival(s.key)
          if r2 then say(("%s already does this, so Legwork's switch is paused. Click it again to run both."):format(r2)) end
        end
        Win.Refresh()
      end,
      tip = { s.label, { help, 1, 1, 1 } } }
  end
  -- Which addons Legwork works with: the player's choice, one line each.
  list[#list + 1] = { wide = true, b = "|cffffd14dADDONS LEGWORK USES: click one to stop using it, or to bring it back|r", c = "" }
  local listed = {}
  local function line(a, partner)
    listed[a.folder] = true
    local used = Set.Uses(a.folder)
    local yes, no = (partner and not partner.data) and "Used" or "Shown", (partner and not partner.data) and "Not used" or "Hidden"
    list[#list + 1] = { wide = true, addon = a.folder, b = a.name, c = used and ("|cff7fd47f" .. yes .. "|r") or ("|cff888888" .. no .. "|r"),
      onClick = function() if Set.Uses(a.folder) then Win.StopUsing(a) else Win.UseAgain(a) end end,
      tip = { a.name, { (partner and partner.without and ("Not used: " .. partner.without .. ". ") or "Hidden: its tile leaves Home. ")
        .. "Nothing is deleted, and the addon isn't switched off: that's Sets (under More).", 1, 1, 1 } } }
  end
  for _, a in ipairs(Win.ADDONS) do line(a, a) end
  for _, folder in ipairs(Set.NotUsed()) do
    if not listed[folder] then line({ name = plain(meta(folder, "Title") or folder), folder = folder }) end
  end
  setRows(list)
  frame.hint:SetText("Scroll for more. The short list is behind What's on.")
end

-- ---------- Sets: what's on ----------
-- One loading screen switches to what was picked. Only ever reached from a click on a line here.
local function reload(msg)
  if InCombatLockdown and InCombatLockdown() then say("that's saved. Press Load my plan after the fight."); Win.Refresh(); return end
  say(msg); leaveOpen("sets")
  ns.Sync()
end
local SETS_TIP = { 1, 1, 1 }
function DRAW.sets()
  local S = ns.Sets
  frame.head:SetText("Sets: your own combinations of addons")
  frame.sub:SetText("Click a set to switch to it, or a single addon to turn it on or off. This character only.")
  local list = {}
  local all, pending = S.All(), S.Pending()
  if pending > 0 then
    list[#list + 1] = { wide = true, b = ("|cffffd14d%d change%s waiting for a loading screen|r"):format(pending, pending == 1 and "" or "s"), c = "|cffffd14dReload now|r",
      onClick = function() reload("switching your addons: one loading screen.") end,
      tip = { "Reload now", { "Addons switch on and off at a loading screen. Click when you've picked everything.", 1, 1, 1 } } }
  end
  -- Dungeon Maps has the dungeon map to itself.
  if C.AddonState(S.MAPS) ~= "missing" and Set.Uses(S.MAPS) then
    local rivals, names = S.MapRivals(), {}
    for _, a in ipairs(rivals) do names[#names + 1] = a.title end
    local off = S.Paused()
    if #rivals > 0 then
      list[#list + 1] = { wide = true, b = "Let Dungeon Maps take over from " .. table.concat(names, ", "), c = "|cffffd14dPause|r",
        onClick = function() S.PauseMaps(); reload("pausing your other dungeon map addons: one loading screen.") end,
        tip = { "Pause other dungeon maps", { "Switches off " .. table.concat(names, ", ") .. " for this character, so Dungeon Maps is the only map inside a dungeon. Nothing is deleted: Resume here switches them back on.", 1, 1, 1 } } }
    end
  end
  -- OneForAll puts the most on screen, and Legwork only reads its files: it can sleep in game.
  if C.AddonState("OneForAll") == "loaded" and S.IsOn("OneForAll") and Set.Uses("OneForAll") then
    list[#list + 1] = { wide = true, overlap = "ofa", b = "OneForAll's extras (loot feed, dungeon tracker, tooltips): too much?", c = "|cffffd14dSwitch off|r",
      onClick = function() S.Pause("OneForAll"); reload("switching OneForAll off in game: one loading screen.") end,
      tip = { "OneForAll in game", { "Legwork builds guides from OneForAll's files, which works with the addon switched off. Click to switch it off for this character: its loot feed, dungeon tracker, map icons and tooltips go. To keep some of them, open OneForAll from its tile on Home and pick under Quality of Life instead. Nothing is deleted: Resume on this tab switches it back on.", 1, 1, 1 } } }
  end
  -- Jobs two or more addons do at once: one line each, with a click to pause an extra one.
  for _, e in ipairs(ns.Overlap and ns.Overlap.List() or {}) do
    local extra = ns.Overlap.Extra(e)
    local line = ns.Overlap.Line(e)
    local n = #ns.Overlap.Names(e)
    if extra then
      list[#list + 1] = { wide = true, overlap = e.kind.key, b = ("|cffffd14d%d addons %s.|r Pause %s?"):format(n, e.kind.label, extra.title), c = "|cffffd14dPause|r",
        onClick = function()
          S.Pause(extra.folder)
          say(("%s is switched off for this character at the next loading screen. Resume on this tab brings it back."):format(extra.title))
          Win.Refresh()
        end,
        tip = { "Pause " .. extra.title, { line .. (". Click to switch %s off for this character.%s Nothing is deleted: Resume on this tab switches it back on."):format(extra.title,
          (extra.jobs or 1) > 1 and " It does other jobs too, which stop with it." or ""), 1, 1, 1 } } }
    else
      list[#list + 1] = { wide = true, overlap = e.kind.key, b = "|cffffd14d" .. line .. "|r", c = "",
        tip = { "Same job twice", { ("These are big addons where this is one option among many, so Legwork won't switch a whole one off. Open one's own options and turn off its switch to %s.%s"):format(e.kind.label,
          e.legwork and " Or turn Legwork's own switch off in Settings." or ""), 1, 1, 1 } } }
    end
  end
  -- Polestar and PathLab both draw the way to the step, unless the player wants one line (Route.lua).
  if ns.Route and ns.Route.Ours() and ns.Route.PolestarPlays() and ns.Route.Loaded() then
    list[#list + 1] = { wide = true, overlap = "route1", b = "One route to your step: Polestar's.", c = "Show both",
      onClick = function()
        Set.Toggle("oneroute", false); ns.Route.Sync()
        say("PathLab draws the way to your step too."); Win.Refresh()
      end,
      tip = { "The way to your step", { "Only Polestar draws it. PathLab still goes where you send it. Click to have PathLab draw its way too.", 1, 1, 1 } } }
  elseif ns.Route and ns.Route.Both() then
    list[#list + 1] = { wide = true, overlap = "route2", b = "Two routes to your step: Polestar's and PathLab's.", c = "Show one",
      onClick = function()
        if not ns.Route.Unfollow() then say("PathLab hasn't saved its options yet. Open PathLab from its tile on Home once and try again."); return end
        Set.Toggle("oneroute", true)
        say("Polestar alone draws the way to your step now. PathLab still goes where you send it."); Win.Refresh()
      end,
      tip = { "The way to your step", { "Each addon finds its own way, so you can compare them. Click to keep only Polestar's: Legwork switches PathLab's own option \"Follow guides\" off, and this line puts it back.", 1, 1, 1 } } }
  end
  do
    local off = S.Paused()
    local waiting = S.Pending() > 0
    if #off > 0 and not (C.AddonState(S.MAPS) ~= "missing" and Set.Uses(S.MAPS) and #S.MapRivals() > 0) then
      list[#list + 1] = { wide = true, b = ("Paused to stop doubles: %s"):format(table.concat(off, ", ")), c = "Resume",
        onClick = function() S.ResumeMaps(); reload("switching your paused addons back on: one loading screen.") end,
        tip = { "Resume", { "Switches back on: " .. table.concat(off, ", ") .. "." .. (waiting and " (Some are still waiting for their loading screen.)" or ""), 1, 1, 1 } } }
    end
  end
  for _, set in ipairs(S.List()) do
    local on = S.Count(set)
    local used = S.InUse(set)
    list[#list + 1] = { a = "Set", wide = false, b = set.name, c = used and "|cff7fd47fIn use|r" or ("%d on. Click to use"):format(on),
      onClick = function()
        if IsShiftKeyDown and IsShiftKeyDown() then S.Delete(set.name); Win.Refresh(); return end
        if S.Apply(set) == 0 and S.Pending() == 0 then say(("%s is already what's on."):format(set.name)); return end
        reload(("switching to %s: one loading screen."):format(set.name))
      end,
      tip = { set.name, { ("%d addons on. Click to switch to this set (one loading screen). Shift-click deletes the set; your addons stay as they are."):format(on), 1, 1, 1 } } }
  end
  if #S.List() == 0 then
    list[#list + 1] = { wide = true, b = "|cff888888No sets yet. Switch addons below, type a name at the bottom, and press Save set.|r", c = "" }
  end
  for _, a in ipairs(all) do
    local kept = S.Kept(a.folder)
    local c = kept and "|cff888888Always on|r" or (a.on and "|cff7fd47fOn|r" or "|cff888888Off|r") .. (a.waits and " |cffffd14d(after reload)|r" or "")
    list[#list + 1] = { wide = true, b = a.title, c = c,
      onClick = (not kept) and function() S.Switch(a.folder, not a.on); Win.Refresh() end or nil,
      tip = { a.title, { kept and "Legwork needs this one." or (a.on and "On. Click to switch it off." or "Off. Click to switch it on.") .. " It changes at the next loading screen.", SETS_TIP[1], SETS_TIP[2], SETS_TIP[3] } } }
  end
  setRows(list)
  frame.hint:SetText(status("sets") or "Scroll for all your addons. A set remembers what's on right now.")
end

function Win.SaveSet()
  local name = frame.edit.edit:GetText() or ""
  local set, err = ns.Sets.Save(name)
  if not set then say(err); return false end
  frame.edit.edit:SetText(""); frame.edit.edit:ClearFocus()
  say(("saved the set %s: what's on right now. Click it in Sets (under More) to come back to it."):format(set.name))
  Win.Refresh()
  return true
end

function Win.AskTab()
  if frame.tab == "sets" then return Win.SaveSet() end
  if frame.tab ~= "plans" then return end
  local d = (frame.edit.edit:GetText() or ""):gsub("^%s+", ""):gsub("%s+$", "")
  if d == "" then print("|cffffd14dLegwork:|r type what you want first, e.g. Onyxia attunement."); return end
  Win.Guide(d)
end

-- "Guide me": the connector finds it (OneForAll, then Questie) and it plays in Polestar. No AI.
function Win.Guide(text)
  text = (text or ""):gsub("^%s+", ""):gsub("%s+$", ""):sub(1, 80)
  if text == "" then return false end
  local missing = ns.MissingLine and ns.MissingLine()
  if missing then print("|cffffd14dLegwork:|r " .. missing); return false end
  if frame and frame.edit then frame.edit.edit:SetText(""); frame.edit.edit:ClearFocus() end
  return Win.Ask("guide", text)
end

function Win.Refresh()
  if not frame or not frame:IsShown() then return end
  local v = ns.VersionNotes and ns.VersionNotes() or {}
  local note = v.loads and ("|cffffd14dVersion %s is in: restart the game once.|r"):format(v.loads)
    or v.mismatch and "|cffff6060Half of it is older: restart your AI app, then the game.|r"
    or v.update and ("|cffffd14dNew Legwork out: ask %s: \"update Legwork from github.com/kentarororo/legwork\".|r"):format(ns.AppName())
  frame.who:SetText(("%s, saved %s."):format(C.CharKey(), UI.Ago(Win.SavedAt())) .. (note and ("  " .. note) or ""))
  local fighting = InCombatLockdown and InCombatLockdown()
  frame.sync:SetEnabled(not fighting)
  frame.sync:SetLabel("Load my plan")
  Win.Light(frame, tabs, frame.tab)
  local t = frame.tab
  frame.home:SetShown(t == "home"); frame.head:SetShown(t ~= "home"); frame.sub:SetShown(t ~= "home")
  if t == "home" then setRows({}) end
  frame.ask:SetShown(t == "plans" or t == "sets"); frame.nextBtn:SetShown(t == "plans"); frame.edit:SetShown(t == "plans" or t == "sets")
  frame.ask:SetLabel(t == "sets" and "Save set" or "Guide me")
  frame.edit.hint:SetText(t == "sets" and "Name what's on now: Raid" or "Onyxia attunement")
  frame.ask:SetEnabled(t == "sets" or not fighting)
  frame.hint:ClearAllPoints()
  frame.hint:SetPoint("BOTTOMLEFT", PAD + 2, t == "home" and 10 or 40); -- Home has no buttons under it, and its addons reach lower
  frame.hint:SetPoint("RIGHT", frame, "RIGHT", -PAD, 0)
  DRAW[t]()
end

local TAB_IDS = {}
for _, t in ipairs(TABS) do TAB_IDS[t.id] = t.id ~= "ask" or nil end
for id in pairs(UNDER_MORE) do TAB_IDS[id] = true end
function Win.Show(tab)
  if tab == "ask" and Set.On("talk") then Win.Hide(); ns.Chat.Show(true); return end
  Win.Build()
  if tab == "addons" then tab = "home" end -- 0.16.0's Addons tab is part of Home now
  if tab and not TAB_IDS[tab] then tab = "home" end
  if not TAB_IDS[frame.tab or ""] then frame.tab = "home" end
  if tab and tab ~= frame.tab then offset = 0; frame.tab = tab; LegworkDB.ui.winTab = tab end
  ns.Chat.Hide()
  if not frame:IsShown() then Win.Place(frame) end
  frame:Show()
  Win.Refresh()
end
function Win.Hide() if frame then frame:Hide() end end
function Win.IsShown() return frame ~= nil and frame:IsShown() end
function Win.Toggle() if Win.IsShown() then Win.Hide() else Win.Show() end end
function Win.Tab() return frame and frame.tab end
function Win.Rows() return rows end
_G.LegworkWindow_Toggle = Win.Toggle
_G.BINDING_NAME_LEGWORK_WINDOW = "Open or close the Legwork window"

-- ---------- minimap button ----------
-- Legwork's own logo, the orc with smart glasses (Logo.tga, 128 x 128, made for Legwork: no game art).
Win.LOGO = "Interface\\AddOns\\Legwork\\Logo.tga"
local mm
function Win.BuildMinimap()
  if mm or not Minimap then return mm end
  local st = LegworkDB.ui
  -- Beside the minimap, not inside it: addons that gather the minimap's buttons into a bar (OneForAll does so
  -- from its first start) take the minimap's own children, and this icon is how you open Legwork.
  mm = CreateFrame("Button", "LegworkMinimapButton", UIParent)
  mm:SetSize(31, 31); mm:SetFrameStrata("MEDIUM"); mm:SetFrameLevel(8)
  mm:RegisterForClicks("LeftButtonUp", "RightButtonUp"); mm:RegisterForDrag("LeftButton")
  local icon = mm:CreateTexture(nil, "BACKGROUND")
  icon:SetSize(22, 22); icon:SetPoint("CENTER", 0, 1)
  icon:SetTexture(Win.LOGO); icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
  local border = mm:CreateTexture(nil, "OVERLAY")
  border:SetSize(53, 53); border:SetPoint("TOPLEFT"); border:SetTexture("Interface\\Minimap\\MiniMap-TrackingBorder")
  mm:SetHighlightTexture("Interface\\Minimap\\UI-Minimap-ZoomButton-Highlight")
  local function place()
    -- On the rim, whatever size this client's minimap is (Forever's is bigger than the old 140).
    local a = math.rad(st.mmAngle or 200)
    local r = ((Minimap.GetWidth and Minimap:GetWidth() or 140) / 2) + 10
    if r < 80 then r = 80 end
    -- As big as the minimap makes its own buttons (its size is set in the game's Edit Mode).
    local own, screen = Minimap.GetEffectiveScale and Minimap:GetEffectiveScale(), UIParent.GetEffectiveScale and UIParent:GetEffectiveScale()
    if own and screen and own > 0 and screen > 0 then mm:SetScale(own / screen) end
    mm:ClearAllPoints(); mm:SetPoint("CENTER", Minimap, "CENTER", math.cos(a) * r, math.sin(a) * r)
  end
  Win.PlaceMinimap = place
  place()
  mm:SetScript("OnClick", function(_, button) ns.Choose.Icon(button) end)
  mm:SetScript("OnDragStart", function(self)
    self:SetScript("OnUpdate", function()
      local mx, my = Minimap:GetCenter()
      local cx, cy = GetCursorPosition()
      local s = Minimap:GetEffectiveScale()
      if mx and cx then st.mmAngle = math.deg(math.atan2(cy / s - my, cx / s - mx)); place() end
    end)
  end)
  mm:SetScript("OnDragStop", function(self) self:SetScript("OnUpdate", nil) end)
  mm:SetScript("OnEnter", function(self)
    UI.Tip(self, { "Legwork", { "Click: ask something, your guides and what's on. Right-click: load my plan. Drag to move.", 1, 1, 1 } })
  end)
  mm:SetScript("OnLeave", function() GameTooltip:Hide() end)
  -- It comes and goes with the minimap.
  if Minimap.HookScript then
    Minimap:HookScript("OnShow", Win.UpdateMinimap); Minimap:HookScript("OnHide", Win.UpdateMinimap)
    Minimap:HookScript("OnSizeChanged", place)
  end
  Win.UpdateMinimap()
  return mm
end
function Win.UpdateMinimap()
  if mm and Win.PlaceMinimap then Win.PlaceMinimap() end
  if mm then mm:SetShown(Set.On("minimap") and (Minimap.IsVisible == nil or Minimap:IsVisible()) and true or false) end
end

-- The game's addon menu under the minimap (the .toc names these): Legwork is always listed there,
-- even with the minimap button switched off or hidden by another addon.
function Legwork_OnAddonCompartmentClick(_, button) ns.Choose.Icon(button) end
function Legwork_OnAddonCompartmentEnter(_, row)
  UI.Tip(row, { "Legwork", { "Click: ask something, your guides and what's on. Right-click: load my plan.", 1, 1, 1 } })
end
function Legwork_OnAddonCompartmentLeave() GameTooltip:Hide() end

-- ---------- the Legwork button on screen ----------
-- The boot button the player can drag anywhere, so Legwork is never hidden behind the minimap.
local fb
function Win.BuildFloating()
  if fb then return fb end
  local st = LegworkDB.ui
  fb = CreateFrame("Button", "LegworkFloatButton", UIParent)
  fb:SetSize(36, 36); fb:SetFrameStrata("MEDIUM"); fb:SetClampedToScreen(true)
  fb:SetPoint(st.fbPoint or "RIGHT", UIParent, st.fbPoint or "RIGHT", st.fbX or -24, st.fbY or 140)
  fb:SetMovable(true); fb:RegisterForClicks("LeftButtonUp", "RightButtonUp"); fb:RegisterForDrag("LeftButton")
  local icon = fb:CreateTexture(nil, "ARTWORK"); icon:SetAllPoints(); icon:SetTexture(Win.LOGO); icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
  local edge = fb:CreateTexture(nil, "OVERLAY"); edge:SetSize(62, 62); edge:SetPoint("CENTER"); edge:SetTexture("Interface\\Buttons\\UI-Quickslot2")
  fb:SetHighlightTexture("Interface\\Minimap\\UI-Minimap-ZoomButton-Highlight")
  local glow = fb:CreateTexture(nil, "OVERLAY")
  glow:SetSize(60, 60); glow:SetPoint("CENTER"); glow:SetTexture("Interface\\Buttons\\UI-ActionButton-Border")
  glow:SetBlendMode("ADD"); glow:SetVertexColor(1, 0.82, 0.3); glow:Hide()
  fb.glow = glow
  fb:SetScript("OnClick", function(_, button) ns.Choose.Icon(button) end)
  fb:SetScript("OnDragStart", fb.StartMoving)
  fb:SetScript("OnDragStop", function(self)
    self:StopMovingOrSizing()
    local p, _, _, x, y = self:GetPoint()
    st.fbPoint, st.fbX, st.fbY = p, x, y
  end)
  fb:SetScript("OnEnter", function(self)
    local lines = { "Legwork", { "Click: ask something, your guides and what's on. Right-click: load my plan. Drag to move.", 1, 1, 1 } }
    local v = ns.VersionNotes and ns.VersionNotes() or {}
    if v.update then lines[#lines + 1] = { v.update, 1, 0.82, 0.3, true } end
    UI.Tip(self, lines)
  end)
  fb:SetScript("OnLeave", function() GameTooltip:Hide() end)
  Win.UpdateFloating()
  return fb
end
function Win.UpdateFloating()
  if not fb then return end
  fb:SetShown(Set.On("floating"))
  local v = ns.VersionNotes and ns.VersionNotes() or {}
  fb.glow:SetShown(v.update ~= nil)
end

-- ---------- Escape menu button ----------
-- A big Legwork button sitting on top of the game menu (the Escape menu). It is our own frame,
-- anchored above the menu: Blizzard's buttons and layout are left as they are.
local gm
function Win.BuildGameMenu()
  if gm or not GameMenuFrame then return gm end
  gm = CreateFrame("Button", "LegworkGameMenuButton", GameMenuFrame, "UIPanelButtonTemplate")
  local w = (GameMenuButtonHelp and GameMenuButtonHelp.GetWidth and GameMenuButtonHelp:GetWidth()) or 0
  gm:SetSize(math.max(w, 170), 32)
  gm:SetPoint("BOTTOM", GameMenuFrame, "TOP", 0, 6)
  gm:SetText("|T" .. Win.LOGO .. ":20:20:0:0:64:64:5:59:5:59|t  Legwork")
  gm:SetScript("OnClick", function()
    if HideUIPanel then HideUIPanel(GameMenuFrame) else GameMenuFrame:Hide() end
    Win.Show("home")
  end)
  gm:SetScript("OnEnter", function(self) UI.Tip(self, { "Legwork", { "Your guide, What next?, and every addon in one place.", 1, 1, 1 } }) end)
  gm:SetScript("OnLeave", function() GameTooltip:Hide() end)
  Win.UpdateGameMenu()
  return gm
end
function Win.UpdateGameMenu() if gm then gm:SetShown(Set.On("gamemenu")) end end

Set.OnChange = function(key, value)
  if key == "minimap" then Win.UpdateMinimap() end
  if key == "gamemenu" then Win.UpdateGameMenu() end
  if key == "floating" then Win.UpdateFloating() end
  if key == "calm" and ns.Screen then ns.Screen.Sync() end
  if ns.Screen and ns.Screen.PARTS[key] then ns.Screen.Pick(key, value) end
  if key == "dungeonmap" and ns.Dungeon then ns.Dungeon.Pick(value) end
  if key == "dungeonguide" and ns.Dungeon then ns.Dungeon.GuidePick(value) end
  if key == "owncard" or key == "target" or key == "marks" or key == "ping" or key == "areas" then UI.Refresh() end
  -- Polestar used or not, or the one-line switch: PathLab's "Follow guides" follows (Route.lua).
  if (key == "oneroute" or key == "unlinked") and ns.Route then ns.Route.Sync() end
end
