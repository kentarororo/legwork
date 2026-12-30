<img src="img/logo.png" width="72" align="right" alt="The Legwork orc">

# How Legwork keeps the AI honest

Legwork works with any AI app that speaks MCP. Some of those apps are careful and some answer from memory. A plan written from memory looks fine in chat and falls apart in the game: the quest is the other faction's, the quest before it was never done, half the steps wait for a click.

So Legwork doesn't rely on the AI being careful. The connector (the program between the AI and the game) is built so that the careful path is the easy one and the lazy path doesn't save. This page explains how.

## The idea in one paragraph

An instruction can be skipped. A tool result can't. Everything Legwork wants the AI to know or do is put where the AI has to read it: in the result of the tool it just called, with the next move named. Everything that can be checked against the game's data is checked by code, not asked for politely. And what was checked is written down, so a bad plan can be traced to how it was made.

## The layers

| Layer | What it does | Where |
| --- | --- | --- |
| 1. Standing instructions | Sent to the AI app when it connects: start from where the player is, call `guide` first, never write steps from memory, call `research_brief` for bigger goals. | `connector/src/instructions.mjs` |
| 2. Tools that do the work | `guide` builds a whole plan from OneForAll and Questie with no AI. `plan_from_quests` takes quest ids and writes the steps itself: the NPC, the arrow, every spawn spot, the check that ticks the step. The AI chooses and orders; it doesn't write game facts. | `connector/server.mjs` |
| 3. Results that name the next move | Every planning result carries `startingPoint` (where the character stands, worked out fresh) and a `next` line. A stale snapshot says so in the result. | `standing()` |
| 4. Quiet repairs | Hand-written steps are repaired before they are saved: "Accept X" gets its quest id, a wrong arrow is moved to the real NPC, "Buy 200 Jagged Arrow" gets a check that ticks when the arrows are in the bags. | `checkSteps()`, `inferQuestSteps()` |
| 5. The research brief | Before the AI writes a plan of its own, one call returns what Legwork already knows, the questions to answer, and the tool for each. | `research_brief`, `connector/src/harness.mjs` |
| 6. The review | Every plan an AI wrote is checked against the game's data when it is saved. A plan that wouldn't play is not saved. | `gradePlan()` |
| 7. The fit check | Every plan, Legwork's own included, is checked against the tool that will play it for this player, and given what that tool needs to tick its steps. | `connector/src/fit.mjs` |
| 8. The record | Each brief, review and fit goes into the play log, and the plan keeps its sources. The feedback report shows how a plan was made next to how it played. | `appendLog()`, `plan.src` |
| 9. The advice loop | What the AI told the player to go for is kept, the outcome is checked in the save and the combat log, and the next answer in any AI app starts with it. Corrections come back whenever their subject does. | `connector/src/advice.mjs` |
| 10. What it was checked against | Every answer about the player says which save, which item data and which combat log it rests on, and how old they are. | `checkedAgainst()` |

Layers 1 to 4 were there before 0.22.0. Layers 5, 6 and 8 came with 0.22.0, the fit check with 0.24.0, and layers 9 and 10 with 0.30.0.

## The advice loop

A plan can be graded when it is saved. Advice in a chat can't: "go for that belt" is gone when the chat closes, and nobody finds out whether it was any good. So the AI calls `advice` with the one or two things it told the player to go for, each with something Legwork can check: an item, a quest, an ability or a buff.

- **The outcome is looked up, not asked.** The item is worn or in the bags, the quest is done, the ability is used more in the next logged fight. Advice nobody touched goes quiet after a while.
- **The next answer starts from it**, in whichever AI app: what came of the last advice, and what changed on the character since.
- **"Lost" is not "done".** A lost roll keeps the item as a target.
- **Corrections stick.** When the player says an answer was wrong, the right one is kept with its quest, item or place, and is handed back whenever an answer touches that again.

Verdicts between items come from code too (`compare_items`): the same stat units, the hit cap and the set bonus every time, with the size of the gap, so the AI doesn't have to do sums in its head or change its mind between two answers.

## The research brief

`guide` covers goals someone has already written up: attunements, keys, class quests, quest chains. For anything bigger (pre-BiS gear, a reputation, a profession, a levelling stretch, several goals in one trip) the AI has to build the plan, and that is where lazy research shows.

`research_brief` takes the goal in the player's words and returns:

