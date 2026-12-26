-- Legwork: a question on its way out of the game. An addon can't go online and can't write files while you play,
-- but it can draw, and it can ask the game for a screenshot. So a question becomes a strip of small dark cells in
-- the top left corner, for about a tenth of a second, and the game takes one picture of it. The connector in your
-- AI app reads the picture and deletes it (connector/src/picture.mjs). Your own screenshots are left alone.
-- With the question go the things that changed since the game last saved: where you are, your level, gold, gear,
-- bags and quests. Nothing leaves your computer but what Claude is told to answer you.
local ADDON, ns = ...
local C = ns.C
local Q = {}
ns.Send = Q
Q.COLS, Q.MOST = 240, 2600 -- cells across; the most bytes one picture carries

local function secret(v) return C.Secret(v) end
local function safe(fn, ...)
  if not fn then return nil end
  local ok, a, b, c = pcall(fn, ...)
  if not ok then return nil end
  if secret(a) then a = nil end
  if secret(b) then b = nil end
  if secret(c) then c = nil end
  return a, b, c
end
local function one(s) return (tostring(s or ""):gsub("[%c|]", " ")) end
local function n(v, f) if type(v) ~= "number" then return "" end return f and (f):format(v) or ("%d"):format(v) end

-- What was typed, as plain text: a linked item becomes "Name (item 123)".
function Q.Clean(text)
  text = tostring(text or "")
  text = text:gsub("|Hitem:(%d+)[^|]*|h%[?(.-)%]?|h", "%2 (item %1)"):gsub("|H[^|]*|h%[?(.-)%]?|h", "%1")
  text = text:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|cn[^:|]*:", ""):gsub("|r", ""):gsub("|[TA].-|[ta]", "")
  text = one(text):gsub("%s+", " "):gsub("^%s+", ""):gsub("%s+$", "")
  return text
end

