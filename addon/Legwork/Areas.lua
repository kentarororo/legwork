-- Legwork: where the mobs, people and places of your quests are, as soft round areas on the world map and
-- on the minimap. With a Legwork guide on it is the step you're on, in gold; without one, every quest in
-- your log: mobs in blue, people in gold. Which places comes from Focus.lua.
-- Polestar's Full Mode draws the mobs of its guides itself: then these stay away.
--
-- The world map belongs to the game, and an addon that writes into it can break it in a fight. So nothing
-- here touches the map's own tables or pins: one frame of Legwork's lies on the map picture, takes no mouse
-- clicks, and only reads where the map is.
local ADDON, ns = ...
local C, F, Set, A = ns.C, ns.Focus, ns.Settings, ns.Arrow
local Z = {}
ns.Areas = Z

Z.ART = "Interface\\AddOns\\Legwork\\Area.tga" -- made for Legwork
Z.MIN_PX = 7 -- an area is never drawn smaller than this
Z.ON_MINIMAP = 24 -- drawn there at most, the nearest first
local GOLD, BLUE = { 1, 0.82, 0.25, 0.55 }, { 0.45, 0.72, 1, 0.45 }

function Z.On()
  if not Set.On("areas") then return false end
  if ns.Target.PolestarFull() then
    local d = _G.PolestarDB
    local mm = type(d) == "table" and type(d.settings) == "table" and d.settings.mobMarkers
    if not (type(mm) == "table" and mm.enabled == false) then return false end
  end
  return true
end
local function inside() return IsInInstance ~= nil and (IsInInstance()) and true or false end

local function pool(parent)
  local p = { used = 0 }
  function p.take()
    p.used = p.used + 1
    local t = p[p.used]
    if not t then
      t = parent:CreateTexture(nil, "ARTWORK")
      t:SetTexture(Z.ART)
      if parent.mask then t:AddMaskTexture(parent.mask) end
      p[p.used] = t
    end
    return t
  end
  function p.rest()
    for i = p.used + 1, #p do p[i]:Hide() end
  end
  return p
end
local function paint(t, a) t:SetVertexColor(unpack((a.first or not F.step and a.kind == "talk") and GOLD or BLUE)) end

-- ---------- the world map ----------
local big -- our frame on the map picture
local drawn = {}
function Z.Big() return big end
local function mapId()
  local ok, id = pcall(WorldMapFrame.GetMapID, WorldMapFrame)
  return ok and id or nil
end
-- Above the map picture and what you have explored of it, below the game's own icons.
local function level(canvas)
  local ok, n = pcall(function() return WorldMapFrame:GetPinFrameLevelsManager():GetValidFrameLevel("PIN_FRAME_LEVEL_MAP_EXPLORATION") end)
  return ok and type(n) == "number" and n + 2 or canvas:GetFrameLevel() + 2002
end
-- How much bigger the map picture is drawn than your screen's own scale: it grows as you zoom in.
local function zoom()
  local a, b = big:GetEffectiveScale(), UIParent:GetEffectiveScale()
  return type(a) == "number" and type(b) == "number" and a > 0 and b > 0 and a / b or 1
