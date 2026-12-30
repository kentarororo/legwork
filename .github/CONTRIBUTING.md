# Working on Legwork

Small team, few rules. If something here gets in your way, change it.

Everything Legwork is made of is in the folder `legwork/`. Paths on this page start there, unless they say otherwise.

## The one thing to know

**Players run what is on `main`.** Their Legwork looks there every day and updates itself, without asking. So there are two kinds of change:

| | Files | What happens on `main` |
|---|---|---|
| **Normal work** | `addon/`, `connector/`, `tools/`, `docs/` and the rest | Nothing yet. Players get it with the next release. |
| **Goes live at once** | `dist/`, `connector/src/version.mjs`, `connector/companions.json`, `connector/logbook.json`, `install.sh`, `install.ps1`, and the leftovers beside `legwork/` | Players get it within a day, some of it within hours. |

The leftovers are `connector/`, `dist/`, `install.sh` and `install.ps1` at the top of the repository. Copies of Legwork from before 0.38.3 look for their update there. The build keeps them in step; they go once every player has moved on.

Leave the second kind out of a normal change. If you do need one of them, say so in the pull request and wait for an OK from Ken (@kentarororo).

## How a change gets in

1. **Pull** the newest `main` and make a branch, any name: `git switch -c fix-pet-damage`.
2. **Commit** as you like. The commits are squashed into one at the end. Give that one a title in plain words that says what changed: it is what visitors see next to the folder on the front page.
3. **Open a pull request.** A draft is fine if you want to show something early. GitHub runs all the tests, and the installers on a real Windows and a real Mac.
4. **Merge it yourself** when the checks are green, with "Squash and merge". No review needed for a fix or a tidy-up. Ask for a look first when it goes live at once, or when it changes what a player sees or what is on by default.

Two people in the same file is fine: whoever merges second pulls `main` and sorts it out. For something big, open an issue first so nobody builds it twice.

Don't bump the version, edit `CHANGELOG.md` or build `dist/` in a pull request. The release does those, and they would clash every time.

## Issues

- Anything goes: a bug, an idea, a question. No form needed.
- **Taking one?** Assign yourself. That is the whole sign-up.
- Write "Fixes #12" in the pull request and the issue closes by itself.
- A report names one case; fix the kind of mistake (see [AGENTS.md](../legwork/AGENTS.md#fixing-a-report)).
- This repository is public. Leave out character and realm names, and never attach a raw combat log: it holds other players' names.

## Releases

Ken (with Claude) puts them out, often the same day. Want yours out now? Say so in the pull request. The steps, if you're curious: raise the version everywhere it stands, add the line to `CHANGELOG.md`, `node legwork/tools/scripts/build.mjs`, all tests, push. `main` should always be fit to release.

## Get the code

The full repository is over 1 GB because of the addons Legwork brings. You don't need those to work on it. This gets a copy of about 90 MB:

```sh
git clone --filter=blob:none --no-checkout https://github.com/kentarororo/legwork
cd legwork
git sparse-checkout set --no-cone '/*' '!/legwork/dist/companions/'
git checkout main
cd legwork/connector && npm ci
```

You need Node.js 22 and, for the addon's tests, Lua 5.1.

```sh
npm test            # the connector, about 15 seconds
npm run test:lua    # the addon against a pretend game
```

Some tests are skipped because they need the real quest data; GitHub runs without it too. `LEGWORK_TEST_WOW="<your World of Warcraft folder>" npm test` includes them. On Windows some tests need the `zip` command: use WSL, or push and let GitHub run them.

## Try it in your game

1. Quit the game. In `_forever_/Interface/AddOns`, delete the `Legwork` folder (only that one: `Legwork_Inbox` holds your guides) and link your copy in its place:
   - Mac: `ln -s ~/code/legwork/legwork/addon/Legwork "/Applications/World of Warcraft/_forever_/Interface/AddOns/Legwork"`
   - Windows: `mklink /J "C:\Program Files (x86)\World of Warcraft\_forever_\Interface\AddOns\Legwork" C:\code\legwork\legwork\addon\Legwork`
2. In your AI app's MCP settings, let `legwork` start your copy: command `node`, argument the full path of `connector/server.mjs`, and these variables: `LEGWORK_NO_SELF_UPDATE=1` (it stays your copy) and `LEGWORK_NO_LOGBOOK=1` (your test play stays out of the play logs). In Claude, switch the Legwork extension off meanwhile.
3. Change something in `addon/`, then `/reload` in the game. After a change in `connector/`, restart the AI app.

To go back to the normal Legwork: delete the link, take your entry out of the settings, and run the installer.

## Where things are

`addon/Legwork` is the addon (Lua), `connector/` the program the AI app talks to (Node.js), `tools/harness/` the pretend game for the addon's tests. [REFERENCE.md](../legwork/docs/REFERENCE.md) describes the parts, and [HARNESS.md](../legwork/docs/HARNESS.md) explains how a guide is checked. If you work with an AI, open it in the folder `legwork/`: it then reads [AGENTS.md](../legwork/AGENTS.md) and this page by itself.

Legwork is GPL-3.0-only, and so is what you add. No code, data, art or guide text from the addons it works with goes into its own files, and no Blizzard art goes into the repository.
