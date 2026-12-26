-- Legwork: ask in the game, read the answer in the game. The Ask tab, behind the orc icon. The question goes out as
-- one quick picture (Send.lua), your own Claude, ChatGPT or Gemini answers it with Legwork's tools, and the answer
-- comes in through the next helper addon (Live.lua). A plan that was made with it plays right away.
--
-- When is there something to load? The connector tells with sound files: an empty one doesn't play, a silent one
-- does, and the game reads them again from disk each time. Each question has two: "heard" and "answered". Two more
-- take turns every few seconds while your AI app is open. (That idea and Play() below follow Forever AI Companion,
-- MIT, (c) 2026 lucasmenares: see THIRD_PARTY.md.)
local ADDON, ns = ...
local C, UI, Set, Live, Send = ns.C, ns.UI, ns.Settings, ns.Live, ns.Send
local A = {}
ns.Chat = A

local L = "|cffffd14dLegwork:|r "
local SIG = "Interface\\AddOns\\Legwork_Inbox\\sig\\%s.wav"
A.SIGNALS, A.KEEP, A.LONGEST = 400, 20, 400
local W, H, PAD = 400, 380, 12
-- Seconds: how long to wait for "heard" before trying brighter, before giving up on pictures, and for an answer.
local AGAIN, LOST, LATE = 7, 18, 240
local SLOWLY = { 12, 25, 40, 60, 90, 130, 180, 235 } -- without sound: look at these times
local NEW = "|cffffb060New here: quit and start the game once, then ask.|r"
-- Who can answer. Auto: the AI whose app is open, or the first one that is ready.
local PICKS = { "auto", "claude", "chatgpt", "gemini" }
local NAMES = { claude = "Claude", chatgpt = "ChatGPT", gemini = "Gemini" }
local frame, tabs, state, last = nil, {}, { app = "unknown" }, {}

local function memo()
  LegworkDB = LegworkDB or {}
  if type(LegworkDB.talk) ~= "table" then LegworkDB.talk = {} end
  return LegworkDB.talk
end
function A.List()
  LegworkDB = LegworkDB or {}
  if type(LegworkDB.chats) ~= "table" then LegworkDB.chats = {} end
  local key = C.CharKey()
  if type(LegworkDB.chats[key]) ~= "table" then LegworkDB.chats[key] = {} end
  return LegworkDB.chats[key]
end
function A.Pending()
  for _, r in ipairs(A.List()) do if not r.a then return r end end
end
local function app() return ns.AppName and ns.AppName() or "Claude" end
function A.With() local w = memo().with; return NAMES[w] and w or "auto" end
-- Your pick goes along with the next question, and stays.
function A.Pick(w)
  local db = memo()
  db.with, db.tell = NAMES[w] and w or "auto", true
  A.Refresh()
