-- Legwork: one button (and a key you can bind) that targets the current step's NPC or mob.
-- Addons can't target for you; a secure macro button can, when you press it. The macro text can
-- only change out of combat, so a change made in combat waits for combat to end.
local ADDON, ns = ...
local T = {}
ns.Target = T

local btn, wanted, applied, names = nil, nil, false, {}
local BINDING = "CLICK LegworkTargetButton:LeftButton"
_G.BINDING_HEADER_LEGWORK = "Legwork"
_G["BINDING_NAME_" .. BINDING] = "Target this step's NPC or mob"

function _G.LegworkPickUp(id)
  if not ns.C.PickUpItem(id) then print("|cffffd14dLegwork:|r it's not in your bags.") return end
  print("|cffffd14dLegwork:|r drop it outside your bags to delete it.")
end

function T.Key()
  local k = GetBindingKey and GetBindingKey(BINDING)
  return k
end

-- The button hangs off the card's right edge but is parented to UIParent and placed by position,
-- so the card itself never becomes protected (it can still move and resize in combat).
local card
function T.Build(c)
  card = c
  btn = CreateFrame("Button", "LegworkTargetButton", UIParent, "SecureActionButtonTemplate")
  btn:SetSize(22, 22)
  btn:SetFrameStrata("MEDIUM")
  if btn.RegisterForClicks then btn:RegisterForClicks("AnyUp", "AnyDown") end
  btn:SetAttribute("type", "macro")
  btn.icon = btn:CreateTexture(nil, "ARTWORK")
  btn.icon:SetAllPoints(true)
  btn.icon:SetTexture("Interface\\Icons\\Ability_Hunter_MarkedForDeath")
  btn:SetScript("OnEnter", function(self)
    if not GameTooltip then return end
    GameTooltip:SetOwner(self, "ANCHOR_BOTTOMRIGHT")
    if T.deleting then
      GameTooltip:AddLine("Pick it up", 1, 0.82, 0.3)
      GameTooltip:AddLine("Click, then drop it outside your bags. The game asks you to confirm.", 0.8, 0.8, 0.8, true)
    elseif #names > 0 then
      GameTooltip:AddLine("Target: " .. table.concat(names, ", "), 1, 0.82, 0.3)
      GameTooltip:AddLine("Click or press its key to target it when it's in range.", 0.8, 0.8, 0.8, true)
    else
      GameTooltip:AddLine("Nothing to target on this step", 1, 0.82, 0.3)
      GameTooltip:AddLine("On steps with an NPC or mob, click here to target it.", 0.8, 0.8, 0.8, true)
    end
    local k = T.Key()
    GameTooltip:AddLine(k and ("Key: " .. k) or "Bind a key: Options > Keybindings > AddOns > Legwork", 0.8, 0.8, 0.8, true)
    GameTooltip:AddLine("Turn on enemy nameplates (V) and Legwork says when one is nearby.", 0.6, 0.6, 0.6, true)
    GameTooltip:Show()
  end)
  btn:SetScript("OnLeave", function() if GameTooltip then GameTooltip:Hide() end end)
  btn:Hide()
  return btn
end

-- step.tg: names to target, from the connector. Names of objectives you've already finished drop out.
-- The macro clears your target first, so pressing the key always looks for the step's mob, never keeps
-- whatever you had targeted. Each name only takes over if nothing living is targeted yet, so the first
-- name found in range wins and a corpse never does.
local lastSeen = {}
local function open(step, n)
  local q = ns.Plan and ns.Plan.StepQuest and ns.Plan.StepQuest(step)
  if not q or not ns.Plan.Objectives then return true end
  local objs = ns.Plan.Objectives(q)
  local low = n:lower()
  for _, o in ipairs(objs) do
    if o.text and o.text:lower():find(low, 1, true) then return not o.done end
  end
  return true
end
-- The client's own word for the target marker command: "/tm" where it exists, else the shortest
-- SLASH_TARGET_MARKER word (some locales have no "/tm").
local function markCmd()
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

-- The skull, put on by the macro's own /tm line (never SetRaidTarget, which is protected).
-- Solo, or leading or assisting: "!8" keeps the skull on however often you press. In a party
-- without lead: "~8", so a mob the tank already marked keeps its mark. In a raid without lead or
-- assist: no mark at all.
function T.MarkLine()
  local raid = IsInRaid and IsInRaid()
  local group = raid or (IsInGroup and IsInGroup())
  local lead = (UnitIsGroupLeader and UnitIsGroupLeader("player")) or (UnitIsGroupAssistant and UnitIsGroupAssistant("player"))
  if raid and not lead then return nil end
  return markCmd() .. " [exists,harm,nodead] " .. ((not group or lead) and "!8" or "~8")
