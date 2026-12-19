-- Legwork: a tracker card for the current step, which opens into the full checklist.
local ADDON, ns = ...
local P = ns.Plan
local C = ns.C
local UI = {}
ns.UI = UI

local GOLD   = { 1, 0.82, 0.3 }
local WHITE  = { 0.95, 0.93, 0.88 }
local GREY   = { 0.55, 0.53, 0.5 }
local ORANGE = { 1, 0.55, 0.25 }
local BG     = { 0.05, 0.045, 0.04, 0.88 }
local EDGE   = { 0.62, 0.5, 0.22, 0.9 }
local W, PAD, ROWS, ROW_H = 300, 10, 16, 18

local card, panel, rows, offset = nil, nil, {}, 0
local closer -- a nearby step you could do now, offered on the card

-- A 1px line around a frame.
local function outline(f, color)
  local function edge(p1, p2, w, h)
    local t = f:CreateTexture(nil, "BORDER")
    t:SetColorTexture(unpack(color)); t:SetPoint(p1); t:SetPoint(p2)
    if w then t:SetWidth(w) else t:SetHeight(h) end
  end
  edge("TOPLEFT", "TOPRIGHT", nil, 1); edge("BOTTOMLEFT", "BOTTOMRIGHT", nil, 1)
  edge("TOPLEFT", "BOTTOMLEFT", 1); edge("TOPRIGHT", "BOTTOMRIGHT", 1)
end

-- Flat dark box with a thin gold edge (no chunky tooltip border).
local function skin(f)
  local bg = f:CreateTexture(nil, "BACKGROUND")
  bg:SetAllPoints(); bg:SetColorTexture(unpack(BG))
  outline(f, EDGE)
end

local function font(parent, template, color, justify)
  local fs = parent:CreateFontString(nil, "OVERLAY", template)
  fs:SetJustifyH(justify or "LEFT")
  if color then fs:SetTextColor(unpack(color)) end
  return fs
end

local function height(fs, fallback)
  local h = fs:GetStringHeight()
  return (h and h > 0) and h or fallback
end

local function ago(t)
  if not t or t == 0 then return "never" end
  local m = math.floor((time() - t) / 60)
  if m < 1 then return "just now" elseif m < 60 then return m .. "m ago" end
  return math.floor(m / 60) .. "h ago"
end

local function tip(owner, lines)
  GameTooltip:SetOwner(owner, "ANCHOR_RIGHT")
  for i, l in ipairs(lines) do
    if i == 1 then GameTooltip:AddLine(l, unpack(GOLD)) else GameTooltip:AddLine(l[1], l[2], l[3], l[4], true) end
  end
  GameTooltip:Show()
end

