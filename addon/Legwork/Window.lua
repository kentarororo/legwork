-- Legwork: the Legwork window. Opens from the Menu button on the card, the minimap button,
-- /lw menu or a key. Tabs: Ask, Plans, Gear, Dungeon, Gold, Settings.
-- The game can't reach the AI app, so asking works by Sync: the question is saved with your
-- character and the connector (running inside the AI app) answers it: the Gear, Gold and Dungeon
-- buttons by itself, typed questions through Claude Code or an API key. The answer comes back in the
-- inbox and shows here after the next loading screen, which Legwork does by itself.
local ADDON, ns = ...
local C, P, UI, Set = ns.C, ns.Plan, ns.UI, ns.Settings
local Win = {}
ns.Window = Win

local W, H, PAD, ROWS, ROW_H = 500, 446, 12, 12, 22
local TABS = { { id = "ask", label = "Ask" }, { id = "plans", label = "Plans" }, { id = "gear", label = "Gear" },
  { id = "dungeon", label = "Dungeon" }, { id = "gold", label = "Gold" }, { id = "settings", label = "Settings" } }
local MAX_QUESTION = 240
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

-- Is the AI app open on this computer, with the connector answering? The connector writes a heartbeat
-- (alive) every minute and clears auto when the app quits; a heartbeat older than a few minutes at this
-- load means the app was closed without saying so. Connectors before 0.12 have no heartbeat.
function ns.AppOpen()
  local lw = _G.Legwork_Inbox and _G.Legwork_Inbox.legwork
  if not lw or type(lw.auto) ~= "table" then return false end
  if tonumber(lw.alive) then return loadedAt - tonumber(lw.alive) <= 180 end
  return true
end

-- Is the connector answering in game? It says so in the inbox: auto = {via, secs} when typed
-- questions get answered too, {buttons = true} when only the buttons do (no Claude Code or API key).
function ns.Answering()
  local lw = _G.Legwork_Inbox and _G.Legwork_Inbox.legwork
  if Set.On("autoanswer") and ns.AppOpen() then return lw.auto end
end
function ns.Auto()
  local a = ns.Answering()
  if a and a.via then return a end
end

-- An ask nobody answered in this long is dropped, so the card never waits forever.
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

local function answers()
  local inbox = _G.Legwork_Inbox
  local a = inbox and inbox.answers and inbox.answers[C.CharKey()]
  return type(a) == "table" and a or {}
end

-- Is a button ask still waiting for its answer? (asked after the last report of that kind)
function Win.Pending(kind)
  local a = asks()[kind]
  if not a or not a.t then return nil end
  local answered = (report(kind) or {}).t or 0
  if kind == "next" then answered = math.max(answered, (P.Plans()[1] or {}).created or 0) end
  if kind == "upnext" then answered = math.max(answered, (P.Find("up-next") or {}).created or 0) end
  if answered >= (a.t or 0) then return nil end
  if time() - a.t > STALE then return nil end
  return a
end

-- Line up next failed (nothing to suggest from here): the connector's reason, if it's newer than the plan.
function Win.UpNextError()
  local r = report("upnext")
  if r and r.err and (r.t or 0) > ((P.Find("up-next") or {}).created or 0) then return r end
end

-- Why the connector couldn't answer a question by itself, if it couldn't.
local function autoNote(qt)
  local inbox = _G.Legwork_Inbox
  local n = inbox and inbox.autoNote and inbox.autoNote[C.CharKey()]
  if type(n) == "table" and (not qt or n.qt == qt) then return n end
end

local function answerFor(q)
  for _, a in ipairs(answers()) do if a.qt == q.t then return a end end
end