end
function A.NextPick()
  local now = A.With()
  for i, w in ipairs(PICKS) do if w == now then return A.Pick(PICKS[i % #PICKS + 1]) end end
end
-- "the Claude app", or "your AI app" while the name isn't known yet.
local function the() local a = app(); return a:find("^your ") and a or "the " .. a .. " app" end
-- The name of the one who answers.
local function who()
  local pick, open = NAMES[A.With()], app()
  if pick then return pick end
  if open == "Codex" then return "ChatGPT" elseif open:find("Antigravity") then return "Gemini" end
  if open == "Claude" or open == "ChatGPT" or open == "Gemini" then return open end
  return memo().by or open
end
local function busy() return InCombatLockdown ~= nil and InCombatLockdown() and true or false end

-- ---------- sound files ----------
-- Which of these really play: calls back with a table. Some games say yes to an empty file, which then stops at
-- once, so where the game can tell, it is asked again a frame later.
local function Play(names, cb)
  local out, handles, wait = {}, {}, false
  local isPlaying = C_Sound and C_Sound.IsPlaying
  for _, name in ipairs(names) do
    local ok, will, handle = pcall(PlaySoundFile, SIG:format(name), "Master")
    if ok and will and isPlaying and handle then handles[name] = handle; wait = true
    else
      out[name] = ok and will and true or false
      if ok and will and handle and StopSound then pcall(StopSound, handle) end
    end
  end
  if not wait then return cb(out) end
  C_Timer.After(0.01, function()
    for name, handle in pairs(handles) do
      local ok, on = pcall(isPlaying, handle)
      out[name] = ok and on and true or false
      if StopSound then pcall(StopSound, handle) end
    end
    cb(out)
  end)
end
local function sig(i) return ("%03d"):format(i) end

-- ---------- asking ----------
local function save(r, text) LegworkDB.ask = { id = r.id, text = text } end
local function request(r) return { id = r.id, q = r.q, s = r.s, reset = r.reset, item = r.item, with = r.with } end

local function out(r, bright)
  local text = Send.Fitting(request(r))
  r.sent = GetTime()
  local ok = text and Send.Picture(text, bright, function(took)
    if not took then r.sent = GetTime() - LOST end -- no picture: say so at the next look
  end)
  if not ok then r.sent = GetTime() - LOST end
end

-- Asks it. True when the question is on its way.
function A.Ask(text, item)
  text = Send.Clean(text)
  local open = A.Pending()
  if text == "" or open and not open.stuck then return false end
  if open then A.Forget() end -- one that got nowhere makes room
  local db = memo()
  local s = tonumber(db.sig) or 1
  local reset = s + 1 > A.SIGNALS
  if reset then s = 1 end
  db.sig, db.n = s + 2, (db.n or 0) + 1
  local r = { id = ("%d-%d"):format(time(), db.n), q = text:sub(1, 600), t = time(), s = s, reset = reset or nil, try = 1, item = item, with = db.tell and A.With() or nil }
  local list = A.List()
  list[#list + 1] = r
  while #list > A.KEEP do table.remove(list, 1) end
  if db.way == "screen" then r.stuck = "way" else out(r) end
  A.Watch(); A.Refresh()
  return true
end

-- The same question with one loading screen: the way that always works. Only from a click.
function A.WithScreen()
  local r = A.Pending()
  if busy() then print(L .. "not in a fight. Try again after it."); return false end
  if r then
    save(r, Send.Message(request(r)))
    r.stuck, r.screen = nil, true
  end
  LegworkDB.ui = LegworkDB.ui or {}
  LegworkDB.ui.chat = true
  ns.Sync()
  return true
end
function A.Forget()
  local list = A.List()
  for i = #list, 1, -1 do if not list[i].a then table.remove(list, i) end end
  LegworkDB.ask = nil
  A.Refresh()
end

-- ---------- the answer ----------
-- The answers in an inbox, put with their questions. Returns the ones that are new.
function A.Read(box)
  local rows = type(box) == "table" and type(box.chat) == "table" and box.chat[C.CharKey()]
  local new = {}
  for _, a in ipairs(type(rows) == "table" and rows or {}) do
    if type(a) == "table" and a.id and type(a.a) == "string" then
      for _, r in ipairs(A.List()) do
        if r.id == a.id and not r.a then
          r.a, r.err, r.plan, r.at = a.a, a.err, a.plan, time()
          r.stuck, r.sent, r.heard = nil, nil, nil
          new[#new + 1] = r
          if LegworkDB.ask and LegworkDB.ask.id == r.id then LegworkDB.ask = nil end
          local db = memo()
          db.by = a.by or db.by
          if r.with == A.With() then db.tell = nil end -- told; a newer pick goes with the next question
          if a.with and not db.tell then db.with = NAMES[a.with] and a.with or "auto" end
          if not r.screen then db.way = nil end
          db.answers = (db.answers or 0) + 1
          db.took = r.at - r.t
        end
      end
    end
  end
  return new
end
-- [item:123] as a link you can point at. The second result: an item the game hasn't looked up yet.
function A.Links(text)
  local missing = false
  local s = tostring(text or ""):gsub("|", "/"):gsub("%[item:(%d+)[^%]]*%]", function(id)
    local get = (C_Item and C_Item.GetItemInfo) or GetItemInfo
    local ok, _, link = pcall(get, tonumber(id))
    if ok and type(link) == "string" then return link end
    missing = true
    if C_Item and C_Item.RequestLoadItemDataByID then pcall(C_Item.RequestLoadItemDataByID, tonumber(id)) end
    return "|cffffffff|Hitem:" .. id .. "|h[item " .. id .. "]|h|r"
  end)
  return s, missing
end
local function arrived(new)
  for _, r in ipairs(new) do
    if not A.IsShown() then
      for line in (A.Links(r.a) .. "\n"):gmatch("(.-)\n") do if line ~= "" then print(L .. line) end end
    end
  end
  if ns.Journal and #new > 0 then ns.Journal.Add("talk", { n = #new, err = new[1].err }) end
end

-- Loads the next helper addon and shows what is in it. True when the answer was there.
function A.Fetch()
  if busy() then state.waits = true; A.Refresh(); return false end
  state.waits = nil
  local box = Live.Fetch()
  if not box then return false end
  local new = A.Read(box)
  local applied = Live.Take(box, true)
  local r = new[#new]
  if r and not applied then r.apply = true end -- a setting or an addon changed: that needs the loading screen
  arrived(new)
  A.Refresh()
  return #new > 0
end

-- ---------- looking ----------
local ticking = false
local function look()
  local r = A.Pending()
  if not r or r.stuck then return end
  if not r.sent then r.sent, r.try = GetTime(), 9 end -- after a loading screen: the question is already out
  local names = { "here", sig(r.s), sig(r.s + 1) }
  Play(names, function(on)
    if A.Pending() ~= r then return end
    local gone = GetTime() - r.sent
    if not on.here then
      -- No sound, so no telling: look every now and then.
      state.sound = false
      if gone > AGAIN and not memo().answers and (not GetCVar or GetCVar("Sound_EnableAllSound") ~= "0") then r.stuck = "new"; A.Refresh(); return end
      local i = (r.looks or 0) + 1
      if SLOWLY[i] and gone >= SLOWLY[i] then r.looks = i; if A.Fetch() then return end end
      if gone >= LATE then r.stuck = "late" end
    else
      state.sound = true
      if on[names[3]] then
        if not A.Fetch() and not state.waits then
          r.tries = (r.tries or 0) + 1
          if r.tries >= 4 then r.stuck = "load" end
        end
      elseif on[names[2]] then
        if not r.heard then r.heard = GetTime(); memo().heard = (memo().heard or 0) + 1 end
        if GetTime() - r.heard > LATE then r.stuck = "late" end
      elseif r.try == 1 and gone > AGAIN then
        r.try = 2; out(r, true)
      elseif gone > LOST then
        if r.try ~= 9 or gone > LATE then
          r.stuck = "lost"
          if state.app == "open" then local db = memo(); db.lost = (db.lost or 0) + 1 end
        end
      end
    end
    A.Refresh()
  end)
end
-- Is the AI app open? It switches on one file a minute, by this computer's clock. (The game keeps a sound it has played
-- once, so the same file can't say yes and later no.)
local UPS = 240
local function up(minute) return ("up%03d"):format(minute % UPS) end
local function beat()
  if not A.IsShown() then return end
  local m = math.floor(time() / 60)
  if state.up == m then return end -- known for this minute
  local new, old = up(m), up(m - 1)
  Play({ "here", new, old }, function(on)
    local was = state.app
    if not on.here then state.app = "unseen"
    elseif on[new] then state.app, state.up, state.misses = "open", m, nil
    elseif on[old] then state.app, state.misses = "open", nil
    else
      state.misses = (state.misses or 0) + 1
      if state.misses >= 3 then state.app = "closed" end
    end
    if state.app ~= was then A.Refresh() end
  end)
end
A.Beat = beat
function A.Watch()
  if ticking then return end
  ticking = true
  local n = 0
  local function step()
    if not (A.Pending() or A.IsShown()) then ticking = false; state.up, state.misses = nil, nil; return end
    C_Timer.After(1, step)
    n = n + 1
    look()
    if n % 2 == 0 then beat() end
  end
  C_Timer.After(1, step)
end
A.Look = look

-- What stands under the last question while there is no answer yet, and the button that goes with it.
function A.Status()
  local r = A.Pending()
  if not r then
    if state.app == "open" then return "|cff70d070Ready. " .. who():gsub("^%l", string.upper) .. " answers.|r" end
    if state.app == "closed" then return "|cffffb060Open " .. the() .. " on this computer to get answers.|r" end
    if state.app == "unseen" then
      local on = GetCVar and GetCVar("Sound_EnableAllSound")
      if on ~= "0" and not memo().answers then return NEW end
      return "Sound is off, so answers take a little longer."
    end
    return ""
  end
  if state.waits then return "Your answer is here. It shows after the fight." end
  if r.stuck == "new" then return NEW, "Try again" end
  if r.stuck == "way" then return "This question goes with one loading screen.", "Send it" end
  if r.stuck == "lost" then
    if state.app == "closed" then return "|cffffb060Open " .. the() .. " on this computer, then try again.|r", "Try again" end
    return "|cffffb060Not heard.|r One loading screen gets it there.", "Send with a loading screen"
  end
  if r.stuck == "load" then return "Your answer is ready. One loading screen shows it.", "Show it" end
  if r.stuck == "late" then return "No answer after a few minutes.", "Try again" end
  if r.heard or r.try == 9 then return ("%s is working on it... %ds"):format(who():gsub("^%l", string.upper), math.max(0, time() - r.t)) end
  return "Sending..."
end
-- That button.
function A.Press()
  local r = A.Pending()
  if not r then return end
  if r.stuck == "way" or r.stuck == "load" or r.stuck == "lost" and state.app ~= "closed" then
    if r.stuck == "lost" and (memo().lost or 0) >= 2 then memo().way = "screen" end -- twice with the app open: not on this computer
    return A.WithScreen()
  end
  -- Again, as a new question: the old one may still be answered, and then it simply isn't shown twice.
  local q, item = r.q, r.item
  A.Forget()
  A.Ask(q, item)
end

-- ---------- the window ----------
-- The last item you pointed at, for "Is this better?".
function A.SawItem(link)
  if type(link) ~= "string" or C.Secret(link) then return end
  local id = tonumber(link:match("item:(%d+)"))
  if not id then return end
  local info = GetItemInfoInstant or C_Item and C_Item.GetItemInfoInstant
  local _, slot
  if info then _, _, _, slot = info(id) end
  if slot == "" or slot == "INVTYPE_NON_EQUIP_IGNORE" or slot == "INVTYPE_NON_EQUIP" then return end -- food, reagents: nothing to compare
  local name = C.LinkName(link)
  if name and name ~= "" then last.item, last.at = { id = id, name = name }, GetTime() end
end
function A.LastItem() return last.item and GetTime() - last.at < 180 and last.item or nil end

-- The last answer names a spot, and there is no guide to it yet: one click makes one.
function A.Spot()
  local list = A.List()
  local r = list[#list]
  return r ~= nil and r.a ~= nil and not r.err and not r.plan and r.a:find("%(%d+%.?%d*, ?%d+%.?%d*%)") ~= nil
end
function A.Chips()
  local item = A.LastItem()
  local inside = IsInInstance ~= nil and IsInInstance() and true or false
  return {
    A.Spot() and { "Take me there", "Take me there: put the way to what you just told me in my guide." }
      or inside and { "This dungeon", "Brief me on this dungeon: my quests here, the bosses in order and the drops I want." }
      or { "What next?", "What should I do next?" },
    item and { "Is it better?", ("Is %s better than what I have on?"):format(item.name), item = item, help = item.name }
      or { "My best upgrade", "What is my best gear upgrade I can realistically get now?" },
    { "How did I do?", "How did my last dungeon run go? One thing to change." },
  }
end

local function render()
  local list, missing = A.List(), false
  frame.log:Clear()
  if #list == 0 then
    frame.empty:Show()
  else frame.empty:Hide() end
  local newest; for _, r in ipairs(list) do if r.plan then newest = r end end -- where its guide is now
  for _, r in ipairs(list) do
    frame.log:AddMessage("|cffffd14dYou:|r " .. r.q, 0.95, 0.93, 0.88)
    if r.a then
      local text, m = A.Links(r.a)
      missing = missing or m
      for line in (text .. "\n"):gmatch("(.-)\n") do
        if line ~= "" then if r.err then frame.log:AddMessage(line, 1, 0.69, 0.38) else frame.log:AddMessage(line, 0.8, 0.88, 1) end end
      end
      if r.plan and r == newest then frame.log:AddMessage(ns.Showing(ns.Plan.Active()) and "In your guide now, with the arrow." or "Saved on the Guides tab: click it there to play it.", 0.44, 0.82, 0.44) end
      frame.log:AddMessage(" ")
    end
  end
  frame.log:ScrollToBottom()
  if missing and (state.asks or 0) < 6 then
    state.asks = (state.asks or 0) + 1
    C_Timer.After(1, function() if A.IsShown() then frame.drawn = nil; A.Refresh() end end)
  elseif not missing then state.asks = nil end
end
function A.Refresh()
  if not A.IsShown() then return end
  local list = A.List()
  local l = list[#list]
  local key = ("%d %s %s"):format(#list, l and l.id or "", l and l.a and "a" or "")
  if frame.drawn ~= key then frame.drawn = key; render() end
  ns.Window.Light(frame, tabs, "ask")
  frame.who:SetText("Ask anything about your character, your quests or your gear.")
  frame.pick:SetLabel("AI: " .. (NAMES[A.With()] or "Auto"))
  local text, press = A.Status()
  local apply = l and l.apply
  if not A.Pending() and apply then text, press = "Something changed that needs one loading screen.", "Do it now" end
  frame.status:SetText(text)
  frame.press:SetShown(press ~= nil)
  if press then frame.press:SetLabel(press) end
  frame.status:ClearAllPoints(); frame.status:SetPoint("BOTTOMLEFT", PAD, 72)
  if press then frame.status:SetPoint("RIGHT", frame.press, "LEFT", -6, 0) else frame.status:SetPoint("RIGHT", frame, "RIGHT", -PAD, 0) end
  local open = A.Pending()
  local pending = open ~= nil and not open.stuck
  frame.send:SetEnabled(not pending)
  for i, c in ipairs(A.Chips()) do
    local b = frame.chips[i]
    b.chip = c
    b:SetLabel(c[1]); b:SetWidth((W - 2 * PAD - 12) / 3)
    b:SetEnabled(not pending)
  end
end

local function submit()
  local text = frame.box:GetText()
  local item = tonumber(tostring(text):match("|Hitem:(%d+)"))
  if A.Ask(text, item and { id = item, name = tostring(text):match("|h%[(.-)%]|h") or "" } or A.LastItem()) then
    frame.box:SetText("")
    frame.box:ClearFocus() -- so you can walk on
  end
end

function A.Build()
  if frame then return frame end
  local K = UI.COLORS
  frame = CreateFrame("Frame", "LegworkChat", UIParent)
  frame:SetSize(W, H)
  frame:SetFrameStrata("HIGH")
  tabs = ns.Window.Top(frame, function() A.Hide() end)
  if UISpecialFrames then table.insert(UISpecialFrames, "LegworkChat") end -- Escape closes it
  frame.on = UI.Button(frame, "What's on", function() A.Hide(); ns.Choose.Answered(); ns.Choose.Show() end, "Which windows and helpers you want on your screen.")
  frame.on:SetPoint("RIGHT", frame.close, "LEFT", -6, 0)
  frame.pick = UI.Button(frame, "AI: Auto", A.NextPick, "Who answers here: click for the next one. Auto takes the AI whose app is open. Each one uses your own account or plan, never a paid key.")
  frame.pick:SetPoint("RIGHT", frame.on, "LEFT", -6, 0)

  frame.log = CreateFrame("ScrollingMessageFrame", nil, frame)
  frame.log:SetPoint("TOPLEFT", PAD, -84); frame.log:SetPoint("BOTTOMRIGHT", -PAD, 92)
  frame.log:SetFontObject("GameFontHighlight"); frame.log:SetJustifyH("LEFT")
  frame.log:SetFading(false); frame.log:SetMaxLines(400); frame.log:SetHyperlinksEnabled(true); frame.log:SetSpacing(2)
  frame.log:EnableMouseWheel(true)
  frame.log:SetScript("OnMouseWheel", function(self, d) if d > 0 then self:ScrollUp(); self:ScrollUp() else self:ScrollDown(); self:ScrollDown() end end)
  frame.log:SetScript("OnHyperlinkEnter", function(self, link) GameTooltip:SetOwner(self, "ANCHOR_CURSOR"); pcall(GameTooltip.SetHyperlink, GameTooltip, link); GameTooltip:Show() end)
  frame.log:SetScript("OnHyperlinkLeave", function() GameTooltip:Hide() end)
  frame.log:SetScript("OnHyperlinkClick", function(_, link, text, button) if SetItemRef then SetItemRef(link, text, button) end end)

  frame.empty = UI.Font(frame, "GameFontHighlight", { 0.75, 0.73, 0.68 })
  frame.empty:SetPoint("TOPLEFT", PAD, -90); frame.empty:SetPoint("RIGHT", frame, "RIGHT", -PAD, 0); frame.empty:SetSpacing(3)
  frame.empty:SetText("What to do next, whether an item is better, how to get a key: type it below, or start with a button.\n\nShift-click an item to put it in your question. A route goes straight into your guide.")
  frame.status = UI.Font(frame, "GameFontHighlightSmall", { 0.75, 0.73, 0.68 })
  frame.status:SetPoint("BOTTOMLEFT", PAD, 72); frame.status:SetPoint("RIGHT", frame, "RIGHT", -PAD, 0); frame.status:SetWordWrap(false)
  frame.press = UI.Button(frame, "Try again", function()
    local list = A.List()
    local l = list[#list]
    if not A.Pending() and l and l.apply then l.apply = nil; A.WithScreen() else A.Press() end
  end, nil, 20)
  frame.press:SetPoint("BOTTOMRIGHT", -PAD, 68); frame.press:Hide()

  frame.chips = {}
  for i = 1, 3 do
    local b = UI.Button(frame, "...", function(self) local c = self.chip; if c then A.Ask(c[2], c.item) end end, nil, 20)
    b:SetPoint("BOTTOMLEFT", PAD + (i - 1) * ((W - 2 * PAD - 12) / 3 + 6), 42)
    b:SetScript("OnEnter", function(self) if self.chip then UI.Tip(self, { self.chip.help or self.chip[1], { self.chip[2], 1, 1, 1 } }, "ANCHOR_BOTTOMRIGHT") end end)
    b:SetScript("OnLeave", function() GameTooltip:Hide() end)
    frame.chips[i] = b
  end

  local box = CreateFrame("EditBox", nil, frame)
  frame.box = box
  box:SetPoint("BOTTOMLEFT", PAD, 11); box:SetSize(W - 2 * PAD - 58, 24)
  box:SetFontObject("ChatFontNormal"); box:SetAutoFocus(false); box:SetTextInsets(6, 6, 0, 0)
  box:SetMaxLetters(A.LONGEST)
  local bg = box:CreateTexture(nil, "BACKGROUND"); bg:SetAllPoints(); bg:SetColorTexture(0, 0, 0, 0.5)
  UI.Outline(box, { 0.45, 0.4, 0.28, 0.9 })
  box:SetScript("OnEnterPressed", submit)
  box:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
  frame.send = UI.Button(frame, "Ask", submit, nil, 24)
  frame.send:SetPoint("BOTTOMRIGHT", -PAD, 11); frame.send:SetWidth(52)
  frame:SetScript("OnShow", function() A.Watch() end)
  frame:Hide()
  return frame
end
function A.Show(focus)
  A.Build()
  ns.Window.Hide()
  if not frame:IsShown() then ns.Window.Place(frame) end
  frame:Show(); frame.drawn = nil
  A.Watch(); A.Refresh()
  if focus then frame.box:SetFocus() end
end
function A.Hide() if frame then frame:Hide() end end
function A.IsShown() return frame ~= nil and frame:IsShown() and true or false end
function A.Toggle() if A.IsShown() then A.Hide() else A.Show(true) end end
function A.Frame() return frame end
function LegworkChat_Toggle() if Set.On("talk") then A.Toggle() else ns.Window.Toggle() end end
_G.BINDING_NAME_LEGWORK_ASK = "Ask Legwork"

-- Shift-click puts an item in the question; pointing at one makes it "it".
local function insert(link)
  if frame and frame.box:HasFocus() and type(link) == "string" and state.link ~= link then
    state.link = link; C_Timer.After(0, function() state.link = nil end) -- two hooks can see the same click
    frame.box:Insert(link)
  end
end
function A.Hooks()
  if A.hooked or not hooksecurefunc then return end
  A.hooked = true
  if ChatEdit_InsertLink then hooksecurefunc("ChatEdit_InsertLink", insert) end
  if type(ChatFrameUtil) == "table" and ChatFrameUtil.InsertLink then hooksecurefunc(ChatFrameUtil, "InsertLink", insert) end
  local function seen(tip)
    if tip ~= GameTooltip or not tip.GetItem then return end
    local ok, _, link = pcall(tip.GetItem, tip)
    if ok then A.SawItem(link) end
  end
  if TooltipDataProcessor and TooltipDataProcessor.AddTooltipPostCall and Enum and Enum.TooltipDataType and Enum.TooltipDataType.Item then
    TooltipDataProcessor.AddTooltipPostCall(Enum.TooltipDataType.Item, seen)
  elseif GameTooltip and GameTooltip.HookScript then pcall(GameTooltip.HookScript, GameTooltip, "OnTooltipSetItem", seen) end
end

-- After a loading screen: answers that came with it, and a question that is still out.
function A.Login()
  A.Hooks()
  for _, r in ipairs(A.List()) do r.sent, r.heard, r.tries, r.looks = nil, nil, nil, nil; if r.stuck == "load" then r.stuck = nil end end
  local new = A.Read(_G.Legwork_Inbox)
  local p = A.Pending()
  if p and time() - (p.t or 0) > 900 then A.Forget(); p = nil end
  local ui = LegworkDB.ui or {}
  local open = ui.chat
  ui.chat = nil
  if open and Set.On("talk") then A.Show() else arrived(new) end
  if p then A.Watch() end
end