end
function Z.DrawMap()
  if not big then return 0 end
  local m, z = mapId(), zoom()
  local on = Z.On()
  if drawn.m == m and drawn.v == F.version and drawn.z == z and drawn.on == on and drawn.step == F.step then return big.discs.used end
  drawn.m, drawn.v, drawn.z, drawn.on, drawn.step = m, F.version, z, on, F.step
  big.discs.used, big.here = 0, {}
  local w, h = big:GetWidth(), big:GetHeight()
  if on and m and type(w) == "number" and w > 0 and h > 0 then
    local yards = A.Size(m)
    for _, a in ipairs(F.areas) do
      if a.m == m then
        local r = math.max(a.r / yards * w, Z.MIN_PX / z)
        local t = big.discs.take()
        t:SetSize(2 * r, 2 * r)
        t:ClearAllPoints(); t:SetPoint("CENTER", big, "TOPLEFT", a.x * w, -a.y * h)
        paint(t, a); t:Show()
        big.here[#big.here + 1] = { x = a.x * w, y = a.y * h, r = r, a = a }
      end
    end
  else drawn.m = nil end -- the map has no size yet: look again
  big.discs.rest()
  return big.discs.used
end
-- What you point at: its name and quest, in a small label by the mouse.
function Z.Point()
  if not (big and big.here and #big.here > 0) then big.label:Hide(); return nil end
  local s, left, top = big:GetEffectiveScale(), big:GetLeft(), big:GetTop()
  local cx, cy = GetCursorPosition()
  if not (type(left) == "number" and type(top) == "number" and type(cx) == "number" and s and s > 0) then big.label:Hide(); return nil end
  local x, y = cx / s - left, top - cy / s
  local hit
  for _, e in ipairs(big.here) do
    local dx, dy = x - e.x, y - e.y
    if dx * dx + dy * dy <= e.r * e.r and (not hit or e.r < hit.r) then hit = e end
  end
  if not hit then big.label:Hide(); return nil end
  local text = (hit.a.name or hit.a.quest or "Your quest") .. (hit.a.quest and hit.a.name and "\n|cffbbbbbb" .. hit.a.quest .. "|r" or "")
  big.label.text:SetText(text)
  big.label:SetSize((big.label.text:GetStringWidth() or 80) + 14, (big.label.text:GetStringHeight() or 12) + 10)
  local u = UIParent:GetEffectiveScale()
  big.label:ClearAllPoints(); big.label:SetPoint("BOTTOMLEFT", UIParent, "BOTTOMLEFT", cx / u + 14, cy / u + 6)
  big.label:Show()
  return text
end
function Z.BuildMap()
  if big or type(WorldMapFrame) ~= "table" then return big end
  local ok, canvas = pcall(function() return WorldMapFrame:GetCanvas() end)
  if not (ok and type(canvas) == "table") then return nil end
  big = CreateFrame("Frame") -- made on its own first, then laid on the map
  big:SetParent(canvas); big:SetAllPoints(canvas)
  big:SetFrameLevel(level(canvas))
  big.discs = pool(big)
  local l = CreateFrame("Frame", nil, UIParent)
  l:SetFrameStrata("TOOLTIP"); ns.UI.Skin(l)
  l.text = ns.UI.Font(l, "GameFontHighlightSmall"); l.text:SetPoint("CENTER")
  l:Hide()
  big.label = l
  local wait = 0
  big:SetScript("OnUpdate", function(_, dt) -- runs only while the map is open
    wait = wait + (dt or 0)
    if wait < 0.1 then return end
    wait = 0
    Z.DrawMap(); Z.Point()
  end)
  big:SetScript("OnHide", function() l:Hide() end)
  return big
end

-- ---------- the minimap ----------
local small
function Z.Small() return small end
-- Yards from you to the minimap's edge. The list is for clients that can't say: outdoors, by zoom.
local OUT = { [0] = 466.67, 400, 333.33, 266.67, 200, 133.33 }
local function radius()
  if C_Minimap and C_Minimap.GetViewRadius then
    local ok, r = pcall(C_Minimap.GetViewRadius)
    if ok and type(r) == "number" and not C.Secret(r) and r > 0 then return r end
  end
  local ok, z = pcall(Minimap.GetZoom, Minimap)
  return (OUT[ok and z or 0] or OUT[0]) / 2
end
function Z.DrawMinimap()
  if not small then return 0 end
  small.discs.used = 0
  local m, x, y = C.Position()
  if m and x and Z.On() and not inside() and #F.areas > 0 then
    local view, px = radius(), Minimap:GetWidth() / 2
    local turn = 0
    local ok, rot = pcall(GetCVar or function() end, "rotateMinimap")
    if ok and tostring(rot) == "1" and GetPlayerFacing then
      local ok2, fc = pcall(GetPlayerFacing)
      if ok2 and type(fc) == "number" and not C.Secret(fc) then turn = fc end
    end
    local near = {}
    for _, a in ipairs(F.areas) do
      local e, s = A.Vector(m, x, y, a)
      if e then
        local d = math.sqrt(e * e + s * s)
        if d - a.r < view then near[#near + 1] = { a = a, e = e, n = -s, d = d } end
      end
    end
    table.sort(near, function(p, q) return p.d < q.d end)
    for i, p in ipairs(near) do
      if i > Z.ON_MINIMAP then break end
      -- With a turning minimap your facing is up: turn the world the other way.
      local e = p.e * math.cos(turn) + p.n * math.sin(turn)
      local n = p.n * math.cos(turn) - p.e * math.sin(turn)
      local r = math.max(p.a.r / view * px, Z.MIN_PX)
      local t = small.discs.take()
      t:SetSize(2 * r, 2 * r)
      t:ClearAllPoints(); t:SetPoint("CENTER", small, "CENTER", e / view * px, n / view * px)
      paint(t, p.a); t:Show()
    end
  end
  small.discs.rest()
  return small.discs.used
end
function Z.BuildMinimap()
  if small or type(Minimap) ~= "table" then return small end
  small = CreateFrame("Frame", nil, Minimap)
  small:SetAllPoints(Minimap)
  if small.CreateMaskTexture then -- cut off at the round edge
    small.mask = small:CreateMaskTexture()
    small.mask:SetAllPoints(small)
    small.mask:SetTexture("Interface\\CharacterFrame\\TempPortraitAlphaMask", "CLAMPTOBLACKADDITIVE", "CLAMPTOBLACKADDITIVE")
  end
  small.discs = pool(small)
  local wait = 0
  small:SetScript("OnUpdate", function(_, dt)
    wait = wait + (dt or 0)
    if wait < 0.1 then return end
    wait = 0
    Z.DrawMinimap()
  end)
  return small
end

function Z.Login()
  Z.BuildMinimap()
  Z.BuildMap()
end
-- The map can be made after login: looked for again with every change.
function Z.Refresh() if not big then Z.BuildMap() end end
