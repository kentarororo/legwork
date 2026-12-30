-- Prints the cells of a message as the addon draws them, one row per line, for connector/test/talk.test.mjs.
-- usage: lua5.1 tools/harness/strip.lua <file with the message>
local here = (arg[0]:match("^(.*)[/\\]") or ".")
UIParent = {}
local ns = { C = { Secret = function() return false end } }
assert(loadfile(here .. "/../../addon/Legwork/Send.lua"))("Legwork", ns)
local f = assert(io.open(arg[1], "rb"))
local text = f:read("*a")
f:close()
for _, row in ipairs(ns.Send.Cells(ns.Send.Packet(text))) do print(table.concat(row)) end
