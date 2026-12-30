-- Legwork: a plan without a loading screen. The game reads an addon's files from disk at the moment it loads
-- that addon, and an addon marked LoadOnDemand loads when another one asks for it. So the connector (in the
-- player's AI app) keeps a copy of the newest inbox in a few small addons, Legwork_Live1 to Legwork_Live40, and
-- the "Load my plan" button loads the next one: a plan that is newer than what the game has shows at once. An
-- answer to a question asked in the game (Chat.lua) comes in the same way.
-- Each of them loads once until the next loading screen. When there is nothing newer in it, when they are used
-- up or in a fight, the button does what it always did: one loading screen, which also saves the character.
-- Measured on Forever by others, new here: the outcome of every try is kept in LegworkDB.live, and two tries
-- that came back with an old copy switch this off by itself.
local ADDON, ns = ...
local C, P, Set = ns.C, ns.Plan, ns.Settings
local V = {}
ns.Live = V
V.SLOTS = 40
local L = "|cffffd14dLegwork:|r "

function V.Slot(i) return "Legwork_Live" .. i end
local function memo()
  LegworkDB = LegworkDB or {}
  if type(LegworkDB.live) ~= "table" then LegworkDB.live = {} end
  return LegworkDB.live
end
-- The next one that hasn't loaded since the last loading screen, or nil.
function V.Next()
  for i = 1, V.SLOTS do
    if C.AddonState(V.Slot(i)) == "installed" and not (C.OutOfDate and C.OutOfDate(V.Slot(i))) then return i end
  end
end
function V.Left()
  local n = 0
  for i = 1, V.SLOTS do if C.AddonState(V.Slot(i)) == "installed" then n = n + 1 end end
  return n
end
function V.Works() return Set.On("live") and memo().off == nil and V.Next() ~= nil end

local function written(box) return type(box) == "table" and tonumber(box.written) or 0 end

-- Loads the next one. Returns the inbox in it when that is newer than the one the game has, else nil.
function V.Fetch()
  if (InCombatLockdown and InCombatLockdown()) or not V.Works() then return nil end
  local load = (C_AddOns and C_AddOns.LoadAddOn) or LoadAddOn
  if not load then return nil end
  local i, db = V.Next(), memo()
  _G.Legwork_Live = nil
  local ok, loaded = pcall(load, V.Slot(i))
  local box = _G.Legwork_Live
  _G.Legwork_Live = nil
  if not (ok and loaded) then db.failed = (db.failed or 0) + 1; return nil end
  if type(box) ~= "table" or type(box.plans) ~= "table" or written(box) <= written(_G.Legwork_Inbox) then
    db.try = { t = time(), got = written(box) } -- looked at again after the loading screen that follows
    return nil
  end
  db.try, db.stale = nil, nil
  db.ok, db.last = (db.ok or 0) + 1, time()
  db.wait = math.max(0, time() - written(box))
  return box
end

-- Takes over an inbox that came in this way: new plans play. False when it holds something only a loading screen
-- can apply. quiet: say nothing when there is no new plan.
function V.Take(box, quiet)
  local old = _G.Legwork_Inbox
  local change = type(box.settings) == "table" and box.settings.id
  local known = LegworkDB.ui and LegworkDB.ui.settingsId
  -- Changed settings and switched addons are applied while the game loads: they still need the loading screen.
  if change and change ~= known then return false end
  _G.Legwork_Inbox = box
  P.Prune()
  if ns.Polestar and not ns.OwnGuide() then pcall(ns.Polestar.RegisterAll) end
  local test = type(box.test) == "table" and box.test.t and not (type(old) == "table" and type(old.test) == "table" and old.test.t == box.test.t)
  local shown = ns.NewPlan(true)
  if test then
    print(L .. ("the test worked: this was sent %d seconds ago and came in without a loading screen."):format(math.max(0, time() - box.test.t)))
  elseif not shown and not quiet then
    print(L .. "up to date, without a loading screen.")
  end
  if ns.Records and ns.Records.Lookup then pcall(ns.Records.Lookup) end
  if ns.Journal then ns.Journal.Add("live", { ok = 1 }) end
  ns.UI.Refresh()
  if ns.Window then ns.Window.Refresh() end
  return true
end

-- Shows what the AI app sent since the last loading screen. True when that worked, so none is needed.
function V.Open()
  local box = V.Fetch()
  if not box then return false end
  if ns.Chat then ns.Chat.Read(box) end
  return V.Take(box)
end

-- At login, after a loading screen that followed an empty try: was there something newer on disk all along?
-- Then the game handed out an old copy. Twice in a row, and the button goes straight to the loading screen.
function V.Login()
  local db, box = memo(), _G.Legwork_Inbox
  local try = db.try
  db.try = nil
  if type(box) == "table" and type(box.test) == "table" and box.test.t and db.test ~= box.test.t then
    db.test = box.test.t; db.off, db.stale = nil, nil -- a new test starts clean
  end
  if type(try) ~= "table" then return end
  if written(box) > (try.got or 0) and written(box) < (try.t or 0) - 2 then
    db.stale = (db.stale or 0) + 1
    if db.stale >= 2 then db.off = C.AddonVersion() or true end
  end
end

-- The button: without a loading screen when that is possible, else with one.
function ns.LoadPlan()
  if V.Open() then return true end
  ns.Sync()
  return false
end
