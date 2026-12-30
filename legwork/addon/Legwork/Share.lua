-- Legwork: the notice about your play log. When there is a place for play logs, Legwork says once, in plain
-- words, that yours goes to its maker, what is in it and what isn't. Nothing is sent before this has been on
-- your screen and closed. What is kept at all is the switch "Keep a play log" in Settings.
-- The addon itself sends nothing: the connector on this computer does (connector/src/logbook.mjs).
local ADDON, ns = ...
local UI = ns.UI
local Sh = {}
ns.Share = Sh

local frame

local function memo()
  LegworkDB = LegworkDB or {}
  LegworkDB.share = type(LegworkDB.share) == "table" and LegworkDB.share or {}
  return LegworkDB.share
end
function Sh.Open() -- is there a place for logs? The connector says so.
  local lw = _G.Legwork_Inbox and _G.Legwork_Inbox.legwork
  return type(lw) == "table" and lw.logbook == true
end
function Sh.Seen() return memo().seen ~= nil end

Sh.TEXT = "To make Legwork better, your play log now goes to its maker, now and then by itself. That includes what it already kept on this computer.\n\n"
  .. "|cffffd14dSent:|r your class, race, faction, level and versions, the goals and steps of your guides and how and when they went, bosses killed, which Legwork tools were used, your own notes, and errors.\n\n"
  .. "|cffffd14dNever sent:|r your character's name and realm, chat, questions to your AI, gear, bags, gold or combat logs."

function Sh.Build()
  if frame then return frame end
  frame = CreateFrame("Frame", "LegworkShare", UIParent)
  frame:SetSize(430, 262); frame:SetPoint("CENTER", 0, 80)
  frame:SetFrameStrata("DIALOG"); frame:SetClampedToScreen(true); frame:EnableMouse(true)
  UI.Skin(frame)
  if UISpecialFrames then table.insert(UISpecialFrames, "LegworkShare") end
  frame.title = UI.Font(frame, "GameFontNormalLarge", UI.COLORS.GOLD)
  frame.title:SetPoint("TOPLEFT", 16, -14); frame.title:SetText("Legwork now sends your play log")
  frame.text = UI.Font(frame, "GameFontHighlight", UI.COLORS.WHITE)
  frame.text:SetPoint("TOPLEFT", 16, -44); frame.text:SetPoint("RIGHT", frame, "RIGHT", -16, 0); frame.text:SetWordWrap(true)
  frame.text:SetText(Sh.TEXT)
  frame.ok = UI.Button(frame, "OK", function() frame:Hide() end, nil, 26)
  frame.ok:SetWidth(140); frame.ok:SetPoint("BOTTOM", 0, 14)
  -- Closed by the button or by Escape: it was read. A loading screen doesn't count.
  frame:SetScript("OnHide", function(self) if self.lwUp and not self:IsShown() then self.lwUp = nil; memo().seen = time() end end)
  frame:Hide()
  return frame
end
function Sh.Frame() return frame end
function Sh.IsShown() return frame ~= nil and frame:IsShown() and true or false end

-- At a quiet moment, once per login, until it has been closed. Never over another question or window.
local asked = false
function Sh.Tell()
  if asked or Sh.Seen() or not Sh.Open() then return false end
  if (InCombatLockdown and InCombatLockdown()) or (IsInInstance and (IsInInstance())) then return false end
  if ns.Window.IsShown() or ns.Chat.IsShown() or ns.Choose.IsShown() or ns.Choose.Others() then return false end
  local c = LegworkDB.choose or {}
  if not c.shown and (c.opened or 0) < ns.Choose.TIMES then return false end -- first: what do you want on?
  asked = true
  Sh.Build():Show()
  frame.lwUp = true
  return true
end