end

local MAX = 255 -- a macro's limit
function T.Macro(list, kill)
  if #list == 0 then return nil end
  local mark = kill and T.MarkLine() or nil
  local lines = { "/cleartarget" }
  local tail = { "/cleartarget [dead]" }
  if mark then tail[#tail + 1] = mark end
  local function size(extra) return #table.concat(lines, "\n") + #extra + 1 + #table.concat(tail, "\n") end
  for _, n in ipairs(list) do
    local line = "/targetexact [noexists][dead] " .. n
    if size(line) > MAX then break end
    lines[#lines + 1] = line
  end
  if #lines == 1 then return nil end
  for _, l in ipairs(tail) do lines[#lines + 1] = l end
  return table.concat(lines, "\n")
end
function T.Set(step)
  local before = table.concat(names, "|")
  names = {}
  if ns.Settings and not ns.Settings.On("target") then step = nil end
  local seen = {}
  for _, n in ipairs(step and not step._done and step.tg or {}) do
    if type(n) == "string" and n ~= "" and not seen[n] and open(step, n) then seen[n] = true; names[#names + 1] = n end
  end
  -- Every objective named on the step is done but the step isn't ticked yet: keep them all.
  if #names == 0 and step and not step._done then
    for _, n in ipairs(step.tg or {}) do if type(n) == "string" and n ~= "" and not seen[n] then seen[n] = true; names[#names + 1] = n end end
  end
  if table.concat(names, "|") ~= before then lastSeen = {} end -- a new step may ping again
  wanted = T.Macro(names, step and (step.kind == "do" or step.kind == "item"))
  -- A "delete this item" step: the button picks it up for you to drop (the game asks to confirm).
  T.deleting = nil
  if not wanted and step and not step._done and step.done and step.done.t == "noitem" and step.done.id then
    T.deleting = step.done.id
    wanted = ("/run LegworkPickUp(%d)"):format(step.done.id)
  end
  T.Apply()
end

function T.Apply()
  if not btn then return end
  if InCombatLockdown and InCombatLockdown() then T.pending = true; return end
  T.pending = false
  if wanted ~= applied then btn:SetAttribute("macrotext", wanted or ""); applied = wanted end
  -- Always there next to the card, so you know it exists; greyed out when the step has nothing to target.
  local on = not ns.Settings or ns.Settings.On("target")
  local show = on and card and card:IsShown() and card:GetRight() and card:GetTop()
  if btn.icon.SetDesaturated then btn.icon:SetDesaturated(not wanted) end
  if btn.SetAlpha then btn:SetAlpha(wanted and 1 or 0.45) end
  if show then
    btn:ClearAllPoints()
    local sw = UIParent.GetWidth and UIParent:GetWidth()
    if type(sw) == "number" and card:GetRight() + 44 > sw and card.GetLeft and type(card:GetLeft()) == "number" then
      btn:SetPoint("TOPRIGHT", UIParent, "BOTTOMLEFT", card:GetLeft() - 4, card:GetTop() - 4) -- no room on the right
    else
      btn:SetPoint("TOPLEFT", UIParent, "BOTTOMLEFT", card:GetRight() + 4, card:GetTop() - 4)
    end
    btn:Show()
  else
    btn:Hide()
  end
end

function T.Names() return names end

-- Heads-up when one of the step's targets comes into view: once per step, out of combat, and
-- never inside a dungeon (the group can see the boss).
function T.OnNameplate(unit)
  if ns.Settings and not ns.Settings.On("headsup") then return end
  if #names == 0 or (InCombatLockdown and InCombatLockdown()) then return end
  if IsInInstance and IsInInstance() then return end
  local ok, n = pcall(UnitName, unit)
  if not ok or type(n) ~= "string" then return end
  for _, want in ipairs(names) do
    if n == want and not lastSeen[n] then
      lastSeen[n] = time()
      local k = T.Key()
      print("|cffffd14dLegwork:|r " .. n .. " is nearby. " .. (k and ("Press " .. k .. " to target it.") or "Click the target button by the card to target it."))
      if PlaySound and SOUNDKIT and SOUNDKIT.MAP_PING then pcall(PlaySound, SOUNDKIT.MAP_PING) end
      return n
    end
  end
end
