-- Legwork: its own arrow, redrawn every frame from where you stand and which way you face.
-- Shown only when the player has set Polestar to Not used; otherwise Polestar's arrow leads.
--
-- A step can have many places to go: every camp of the mobs you need, all the spots an item drops,
-- an NPC who stands in two towns. The arrow points at the nearest place you haven't been to yet,
-- measured in yards across the whole continent (not just your current map). When you get there it
-- moves on to the next nearest, so a kill step walks you round the camps in a loop. Places for an
-- objective you've finished drop out. Inside a dungeon it hides; on another continent it says so.
local ADDON, ns = ...
local C = ns.C
local A = {}
ns.Arrow = A

local THROTTLE = 0.05
local HERE_YD = 10      -- a single place (an NPC, an object): close enough to talk or click
local CAMP_YD = 35      -- one of several camps: close enough that the mobs are in view
local SWITCH = 0.6      -- move to another place only when it's this much closer than the current one

local frame, step, pts, cur, visited = nil, nil, {}, nil, {}
local state = { yards = nil, title = nil, other = nil }

-- ---------- geometry ----------
-- Yards east and south of a map's (0,0) corner for one map unit, from the game's world coordinates.
-- Measured, not assumed, so it holds whatever way the world axes run.
local basis = {}
local function world(m, x, y)
  if not (C_Map and C_Map.GetWorldPosFromMapPos and CreateVector2D) then return nil end
  local ok, c, p = pcall(C_Map.GetWorldPosFromMapPos, m, CreateVector2D(x, y))
  if ok and c and p then local wx, wy = p:GetXY(); return c, wx, wy end
end
local function basisOf(m)
  if basis[m] ~= nil then return basis[m] or nil end
  local c, ox, oy = world(m, 0, 0)
  local _, ex, ey = world(m, 1, 0)
  local _, sx, sy = world(m, 0, 1)
  if not (c and ex and sx) then basis[m] = false; return nil end
  local b = { c = c, ox = ox, oy = oy, ux = ex - ox, uy = ey - oy, vx = sx - ox, vy = sy - oy }
  b.det = b.ux * b.vy - b.uy * b.vx
  b.w = math.sqrt(b.ux * b.ux + b.uy * b.uy) -- yards across the map, west to east
  b.h = math.sqrt(b.vx * b.vx + b.vy * b.vy) -- yards down the map, north to south
  if b.det == 0 or b.w == 0 or b.h == 0 then basis[m] = false; return nil end
  basis[m] = b
  return b
end

-- A map's size in yards: across, down.
function A.Size(m)
  local b = basisOf(m)
  return b and b.w or 1000, b and b.h or 1000
end

-- From (m, x, y) to place p: yards east, yards south. nil, "other" when p is on another continent.
function A.Vector(m, x, y, p)
  if p.m == m then
    local b = basisOf(m)
    local w, h = b and b.w or 1000, b and b.h or 1000
    return (p.x - x) * w, (p.y - y) * h
  end
  local b, pb = basisOf(m), basisOf(p.m)
  if not (b and pb) then return nil, "unknown" end
  if b.c ~= pb.c then return nil, "other" end
  -- Both points in world space, then the difference expressed in the player's map.
  local ax, ay = b.ox + b.ux * x + b.vx * y, b.oy + b.uy * x + b.vy * y
  local bx, by = pb.ox + pb.ux * p.x + pb.vx * p.y, pb.oy + pb.uy * p.x + pb.vy * p.y
  local dx, dy = bx - ax, by - ay
  local a = (dx * b.vy - dy * b.vx) / b.det
  local s = (b.ux * dy - b.uy * dx) / b.det
  return a * b.w, s * b.h
end

-- How far to turn the arrow: 0 is straight ahead, positive turns it left (counter-clockwise),
-- the same way the game counts the player's facing (0 = north, rising as you turn left).
function A.Rotation(east, south, facing)
  local bearing = math.atan2(-east, -south) -- counter-clockwise from north
  local r = bearing - (facing or 0)
  while r > math.pi do r = r - 2 * math.pi end
  while r < -math.pi do r = r + 2 * math.pi end
  return r
end

