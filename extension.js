const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const shortcuts = require('./shortcuts');
const agents = require('./agents');

const SECTION = 'effortLevelSwitcher';
const HELPER_AGENTS_DIR = path.join(os.homedir(), '.copilot', 'agents');

let extensionId;
let userDataDir;
let statusItem;
let lastLevel;
let lastAgent;
let agentNamesByFile = new Map();
let watchers = [];
let queue = Promise.resolve();
const warnedAgents = new Set();

function readSettings() {
  const config = vscode.workspace.getConfiguration(SECTION);
  return shortcuts.normalizeSettings({
    agents: config.get('agents'),
    cycle: config.get('cycle'),
    keys: config.get('keys'),
  });
}

function showError(err) {
  vscode.window.showErrorMessage(`Effort Level Switcher: ${err.message}`);
}

// Runs tasks one at a time, so quick key presses and file writes do not overlap.
function enqueue(task) {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run.catch(showError);
}

function agentLabel(name) {
  return agents.BUILT_IN_AGENTS.find((agent) => agent.name === name)?.label ?? name;
}

function formatKey(key) {
  return key
    .split(' ')
    .map((chord) =>
      chord
        .split('+')
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join('+')
    )
    .join(' ');
}

function updateStatusItem() {
  const settings = readSettings();
  // Only the level a shortcut last set is known, not the current chat's level, so the text shows no level.
  statusItem.text = '$(dashboard) Effort';
  const lines = ['Effort Level Switcher'];
  if (lastLevel) {
    lines.push(`Last set by a shortcut: ${shortcuts.levelLabel(lastLevel)} for ${agentLabel(lastAgent)}`);
  }
  lines.push('');
  for (const level of shortcuts.LEVELS) {
    if (settings.keys[level.id]) {
      lines.push(`${formatKey(settings.keys[level.id])}: ${level.label}`);
    }
  }
  if (settings.keys.cycle) {
    const steps = [...settings.cycle, settings.cycle[0]].map(shortcuts.levelLabel);
    lines.push(`${formatKey(settings.keys.cycle)}: ${steps.join(' → ')}`);
  }
  const covered = settings.agents.map(agentLabel).join(', ');
  lines.push('', `Works with: ${covered || 'no agents yet'}`, 'Click to choose the agents.');
  statusItem.tooltip = lines.join('\n');
}

async function writeShortcuts() {
  const settings = readSettings();
  const newlySkipped = settings.skippedAgents.filter((name) => !warnedAgents.has(name));
  if (newlySkipped.length > 0) {
    newlySkipped.forEach((name) => warnedAgents.add(name));
    vscode.window.showWarningMessage(
      `Effort Level Switcher: skipped ${newlySkipped.join(', ')}, because agent names can't contain ' or \\.`
    );
  }
  const file = path.join(userDataDir, 'keybindings.json');
  let text = '';
  try {
    text = await fs.promises.readFile(file, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') {
      throw err;
    }
  }
  const updated = shortcuts.updateKeybindingsText(text, shortcuts.buildEntries(settings));
  if (updated !== text) {
    await fs.promises.writeFile(file, updated, 'utf8');
  }
}

function helperAgentFile(level) {
  return path.join(HELPER_AGENTS_DIR, `${shortcuts.helperAgentName(level)}.agent.md`);
}

async function createHelperAgents(levels) {
  await fs.promises.mkdir(HELPER_AGENTS_DIR, { recursive: true });
  for (const level of levels) {
    if (!fs.existsSync(helperAgentFile(level))) {
      await fs.promises.writeFile(helperAgentFile(level), shortcuts.helperAgentText(level, os.EOL), 'utf8');
    }
  }
}

async function offerHelperAgents(levels) {
  const labels = levels.map(shortcuts.levelLabel).join(', ');
  const choice = await vscode.window.showWarningMessage(
    `Effort Level Switcher: the helper agents for ${labels} are missing from ~/.copilot/agents.`,
    'Create Them'
  );
  if (choice === 'Create Them') {
    await createHelperAgents(levels);
  }
}

