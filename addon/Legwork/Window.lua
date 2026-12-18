-- Legwork: the Legwork window. Opens from the Menu button on the card, the minimap button,
-- /lw menu or a key. Tabs: Plans, Gear, Dungeon, Gold, Settings.
-- Gear, Dungeon and Gold show what your AI last worked out (from the inbox); "Ask your AI" saves
-- the question for it and syncs, then you tell your AI "check Legwork".
local ADDON, ns = ...
local C, P, UI, Set = ns.C, ns.Plan, ns.UI, ns.Settings
local Win = {}
ns.Window = Win

local W, H, PAD, ROWS, ROW_H = 460, 404, 12, 12, 22
local TABS = { { id = "plans", label = "Plans" }, { id = "gear", label = "Gear" }, { id = "dungeon", label = "Dungeon" },
  { id = "gold", label = "Gold" }, { id = "settings", label = "Settings" } }
local frame, rows, tabs, offset = nil, {}, {}, 0
local K -- colours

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

-- Is a question waiting for the AI? (asked after its last answer)
function Win.Pending(kind)
  local a = asks()[kind]
  if not a then return nil end
  local answered = kind == "next" and ((P.Plans()[1] or {}).created or 0) or ((report(kind) or {}).t or 0)
  if answered >= (a.t or 0) then return nil end
  return a
end

local WHAT = { gear = "my gear upgrades", dungeon = "a dungeon brief", gold = "a gold plan", next = "what to do next" }
function Win.Ask(kind, arg)
  if InCombatLockdown and InCombatLockdown() then print("|cffffd14dLegwork:|r can't ask in combat (it needs a Sync)."); return false end
  asks()[kind] = { t = time(), arg = arg }
  if ns.Journal then ns.Journal.Add("ask", { kind = kind, arg = arg }) end
  print(("|cffffd14dLegwork:|r asked for %s%s. Now tell your AI \"check Legwork\", then press Sync when it's done."):format(WHAT[kind] or kind, arg and (" (" .. arg .. ")") or ""))
  ns.Sync()
  return true
end

