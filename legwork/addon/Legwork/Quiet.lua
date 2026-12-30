-- Legwork: a quiet login. Most addons open a "What's new" window after every update, a welcome or setup window
-- at their first start, and some ask a question each time you log in. With twenty addons that keep themselves
-- up to date, that is a pile of windows on every login. Legwork's own Setup tab is the setup, so it puts the
-- others away. Switch "quiet", a tick on the Setup tab.
--
--   Windows    the ones Escape closes (the game's own list, UISpecialFrames) that another addon made and whose
--              name says what they are: what's new, welcome, setup, tour, notice. Closed the way Escape does it.
--   Questions  the small question boxes other addons open in the first two minutes. They are closed, which is
--              no answer: Legwork never presses a button in them.
--
-- Never touched: anything the game itself opens, anything of Legwork's, anything right after you clicked or
-- typed a command, and anything that opens a second time. The Setup tab shows what was put away.
local ADDON, ns = ...
local C, Set = ns.C, ns.Settings
local Q = {}
ns.Quiet = Q

Q.QUESTIONS = 120 -- seconds after a login or loading screen of the interface in which questions are put away
Q.YOURS = 1.5     -- a window that opens this soon after your click or command is one you asked for
local FAST, SLOW = 0.25, 2 -- how often it looks: during those two minutes, and after them

local began, touched, up = 0, -1e9, {} -- when the interface loaded, your last click, windows open at the last look
local put, once = {}, {}               -- what was put away, and what already had its turn
local named = {}                       -- window name -> does it say it's one of these

local function now() return GetTime and GetTime() or 0 end
local function yours(slack) return now() - touched <= Q.YOURS + (slack or 0) end

-- ---------- which windows ----------
local WORDS = { "welcome", "whatsnew", "whats_new", "whatnew", "newswindow", "newsframe", "changelog", "changeslog", "patchnotes", "releasenotes",
  "firstrun", "firsttime", "firststart", "onboard", "wizard", "installframe", "installer", "splash", "intro", "tutorial", "notice" }
-- "Tour" and "News" only as words of their own: not Tournament, not Newsletterbox.
local ENDS = { "Tour$", "Tour%u", "News$", "News%u" }
function Q.Named(name)
  local low = name:lower()
  for _, w in ipairs(WORDS) do if low:find(w, 1, true) then return true end end
  for _, p in ipairs(ENDS) do if name:find(p) then return true end end
  return false
end
-- Which addon made it: the game keeps that itself. Nil for the game's own and for Legwork's.
local function owner(t, key)
  if not issecurevariable then return nil end
  local ok, secure, by = pcall(issecurevariable, t, key)
  if not ok or secure or type(by) ~= "string" or by == "" then return nil end
  if by:find("^Legwork") or by:find("^Blizzard") then return nil end
  return by
end
Q.Owner = owner

local function watched(n)
  if type(n) ~= "string" then return false end
  if named[n] == nil then named[n] = not n:find("^Legwork") and Q.Named(n) end
  return named[n]
end
local function open(f) return type(f) == "table" and f.IsShown and f:IsShown() and (not f.IsVisible or f:IsVisible()) and true or false end
local function big(f) return (f.GetWidth and f:GetWidth() or 0) >= 200 and (f.GetHeight and f:GetHeight() or 0) >= 80 end
local function title(folder)
  local get = (C_AddOns and C_AddOns.GetAddOnMetadata) or GetAddOnMetadata
  local ok, t = false, nil
  if get then ok, t = pcall(get, folder, "Title") end
  t = ok and type(t) == "string" and t:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", ""):gsub("|T.-|t", ""):gsub("^%s+", ""):gsub("%s+$", "") or ""
  return t ~= "" and t or folder
end

-- OneForAll's windows are its own to handle: Legwork presses Escape, so to say, and only when that closes
-- nothing else.
local function escape(name)
  if not CloseSpecialWindows then return false end
  local ours = {} -- Legwork's own open window comes straight back
  for _, n in ipairs(UISpecialFrames) do
    if n ~= name and open(_G[n]) then
      if n ~= "LegworkChoose" and n ~= "LegworkWindow" and n ~= "LegworkChat" then return false end
      ours[#ours + 1] = _G[n]
    end
  end
  pcall(CloseSpecialWindows)
  for _, f in ipairs(ours) do f:Show() end
  return not open(_G[name])
end

local function windows(slack)
  local list = {} -- a copy: hiding one can change the game's list
  for _, n in ipairs(type(UISpecialFrames) == "table" and UISpecialFrames or {}) do if watched(n) then list[#list + 1] = n end end
  for _, name in ipairs(list) do
    local f = _G[name]
    if not open(f) then up[name] = nil
    elseif not up[name] then
      local by = big(f) and owner(_G, name)
      if not by or once[name] or yours(slack) then up[name] = true -- it stays, until it's closed
      elseif not (InCombatLockdown and InCombatLockdown() and f.IsProtected and f:IsProtected()) then
        local ofa = by:find("^OneForAll") ~= nil
        local gone
        if ofa then gone = escape(name) else gone = pcall(f.Hide, f) and not open(f) end
        if gone then
          once[name] = true
          put[#put + 1] = { from = title(by), frame = not ofa and name or nil }
        end
      end
    end
  end
end

-- ---------- questions ----------
local function question(which, a, b, data)
  if not Set.On("quiet") or now() - began > Q.QUESTIONS or yours() or once[which] then return end
  local by = type(StaticPopupDialogs) == "table" and StaticPopupDialogs[which] and owner(StaticPopupDialogs, which)
  if not by then return end
  -- A moment later: the addon may still be filling it in.
  C_Timer.After(0, function()
    if once[which] or yours() or not (StaticPopup_Visible and StaticPopup_Visible(which)) then return end
    once[which] = true
    pcall(StaticPopup_Hide, which)
    if not StaticPopup_Visible(which) then put[#put + 1] = { from = title(by), which = which, a = a, b = b, data = data } end
  end)
end

-- ---------- what was put away ----------
function Q.List()
  local out = {}
  for _, p in ipairs(put) do if p.frame or p.which then out[#out + 1] = p end end
  return out
end
-- From a click on the Setup tab: the oldest one after all. It stays until the player closes it.
function Q.Again()
  local p = Q.List()[1]
  if not p then return false end
  for i, x in ipairs(put) do if x == p then table.remove(put, i); break end end
  touched = now()
  if ns.Choose then ns.Choose.Hide() end
  if p.frame then
    up[p.frame] = true
    pcall(_G[p.frame].Show, _G[p.frame])
  else
    pcall(StaticPopup_Show, p.which, p.a, p.b, p.data)
  end
  return true
end

-- ---------- PathLab ----------
-- PathLab's first setup window has no name, so it can't be seen from outside. PathLab opens it as long as two
-- numbers in its options say that it's due; Legwork says it was done, and puts the numbers back when the player
-- unticks this. PathLab's settings themselves are left as they are.
local DONE = 99
function Q.Pathlab()
  local o = _G.PathlabOptions
  if type(o) ~= "table" or C.AddonState("Pathlab") ~= "loaded" then return false end
  LegworkDB.quiet = type(LegworkDB.quiet) == "table" and LegworkDB.quiet or {}
  local q = LegworkDB.quiet
  if Set.On("quiet") then
    if (tonumber(o.setupForm) or 0) < 1 or (tonumber(o.featureForm) or 0) < DONE then
      q.pathlab = q.pathlab or { setup = tonumber(o.setupForm) or 0, feature = tonumber(o.featureForm) or 0 }
      o.setupForm, o.featureForm = math.max(tonumber(o.setupForm) or 0, 1), DONE
    end
  elseif type(q.pathlab) == "table" then
    o.setupForm, o.featureForm = q.pathlab.setup, q.pathlab.feature
    q.pathlab = nil
  end
  return true
end

-- ---------- running ----------
function Q.Look(slack)
  if Set.On("quiet") then windows(slack) end
end
local waited = 0
local function tick(_, passed)
  waited = waited + (passed or 0)
  if waited < (now() - began <= Q.QUESTIONS and FAST or SLOW) then return end
  local slack = waited
  waited = 0
  pcall(Q.Look, slack)
end
function Q.Touched() touched = now() end
-- A click on the world (turning the camera, walking, fighting) opens no addon's window; a click on anything else may.
local function clicked()
  local over
  if GetMouseFoci then over = (GetMouseFoci() or {})[1] elseif GetMouseFocus then over = GetMouseFocus() end
  if over ~= nil and over ~= WorldFrame then Q.Touched() end
end
function Q.Login()
  began = now()
  pcall(Q.Pathlab)
  C_Timer.After(1, function() pcall(Q.Pathlab) end)
  if hooksecurefunc and StaticPopup_Show then hooksecurefunc("StaticPopup_Show", question) end
  -- A command you typed counts as asking for it, too.
  local box = _G.ChatFrame1EditBox
  if box and box.HookScript then pcall(box.HookScript, box, "OnEnterPressed", Q.Touched) end
  local f = CreateFrame("Frame")
  pcall(f.RegisterEvent, f, "GLOBAL_MOUSE_DOWN")
  f:SetScript("OnEvent", function() pcall(clicked) end)
  f:SetScript("OnUpdate", tick)
  Q.driver = f
end
