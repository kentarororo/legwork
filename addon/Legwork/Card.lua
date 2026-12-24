-- Legwork: its own step card, for players who set Polestar to Not used (Settings, "Addons Legwork
-- uses"). It shows the step you're on, where it is, and Done / Skip / Find a group. Steps tick by the
-- same checks as always (Plan.lua); the arrow next to it is Arrow.lua. With Polestar in use this card
-- never shows: Polestar's own window has the steps.
local ADDON, ns = ...
local P, C, UI, Set = ns.Plan, ns.C, ns.UI, ns.Settings
local Card = {}
ns.Card = Card

local W, H, PAD = 286, 92, 8
local card
local cur -- { plan, step } the card shows

-- Is the card what shows guides right now?
function Card.Wanted() return ns.OwnGuide ~= nil and ns.OwnGuide() and Set.On("owncard") end

local function refresh() UI.Refresh() end

-- Done: tick the step you're on by hand (a step with its own check ticks itself too).
function Card.Done()
  if not cur then return false end
  if cur.step._done then return false end
  P.ToggleManual(cur.plan, cur.step)
  refresh()
  return true
end

-- Skip: leave this step out and move on.
function Card.Skip()
  local plan, _, _, first = P.Evaluate()
  local step = plan and first and plan.steps[first]
  if not step then print("|cffffd14dLegwork:|r no step to skip."); return false end
  P.Skip(plan, step)
  print(("|cffffd14dLegwork:|r skipped: %s"):format(P.Bare(step.text or "")))
  refresh()
  return true
end

function Card.Build()
  if card then return card end
  LegworkDB.ui = LegworkDB.ui or {}
  local st = LegworkDB.ui
  card = CreateFrame("Frame", "LegworkCard", UIParent)
  card:SetSize(W, H)
  card:SetPoint(st.cardPoint or "RIGHT", UIParent, st.cardPoint or "RIGHT", st.cardX or -70, st.cardY or -40)
  card:SetFrameStrata("MEDIUM"); card:SetClampedToScreen(true)
  card:SetMovable(true); card:EnableMouse(true); card:RegisterForDrag("LeftButton")
  card:SetScript("OnDragStart", card.StartMoving)
  card:SetScript("OnDragStop", function(self)
    self:StopMovingOrSizing()
    local p, _, _, x, y = self:GetPoint()
    st.cardPoint, st.cardX, st.cardY = p, x, y
  end)
  UI.Skin(card)
  local K = UI.COLORS
  card.goal = UI.Font(card, "GameFontNormalSmall", K.GOLD)
  card.goal:SetPoint("TOPLEFT", PAD, -6); card.goal:SetPoint("RIGHT", card, "RIGHT", -54, 0); card.goal:SetWordWrap(false)
  card.count = UI.Font(card, "GameFontDisableSmall", K.GREY, "RIGHT")
  card.count:SetPoint("TOPRIGHT", -PAD, -6)
  card.step = UI.Font(card, "GameFontHighlight", K.WHITE)
  card.step:SetPoint("TOPLEFT", PAD, -22); card.step:SetPoint("RIGHT", card, "RIGHT", -PAD, 0)
  card.step:SetWordWrap(true)
  if card.step.SetMaxLines then card.step:SetMaxLines(2) end
  card.where = UI.Font(card, "GameFontDisableSmall", { 0.75, 0.73, 0.68 })
  card.where:SetPoint("TOPLEFT", PAD, -52); card.where:SetPoint("RIGHT", card, "RIGHT", -PAD, 0); card.where:SetWordWrap(false)
  card.done = UI.Button(card, "Done", function() Card.Done() end, "Ticks this step. Steps with a check of their own (a quest, an item, a level) also tick by themselves.")
  card.done:SetPoint("BOTTOMLEFT", PAD, 6)
  card.skip = UI.Button(card, "Skip", function() Card.Skip() end, "Leaves this step out and moves on.")
  card.skip:SetPoint("LEFT", card.done, "RIGHT", 4, 0)
  card.group = UI.Button(card, "Find a group", function() ns.FindGroup() end, "This part needs other players. Opens LFG Forever, or puts a looking-for-group line in your chat box.")
  card.group:SetPoint("LEFT", card.skip, "RIGHT", 4, 0)
  card.all = UI.Button(card, "All steps", function() if ns.Window then ns.Window.Show("plans") end end, "The whole guide, in the Legwork window.")
  card.all:SetPoint("BOTTOMRIGHT", -PAD, 6)
  card:SetScript("OnEnter", function(self)
    local s = cur and cur.step
    if not s then return end
    local lines = { P.Bare(s.text or "") }
    if type(s.why) == "string" and s.why ~= "" then lines[#lines + 1] = { s.why, 1, 1, 1, true } end
    lines[#lines + 1] = { "Drag to move. Polestar is set to Not used, so Legwork shows your steps here (Settings).", 0.6, 0.6, 0.6, true }
    UI.Tip(self, lines)
  end)
  card:SetScript("OnLeave", function() GameTooltip:Hide() end)
  card:Hide()
  return card
end

-- Where a step sends you, in a few words.
function Card.Where(step)
  local parts = {}
  local wp = type(step.wp) == "table" and step.wp or nil
  if wp and type(wp.title) == "string" and wp.title ~= "" then parts[#parts + 1] = wp.title end
  if type(step.leg) == "string" and step.leg ~= "" and step.leg ~= (wp and wp.title) then parts[#parts + 1] = step.leg end
  if type(step.travel) == "string" and step.travel ~= "" then parts[#parts + 1] = step.travel end
  return table.concat(parts, ", ")
end

-- Called from UI.Refresh with the plan as just worked out.
function Card.Refresh(plan, done, total, first)
  local want = Card.Wanted()
  local step = want and plan and first and plan.steps and plan.steps[first] or nil
  if ns.Arrow then ns.Arrow.Set(step) end
  if not card then return end
  if not (want and plan and (total or 0) > 0) then cur = nil; card:Hide(); return end
  card.goal:SetText(plan.goal or plan.id or "Your guide")
  card.count:SetText(("%d / %d"):format(done or 0, total or 0))
  if step then
    cur = { plan = plan, step = step }
    card.step:SetText(P.Bare(step.text or "?"))
    card.where:SetText(Card.Where(step))
    card.done:Show(); card.skip:Show()
    card.group:SetShown(P.StepGroup(step) and true or false)
  else
    cur = nil
    card.step:SetText(("All %d steps done."):format(total))
    card.where:SetText("Pick your next guide: click the kick icon, then My guides.")
    card.done:Hide(); card.skip:Hide(); card.group:Hide()
  end
  card:Show()
end

function Card.Frame() return card end
function Card.Current() return cur end
