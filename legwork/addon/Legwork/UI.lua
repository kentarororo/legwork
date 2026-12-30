-- Legwork: the shared look of the Legwork window, chat notices, and the refresh after game events.
-- Guides play in Polestar (Polestar.lua). Players who set Polestar to Not used get Legwork's own
-- step card (Card.lua) and arrow (Arrow.lua) instead.
local ADDON, ns = ...
local P = ns.Plan
local C = ns.C
local UI = {}
ns.UI = UI

local GOLD   = { 1, 0.82, 0.3 }
local WHITE  = { 0.95, 0.93, 0.88 }
local GREY   = { 0.55, 0.53, 0.5 }
local ORANGE = { 1, 0.55, 0.25 }
local BG     = { 0.05, 0.045, 0.04, 0.96 }
local EDGE   = { 0.62, 0.5, 0.22, 0.9 }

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

local function ago(t)
  if not t or t == 0 then return "never" end
  local m = math.floor((time() - t) / 60)
  if m < 1 then return "just now" elseif m < 60 then return m .. "m ago" end
  if m < 2880 then return math.floor(m / 60) .. "h ago" end
  return math.floor(m / 1440) .. " days ago"
end

local function tip(owner, lines, anchor)
  GameTooltip:SetOwner(owner, anchor or "ANCHOR_RIGHT")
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
    if self.hovered and self.help then tip(self, { text, { self.help, 1, 1, 1 } }) end -- pointed at while it changes
  end
  b:SetLabel(label)
  b:SetScript("OnClick", onClick)
  b:SetScript("OnEnable", function(self) self.text:SetTextColor(unpack(GOLD)) end)
  b:SetScript("OnDisable", function(self) self.text:SetTextColor(unpack(GREY)) end)
  if help then
    b.help = help
    b:SetScript("OnEnter", function(self) self.hovered = true; tip(self, { self.label, { self.help, 1, 1, 1 } }) end)
    b:SetScript("OnLeave", function(self) self.hovered = nil; GameTooltip:Hide() end)
  end
  return b
end

-- After game events: work out which steps are done (for the play log and the plan list). When the plan
-- you asked for is done, the next one you asked for plays in Polestar by itself.
function UI.Refresh()
  local plan, done, total, first = P.Evaluate()
  if plan and ns.Polestar then ns.Polestar.Follow(plan) end -- a boss died: Polestar moves on too
  if plan and total > 0 and done == total then
    local nxt, offer = P.Finished(plan)
    if nxt then
      UI.Toast(("%s is done. On to %s%s."):format(plan.goal or "That plan", nxt.goal or "the next plan", ns.OwnGuide and ns.OwnGuide() and "" or ", in Polestar"))
      if ns.Play then ns.Play(nxt, true) end
      plan, done, total, first = P.Evaluate()
    elseif offer then
      UI.Toast(("%s is done. Up next: %s, %d steps. Click the orc icon, then Guides, to play it."):format(plan.goal or "That plan",
        (offer.goal or "a suggestion"):gsub("^Up next: ", ""), P.OpenSteps(offer)))
    end
    if not nxt and ns.Polestar and not (ns.OwnGuide and ns.OwnGuide()) and ns.Polestar.Back() then
      UI.Toast(("%s is done. Polestar is back on the guide you had open."):format(plan.goal or "That plan"))
    end
  end
  if ns.Card then ns.Card.Refresh(plan, done, total, first) end
  UI.Point()
  if ns.Window and ns.Window.IsShown() then ns.Window.Refresh() end
end

-- Who and where your quests need now: the marks, the ping, the target button and the areas on your maps.
function UI.Point()
  if not (ns.Focus and ns.Target and ns.Areas) then return end
  pcall(ns.Focus.Refresh); pcall(ns.Target.Refresh); pcall(ns.Areas.Refresh)
end

-- A notice in chat. (Not the raid warning frame: in a group that belongs to the leader and boss mods.)
function UI.Toast(msg)
  print("|cffffd14dLegwork:|r " .. msg)
end

-- Shared look for the Legwork window.
UI.Skin, UI.Font, UI.Tip, UI.Button, UI.Ago, UI.Outline = skin, font, tip, smallButton, ago, outline
UI.COLORS = { GOLD = GOLD, WHITE = WHITE, GREY = GREY, ORANGE = ORANGE, EDGE = EDGE }
