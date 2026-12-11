# Effort Level Switcher

A small VS Code extension that adds keyboard shortcuts to switch the Effort Level of the model in GitHub
Copilot Chat, also called its reasoning effort or thinking level. Cycle through the levels with one key, or
jump straight to one. The shortcuts keep the agent you have selected.

Plain JavaScript with no dependencies and no build step.

## Usage

| Shortcut | Effort |
| --- | --- |
| Ctrl+Alt+1 | Low |
| Ctrl+Alt+2 | Medium |
| Ctrl+Alt+3 | High |
| Ctrl+Alt+4 | Extra High |
| Ctrl+Alt+5 | Max |
| Ctrl+Alt+E | Next level: Low, Medium, High, Extra High, Max, then Low again |

- **Choose the agents:** click **Effort** in the status bar, or run **Effort Level Switcher: Choose Agents**,
  and check the agents the shortcuts should work with. The built-in Agent is checked to start with.
- **Chat focus:** the shortcuts work while the chat has focus, for example while you type a message.
- **Other agents:** on an agent you didn't check, the shortcuts show a message instead of changing anything.
- **This chat only:** the new level applies to the chat you are in.
- **Ctrl+Alt+E in another chat:** VS Code doesn't tell extensions a chat's current level, so Ctrl+Alt+E
  steps on from the level a shortcut last set, in any chat. After you move to another chat, the first press
  can land on the level that chat already has. Ctrl+Alt+1 to Ctrl+Alt+5 always set exactly that level.
- **Status bar:** **Effort** opens the agent list. Its tooltip lists the shortcuts and the level a
  shortcut last set. The model picker shows the current chat's level.

## Settings

| Setting | What it does |
| --- | --- |
| `effortLevelSwitcher.agents` | Agents the shortcuts work with, by the `name` in their agent file. `agent` is the built-in Agent and `ask` is Ask. |
| `effortLevelSwitcher.cycle` | Levels Ctrl+Alt+E steps through, in order. |
| `effortLevelSwitcher.keys` | The shortcut for each level and for the cycle. Leave one empty to turn it off. |

## How it works

VS Code has no command or extension API that changes the effort level. A custom agent can set it with
`reasoning-effort` in its agent file, and VS Code applies it when you select that agent. So each shortcut
selects a small helper agent, `effort-low`, `effort-medium`, `effort-high`, `effort-xhigh` or `effort-max`
in `~/.copilot/agents`, and then selects your agent again. If they are missing, the extension offers to
create them, or run **Effort Level Switcher: Create Helper Agents**.

VS Code doesn't tell extensions which agent is selected, so the extension writes six shortcut entries per
chosen agent into your `keybindings.json`, each limited to that agent. It rewrites them when you change
its settings and removes them when you uninstall it (after VS Code restarts). Don't edit the entries for
`effortLevelSwitcher.setLevel`, `effortLevelSwitcher.cycle` or `effortLevelSwitcher.notSetUp` by hand: the extension
replaces them.

## Requirements

VS Code 1.150 or later with GitHub Copilot Chat. The shortcuts work with any model that shows an Effort Level
in the model picker.

## Limitations

- **Internal VS Code behavior:** the extension relies on the `chatModeName` context key, the `mode`
  argument of `workbench.action.chat.open` and the `reasoning-effort` agent setting. These are not part of
  the public API and may change in a future VS Code release.
- **Agents with their own effort:** an agent whose file sets `reasoning-effort` or `model` applies them again
  when the shortcut switches back to it, so the shortcuts can't change its level.
- **Unsupported levels:** a level the model doesn't offer has no effect. In the Ctrl+Alt+E cycle, that press
  does nothing and the next one moves on.
- **Agents from other extensions:** the agent list comes from the agent folders in
  `chat.agentFilesLocations`, your profile's `prompts` folder and `~/.copilot/agents`. Agents from other
  extensions or plugins aren't listed; add their names to `effortLevelSwitcher.agents` instead.
- **Renamed agents:** if you change the `name` in a checked agent's file, the extension updates the
  setting. If an agent's name comes from its file name and you rename the file, check it again.

## Build from source

Requires [Node.js](https://nodejs.org/) for the tests and packaging.

```powershell
npm test
npx @vscode/vsce package
code --install-extension effort-level-switcher-0.1.1.vsix
```

Use the `.vsix` file name that `vsce` prints.

## Trademarks

Not affiliated with or endorsed by Microsoft or GitHub. GitHub Copilot and Visual Studio Code are
trademarks of the Microsoft group of companies.

## License

[MIT](LICENSE)
