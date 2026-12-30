-- Legwork: a small play log, so a player can send a useful report when a plan goes wrong.
-- It stays in SavedVariables on this computer. The connector turns it into a report when the player asks,
-- and sends it to Legwork's maker once the game has told the player so (Share.lua).
local ADDON, ns = ...
local C = ns.C
local J = {}
ns.Journal = J

local MAX = 600

local function list()
  LegworkDB = LegworkDB or {}
  LegworkDB.journal = LegworkDB.journal or {}
  local key = C.CharKey()
  LegworkDB.journal[key] = LegworkDB.journal[key] or {}
  return LegworkDB.journal[key]
end

-- e: event name; f: extra fields (plan, step, how, secs, text...).
function J.Add(e, f)
  if ns.Settings and not ns.Settings.On("journal") then return nil end
  local l = list()
  local row = { t = time(), e = e, lvl = UnitLevel and UnitLevel("player") or nil }
  local m, x, y = C.Position()
  if m and x then row.m, row.x, row.y = m, math.floor(x * 1000 + 0.5) / 1000, math.floor(y * 1000 + 0.5) / 1000 end
  for k, v in pairs(f or {}) do row[k] = v end
  l[#l + 1] = row
  while #l > MAX do table.remove(l, 1) end
  return row
end

function J.Rows() return list() end