-- ---------- which places ----------
local function objectiveOpen(questId, name)
  if not (name and questId and ns.Plan.Objectives) then return true end
  local objs = ns.Plan.Objectives(questId)
  if #objs == 0 then return true end
  local low = name:lower()
  for _, o in ipairs(objs) do
    if o.text and o.text:lower():find(low, 1, true) then return not o.done end
  end
  return true -- no objective line names it (kill credit, odd wording): keep it
end

-- The places of a step, without the ones for objectives already finished.
function A.Places(s)
  local out = {}
  if not s then return out end
  local q = ns.Plan.StepQuest and ns.Plan.StepQuest(s)
  if type(s.pts) == "table" and #s.pts > 0 then
    for _, p in ipairs(s.pts) do
      if type(p) == "table" and p.m and p.x and p.y and objectiveOpen(q, p.nm) and not C.Unconverted(p) then
        out[#out + 1] = { m = p.m, x = p.x, y = p.y, nm = p.nm, title = p.nm or (s.wp and s.wp.title) }
      end
    end
    if #out > 0 then return out end
  end
  local wp = s.wp
  if wp and wp.m and wp.x and wp.y and not C.Unconverted(wp) then
    out[1] = { m = wp.m, x = wp.x, y = wp.y, title = wp.title }
    for _, p in ipairs(s.sp or {}) do
      if type(p) == "table" and p.x and p.y and not C.Unconverted({ m = p.m or wp.m, f = p.f or wp.f }) then out[#out + 1] = { m = p.m or wp.m, x = p.x, y = p.y, title = wp.title } end
    end
  end
  return out
end

local function key(p) return ("%d:%.3f:%.3f"):format(p.m, p.x, p.y) end

-- Pick the place to point at from where you stand. Returns place, yards, east, south, or nil + why.
function A.Choose(m, x, y)
  if #pts == 0 then return nil end
  local best, bestD, be, bs, other
  local curD, ce, cs
  for _, p in ipairs(pts) do
    if not visited[key(p)] then
      local e, s = A.Vector(m, x, y, p)
      if e then
        local d = math.sqrt(e * e + s * s)
        if not bestD or d < bestD then best, bestD, be, bs = p, d, e, s end
        if cur and key(cur) == key(p) then curD, ce, cs = d, e, s end
      elseif s == "other" then other = other or p end
    end
  end
  if not best and other then return nil, "other", other end
  if not best then
    -- Every place checked: go round again.
    if next(visited) then visited = {}; return A.Choose(m, x, y) end
    return nil
  end
  -- Keep going to the place you're heading for unless another is clearly closer.
  if curD and best ~= cur and bestD > curD * SWITCH then return cur, curD, ce, cs end
  return best, bestD, be, bs
end

-- ---------- the frame ----------
local function setRotation(tex, r)
  if tex.SetRotation then tex:SetRotation(r); return end
  -- Older clients: rotate the texture coordinates instead.
  local c, s = math.cos(r), math.sin(r)
  local function rot(px, py) return 0.5 + (px - 0.5) * c - (py - 0.5) * s, 0.5 + (px - 0.5) * s + (py - 0.5) * c end
  local ulx, uly = rot(0, 0); local llx, lly = rot(0, 1); local urx, ury = rot(1, 0); local lrx, lry = rot(1, 1)
  tex:SetTexCoord(ulx, uly, llx, lly, urx, ury, lrx, lry)
end

-- Only for players who don't use Polestar (Settings, "Addons Legwork uses"): Polestar has its own arrow.
local function shown()
  return ns.OwnGuide ~= nil and ns.OwnGuide() and (not ns.Settings or ns.Settings.On("owncard"))
end

local acc = 0
-- Draws the arrow. Returns the place it points at; or nil and "none" when there is nowhere to point,
-- "wait" when it can't tell just now (no position yet).
local function update()
  state.yards, state.other = nil, nil
  if not shown() or not step or #pts == 0 then frame:Hide(); return nil, "none" end
  if IsInInstance and IsInInstance() then frame:Hide(); return nil, "none" end
  local m, x, y = C.Position()
  if not (m and x) then frame:Hide(); return nil, "wait" end
  local p, d, e, s = A.Choose(m, x, y)
  if not p and d == "other" then
    cur = nil
    state.other = e
    frame.arrow:SetVertexColor(0.5, 0.5, 0.5)
    setRotation(frame.arrow, 0)
    frame.text:SetText(((e and e.title) or "Next place") .. "\n|cffaaaaaaon another continent|r")
    frame:Show()
    return e
  end
  if not p then frame:Hide(); return nil, "wait" end
  cur = p
  local radius = #pts > 1 and CAMP_YD or HERE_YD
  if d <= radius then
    if #pts > 1 then
      -- Reached this camp: on to the next nearest one.
      visited[key(p)] = true
      p, d, e, s = A.Choose(m, x, y)
      cur = p
      if not p then frame:Hide(); return nil, "wait" end
    else
      state.yards, state.title = math.floor(d + 0.5), p.title
      frame.arrow:SetVertexColor(0.5, 1, 0.5)
      setRotation(frame.arrow, 0)
      frame.text:SetText((p.title or "Here") .. "\n|cff7fd47fyou're here|r")
      frame:Show()
      return p
    end
  end
  state.yards, state.title = math.floor(d + 0.5), p.title
  local facing = GetPlayerFacing and GetPlayerFacing()
  if facing then
    frame.arrow:SetVertexColor(1, 0.82, 0.3)
    setRotation(frame.arrow, A.Rotation(e, s, facing))
  else
    frame.arrow:SetVertexColor(0.6, 0.6, 0.6)
  end
  frame.text:SetText(("%s\n%d yd"):format(p.title or "Next", state.yards))
  frame:Show()
  return p
end
-- With PathLab (Route.lua), the same place goes to it, so its route and this arrow agree; this arrow
-- hides while PathLab shows its own.
function A.Update()
  if not frame then return end
  local p, why = update()
  local route = ns.Route
  if not route then return end
  if p then route.Hand(p) elseif why ~= "wait" then route.Hand(nil) end
  if route.OwnArrow() then frame:Hide() end
end

function A.Build()
  if frame then return frame end
  LegworkDB.ui = LegworkDB.ui or {}
  local st = LegworkDB.ui
  frame = CreateFrame("Button", "LegworkArrow", UIParent)
  frame:SetSize(56, 56)
  frame:SetPoint(st.arrowPoint or "TOP", UIParent, st.arrowPoint or "TOP", st.arrowX or 0, st.arrowY or -150)
  frame:SetFrameStrata("MEDIUM"); frame:SetClampedToScreen(true)
  frame:SetMovable(true); frame:EnableMouse(true); frame:RegisterForDrag("LeftButton")
  frame:RegisterForClicks("RightButtonUp")
  frame:SetScript("OnDragStart", frame.StartMoving)
  frame:SetScript("OnDragStop", function(self)
    self:StopMovingOrSizing()
    local p, _, _, x, y = self:GetPoint()
    st.arrowPoint, st.arrowX, st.arrowY = p, x, y
  end)
  -- Right-click: this place is done or empty, point at the next one.
  frame:SetScript("OnClick", function() A.NextPlace() end)
  frame:SetScript("OnEnter", function(self)
    if not (ns.UI and ns.UI.Tip) then return end
    ns.UI.Tip(self, { "Legwork arrow", { "Points at the nearest place for this step and moves on when you get there.", 1, 1, 1 },
      { "Right-click: skip this place. Drag: move.", 0.6, 0.6, 0.6 } })
  end)
  frame:SetScript("OnLeave", function() if GameTooltip then GameTooltip:Hide() end end)
  frame.arrow = frame:CreateTexture(nil, "ARTWORK")
  frame.arrow:SetAllPoints(true)
  frame.arrow:SetTexture("Interface\\Minimap\\MinimapArrow")
  frame.text = frame:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
  frame.text:SetPoint("TOP", frame, "BOTTOM", 0, -2)
  frame.text:SetJustifyH("CENTER")
  frame:SetScript("OnUpdate", function(_, el)
    acc = acc + el
    if acc < THROTTLE then return end
    acc = 0
    A.Update()
  end)
  frame:Hide()
  return frame
end

-- The step changed (or its objectives did): work out its places again.
function A.Set(s)
  local id = s and s.id
  if id ~= (step and step.id) then visited, cur = {}, nil end
  step = s
  pts = (s and not s._done) and A.Places(s) or {}
  if frame then A.Update() end
end

function A.NextPlace()
  if cur then visited[key(cur)] = true; cur = nil; A.Update() end
end

-- Yards to where the arrow points, and that place's name, for the card.
function A.Yards() return state.yards, state.title end
function A.OtherContinent() return state.other end
function A.Count() return #pts end