async function createMissingHelperAgents() {
  const missing = shortcuts.LEVELS.map((level) => level.id).filter((level) => !fs.existsSync(helperAgentFile(level)));
  if (missing.length === 0) {
    vscode.window.showInformationMessage('Effort Level Switcher: all helper agents are already in ~/.copilot/agents.');
    return;
  }
  await createHelperAgents(missing);
  vscode.window.showInformationMessage(
    `Effort Level Switcher: created the helper agents for ${missing.map(shortcuts.levelLabel).join(', ')} in ~/.copilot/agents.`
  );
}

function agentFromArgs(args) {
  if (typeof args?.agent !== 'string' || args.agent === '') {
    throw new Error('this command is run by the effort keyboard shortcuts, which pass it the agent.');
  }
  return args.agent;
}

// VS Code applies a custom agent's reasoning-effort when that agent is selected, so pick the helper agent for
// the level and then go straight back to the agent the user had.
async function setLevel(agent, level) {
  if (!fs.existsSync(helperAgentFile(level))) {
    offerHelperAgents([level]).catch(showError);
    return;
  }
  await vscode.commands.executeCommand('workbench.action.chat.open', { mode: shortcuts.helperAgentName(level) });
  await vscode.commands.executeCommand('workbench.action.chat.open', { mode: agent });
  lastLevel = level;
  lastAgent = agent;
  updateStatusItem();
}

async function notSetUp() {
  const choice = await vscode.window.showInformationMessage(
    "Effort Level Switcher: the effort shortcuts aren't set up for this agent.",
    'Choose Agents'
  );
  if (choice === 'Choose Agents') {
    await chooseAgents();
  }
}

function agentFolders() {
  return agents.agentFolders({
    locations: vscode.workspace.getConfiguration('chat').get('agentFilesLocations'),
    workspaceFolders: (vscode.workspace.workspaceFolders ?? [])
      .filter((folder) => folder.uri.scheme === 'file')
      .map((folder) => ({ name: folder.name, path: folder.uri.fsPath })),
    homeDir: os.homedir(),
    userPromptsDir: path.join(userDataDir, 'prompts'),
  });
}

function listAgents() {
  const helpers = new Set(shortcuts.LEVELS.map((level) => shortcuts.helperAgentName(level.id)));
  const custom = [];
  for (const agent of agents.findAgents(agentFolders())) {
    const taken = [...agents.BUILT_IN_AGENTS, ...custom].some((other) => other.name === agent.name);
    if (!helpers.has(agent.name) && !taken) {
      custom.push(agent);
    }
  }
  custom.sort((a, b) => a.name.localeCompare(b.name));
  return [...agents.BUILT_IN_AGENTS, ...custom];
}

async function chooseAgents() {
  const selected = readSettings().agents;
  const items = listAgents().map((agent) => ({ label: agent.label, description: agent.source, name: agent.name }));
  for (const name of selected) {
    if (!items.some((item) => item.name === name)) {
      items.push({ label: name, description: 'not found in your agent folders', name });
    }
  }

  const picker = vscode.window.createQuickPick();
  picker.title = 'Effort Level Switcher: Choose Agents';
  picker.placeholder = 'Check the agents the effort shortcuts should keep you on';
  picker.canSelectMany = true;
  picker.matchOnDescription = true;
  picker.items = items;
  picker.selectedItems = items.filter((item) => selected.includes(item.name));
  picker.buttons = [{ iconPath: new vscode.ThemeIcon('gear'), tooltip: 'Open Effort Level Switcher Settings' }];
  picker.onDidTriggerButton(() => {
    picker.hide();
    vscode.commands.executeCommand('workbench.action.openSettings', `@ext:${extensionId}`);
  });
  picker.onDidAccept(() => {
    const chosen = picker.selectedItems.map((item) => item.name);
    picker.hide();
    // The configuration listener rewrites the shortcuts.
    vscode.workspace
      .getConfiguration(SECTION)
      .update('agents', chosen, vscode.ConfigurationTarget.Global)
      .then(undefined, showError);
  });
  picker.onDidHide(() => picker.dispose());
  picker.show();
}