- **The kind of goal**, read from the words: gear, attunement, reputation, profession, levelling, dungeon or chain.
- **The character**, so nothing is assumed: level, race, class, faction, role, gold, professions, flight points known, quests done.
- **What Legwork already knows**: its own ready-made guide if it has one (then the brief says to use it and research only what's on top), quests that match with their ids and whether this character can take each one, matching items, the character's best gear upgrades for a gear goal, their standing for a reputation goal, their skills for a profession goal.
- **Questions to answer first**, each with the tool that answers it and why it matters to the player. For a gear goal: which slots are weakest (`gear_upgrades`), where each item comes from and how likely (`item_sources`), whose list this is (a web page, passed in `sources`), which dungeons give more than one item (`dungeon_brief`).
- **The rules a plan must follow** to play well: build with quest ids, one action per step, don't write travel, name the dungeon on dungeon steps.
- **How the save will be reviewed**, so nothing in the review is a surprise.
- A **brief_id** to pass when saving.

The brief is local and takes well under a second. It never searches the web itself and never calls an AI: the connector has no network use beyond its own update check.

## The review

When the AI saves a plan it wrote (`save_plan` with steps, or `plan_from_quests`), the connector grades it against Questie's data and the character's snapshot.

**Not saved** until fixed:

- a quest the character can't take: other faction or race, other class, past its level cap, or shut out by a quest they already did
- a quest that needs an earlier quest handed in, when that quest isn't done and no earlier step does it
- a hand-in with no pick-up before it
- a quest id that isn't in the data
- an NPC who won't talk to the character yet (reputation), with no reputation step before it
- three or more steps, and more than a third of the plan, that nothing in the game can tick
- six or more steps with quests, gear or bosses in them and no `brief_id`
- a brief made for another character
- nothing saying where the steps came from (`sources`)

**Saved, with a lower score** and the problem listed:

- a quest above the character's level with no "Reach level N" step before it
- quests the character has already finished
- steps with no arrow, a route that keeps going back to a zone it left, a boss step with no dungeon named
- a gear goal with no web page among the sources, or with no item steps
- a plan rebuilt by hand when Legwork has its own guide for the goal

Each line says which step, what is wrong and how to fix it, with the exact field to pass. The AI fixes the plan and saves again. In the tests, a plan that tries to pick up "Speak to Salfa" comes back with: *"Speak to Salfa" can't be picked up until "Deadwood of the North" (8461) is handed in, and no earlier step does that.*

Sometimes the review is wrong for a reason only the player knows (they are already grinding that reputation). Then the AI saves with `accept` and the reason. The reason is kept with the plan and in the play log.

Plans Legwork builds itself (`guide`, `resolve_goal`, `gear_upgrades`, `gold_plan`, `dungeon_brief`, and Guide me in game) are not reviewed: they come from the same data the review uses. They do pass the fit check.

## The fit check

The review asks "is this plan right for the game?". The fit check asks a second question: "will it play well in the tool this player uses?". A plan can be right and still play badly. Polestar watches quests, items, kills, places, levels and vendors; Legwork's own step card watches a slightly different set. A step one of them ticks by itself can sit waiting for a click in the other.

So every plan that reaches the game goes through one door (`storePlan`), and that door runs the fit check, whoever built the plan:

1. **Which tool?** Polestar, unless the player set it to Not used; then Legwork's step card, or its Guides tab if the card is switched off. A setting the player just asked the AI to change counts, because it arrives with the same Sync as the plan.
2. **Fill in what the tool needs.** A step that is one line of a quest ("kill 8 furbolgs for Deadwood of the North") gets what that line is about from the game's data: a kill, an item or an object, with its name. Polestar can then watch that line of the quest. A reputation step gets the faction's name.
3. **Count.** How many steps tick by themselves in that tool, which wait for a click, which would have ticked in the other tool but not this one, and which have no place for an arrow.
4. **Say so.** Every save returns `fit`: `playsIn`, `ticksByItself`, `waitsForAClick`, and notes about this player's setup ("LFG Forever isn't used, so Find a group puts a line in the chat box").
5. **Send back what would stall.** For a plan an AI wrote, a third or more of the steps waiting for a click in the player's tool is a must-fix, with the steps named. Legwork's own plans are never held; their fit is reported.

`fit.mjs` mirrors, test by test, what the addon hands to Polestar (`addon/Legwork/Polestar.lua`) and what its own card ticks (`Plan.lua`). The Lua tests build one step of every kind and check both sides agree, with Polestar's own validator when its source is at hand.

## What the review can't do

- Neither check has watched a real game yet. Whether Polestar ticks a quest line the way its documented pack format says is tested against its validator, not in play.
- It can't tell whether a web page is right, or whether the AI read it. It can only insist the page is named, so the player and anyone reading a feedback report can check.
- Questie's data is community-kept. Where it is wrong, the review is wrong with it; that is what `accept` is for.
- It doesn't judge taste: whether this is the best pre-BiS list, or the fastest route. It judges whether the plan can be played by this character.
- An AI app that ignores a "not saved" result can still tell the player the plan is saved. The game won't show it, and the play log will show the refused save.

## Checking the harness itself

- `connector/test/harness.test.mjs` runs the review on a made-up quest table: every rule, both ways.
- `connector/test/live.test.mjs` runs the whole loop against real Questie data through a real MCP client: a lazy plan is refused, the fix is applied, the plan saves, and the play log shows both.
- `connector/test/fit.test.mjs` runs the fit check for both tools, and section 42 of `tools/harness/test.lua` checks the addon hands Polestar the same goals the fit check counted on.
- The play log (`WTF/Legwork-log.jsonl`) records each `brief`, each `review` with its score and each `fit`. A feedback report (the Send feedback prompt, or "send feedback" in any AI app) lists them next to how each step played, so a guide that played badly can be matched to how it was made.

Set `LEGWORK_NO_REVIEW=1` in the connector's environment to switch the review off.
