-- usage: lua5.1 run.lua <addonDir> <phase: snap|eval> <svFile> [inboxFile]
local dir, phase, sv, inbox = arg[1], arg[2], arg[3], arg[4]
MOCK = {
  name = "Paladin", realm = "Realm", class = "PALADIN", classId = 2, race = "Undead", raceFile = "Scourge", raceId = 5,
  faction = "Horde", level = 56, zone = "Orgrimmar",
  completed = { 4903, 4941 },
  log = { { id = 4974, title = "For The Horde!", complete = (phase == "eval2") } },
  bags = { { 16663, 0 }, { 6948, 1 } },
}
dofile("/home/user/wow/harness/mock.lua")
local ns = {}
for _, f in ipairs({ "Compat.lua", "Snapshot.lua", "Plan.lua" }) do assert(loadfile(dir .. "/" .. f))("Legwork", ns) end
if phase == "snap" then
  ns.Snapshot.Take()
  local fh = assert(io.open(sv, "w")); fh:write(DUMP_SV("LegworkDB")); fh:close()
  print("snapshot written for " .. LegworkDB.lastChar)
else
  dofile(sv)            -- game loads SavedVariables
  dofile(inbox)         -- and the inbox addon file
  ns.Plan.SetActive("onyxia-attunement")
  local plan, done, total, first = ns.Plan.Evaluate()
  print(("plan %s: %d/%d done, current step %s"):format(plan.goal, done, total, tostring(first)))
  local step = plan.steps[first]
  print("  current: " .. step.text)
  print("  arrow: map " .. tostring(step.wp and step.wp.m) .. " " .. tostring(step.wp and step.wp.x) .. "," .. tostring(step.wp and step.wp.y))
end