-- A small button that looks like one: dark fill, thin edge, sized to its label.
local function smallButton(parent, label, onClick, help, h)
  local b = CreateFrame("Button", nil, parent)
  b:SetHeight(h or 18)
  local bg = b:CreateTexture(nil, "BACKGROUND"); bg:SetAllPoints(); bg:SetColorTexture(1, 1, 1, 0.06)
  outline(b, { 0.45, 0.4, 0.28, 0.9 })
  b.text = font(b, "GameFontNormalSmall", GOLD, "CENTER"); b.text:SetPoint("CENTER", 0, 0)
  local hl = b:CreateTexture(nil, "HIGHLIGHT"); hl:SetAllPoints(); hl:SetColorTexture(1, 0.82, 0.3, 0.15)
  function b:SetLabel(text)
    self.label = text
    self.text:SetText(text)
    local w = self.text:GetStringWidth()
    self:SetWidth(math.max(40, ((w and w > 0) and w or #text * 6) + 16))
  end
  b:SetLabel(label)
  b:SetScript("OnClick", onClick)
  b:SetScript("OnEnable", function(self) self.text:SetTextColor(unpack(GOLD)) end)
  b:SetScript("OnDisable", function(self) self.text:SetTextColor(unpack(GREY)) end)
  if help then
    b:SetScript("OnEnter", function(self) tip(self, { self.label, { help, 1, 1, 1 } }) end)
    b:SetScript("OnLeave", function() GameTooltip:Hide() end)
  end
  return b
end

function UI.Build()
  local st = LegworkDB.ui or {}
  LegworkDB.ui = st

  -- The card: goal, progress, the current step, where the arrow points, and what comes next.
  card = CreateFrame("Button", "LegworkBar", UIParent)
  card:SetSize(W, 90)
  -- Default: top right under the minimap, where quest trackers usually sit (top centre is where
  -- the game prints errors and quest progress).
  card:SetPoint(st.point or "TOPRIGHT", UIParent, st.point or "TOPRIGHT", st.x or -60, st.y or -250)
  card:SetClampedToScreen(true)
  card:SetMovable(true); card:EnableMouse(true); card:RegisterForDrag("LeftButton")
  card:RegisterForClicks("LeftButtonUp", "RightButtonUp")
  card:SetScript("OnDragStart", card.StartMoving)
  card:SetScript("OnDragStop", function(self)
    self:StopMovingOrSizing()
    local point, _, _, x, y = self:GetPoint()
    st.point, st.x, st.y = point, x, y
    if ns.Target then ns.Target.Apply() end
  end)
  skin(card)
  if ns.Target then ns.Target.Build(card) end

  card.icon = card:CreateTexture(nil, "ARTWORK")
  card.icon:SetSize(16, 16); card.icon:SetPoint("TOPLEFT", PAD + 2, -7)
  card.icon:SetTexture("Interface\\Icons\\INV_Misc_Map_01"); card.icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
  card.goal = font(card, "GameFontNormal", GOLD)
  card.goal:SetPoint("LEFT", card.icon, "RIGHT", 6, 0)
  card.goal:SetWordWrap(false)
  -- Sync lives on the card: one click saves your character for your AI and loads new plans.
  card.sync = CreateFrame("Button", nil, card)
  card.sync:SetSize(14, 14); card.sync:SetPoint("TOPRIGHT", -PAD + 2, -7)
  card.sync:SetNormalTexture("Interface\\Buttons\\UI-RefreshButton")
  local shl = card.sync:CreateTexture(nil, "HIGHLIGHT"); shl:SetAllPoints(); shl:SetColorTexture(1, 0.82, 0.3, 0.25)
  card.sync:SetScript("OnClick", function() ns.Sync() end)
  card.sync:SetScript("OnEnter", function(self)
    tip(self, { "Sync", { "Reloads the game UI (a short loading screen) to save your character for " .. ns.AppName() .. " and load any plan it sent.", 1, 1, 1 },
                { "Last sync: " .. ago(LegworkDB.lastSync), 0.6, 0.6, 0.6 } })
  end)
  card.sync:SetScript("OnLeave", function() GameTooltip:Hide() end)
  -- The menu button opens the Legwork window: Guide me, your plans and settings.
  card.menu = smallButton(card, "Menu", function() if ns.Window then ns.Window.Toggle() end end,
    "Guide me, your plans and settings.", 16)
  card.menu:SetPoint("RIGHT", card.sync, "LEFT", -5, 0)
  card.count = font(card, "GameFontHighlightSmall", GREY, "RIGHT")
  card.count:SetPoint("RIGHT", card.menu, "LEFT", -6, 0)
  card.goal:SetPoint("RIGHT", card.count, "LEFT", -6, 0)

  card.bar = CreateFrame("StatusBar", nil, card)
  card.bar:SetPoint("TOPLEFT", PAD + 2, -28); card.bar:SetPoint("TOPRIGHT", -PAD, -28); card.bar:SetHeight(3)
  card.bar:SetStatusBarTexture("Interface\\Buttons\\WHITE8X8")
  card.bar:SetStatusBarColor(unpack(GOLD)); card.bar:SetMinMaxValues(0, 1); card.bar:SetValue(0)
  local track = card.bar:CreateTexture(nil, "BACKGROUND"); track:SetAllPoints(); track:SetColorTexture(1, 1, 1, 0.08)

  card.leg = font(card, "GameFontDisableSmall", GREY)
  card.leg:SetPoint("TOPLEFT", PAD + 2, -38); card.leg:SetPoint("RIGHT", card, "RIGHT", -PAD, 0)
  card.step = font(card, "GameFontHighlight", WHITE)
  card.step:SetPoint("TOPLEFT", card.leg, "BOTTOMLEFT", 0, -3); card.step:SetPoint("RIGHT", card, "RIGHT", -PAD, 0)
  card.step:SetSpacing(2)
  card.obj = font(card, "GameFontHighlightSmall", { 0.8, 0.78, 0.72 })
  card.obj:SetSpacing(2)

  card.arrow = card:CreateTexture(nil, "ARTWORK")
  card.arrow:SetSize(12, 12); card.arrow:SetTexture("Interface\\Icons\\Ability_Hunter_EagleEye"); card.arrow:SetTexCoord(0.08, 0.92, 0.08, 0.92)
  card.where = font(card, "GameFontNormalSmall", GOLD)
  card.badge = font(card, "GameFontNormalSmall", ORANGE, "RIGHT")
  card.badge:SetText("Group")
  card.after = font(card, "GameFontDisableSmall", GREY)
  card.after:SetSpacing(1)

  card:SetScript("OnClick", function(_, button)
    if button == "RightButton" and IsShiftKeyDown() and closer then P.activeStep = closer.id; UI.Refresh(true)
    elseif button == "RightButton" then UI.SkipStep()
    elseif not UI.CurrentStep() and P.Active() and P.UpNext() then UI.Follow(P.UpNext())
    else UI.Toggle() end
  end)
  card:SetScript("OnEnter", function(self)
    local s = UI.CurrentStep()
    local lines = { "Legwork" }
    if s then
      lines[#lines + 1] = { s.text, 1, 1, 1 }
      if s.why then lines[#lines + 1] = { s.why, 0.8, 0.8, 0.8 } end
    elseif P.Active() then
      lines[#lines + 1] = { "Every step is done.", 1, 1, 1 }
      local nxt = P.UpNext()
      if nxt then lines[#lines + 1] = { "Click to start " .. (nxt.goal or "the next plan") .. ".", 0.8, 0.8, 0.8 } end
    else
      lines[#lines + 1] = { "No plan yet.", 1, 1, 1 }
    end
    if s and s.travel then lines[#lines + 1] = { s.travel, unpack(GOLD) } end
    if s then lines[#lines + 1] = { UI.HowItTicks(s), 0.8, 0.8, 0.8 } end
    lines[#lines + 1] = { "Click: all steps. Right-click: skip this step. Drag: move.", 0.5, 0.5, 0.5 }
    if closer then lines[#lines + 1] = { "Shift-right-click: do the nearby step first.", 0.5, 0.5, 0.5 } end
    lines[#lines + 1] = { "Synced " .. ago(LegworkDB.lastSync), 0.5, 0.5, 0.5 }
    tip(self, lines)
  end)
  card:SetScript("OnLeave", function() GameTooltip:Hide() end)

  -- Live distance to the arrow's target; every few seconds, look for a closer step.
  local acc, slow = 0, 0
  card:SetScript("OnUpdate", function(_, el)
    acc, slow = acc + el, slow + el
    if slow >= 5 then slow = 0; UI.Refresh() end
    if acc < 0.5 then return end
    acc = 0
    local d = P.Distance()
    if card.target then
      local _, title = ns.Arrow and ns.Arrow.Yards()
      card.where:SetText(UI.Where(title or card.target, d))
    end
    -- New objective progress changes which camps the arrow still needs.
    if ns.Arrow then ns.Arrow.Set(P.ArrowStep(UI.CurrentStep())) end
  end)

  -- The list: every step, grouped by leg; finished ones fold away.
  panel = CreateFrame("Frame", "LegworkPanel", card)
  panel:SetSize(W, 40 + ROWS * ROW_H)
  panel:SetPoint("TOP", card, "BOTTOM", 0, -3)
  skin(panel)
  panel:EnableMouseWheel(true)
  panel:SetScript("OnMouseWheel", function(_, delta) offset = math.max(0, offset - delta * 3); UI.Refresh() end)
  panel:Hide()

  panel.title = font(panel, "GameFontNormalSmall", GOLD)
  panel.title:SetPoint("TOPLEFT", PAD, -9)
  panel.sync = smallButton(panel, "Sync", function() ns.Sync() end,
    "Reloads the game UI to save your character and load new plans.", 16)
  panel.sync:SetPoint("TOPRIGHT", -6, -6)
  panel.synced = font(panel, "GameFontDisableSmall", GREY, "RIGHT")
  panel.synced:SetPoint("RIGHT", panel.sync, "LEFT", -4, 0)
  panel.nextPlan = smallButton(panel, "Next plan", function() P.Cycle(1); offset = 0; UI.Refresh(true) end,
    "Switch to your next saved plan.", 16)
  panel.nextPlan:SetPoint("RIGHT", panel.synced, "LEFT", -6, 0)
  local rule = panel:CreateTexture(nil, "ARTWORK")
  rule:SetColorTexture(unpack(EDGE)); rule:SetHeight(1)
  rule:SetPoint("TOPLEFT", PAD, -28); rule:SetPoint("TOPRIGHT", -PAD, -28)

  for i = 1, ROWS do
    local r = CreateFrame("Button", nil, panel)
    r:SetSize(W - 2 * PAD, ROW_H)
    r:SetPoint("TOPLEFT", PAD, -34 - (i - 1) * ROW_H)
    r:RegisterForClicks("LeftButtonUp")
    r.mark = r:CreateTexture(nil, "ARTWORK")
    r.mark:SetPoint("LEFT", 2, 0)
    r.text = font(r, "GameFontHighlightSmall", WHITE)
    r.text:SetPoint("LEFT", 16, 0); r.text:SetPoint("RIGHT", -2, 0); r.text:SetWordWrap(false)
    r.cur = r:CreateTexture(nil, "BACKGROUND")
    r.cur:SetAllPoints(); r.cur:SetColorTexture(1, 0.82, 0.3, 0.12)
    local hl = r:CreateTexture(nil, "HIGHLIGHT"); hl:SetAllPoints(); hl:SetColorTexture(1, 1, 1, 0.05)
    r:SetScript("OnClick", function(self)
      local plan = P.Active()
      if not (plan and self.step) then return end
      if IsShiftKeyDown() then P.ToggleManual(plan, self.step)
      else P.activeStep = self.step.id end
      UI.Refresh(true)
    end)
    r:SetScript("OnEnter", function(self)
      if not self.step then return end
      local lines = { "Step", { self.step.text, 1, 1, 1 } }
      if self.step.why then lines[#lines + 1] = { self.step.why, 0.8, 0.8, 0.8 } end
      if self.step.group then lines[#lines + 1] = { "Needs a group", unpack(ORANGE) } end
      lines[#lines + 1] = { UI.HowItTicks(self.step), 0.8, 0.8, 0.8 }
      lines[#lines + 1] = { "Click: make this the current step. Shift-click: tick or untick.", 0.5, 0.5, 0.5 }
      tip(self, lines)
    end)
    r:SetScript("OnLeave", function() GameTooltip:Hide() end)
    rows[i] = r
  end
  if st.open then panel:Show() end
end

function UI.Toggle()
  if panel:IsShown() then panel:Hide() else panel:Show() end
  LegworkDB.ui.open = panel:IsShown()
  UI.Refresh()
end

function UI.CurrentStep()
  local plan = P.Active()
  if not plan then return nil end
  for _, s in ipairs(plan.steps or {}) do
    if P.activeStep and s.id == P.activeStep and not s._done then return s end
  end
  for _, s in ipairs(plan.steps or {}) do if not s._done then return s end end
end

local function stepAfter(cur)
  local plan, found = P.Active(), false
  if not (plan and cur) then return nil end
  for _, s in ipairs(plan.steps or {}) do
    if found and not s._done then return s end
    if s.id == cur.id then found = true end
  end
end

function UI.NextStep()
  local nxt = stepAfter(UI.CurrentStep())
  if nxt then P.activeStep = nxt.id; UI.Refresh(true) end
end

-- Right-click on the card: skip the step for good (same as /lw skip), not just look past it.
function UI.SkipStep()
  local plan, cur = P.Active(), UI.CurrentStep()
  if plan and cur then P.Skip(plan, cur); UI.Refresh(true) end
end

-- How a step ticks, in words, for its tooltip.
local TICKS = { quest_done = "Ticks when you hand the quest in.", quest_ready = "Ticks when the quest is complete.",
  quest_accepted = "Ticks when you pick the quest up.", item = "Ticks when the item is in your bags.",
  level = "Ticks when you reach the level.", near = "Ticks when you get there.", zone = "Ticks when you get there.",
  continent = "Ticks when you get there.", objective = "Ticks when that objective is done.",
  bind = "Ticks when your Hearthstone is set there.", rep = "Ticks when your reputation gets there.",
  skill = "Ticks when your skill gets there.", all = "Ticks when every part is done.",
  gear = "Ticks when you equip it.", boss = "Ticks when the boss dies.", manual = "Shift-click it in the step list to tick it." }
function UI.HowItTicks(step)
  local t = step and step.done and step.done.t
  return TICKS[t] or TICKS.manual
end

function UI.Where(target, d)
  return d and ("%s, %d yd"):format(target, d) or target
end

-- Up to two unfinished objectives ("Blackmaw Pouch: 3/5") for the current step's quest.
local function objectiveText(step)
  if not step then return nil end
  local t = step.done or {}
  local q = (t.t == "quest_ready" or t.t == "quest_done") and (step.q or t.id) or nil
  if not q then return nil end
  local out = {}
  for _, o in ipairs(P.Objectives(q)) do
    if not o.done and o.text and o.text ~= "" then
      local line = o.text
      if o.need and o.need > 1 and not line:find("%d+/%d+") then line = ("%s: %d/%d"):format(line, o.have or 0, o.need) end
      out[#out + 1] = "- " .. line
      if #out == 2 then break end
    end
  end
  return #out > 0 and table.concat(out, "\n") or nil
end

-- Lay out the card for the current step and size it to fit.
local function drawCard(plan, done, total, cur)
  card.goal:SetText(plan and (plan.goal or "Plan") or "Legwork")
  card.count:SetText(plan and ("%d / %d"):format(done, total) or "")
  card.bar:SetValue(total > 0 and done / total or 0)
  card.arrow:Hide(); card.where:Hide(); card.badge:Hide(); card.after:Hide(); card.obj:Hide()
  card.target = nil

  if not plan then
    card.leg:SetText(UI.Setup())
    card.step:SetText(UI.SetupHelp())
  elseif not cur then
    card.leg:SetText("Done")
    local nxt = P.UpNext()
    if nxt then
      local goal = (nxt.goal or "the next plan"):gsub("^Up next: ", "")
      card.step:SetText(("Up next: %s, %d steps. Click to start."):format(goal, P.OpenSteps(nxt)))
    else
      card.step:SetText(("All done. Type your next goal on the Guide tab, or tell %s."):format(ns.AppName()))
    end
  else
    local leg = cur.leg or "Next step"
    if cur.travel then leg = leg .. ", " .. cur.travel end
    card.leg:SetText(leg)
    card.step:SetText(cur.text or "?")
  end

  local y = 38 + height(card.leg, 10) + 3 + height(card.step, 14) + 5
  local obj = objectiveText(cur)
  if obj then
    card.obj:ClearAllPoints()
    card.obj:SetPoint("TOPLEFT", PAD + 6, -y); card.obj:SetPoint("RIGHT", card, "RIGHT", -PAD, 0)
    card.obj:SetText(obj); card.obj:Show()
    y = y + height(card.obj, 12) + 4
  end
  y = y + 2
  local aim = cur and P.ArrowStep(cur)
  if aim and aim.wp then
    card.target = aim.wp.title or "Target"
    card.arrow:ClearAllPoints(); card.arrow:SetPoint("TOPLEFT", PAD + 2, -y); card.arrow:Show()
    card.where:ClearAllPoints(); card.where:SetPoint("LEFT", card.arrow, "RIGHT", 4, 0)
    card.where:SetText(UI.Where(card.target, P.Distance())); card.where:Show()
    if cur.group then card.badge:ClearAllPoints(); card.badge:SetPoint("TOPRIGHT", -PAD, -y); card.badge:Show() end
    y = y + 16
  elseif cur and cur.group then
    card.badge:ClearAllPoints(); card.badge:SetPoint("TOPLEFT", PAD + 2, -y); card.badge:Show()
    y = y + 16
  end
  local line
  local waiting = ns.Window and ns.Window.Waiting and ns.Window.Waiting()
  local missing = ns.MissingLine and ns.MissingLine()
  if ns.Restart and ns.Restart() then
    line = "|cffff6060Legwork updated: quit and restart the game.|r"
  elseif missing then
    line = "|cffff6060" .. missing .. "|r"
  elseif waiting then
    line = "|cffffd14d" .. waiting .. "|r"
  elseif closer then
    line = "|cffffd14dNearby:|r " .. (closer.text or "")
  else
    local nxt = stepAfter(cur)
    if nxt then line = "Then: " .. (nxt.text or "") end
  end
  if line then
    card.after:ClearAllPoints()
    card.after:SetPoint("TOPLEFT", PAD + 2, -y); card.after:SetPoint("RIGHT", card, "RIGHT", -PAD, 0)
    card.after:SetText(line); card.after:Show()
    y = y + height(card.after, 12) + 2
  end
  card:SetHeight(y + 6)
end

-- Leg headers, then steps; finished steps fold into one line per leg.
local function lines(plan)
  local out, leg, folded = {}, nil, 0
  local function flush() if folded > 0 then out[#out + 1] = { kind = "folded", n = folded }; folded = 0 end end
  for _, s in ipairs(plan.steps or {}) do
    if s.leg ~= leg then flush(); leg = s.leg; if leg then out[#out + 1] = { kind = "leg", text = leg } end end
    if s._done then folded = folded + 1 else out[#out + 1] = { kind = "step", step = s } end
  end
  flush()
  return out
end

local function drawPanel(plan, cur)
  panel.title:SetText(plan and "Steps" or "Legwork")
  panel.synced:SetText("synced " .. ago(LegworkDB.lastSync))
  panel.sync:SetEnabled(not InCombatLockdown())
  panel.nextPlan:SetShown(#P.Plans() > 1)

  local list = plan and lines(plan) or { { kind = "leg", text = "No plan yet." } }
  offset = math.min(offset, math.max(0, #list - ROWS))
  local shown = 0
  for i = 1, ROWS do
    local r, l = rows[i], list[i + offset]
    r.step = nil; r.cur:Hide(); r.mark:SetTexture(nil); r.mark:SetSize(10, 10)
    if not l then r:Hide() else
      r:Show(); shown = i
      if l.kind == "leg" then
        r.text:SetText(l.text); r.text:SetTextColor(unpack(GOLD))
      elseif l.kind == "folded" then
        r.text:SetText(("%d done"):format(l.n)); r.text:SetTextColor(unpack(GREY))
        r.mark:SetTexture("Interface\\RaidFrame\\ReadyCheck-Ready"); r.mark:SetSize(12, 12)
      else
        r.step = l.step
        local txt = l.step.text or "?"
        if l.step.group then txt = "|cffff8c40Group:|r " .. txt end
        r.text:SetText(txt)
        local isCur = cur and l.step.id == cur.id
        r.text:SetTextColor(unpack(isCur and WHITE or { 0.78, 0.76, 0.72 }))
        r.mark:SetColorTexture(unpack(isCur and GOLD or GREY)); r.mark:SetSize(isCur and 6 or 4, isCur and 6 or 4)
        if isCur then r.cur:Show() end
      end
    end
  end
  panel:SetHeight(40 + math.max(shown, 1) * ROW_H)
end

function UI.Follow(plan)
  P.SetActive(plan.id)
  UI.Toast(("following %s."):format(plan.goal or "the next plan"))
  UI.Refresh(true)
end

local lastStepId
function UI.Refresh(repoint)
  if not card then return end
  card:SetShown(not ns.Settings or ns.Settings.On("card"))
  local plan, done, total = P.Evaluate()
  -- Done: a plan the player asked for carries on by itself, with no reload.
  if plan and total > 0 and done == total then
    local nxt = P.Finished(plan)
    if nxt then
      UI.Toast(("%s is done. On to %s."):format(plan.goal or "That plan", nxt.goal or "the next plan"))
      plan, done, total = P.Evaluate()
      repoint = true
    end
  end
  local cur = UI.CurrentStep()
  closer = P.Closer(plan, cur)
  drawCard(plan, done or 0, total or 0, cur)
  if ns.Target then ns.Target.Set(cur) end
  -- The arrow follows the plan: every time the current step changes, it moves to the new target.
  if cur and (repoint or cur.id ~= lastStepId) then P.PointAt(cur) end
  if not cur then P.ClearWaypoint() end
  lastStepId = cur and cur.id
  if panel:IsShown() then drawPanel(plan, cur) end
  if ns.Window and ns.Window.IsShown() then ns.Window.Refresh() end
end

-- A notice in chat. (Not the raid warning frame: in a group that belongs to the leader and boss mods.)
function UI.Toast(msg)
  print("|cffffd14dLegwork:|r " .. msg)
end

-- What the empty card says, depending on how far setup has got.
function UI.Setup()
  if ns.MissingLine and ns.MissingLine() then return "Install the addons Legwork needs" end
  if C.AddonState and C.AddonState("Legwork_Inbox") == "missing" then return "Restart the game" end
  if not LegworkDB.lastSync then return "Sync once" end
  return "No plan yet"
end
function UI.SetupHelp()
  local app = ns.AppName()
  local missing = ns.MissingLine and ns.MissingLine()
  if missing then return missing end
  if C.AddonState and C.AddonState("Legwork_Inbox") == "missing" then
    return "Quit and start the game once (a reload isn't enough), so Legwork can load plans."
  end
  if not LegworkDB.lastSync then return "Press Sync (the round arrow) so " .. app .. " can see your character." end
  return "Tell " .. app .. " your goal. The plan shows up here."
end

-- Shared look for the Legwork window.
UI.Skin, UI.Font, UI.Tip, UI.Button, UI.Ago, UI.Outline = skin, font, tip, smallButton, ago, outline
UI.COLORS = { GOLD = GOLD, WHITE = WHITE, GREY = GREY, ORANGE = ORANGE, EDGE = EDGE }
