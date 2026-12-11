const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const {
  buildEntries,
  nextLevel,
  normalizeSettings,
  parseJsonc,
  updateKeybindingsText,
  userDataDirFor,
} = require('../shortcuts');

const OWN = [
  {
    key: 'ctrl+alt+3',
    command: 'effortLevelSwitcher.setLevel',
    args: { agent: 'agent', level: 'high' },
    when: 'x',
  },
];

const ORIGINAL = [
  '// Place your key bindings in this file',
  '[',
  '    {',
  '        "key": "ctrl+alt+m",',
  '        "command": "workbench.action.chat.switchToNextPinnedModel" // pinned models',
  '    } // last entry',
  ']',
  '',
].join('\r\n');

test('adds the entries at the end and keeps other entries and comments', () => {
  const expected = [
    '// Place your key bindings in this file',
    '[',
    '    {',
    '        "key": "ctrl+alt+m",',
    '        "command": "workbench.action.chat.switchToNextPinnedModel" // pinned models',
    '    }, // last entry',
    '    {',
    '        "key": "ctrl+alt+3",',
    '        "command": "effortLevelSwitcher.setLevel",',
    '        "args": {',
    '            "agent": "agent",',
    '            "level": "high"',
    '        },',
    '        "when": "x"',
    '    }',
    ']',
    '',
  ].join('\r\n');
  assert.equal(updateKeybindingsText(ORIGINAL, OWN), expected);
});

test('running again changes nothing, and removing the entries gives back the original file', () => {
  const updated = updateKeybindingsText(ORIGINAL, OWN);
  assert.equal(updateKeybindingsText(updated, OWN), updated);
  assert.equal(updateKeybindingsText(updated, []), ORIGINAL);
});

test('replaces only its own entries, wherever they are', () => {
  const text = JSON.stringify(
    [
      { key: 'a', command: 'first' },
      { key: 'b', command: 'effortLevelSwitcher.cycle', args: { agent: 'old' } },
      { key: 'c', command: 'effortLevelSwitcher.chooseAgents' },
    ],
    null,
    4
  );
  const commands = parseJsonc(updateKeybindingsText(text, OWN)).map((entry) => entry.command);
  assert.deepEqual(commands, ['first', 'effortLevelSwitcher.chooseAgents', 'effortLevelSwitcher.setLevel']);
});

test('handles a trailing comma and an empty or missing file', () => {
  const trailing = '[\n    { "key": "a", "command": "b" },\n]\n';
  const updated = updateKeybindingsText(trailing, OWN);
  assert.equal(parseJsonc(updated).length, 2);
  assert.equal(updateKeybindingsText(updated, []), trailing);
  assert.deepEqual(parseJsonc(updateKeybindingsText('', OWN)), OWN);
  assert.equal(updateKeybindingsText('', []), '');
});

test('leaves a file with a syntax error alone', () => {
  assert.throws(() => updateKeybindingsText('[ { "key": ', OWN), /was not changed/);
});

test('puts the fallback entries before the agent entries', () => {
  const entries = buildEntries(normalizeSettings({ agents: ['agent', 'code-reviewer'] }));
  assert.equal(entries.length, 18);
  assert.ok(entries.slice(0, 6).every((entry) => entry.command === 'effortLevelSwitcher.notSetUp'));
  assert.deepEqual(entries[6], {
    key: 'ctrl+alt+1',
    command: 'effortLevelSwitcher.setLevel',
    args: { agent: 'agent', level: 'low' },
    when: "chatIsEnabled && chatModeName == 'agent'",
  });
  assert.deepEqual(entries[17], {
    key: 'ctrl+alt+e',
    command: 'effortLevelSwitcher.cycle',
    args: { agent: 'code-reviewer' },
    when: "chatIsEnabled && chatModeName == 'code-reviewer'",
  });
});

test('cleans up the settings', () => {
  const settings = normalizeSettings({
    agents: [' agent ', 'agent', "it's", ''],
    cycle: ['high', 'nope', 'high'],
    keys: { max: '', cycle: 'ctrl+e' },
  });
  assert.deepEqual(settings.agents, ['agent']);
  assert.deepEqual(settings.skippedAgents, ["it's"]);
  assert.deepEqual(settings.cycle, ['high']);
  assert.equal(settings.keys.max, undefined);
  assert.equal(settings.keys.cycle, 'ctrl+e');
  assert.equal(settings.keys.low, 'ctrl+alt+1');
  assert.deepEqual(normalizeSettings({ cycle: [] }).cycle, ['low', 'medium', 'high', 'xhigh', 'max']);
});

test('steps through the cycle and starts at the first level', () => {
  const cycle = ['low', 'medium', 'high', 'xhigh'];
  assert.equal(nextLevel(cycle, undefined), 'low');
  assert.equal(nextLevel(cycle, 'max'), 'low');
  assert.equal(nextLevel(cycle, 'high'), 'xhigh');
  assert.equal(nextLevel(cycle, 'xhigh'), 'low');
});

test('finds the folder that holds keybindings.json from the extension storage folder', () => {
  const user = path.resolve('/AppData/Code/User');
  const storage = (profile) => path.join(profile, 'globalStorage', 'visnjicm.effort-level-switcher');
  assert.equal(userDataDirFor(storage(user), () => false), user);
  const profile = path.join(user, 'profiles', 'builtin', 'agents');
  assert.equal(userDataDirFor(storage(profile), () => false), user);
  assert.equal(userDataDirFor(storage(profile), () => true), profile);
});