-- ---------- building ----------
local function tabButton(i, t)
  local b = CreateFrame("Button", nil, frame)
  b:SetSize((W - 2 * PAD) / #TABS, 22)
  b:SetPoint("TOPLEFT", PAD + (i - 1) * ((W - 2 * PAD) / #TABS), -52)
  b.text = UI.Font(b, "GameFontNormal", K.GREY, "CENTER"); b.text:SetAllPoints(); b.text:SetText(t.label)
  b.line = b:CreateTexture(nil, "ARTWORK"); b.line:SetColorTexture(unpack(K.GOLD)); b.line:SetHeight(2)
  b.line:SetPoint("BOTTOMLEFT", 6, 0); b.line:SetPoint("BOTTOMRIGHT", -6, 0)
  local hl = b:CreateTexture(nil, "HIGHLIGHT"); hl:SetAllPoints(); hl:SetColorTexture(1, 0.82, 0.3, 0.08)
  b:SetScript("OnClick", function() Win.Show(t.id) end)
  b.id = t.id
  return b
end

local function row(i)
  local r = CreateFrame("Button", nil, frame)
  r:SetSize(W - 2 * PAD, ROW_H)
  r:SetPoint("TOPLEFT", PAD, -112 - (i - 1) * ROW_H)
  r:RegisterForClicks("LeftButtonUp")
  r.check = r:CreateTexture(nil, "ARTWORK"); r.check:SetSize(14, 14); r.check:SetPoint("LEFT", 2, 0)
  r.a = UI.Font(r, "GameFontNormalSmall", K.GOLD); r.a:SetPoint("LEFT", 4, 0); r.a:SetWidth(72); r.a:SetWordWrap(false)
  r.b = UI.Font(r, "GameFontHighlightSmall", K.WHITE); r.b:SetPoint("LEFT", 80, 0); r.b:SetWidth(150); r.b:SetWordWrap(false)
  r.c = UI.Font(r, "GameFontHighlightSmall", { 0.75, 0.73, 0.68 }); r.c:SetPoint("LEFT", 236, 0); r.c:SetPoint("RIGHT", -2, 0); r.c:SetWordWrap(false)
  r.bg = r:CreateTexture(nil, "BACKGROUND"); r.bg:SetAllPoints(); r.bg:SetColorTexture(1, 1, 1, 0.03)
  local hl = r:CreateTexture(nil, "HIGHLIGHT"); hl:SetAllPoints(); hl:SetColorTexture(1, 0.82, 0.3, 0.08)
  r:SetScript("OnClick", function(self) if self.onClick then self.onClick(self) end end)
  r:SetScript("OnEnter", function(self) if self.tipLines then UI.Tip(self, self.tipLines) end end)
  r:SetScript("OnLeave", function() GameTooltip:Hide() end)
  return r
end

function Win.Build()
  if frame then return frame end
  K = UI.COLORS
  local st = LegworkDB.ui or {}
  LegworkDB.ui = st
  frame = CreateFrame("Frame", "LegworkWindow", UIParent)
  frame:SetSize(W, H)
  frame:SetPoint(st.winPoint or "CENTER", UIParent, st.winPoint or "CENTER", st.winX or 0, st.winY or 40)
  frame:SetFrameStrata("DIALOG"); frame:SetClampedToScreen(true)
  frame:SetMovable(true); frame:EnableMouse(true); frame:RegisterForDrag("LeftButton")
  frame:SetScript("OnDragStart", frame.StartMoving)
  frame:SetScript("OnDragStop", function(self)
    self:StopMovingOrSizing()
    local p, _, _, x, y = self:GetPoint()
    st.winPoint, st.winX, st.winY = p, x, y
  end)
  frame:EnableMouseWheel(true)
  frame:SetScript("OnMouseWheel", function(_, d) offset = math.max(0, offset - d * 3); Win.Refresh() end)
  UI.Skin(frame, true)
  if UISpecialFrames then table.insert(UISpecialFrames, "LegworkWindow") end -- Escape closes it

  local icon = frame:CreateTexture(nil, "ARTWORK")
  icon:SetSize(20, 20); icon:SetPoint("TOPLEFT", PAD + 2, -10)
  icon:SetTexture("Interface\\Icons\\INV_Misc_Map_01"); icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
  frame.title = UI.Font(frame, "GameFontNormalLarge", K.GOLD)
  frame.title:SetPoint("LEFT", icon, "RIGHT", 8, 0); frame.title:SetText("Legwork")
  frame.ver = UI.Font(frame, "GameFontDisableSmall", K.GREY)
  frame.ver:SetPoint("LEFT", frame.title, "RIGHT", 6, -1)
  frame.close = UI.Button(frame, "Close", function() Win.Hide() end)
  frame.close:SetPoint("TOPRIGHT", -8, -10)
  frame.sync = UI.Button(frame, "Sync", function() ns.Sync() end, "Saves your character for your AI and loads what it worked out (one short loading screen).")
  frame.sync:SetPoint("RIGHT", frame.close, "LEFT", -6, 0)
  frame.who = UI.Font(frame, "GameFontHighlightSmall", K.GREY)
  frame.who:SetPoint("TOPLEFT", PAD + 2, -36); frame.who:SetPoint("RIGHT", frame, "RIGHT", -PAD, 0)

  for i, t in ipairs(TABS) do tabs[i] = tabButton(i, t) end
  local rule = frame:CreateTexture(nil, "ARTWORK"); rule:SetColorTexture(unpack(K.EDGE)); rule:SetHeight(1)
  rule:SetPoint("TOPLEFT", PAD, -75); rule:SetPoint("TOPRIGHT", -PAD, -75)

  frame.head = UI.Font(frame, "GameFontNormal", K.WHITE)
  frame.head:SetPoint("TOPLEFT", PAD + 2, -82); frame.head:SetPoint("RIGHT", frame, "RIGHT", -PAD, 0); frame.head:SetWordWrap(false)
  frame.sub = UI.Font(frame, "GameFontDisableSmall", K.GREY)
  frame.sub:SetPoint("TOPLEFT", frame.head, "BOTTOMLEFT", 0, -2); frame.sub:SetPoint("RIGHT", frame, "RIGHT", -PAD, 0); frame.sub:SetWordWrap(false)
  for i = 1, ROWS do rows[i] = row(i) end

  -- Footer: a hint on the left, the tab's actions on the right.
  frame.hint = UI.Font(frame, "GameFontDisableSmall", K.GREY)
  frame.hint:SetPoint("BOTTOMLEFT", PAD + 2, 14); frame.hint:SetPoint("RIGHT", frame, "RIGHT", -150, 0)
  frame.ask = UI.Button(frame, "Ask your AI", function() Win.AskTab() end)
  frame.ask:SetSize(92, 20); frame.ask:SetPoint("BOTTOMRIGHT", -PAD, 10)
  frame.alt = UI.Button(frame, "Replan", function() ns.Replan() end, "Off track? Asks your AI to work the active plan out again from where you are.")
  frame.alt:SetSize(52, 20); frame.alt:SetPoint("RIGHT", frame.ask, "LEFT", -6, 0)
  -- Dungeon name for the Dungeon tab's ask.
  frame.edit = CreateFrame("EditBox", "LegworkWindowDungeon", frame, "InputBoxTemplate")
  frame.edit:SetSize(150, 20); frame.edit:SetPoint("RIGHT", frame.ask, "LEFT", -10, 0)
  frame.edit:SetAutoFocus(false)
  frame.edit:SetScript("OnEnterPressed", function(self) self:ClearFocus(); Win.AskTab() end)
  frame.edit:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)

  frame:Hide()
  frame.tab = st.winTab or "plans"
  return frame
end

-- ---------- tabs ----------
local function setRows(list)
  offset = math.min(offset, math.max(0, #list - ROWS))
  for i = 1, ROWS do
    local r, l = rows[i], list[i + offset]
    r.onClick, r.tipLines = nil, nil
    r.check:Hide()
    r.a:SetPoint("LEFT", 4, 0)
    if not l then r:Hide() else
      r:Show()
      r.a:SetText(l.a or ""); r.b:SetText(l.b or ""); r.c:SetText(l.c or "")
      r.a:SetTextColor(unpack(l.aColor or K.GOLD))
      if l.check ~= nil then
        r.check:Show(); r.a:SetPoint("LEFT", 22, 0)
        r.check:SetTexture(l.check and "Interface\\Buttons\\UI-CheckBox-Check" or "Interface\\Buttons\\UI-CheckBox-Up")
      end
      r.onClick, r.tipLines = l.onClick, l.tip
      r.bg:SetShown(i % 2 == 0)
    end
  end
end

local function reportRows(rep)
  local out = {}
  for _, x in ipairs(rep and rep.rows or {}) do
    out[#out + 1] = { a = x.a, b = x.b, c = x.c, tip = { x.b or "", { x.c or "", 1, 1, 1 } } }
  end
  return out
end

local function status(kind, rep)
  local pend = Win.Pending(kind)
  if pend then return "|cffffd14dAsked " .. UI.Ago(pend.t) .. ".|r Tell your AI \"check Legwork\", then Sync." end
  if rep then return "Updated " .. UI.Ago(rep.t) .. ". Ask again after you level, loot or scan the auction house." end
end

local DRAW = {}
function DRAW.plans()
  local plans, active = P.Plans(), P.Active()
  frame.head:SetText(#plans > 0 and "Your plans" or "No plans yet")
  frame.sub:SetText(#plans > 0 and "Click a plan to follow it. Newest first." or "Tell your AI a goal (\"get me ready for Blackmaw Hold\"), then Sync.")
  local list = {}
  for _, p in ipairs(plans) do
    local n = #(p.steps or {})
    local isActive = active and active.id == p.id
    list[#list + 1] = { a = isActive and "Following" or "", b = p.goal or p.id, c = ("%d steps, saved %s"):format(n, UI.Ago(p.created)),
      onClick = function() P.SetActive(p.id); UI.Refresh(true) end,
      tip = { p.goal or p.id, { "Click to follow this plan on the card.", 1, 1, 1 } } }
  end
  setRows(list)
  frame.ask.text:SetText("What next?")
  frame.alt:SetShown(active ~= nil and active.src ~= nil)
  frame.hint:SetText(status("next") or "What next? asks your AI for a good next goal.")
end

local function reportTab(kind, empty)
  local rep = report(kind)
  frame.head:SetText(rep and rep.title or empty)
  local sub = rep and rep.sub or ""
  if kind == "gear" then sub = ("Role: %s.  %s"):format(Set.ROLE_NAMES[Set.Role()] or Set.Role(), sub) end
  frame.sub:SetText(sub)
  local list = reportRows(rep)
  for _, t in ipairs(rep and rep.tips or {}) do list[#list + 1] = { a = "Tip", b = "", c = t, aColor = K.GREY, tip = { "Tip", { t, 1, 1, 1 } } } end
  setRows(list)
  frame.ask.text:SetText("Ask your AI")
  frame.hint:SetText(status(kind, rep) or "")
end

function DRAW.gear()
  reportTab("gear", "Gear upgrades")
  if not report("gear") then frame.hint:SetText(status("gear") or "Ask for the best upgrades you can get soon, and where they come from.") end
end
function DRAW.dungeon()
  reportTab("dungeon", "Dungeon brief")
  if not report("dungeon") then frame.hint:SetText(status("dungeon") or "Type a dungeon, then ask: quests first, boss order, loot for you.") end
  if (frame.edit:GetText() or "") == "" then
    local r = report("dungeon")
    frame.edit:SetText(C.InstanceName() or (r and r.title) or "")
  end
end
function DRAW.gold()
  reportTab("gold", "Gold")
  if not report("gold") then frame.hint:SetText(status("gold") or "Uses your own Auctionator prices. Do a Full Scan at the auction house first.") end
end
function DRAW.settings()
  frame.head:SetText("Settings")
  frame.sub:SetText("Click to switch a feature on or off. Saved for all your characters.")
  local list = {}
  list[#list + 1] = { a = "Role", b = Set.ROLE_NAMES[Set.Role()] or Set.Role(), c = "click to change (this character)",
    onClick = function() Set.NextRole(); Win.Refresh() end,
    tip = { "Role for gear upgrades", { "Auto uses your class and where your talent points are. Ask your AI for gear again after changing it.", 1, 1, 1 } } }
  for _, s in ipairs(Set.LIST) do
    local on = Set.On(s.key)
    list[#list + 1] = { check = on, a = "", b = s.label, c = on and "on" or "|cff888888off|r",
      onClick = function() Set.Toggle(s.key); Win.Refresh(); UI.Refresh(true) end,
      tip = { s.label, { s.help, 1, 1, 1 } } }
  end
  setRows(list)
  frame.hint:SetText("Scroll for more. /lw check shows which helper addons are installed.")
end

function Win.AskTab()
  local t = frame.tab
  if t == "plans" then Win.Ask("next")
  elseif t == "dungeon" then
    local d = (frame.edit:GetText() or ""):gsub("^%s+", ""):gsub("%s+$", "")
    if d == "" then print("|cffffd14dLegwork:|r type a dungeon name first."); return end
    Win.Ask("dungeon", d)
  elseif t == "gear" or t == "gold" then Win.Ask(t) end
end

function Win.Refresh()
  if not frame or not frame:IsShown() then return end
  frame.ver:SetText("v" .. (C.AddonVersion() or "?"))
  local v = ns.VersionNotes and ns.VersionNotes() or {}
  local note = v.mismatch and "|cffff6060Addon and connector versions differ: /lw check|r" or v.update and ("|cffffd14dLegwork " .. _G.Legwork_Inbox.legwork.latest .. " is out: /lw check|r")
  frame.who:SetText(("%s  ·  synced %s"):format(C.CharKey(), UI.Ago(LegworkDB.lastSync)) .. (note and ("  ·  " .. note) or ""))
  frame.sync:SetEnabled(not (InCombatLockdown and InCombatLockdown()))
  for _, b in ipairs(tabs) do
    local on = b.id == frame.tab
    b.text:SetTextColor(unpack(on and K.GOLD or K.GREY)); b.line:SetShown(on)
  end
  local t = frame.tab
  frame.ask:SetShown(t ~= "settings"); frame.alt:SetShown(false); frame.edit:SetShown(t == "dungeon")
  DRAW[t]()
end

function Win.Show(tab)
  Win.Build()
  if tab and tab ~= frame.tab then offset = 0; frame.tab = tab; LegworkDB.ui.winTab = tab end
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
local mm
function Win.BuildMinimap()
  if mm or not Minimap then return mm end
  local st = LegworkDB.ui
  mm = CreateFrame("Button", "LegworkMinimapButton", Minimap)
  mm:SetSize(31, 31); mm:SetFrameStrata("MEDIUM"); mm:SetFrameLevel(8)
  mm:RegisterForClicks("LeftButtonUp", "RightButtonUp"); mm:RegisterForDrag("LeftButton")
  local icon = mm:CreateTexture(nil, "BACKGROUND")
  icon:SetSize(20, 20); icon:SetPoint("CENTER", 0, 1)
  icon:SetTexture("Interface\\Icons\\INV_Misc_Map_01"); icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
  local border = mm:CreateTexture(nil, "OVERLAY")
  border:SetSize(53, 53); border:SetPoint("TOPLEFT"); border:SetTexture("Interface\\Minimap\\MiniMap-TrackingBorder")
  mm:SetHighlightTexture("Interface\\Minimap\\UI-Minimap-ZoomButton-Highlight")
  local function place()
    local a = math.rad(st.mmAngle or 200)
    mm:ClearAllPoints(); mm:SetPoint("CENTER", Minimap, "CENTER", math.cos(a) * 80, math.sin(a) * 80)
  end
  place()
  mm:SetScript("OnClick", function(_, button) if button == "RightButton" then ns.Sync() else Win.Toggle() end end)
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
    UI.Tip(self, { "Legwork", { "Click: open the Legwork window", 1, 1, 1 }, { "Right-click: Sync", 1, 1, 1 }, { "Drag: move", 0.6, 0.6, 0.6 } })
  end)
  mm:SetScript("OnLeave", function() GameTooltip:Hide() end)
  Win.UpdateMinimap()
  return mm
end
function Win.UpdateMinimap() if mm then mm:SetShown(Set.On("minimap")) end end

Set.OnChange = function(key)
  if key == "minimap" then Win.UpdateMinimap() end
end