-- Quests handed in since the last loading screen: the saved list doesn't have them yet.
Q.handedIn = {}
function Q.OnQuestTurnedIn(id)
  id = tonumber(id)
  if id then Q.handedIn[#Q.handedIn + 1] = id end
end

local function target()
  if not (UnitExists and safe(UnitExists, "target")) then return nil end
  local name = safe(UnitName, "target")
  if type(name) ~= "string" then return nil end
  local guid = safe(UnitGUID, "target")
  local npc = type(guid) == "string" and guid:match("^Creature%-.-%-.-%-.-%-.-%-(%d+)") or ""
  local kind = safe(UnitClassification, "target")
  return ("%s|%s|%s|%s"):format(one(name), n(safe(UnitLevel, "target")), npc, type(kind) == "string" and kind ~= "normal" and kind or "")
end

-- The message: lines of key=value. The last ones are dropped when it gets too long for one picture.
-- ask = { id, q, s, reset, with, item = { id, name } }
function Q.Message(ask, drop)
  local out = {}
  local function add(k, v) if v and v ~= "" then out[#out + 1] = k .. "=" .. v end end
  add("v", "1"); add("id", ask.id); add("c", C.CharKey()); add("t", tostring(time())); add("s", n(ask.s))
  if ask.reset then add("r", "1") end
  add("a", ask.with) -- who should answer, when the player just picked one
  add("q", ask.q)
  add("l", ("%s,%s,%s,%s,%s"):format(n(safe(UnitLevel, "player")), n(safe(UnitXP, "player")), n(safe(UnitXPMax, "player")), n(safe(GetXPExhaustion)), n(safe(GetMoney))))
  local map, x, y = C.Position()
  local wc, wx, wy = C.PlayerWorld()
  if map then add("p", ("%s,%s,%s,%s,%s,%s"):format(n(map), n(x, "%.4f"), n(y, "%.4f"), n(wc), n(wx, "%.1f"), n(wy, "%.1f"))) end
  local zone, sub = safe(GetRealZoneText), safe(GetSubZoneText)
  if type(zone) == "string" then add("z", one(zone) .. "|" .. one(sub or "")) end
  if IsInInstance and select(2, IsInInstance()) ~= "none" and IsInInstance() then add("i", one(C.InstanceName() or "a dungeon")) end
  if GetNumGroupMembers then local g = safe(GetNumGroupMembers); if type(g) == "number" and g > 1 then add("n", n(g)) end end
  if ask.item then add("h", ("%d|%s"):format(ask.item.id, one(ask.item.name))) end
  add("w", target())
  if #Q.handedIn > 0 then add("d", table.concat(Q.handedIn, ",")) end
  local gear = {}
  for _, g in ipairs(C.Gear()) do gear[#gear + 1] = g.s .. ":" .. g.id end
  if #gear > 0 then add("g", table.concat(gear, ",")) end
  if (drop or 0) < 2 then
    local log = {}
    for id, q in pairs(C.QuestLog()) do
      local parts = {}
      for _, o in ipairs(q.objectives or {}) do parts[#parts + 1] = ("%d/%d"):format(o.have or (o.done and 1 or 0), o.need or 1) end
      log[#log + 1] = ("%d:%s:%s"):format(id, (q.complete and q.complete ~= 0) and "1" or "0", table.concat(parts, ","))
    end
    table.sort(log)
    if #log > 0 then add("o", table.concat(log, ";")) end
  end
  if (drop or 0) < 1 then
    local bags = {}
    for id, count in pairs(C.ScanBags(C.CarriedBags()) or {}) do bags[#bags + 1] = ("%sx%d"):format(id, count) end
    table.sort(bags)
    if #bags > 0 then add("b", table.concat(bags, ",")) end
  end
  return table.concat(out, "\n")
end

-- ---------- cells ----------
function Q.Adler(s)
  local a, b = 1, 0
  for i = 1, #s do a = (a + s:byte(i)) % 65521; b = (b + a) % 65521 end
  return b, a
end
local function two(v) return string.char(math.floor(v / 256) % 256, v % 256) end
local function squeeze(s)
  local enc = C_EncodingUtil
  if not (type(enc) == "table" and enc.CompressString) then return nil end
  local ok, z = pcall(enc.CompressString, s, Enum and Enum.CompressionMethod and Enum.CompressionMethod.Zlib)
  if ok and type(z) == "string" and #z > 0 and #z < #s then return z end
end
-- The bytes that go in the picture.
function Q.Packet(text)
  local z = squeeze(text)
  local body = z or text
  local hi, lo = Q.Adler(body)
  return "LW" .. string.char(1, z and 1 or 0) .. two(#body) .. two(hi) .. two(lo) .. body
end
-- Rows of cells, each 0 to 7 (red 4, green 2, blue 1). Row 1 is the ruler, row 2 starts with the eight colours.
function Q.Cells(bytes)
  local cells = { 0, 1, 2, 3, 4, 5, 6, 7 }
  for i = 1, #bytes, 3 do
    local a, b, c = bytes:byte(i, i + 2)
    local v, div = a * 65536 + (b or 0) * 256 + (c or 0), 2097152
    for _ = 1, 8 do cells[#cells + 1] = math.floor(v / div) % 8; div = div / 8 end
  end
  local rows, row = { {} }, nil
  for i = 1, Q.COLS do rows[1][i] = (i % 2 == 1) and 7 or 0 end
  for i, v in ipairs(cells) do
    if (i - 1) % Q.COLS == 0 then row = {}; rows[#rows + 1] = row end
    row[#row + 1] = v
  end
  return rows
end

local strip, pool = nil, {}
local function build()
  if strip then return strip end
  strip = CreateFrame("Frame", nil, UIParent)
  strip:SetFrameStrata("TOOLTIP"); strip:SetFrameLevel(9000)
  strip.back = strip:CreateTexture(nil, "BACKGROUND"); strip.back:SetAllPoints(); strip.back:SetColorTexture(0, 0, 0, 1)
  strip:Hide()
  return strip
end
-- Draws them in real screen pixels. bright: full colours, for a second try.
function Q.Draw(rows, bright)
  build()
  local w, h = 1920, 1080
  if GetPhysicalScreenSize then local a, b = safe(GetPhysicalScreenSize); w, h = tonumber(a) or w, tonumber(b) or h end
  local cell = w >= Q.COLS * 4 and 4 or 3
  local scale = UIParent.GetEffectiveScale and tonumber(UIParent:GetEffectiveScale()) or 1
  strip:SetScale(768 / h / scale)
  strip:ClearAllPoints(); strip:SetPoint("TOPLEFT", UIParent, "TOPLEFT", 0, 0)
  strip:SetSize(Q.COLS * cell, #rows * cell)
  local lit, used = bright and 1 or 0.35, 0
  for r, row in ipairs(rows) do
    local c = 1
    while c <= #row do
      local v, from = row[c], c
      while c <= #row and row[c] == v do c = c + 1 end
      if v > 0 then
        used = used + 1
        local t = pool[used]
        if not t then t = strip:CreateTexture(nil, "ARTWORK"); pool[used] = t end
        t:ClearAllPoints(); t:SetPoint("TOPLEFT", strip, "TOPLEFT", (from - 1) * cell, -(r - 1) * cell)
        t:SetSize((c - from) * cell, cell)
        t:SetColorTexture(v >= 4 and lit or 0, v % 4 >= 2 and lit or 0, v % 2 == 1 and lit or 0, 1)
        t:Show()
      end
    end
  end
  for i = used + 1, #pool do pool[i]:Hide() end
  strip:Show()
  return strip, used
end

-- ---------- the picture ----------
local setCVar = function(k, v) local f = (C_CVar and C_CVar.SetCVar) or SetCVar; if f then pcall(f, k, v) end end
local getCVar = function(k) local f = (C_CVar and C_CVar.GetCVar) or GetCVar; if f then local ok, v = pcall(f, k); if ok then return v end end end
local ear, busy = nil, nil
local function finish(ok)
  local b = busy
  if not b then return end
  busy = nil
  strip:Hide()
  if b.format and b.format ~= "tga" then setCVar("screenshotFormat", b.format) end
  if b.quiet then pcall(ActionStatus.RegisterEvent, ActionStatus, "SCREENSHOT_SUCCEEDED"); pcall(ActionStatus.RegisterEvent, ActionStatus, "SCREENSHOT_FAILED") end
  if b.done then b.done(ok) end
end
-- One picture with the message in it. done(true) when the game says it took one. False when it can't start.
function Q.Picture(text, bright, done)
  if busy or type(Screenshot) ~= "function" then return false end
  local bytes = Q.Packet(text)
  if #bytes > Q.MOST then return false end
  if not ear then
    ear = CreateFrame("Frame")
    ear:RegisterEvent("SCREENSHOT_SUCCEEDED"); ear:RegisterEvent("SCREENSHOT_FAILED")
    ear:SetScript("OnEvent", function(_, event) finish(event == "SCREENSHOT_SUCCEEDED") end)
  end
  Q.Draw(Q.Cells(bytes), bright)
  local b = { done = done, format = getCVar("screenshotFormat") }
  busy = b
  if b.format ~= "tga" then setCVar("screenshotFormat", "tga") end
  -- No "Screen Captured" across the screen for this one.
  if type(ActionStatus) == "table" and ActionStatus.UnregisterEvent then
    b.quiet = true
    pcall(ActionStatus.UnregisterEvent, ActionStatus, "SCREENSHOT_SUCCEEDED"); pcall(ActionStatus.UnregisterEvent, ActionStatus, "SCREENSHOT_FAILED")
  end
  C_Timer.After(0.05, function() -- the cells are on screen from the next frame on
    if busy ~= b then return end
    local ok = pcall(Screenshot)
    if not ok then finish(false); return end
    C_Timer.After(3, function() if busy == b then finish(false) end end)
  end)
  return true
end
-- The message that fits in one picture: bags go first, then the quest log.
function Q.Fitting(ask)
  for drop = 0, 2 do
    local text = Q.Message(ask, drop)
    if #Q.Packet(text) <= Q.MOST then return text end
  end
end
function Q.Busy() return busy ~= nil end