function rememberAgentNames() {
  agentNamesByFile = new Map(agents.findAgents(agentFolders()).map((agent) => [agent.file, agent.name]));
}

// Keeps a chosen agent chosen when its `name:` changes.
async function followRenamedAgents() {
  const previous = agentNamesByFile;
  rememberAgentNames();
  const selected = readSettings().agents;
  let changed = false;
  for (const [file, oldName] of previous) {
    const newName = agentNamesByFile.get(file);
    const at = selected.indexOf(oldName);
    if (newName && newName !== oldName && at >= 0 && !selected.includes(newName)) {
      selected[at] = newName;
      changed = true;
    }
  }
  if (changed) {
    await vscode.workspace.getConfiguration(SECTION).update('agents', selected, vscode.ConfigurationTarget.Global);
  }
}

function watchAgentFolders() {
  watchers.forEach((watcher) => watcher.dispose());
  let timer;
  const onChange = () => {
    clearTimeout(timer);
    timer = setTimeout(() => enqueue(followRenamedAgents), 500);
  };
  watchers = agentFolders()
    .filter(({ dir }) => fs.existsSync(dir))
    .map(({ dir }) => {
      const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(dir), '*.md'));
      watcher.onDidCreate(onChange);
      watcher.onDidChange(onChange);
      watcher.onDidDelete(onChange);
      return watcher;
    });
}

function activate(context) {
  extensionId = context.extension.id;
  userDataDir = shortcuts.userDataDirFor(context.globalStorageUri.fsPath, fs.existsSync);

  statusItem = vscode.window.createStatusBarItem('effortLevelSwitcher.status', vscode.StatusBarAlignment.Right, 100);
  statusItem.name = 'Effort Level Switcher';
  statusItem.command = 'effortLevelSwitcher.chooseAgents';
  updateStatusItem();
  statusItem.show();

  context.subscriptions.push(
    statusItem,
    vscode.commands.registerCommand('effortLevelSwitcher.chooseAgents', () => chooseAgents().catch(showError)),
    vscode.commands.registerCommand('effortLevelSwitcher.createHelperAgents', () =>
      createMissingHelperAgents().catch(showError)
    ),
    vscode.commands.registerCommand('effortLevelSwitcher.setLevel', (args) =>
      enqueue(() => {
        if (!shortcuts.LEVELS.some((level) => level.id === args?.level)) {
          throw new Error(`unknown effort level "${args?.level}".`);
        }
        return setLevel(agentFromArgs(args), args.level);
      })
    ),
    vscode.commands.registerCommand('effortLevelSwitcher.cycle', (args) =>
      enqueue(() => setLevel(agentFromArgs(args), shortcuts.nextLevel(readSettings().cycle, lastLevel)))
    ),
    vscode.commands.registerCommand('effortLevelSwitcher.notSetUp', () => notSetUp().catch(showError)),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration(SECTION)) {
        updateStatusItem();
        enqueue(writeShortcuts);
      }
      if (event.affectsConfiguration('chat.agentFilesLocations')) {
        rememberAgentNames();
        watchAgentFolders();
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      rememberAgentNames();
      watchAgentFolders();
    }),
    { dispose: () => watchers.forEach((watcher) => watcher.dispose()) }
  );

  rememberAgentNames();
  watchAgentFolders();
  enqueue(writeShortcuts);

  const missing = shortcuts.levelsInUse(readSettings()).filter((level) => !fs.existsSync(helperAgentFile(level)));
  if (missing.length > 0) {
    offerHelperAgents(missing).catch(showError);
  }
}

function deactivate() {}

module.exports = { activate, deactivate };