-- The newest typed question without a reply.
function Win.ChatPending()
  local list = asks().chat or {}
  local q = list[#list]
  if q and not answerFor(q) and time() - (q.t or 0) <= STALE then return q end
end

local function leaveOpen(tab) LegworkDB.ui = LegworkDB.ui or {}; LegworkDB.ui.reopen = tab end



-- ---------- loading the reply by itself ----------
-- The reply can only reach the game at a loading screen. When the connector answers by itself, Legwork
-- reloads once the reply should be ready (never in combat, in a dungeon or while you type), up to 3 times.
local TAB_OF_ASK = { gear = true, dungeon = true, gold = true, next = true, upnext = true }
-- Waits for every ask that has gone out, not just the last one: questions are answered one at a time.
local function stillWaiting(al)
  for _, q in ipairs(asks().chat or {}) do
    if q.t < loadedAt and not answerFor(q) and not autoNote(q.t) and time() - q.t <= STALE then return true end
  end
  for kind in pairs(TAB_OF_ASK) do local p = Win.Pending(kind); if p and p.t < loadedAt then return true end end
  return false
end

local function busy()
  if InCombatLockdown and InCombatLockdown() then return true end
  if IsInInstance and IsInInstance() then return true end
  local f = GetCurrentKeyBoardFocus and GetCurrentKeyBoardFocus()
  if f then
    local mine = chat and chat.input and chat.input.edit
    if f ~= mine or ((mine:GetText() or ""):match("%S")) then return true end
  end
  return false
end

local function tryLoad(tries)
  local al = LegworkDB.ui and LegworkDB.ui.autoload
  if not al then return end
  if busy() then
    -- In a dungeon, wait as long as the run takes; otherwise give up after 10 minutes of being busy.
    if tries < 60 or (IsInInstance and IsInInstance()) then C_Timer.After(10, function() tryLoad(tries + 1) end) end
    return
  end
  if al.later then
    -- Held during a run or a fight: this reload sends it, and the wait for the reply starts now.
    al.later, al.n, al.sent, al.at = nil, 0, time(), time() + (al.wait or 8)
  else
    al.n = (al.n or 0) + 1
  end
  LegworkDB.ui.reopen = al.kind == "chat" and "ask" or ((al.kind == "next" or al.kind == "upnext") and "plans") or al.kind
  ns.Sync()
end
Win.TryLoad = tryLoad

-- Called when a question or button ask has just been saved (before its Sync).
function Win.ArmLoad(kind, t)
  local auto = ns.Answering()
  if not auto or not Set.On("autoload") then return end
  if kind == "chat" and not auto.via then return end
  LegworkDB.ui = LegworkDB.ui or {}
  local secs = tonumber(auto.secs) or 50
  local wait = (kind == "chat" or kind == "next") and math.max(20, secs + 10) or 8
  LegworkDB.ui.autoload = { kind = kind, t = t, n = 0, at = t + wait, wait = wait }
end

-- After each login or reload: is a reply still on its way? Then wait for it.
function Win.ResumeLoad()
  local ui = LegworkDB.ui
  local al = ui and ui.autoload
  if not al then return end
  if not stillWaiting(al) then
    ui.autoload = nil
    if (al.n or 0) > 0 then ns.Notice(al.kind == "chat" and "Reply loaded." or "Done.") end
    return
  end
  local note = al.kind == "chat" and autoNote(al.t)
  if note or (al.n or 0) >= 4 or time() - (al.sent or al.t or 0) > STALE or not ns.Answering() then
    ui.autoload = nil
    if not note and (al.n or 0) > 0 then
      if ns.AppOpen() then print(("|cffffd14dLegwork:|r %s is still working on it. Press Sync in a minute to check."):format(ns.AppName()))
      else print(("|cffffd14dLegwork:|r no answer yet. Is %s open on this computer?"):format(ns.AppName())) end
    end
    return
  end
  local wait = (al.n or 0) == 0 and math.max(3, (al.at or 0) - time()) or 30
  C_Timer.After(wait, function() tryLoad(0) end)
end

local WHAT = { gear = "gear upgrades", dungeon = "the dungeon", gold = "a gold plan", next = "a next goal", upnext = "what's next" }
local WHAT_SHORT = { gear = "Finding gear upgrades.", dungeon = "Looking up the dungeon.", gold = "Working out a gold plan.", next = "Finding a next goal.", upnext = "Lining up what's next." }
local TAB_OF = { gear = "gear", dungeon = "dungeon", gold = "gold", next = "plans", upnext = "plans", chat = "ask", replan = "plans" }
-- Inside a dungeon Legwork never reloads for an ask: it goes out with the next loading screen you take.
local function inRun() return IsInInstance and IsInInstance() end
local function say(msg) print("|cffffd14dLegwork:|r " .. msg) end

-- In a dungeon or a fight the ask waits, and goes out by itself once you're out (one reload then).
function Win.Later()
  if inRun() then return "Goes out when you leave the dungeon." end
  if InCombatLockdown and InCombatLockdown() then return "Goes out after the fight." end
  return "Goes out with your next reload."
end
function Win.SendLater(kind, t)
  local inside = inRun()
  if Set.On("autoload") then
    Win.ArmLoad(kind, t)
    local al = LegworkDB.ui and LegworkDB.ui.autoload
    if al then al.at = time(); al.later = true; C_Timer.After(10, function() Win.TryLoad(0) end) end
  end
  say(inside and "saved. It goes out when you leave the dungeon." or "saved. It goes out after the fight.")
  Win.Refresh(); return true
end

-- Only reload when something will answer: a reload that nobody answers is a loading screen for nothing.
function Win.Ask(kind, arg)
  local t = time()
  asks()[kind] = { t = t, arg = arg }
  if ns.Journal then ns.Journal.Add("ask", { kind = kind, arg = arg }) end
  local what = (WHAT[kind] or kind) .. (arg and (" (" .. arg .. ")") or "")
  if not ns.Answering() then
    say(("saved. %s isn't open on this computer. It's answered once it is."):format(ns.AppName()))
    Win.Refresh(); return true
  end
  if inRun() or (InCombatLockdown and InCombatLockdown()) then return Win.SendLater(kind, t) end
  Win.ArmLoad(kind, t)
  if not Set.On("autoload") then ns.Notice(("Working on %s. Press Sync in a moment to see it."):format(what)) end
  leaveOpen(TAB_OF[kind] or (frame and frame.tab) or "ask")
  ns.Sync()
  return true
end

-- A typed question from the Ask tab.
function Win.AskText(text)
  text = (text or ""):gsub("^%s+", ""):gsub("%s+$", "")
  if text == "" then return false end
  local a = asks()
  a.chat = a.chat or {}
  -- Two questions in the same second would share a time and confuse the replies.
  local t = time()
  local last = a.chat[#a.chat]
  if last and last.t >= t then t = last.t + 1 end
  a.chat[#a.chat + 1] = { t = t, text = text:sub(1, MAX_QUESTION) }
  while #a.chat > 10 do table.remove(a.chat, 1) end
  if ns.Journal then ns.Journal.Add("ask", { kind = "chat" }) end
  -- Nothing to answer it now: keep it (it goes out with the next save) and say where to ask instead. No reload.
  if not ns.Auto() then
    if not Set.On("autoanswer") then say("saved. Answering in game is off in Settings.")
    elseif ns.AppOpen() then say("saved. Answers here need a one-time setup: the Ask tab shows how.")
    else say(("saved. %s isn't open on this computer. It answers once it is."):format(ns.AppName())) end
    Win.Refresh(); return true
  end
  if inRun() or (InCombatLockdown and InCombatLockdown()) then return Win.SendLater("chat", t) end
  Win.ArmLoad("chat", t)
  if not Set.On("autoload") then ns.Notice("Question sent. Press Sync in about a minute to see the reply.") end
  leaveOpen("ask")
  ns.Sync()
  return true
end

-- What the Ask tab shows until questions typed here can be answered: a one-time setup, in steps.
function Win.SetupText()
  if not Set.On("autoanswer") then return "Answering questions here is off. Turn it on in Settings." end
  if not ns.AppOpen() then
    return ("Open %s on this computer to get answers here. The other tabs work without it."):format(ns.AppName())
  end
  return table.concat({
    "|cffffd14dAnswers here need Claude Code, set up once.|r It runs on your Claude plan, so it costs nothing extra.",
    "",
    "1. Install Claude Code. The steps are at code.claude.com/docs/en/setup",
    "2. Open a terminal (PowerShell on Windows), type  claude  and sign in with your Claude account.",
    "3. Come back here and press Sync. Legwork finds it by itself within a minute.",
    "",
    "|cff9d9d9dNo Claude plan? An Anthropic API key works too, billed per question: Claude app, Settings, Extensions, Legwork, Configure.|r",
  }, "\n")
end

-- One short line for the card while something asked in game waits for its answer.
-- One line for the card: what's on its way, or why it isn't.
function Win.Waiting()
  local q = Win.ChatPending()
  local pend, pk = q, nil
  if not pend then for kind in pairs(WHAT_SHORT) do if Win.Pending(kind) then pend, pk = Win.Pending(kind), kind; break end end end
  if not pend then return nil end
  local sent = (pend.t or 0) < loadedAt
  if q and not ns.Auto() then
    return not ns.AppOpen() and ("Saved for when %s is open."):format(ns.AppName()) or nil
  end
  if not ns.Answering() then return ("Saved for when %s is open."):format(ns.AppName()) end
  if not sent then return Win.Later() end
  return q and "Question sent." or WHAT_SHORT[pk]
end

-- ---------- building blocks ----------
local function tabButton(i, t)
  local b = CreateFrame("Button", nil, frame)
  local w = (W - 2 * PAD) / #TABS
  b:SetSize(w, 22)
  b:SetPoint("TOPLEFT", PAD + (i - 1) * w, -52)
  b.text = UI.Font(b, "GameFontNormal", K.GREY, "CENTER"); b.text:SetAllPoints(); b.text:SetText(t.label)
  b.line = b:CreateTexture(nil, "ARTWORK"); b.line:SetColorTexture(unpack(K.GOLD)); b.line:SetHeight(2)
  b.line:SetPoint("BOTTOMLEFT", 8, 0); b.line:SetPoint("BOTTOMRIGHT", -8, 0)
  local hl = b:CreateTexture(nil, "HIGHLIGHT"); hl:SetAllPoints(); hl:SetColorTexture(1, 1, 1, 0.04)
  b:SetScript("OnClick", function() Win.Show(t.id) end)
  b.id = t.id
  return b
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

-- ---------- the Ask tab ----------
local chat -- the conversation view and the question box
local function buildChat()
  chat = CreateFrame("Frame", nil, frame)
  chat:SetPoint("TOPLEFT", PAD, -84); chat:SetPoint("BOTTOMRIGHT", -PAD, 34)
  -- Conversation: newest at the bottom, scrolls with the mouse wheel.
  chat.scroll = CreateFrame("ScrollFrame", nil, chat)
  chat.scroll:SetPoint("TOPLEFT", 0, 0); chat.scroll:SetPoint("BOTTOMRIGHT", 0, 74)
  chat.body = CreateFrame("Frame", nil, chat.scroll)
  chat.body:SetSize(W - 2 * PAD, 10)
  chat.scroll:SetScrollChild(chat.body)
  chat.scroll:EnableMouseWheel(true)
  chat.scroll:SetScript("OnMouseWheel", function(self, d)
    local max = math.max(0, (chat.height or 0) - (self:GetHeight() or 0))
    self:SetVerticalScroll(math.min(max, math.max(0, (self:GetVerticalScroll() or 0) - d * 40)))
  end)
  chat.lines = {}
  chat.empty = UI.Font(chat.body, "GameFontDisable", K.GREY)
  chat.empty:SetPoint("TOPLEFT", 4, -8); chat.empty:SetWidth(W - 2 * PAD - 8); chat.empty:SetSpacing(2)
  -- Question box and Send.
  chat.input = textBox(chat, "LegworkAskBox", true)
  chat.input:SetPoint("BOTTOMLEFT", 0, 0); chat.input:SetPoint("BOTTOMRIGHT", -70, 0); chat.input:SetHeight(64)
  chat.input.edit:SetMaxLetters(MAX_QUESTION)
  chat.input.hint:SetText("Ask about your quests, gear, a dungeon, gold or your last fight.")
  local function send()
    local e = chat.input.edit
    if Win.AskText(e:GetText()) then e:SetText(""); e:ClearFocus() end
  end
  chat.input.edit:SetScript("OnEnterPressed", function(self)
    if IsShiftKeyDown() then self:Insert("\n") else send() end
  end)
  chat.send = UI.Button(chat, "Send", send, nil, 22)
  chat.send:SetWidth(62); chat.send:SetPoint("BOTTOMRIGHT", 0, 0)
  chat.input.onChange = function() chat.send:SetEnabled((chat.input.edit:GetText() or ""):match("%S") ~= nil) end
  chat.send:SetEnabled(false)
end

local function chatLine(i)
  local l = chat.lines[i]
  if l then return l end
  l = {}
  l.who = UI.Font(chat.body, "GameFontNormalSmall", K.GOLD)
  l.when = UI.Font(chat.body, "GameFontDisableSmall", K.GREY, "RIGHT")
  l.text = UI.Font(chat.body, "GameFontHighlight", K.WHITE)
  l.text:SetWidth(W - 2 * PAD - 8); l.text:SetSpacing(2)
  chat.lines[i] = l
  return l
end

local function drawChat()
  local items = {}
  for _, q in ipairs(asks().chat or {}) do
    items[#items + 1] = { who = "You", t = q.t, text = q.text, mine = true }
    local a = answerFor(q)
    if a then items[#items + 1] = { who = ns.AppName():gsub("^your AI app$", "Reply"), t = a.t, text = a.a } end
  end
  -- Replies to questions that have scrolled out of the last ten.
  local shown = {}
  for _, q in ipairs(asks().chat or {}) do shown[q.t] = true end
  for _, a in ipairs(answers()) do
    if not shown[a.qt] and a.q then
      table.insert(items, 1, { who = ns.AppName():gsub("^your AI app$", "Reply"), t = a.t, text = a.a })
      table.insert(items, 1, { who = "You", t = a.qt, text = a.q, mine = true })
      shown[a.qt] = true
    end
  end
  local y = 4
  for i, it in ipairs(items) do
    local l = chatLine(i)
    l.who:ClearAllPoints(); l.who:SetPoint("TOPLEFT", 4, -y); l.who:SetText(it.who)
    l.who:SetTextColor(unpack(it.mine and K.GREY or K.GOLD))
    l.when:ClearAllPoints(); l.when:SetPoint("TOPRIGHT", -4, -y); l.when:SetText(UI.Ago(it.t))
    y = y + 14
    l.text:ClearAllPoints(); l.text:SetPoint("TOPLEFT", 4, -y); l.text:SetText(it.text or "")
    l.text:SetTextColor(unpack(it.mine and { 0.8, 0.78, 0.72 } or K.WHITE))
    for _, fs in pairs({ l.who, l.when, l.text }) do fs:Show() end
    local h = l.text:GetStringHeight()
    y = y + ((h and h > 0) and h or 14) + 12
  end
  for i = #items + 1, #chat.lines do local l = chat.lines[i]; l.who:Hide(); l.when:Hide(); l.text:Hide() end
  local ready = ns.Auto() ~= nil
  if ready then
    chat.empty:SetText("Type a question below and press Enter. The reply shows here after a short loading screen.")
  else
    chat.empty:SetText(Win.SetupText())
  end
  chat.empty:SetShown(#items == 0 or not ready)
  -- No box to type into until something can answer: a question that goes nowhere feels broken.
  chat.input:SetShown(ready); chat.send:SetShown(ready)
  if not ready then for _, l in ipairs(chat.lines) do l.who:Hide(); l.when:Hide(); l.text:Hide() end; y = (chat.empty:GetStringHeight() or 120) + 12 end
  chat.height = y
  chat.body:SetHeight(math.max(y, 10))
  local view = chat.scroll:GetHeight() or 0
  chat.scroll:SetVerticalScroll(math.max(0, y - view))
  local q = Win.ChatPending()
  local note = q and autoNote(q.t)
  if note then
    frame.hint:SetText(("|cffff7a6bNot answered:|r %s"):format(note.msg or ""))
  elseif q and ns.Auto() and q.t >= loadedAt then
    frame.hint:SetText(("|cffffd14dSaved %s.|r %s"):format(UI.Ago(q.t), Win.Later()))
  elseif q and ns.Auto() then
    local loading = LegworkDB.ui and LegworkDB.ui.autoload
    frame.hint:SetText(("|cffffd14dSent %s.|r %s"):format(UI.Ago(q.t), loading and "The reply loads by itself." or "Press Sync in a minute."))
  elseif not ns.Auto() then
    frame.hint:SetText(ns.AppOpen() and "Press Sync once it's set up." or "")
  else
    frame.hint:SetText("Enter sends. Shift-Enter starts a new line.")
  end
end

-- ---------- the window ----------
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
  UI.Skin(frame)
  if UISpecialFrames then table.insert(UISpecialFrames, "LegworkWindow") end -- Escape closes it

  local icon = frame:CreateTexture(nil, "ARTWORK")
  icon:SetSize(20, 20); icon:SetPoint("TOPLEFT", PAD + 2, -10)
  icon:SetTexture("Interface\\Icons\\INV_Misc_Map_01"); icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
  frame.title = UI.Font(frame, "GameFontNormalLarge", K.GOLD)
  frame.title:SetPoint("LEFT", icon, "RIGHT", 8, 0); frame.title:SetText("Legwork")
  frame.ver = UI.Font(frame, "GameFontDisableSmall", K.GREY)
  frame.ver:SetPoint("LEFT", frame.title, "RIGHT", 6, -1)
  frame.close = UI.Button(frame, "Close", function() Win.Hide() end)
  frame.close:SetPoint("TOPRIGHT", -PAD, -11)
  frame.sync = UI.Button(frame, "Sync", function() leaveOpen(frame.tab); ns.Sync() end,
    "Saves your character for " .. ns.AppName() .. " and loads anything new it sent. One short loading screen.")
  frame.sync:SetPoint("RIGHT", frame.close, "LEFT", -6, 0)
  frame.who = UI.Font(frame, "GameFontHighlightSmall", K.GREY)
  frame.who:SetPoint("TOPLEFT", PAD + 2, -36); frame.who:SetPoint("RIGHT", frame, "RIGHT", -PAD, 0); frame.who:SetWordWrap(false)

  for i, t in ipairs(TABS) do tabs[i] = tabButton(i, t) end
  local rule = frame:CreateTexture(nil, "ARTWORK"); rule:SetColorTexture(unpack(K.EDGE)); rule:SetHeight(1)
  rule:SetPoint("TOPLEFT", PAD, -75); rule:SetPoint("TOPRIGHT", -PAD, -75)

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
  frame.ask = UI.Button(frame, "Ask", function() Win.AskTab() end, nil, 22)
  frame.ask:SetPoint("BOTTOMRIGHT", -PAD, 10)
  -- Dungeon name for the Dungeon tab's ask, on the left of the footer.
  frame.edit = textBox(frame, "LegworkWindowDungeon", false)
  frame.edit:SetSize(200, 22); frame.edit:SetPoint("BOTTOMLEFT", PAD, 10)
  frame.edit.hint:SetText("Dungeon name")
  frame.edit.edit:SetScript("OnEnterPressed", function(self) self:ClearFocus(); Win.AskTab() end)
  buildChat()

  frame:Hide()
  -- Until questions typed here can be answered, the window opens on the plans.
  frame.tab = st.winTab or (ns.Auto() and "ask" or "plans")
  return frame
end

-- ---------- tabs ----------
local function setRows(list)
  offset = math.min(offset, math.max(0, #list - ROWS))
  for i = 1, ROWS do
    local r, l = rows[i], list[i + offset]
    r.onClick, r.tipLines = nil, nil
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

local function reportRows(rep)
  local out = {}
  for _, x in ipairs(rep and rep.rows or {}) do
    out[#out + 1] = { a = x.a, b = x.b, c = x.c, tip = { x.b or "", { x.c or "", 1, 1, 1 } } }
  end
  return out
end

local function status(kind, rep)
  local pend = Win.Pending(kind)
  if pend and ns.Answering() then
    if pend.t >= loadedAt then return "|cffffd14dSaved.|r " .. Win.Later() end
    if time() - pend.t > 180 and not ns.AppOpen() then return ("|cffffd14dNo answer yet.|r Is %s open on this computer?"):format(ns.AppName()) end
    if time() - pend.t > 180 then return "|cffffd14dStill working on it.|r Press Sync in a minute." end
    return ("|cffffd14dWorking on it.|r %s"):format((LegworkDB.ui and LegworkDB.ui.autoload) and "It shows here by itself." or "Press Sync in a moment.")
  end
  if pend then return ("|cffffd14dSaved %s.|r Answered when %s is open on this computer."):format(UI.Ago(pend.t), ns.AppName()) end
  if rep and rep.err then return "|cffff7a6bCouldn't answer:|r " .. rep.err end
  if rep then return "Updated " .. UI.Ago(rep.t) .. "." end
end

local DRAW = {}
function DRAW.ask()
  frame.head:SetText(""); frame.sub:SetText("")
  setRows({})
  drawChat()
end

function DRAW.plans()
  local plans, active = P.Plans(), P.Active()
  frame.head:SetText(#plans > 0 and "Plans" or "No plans yet")
  frame.sub:SetText(#plans > 0 and "Click a plan to follow it. Newest first."
    or ("Tell %s your goal, for example: get me ready for Blackmaw Hold."):format(ns.AppName()))
  local list = {}
  for _, p in ipairs(plans) do
    local n = #(p.steps or {})
    local isActive = active and active.id == p.id
    list[#list + 1] = { a = isActive and "Following" or (p.auto and "Suggested" or ""), b = p.goal or p.id, c = ("%d steps, saved %s"):format(n, UI.Ago(p.created)),
      onClick = function() P.SetActive(p.id); UI.Refresh(true) end,
      tip = { p.goal or p.id, { "Click to follow this plan on the card.", 1, 1, 1 } } }
  end
  setRows(list)
  frame.ask:SetLabel("Line up next")
  frame.hint:SetText(status("upnext", Win.UpNextError()) or ("Line up next: a short plan from where you stand. For a goal, ask %s."):format(ns.AppName()))
end

local function reportTab(kind, empty, button)
  local rep = report(kind)
  frame.head:SetText(rep and rep.title or empty)
  local sub = rep and rep.sub or ""
  if kind == "gear" then sub = ("Role: %s. %s"):format(Set.ROLE_NAMES[Set.Role()] or Set.Role(), sub) end
  frame.sub:SetText(sub)
  local list = reportRows(rep)
  for _, t in ipairs(rep and rep.tips or {}) do list[#list + 1] = { a = "Tip", b = "", c = t, aColor = K.GREY, tip = { "Tip", { t, 1, 1, 1 } } } end
  local more = setRows(list)
  frame.ask:SetLabel(rep and "Refresh" or button)
  frame.hint:SetText(status(kind, rep) or "")
  if not rep and not Win.Pending(kind) and ns.Answering() and kind ~= "dungeon" then
    -- The connector fills this tab by itself each time the game saves, while the AI app is open.
    frame.hint:SetText(("Fills in by itself each time you Sync while %s is open."):format(ns.AppName()))
  end
  return rep, more
end

function DRAW.gear()
  local rep, more = reportTab("gear", "Gear upgrades", "Find upgrades")
  if not rep and frame.hint:GetText() == "" then frame.hint:SetText(status("gear") or "Finds the best upgrades you can get soon and where they drop.") end
  if more and not Win.Pending("gear") then frame.hint:SetText(frame.hint:GetText() .. " Scroll for more.") end
end
function DRAW.dungeon()
  local rep = reportTab("dungeon", "Dungeon brief", "Get brief")
  if not rep then frame.hint:SetText(status("dungeon") or "Quests to pick up first, boss order and loot for you.") end
  if (frame.edit.edit:GetText() or "") == "" then
    frame.edit.edit:SetText(C.InstanceName() or (rep and rep.title) or "")
  end
  frame.edit.Placeholder()
end
function DRAW.gold()
  local rep = reportTab("gold", "Gold", "Make a plan")
  if not rep and frame.hint:GetText() == "" then frame.hint:SetText(status("gold") or "Uses your own Auctionator prices. Run a Full Scan at the auction house first.") end
end
function DRAW.settings()
  frame.head:SetText("Settings")
  frame.sub:SetText("Click a line to turn it on or off. Applies to all your characters.")
  local list = {}
  list[#list + 1] = { wide = true, b = "Role: " .. (Set.ROLE_NAMES[Set.Role()] or Set.Role()) .. " (this character)", c = "Change",
    onClick = function() Set.NextRole(); Win.Refresh() end,
    tip = { "Role", { "Used for gear upgrades and rotation reviews. Auto goes by your class and talents.", 1, 1, 1 } } }
  for _, s in ipairs(Set.LIST) do
    local on = Set.On(s.key)
    list[#list + 1] = { wide = true, b = s.label, c = on and "|cff7fd47fOn|r" or "|cff888888Off|r",
      onClick = function() Set.Toggle(s.key); Win.Refresh(); UI.Refresh(true) end,
      tip = { s.label, { s.help, 1, 1, 1 } } }
  end
  setRows(list)
  frame.hint:SetText("Scroll for more. /lw check lists the helper addons Legwork found.")
end

function Win.AskTab()
  local t = frame.tab
  if t == "dungeon" then
    local d = (frame.edit.edit:GetText() or ""):gsub("^%s+", ""):gsub("%s+$", "")
    if d == "" then print("|cffffd14dLegwork:|r type a dungeon name first."); return end
    Win.Ask("dungeon", d)
  elseif t == "gear" or t == "gold" then Win.Ask(t)
  elseif t == "plans" then Win.Ask("upnext") end
end

function Win.Refresh()
  if not frame or not frame:IsShown() then return end
  frame.ver:SetText(C.AddonVersion() or "")
  local v = ns.VersionNotes and ns.VersionNotes() or {}
  local note = v.mismatch and "|cffff6060Addon and connector versions differ (/lw check).|r"
    or v.update and ("|cffffd14dLegwork " .. _G.Legwork_Inbox.legwork.latest .. " is out (/lw check).|r")
  frame.who:SetText(("%s, synced %s."):format(C.CharKey(), UI.Ago(LegworkDB.lastSync)) .. (note and ("  " .. note) or ""))
  local fighting = InCombatLockdown and InCombatLockdown()
  frame.sync:SetEnabled(not fighting)
  frame.sync:SetLabel(Win.Waiting() and "Load reply" or "Sync")
  for _, b in ipairs(tabs) do
    local on = b.id == frame.tab
    b.text:SetTextColor(unpack(on and K.GOLD or K.GREY)); b.line:SetShown(on)
  end
  local t = frame.tab
  local isAsk = t == "ask"
  chat:SetShown(isAsk)
  frame.head:SetShown(not isAsk); frame.sub:SetShown(not isAsk)
  frame.ask:SetShown(not isAsk and t ~= "settings"); frame.edit:SetShown(t == "dungeon")
  frame.ask:SetEnabled(not fighting)
  frame.hint:ClearAllPoints()
  if isAsk then
    frame.hint:SetPoint("BOTTOMLEFT", PAD + 2, 14); frame.hint:SetPoint("RIGHT", frame, "RIGHT", -PAD, 0)
  else
    frame.hint:SetPoint("BOTTOMLEFT", PAD + 2, 40); frame.hint:SetPoint("RIGHT", frame, "RIGHT", -PAD, 0)
  end
  DRAW[t]()
end

local TAB_IDS = {}
for _, t in ipairs(TABS) do TAB_IDS[t.id] = true end
function Win.Show(tab)
  Win.Build()
  if tab and not TAB_IDS[tab] then tab = TAB_OF[tab] end
  if not TAB_IDS[frame.tab or ""] then frame.tab = "ask" end
  if tab and tab ~= frame.tab then offset = 0; frame.tab = tab; LegworkDB.ui.winTab = tab end
  frame:Show()
  Win.Refresh()
end
function Win.Hide() if frame then frame:Hide() end end
function Win.IsShown() return frame ~= nil and frame:IsShown() end
function Win.Toggle() if Win.IsShown() then Win.Hide() else Win.Show() end end
function Win.Tab() return frame and frame.tab end
function Win.Rows() return rows end
function Win.Chat() return chat end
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
    UI.Tip(self, { "Legwork", { "Click to open. Right-click to sync. Drag to move.", 1, 1, 1 } })
  end)
  mm:SetScript("OnLeave", function() GameTooltip:Hide() end)
  Win.UpdateMinimap()
  return mm
end
function Win.UpdateMinimap() if mm then mm:SetShown(Set.On("minimap")) end end

Set.OnChange = function(key)
  if key == "minimap" then Win.UpdateMinimap() end
end
