const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { agentFolders, parseAgentFile } = require('../agents');

test('reads the name and description from the agent file', () => {
  const agent = parseAgentFile(
    '---\r\nname: code-reviewer\r\ndescription: "Reviews \\"C\\" code"\r\n---\r\nBody',
    'other.agent.md'
  );
  assert.deepEqual(agent, {
    name: 'code-reviewer',
    description: 'Reviews "C" code',
    userInvocable: true,
  });
});

test('falls back to the file name and notices agents hidden from the picker', () => {
  assert.equal(parseAgentFile('No front matter', 'reviewer.agent.md').name, 'reviewer');
  assert.equal(parseAgentFile('---\nuser-invocable: false\n---\n', 'helper.md').userInvocable, false);
});

test('finds the agent folders the way chat.agentFilesLocations describes them', () => {
  const folders = agentFolders({
    locations: { '.github/agents': true, '~/.copilot/agents': true, 'disabled/agents': false },
    workspaceFolders: [
      { name: 'one', path: path.resolve('/work/one') },
      { name: 'two', path: path.resolve('/work/two') },
    ],
    homeDir: path.resolve('/home/me'),
    userPromptsDir: path.resolve('/home/me/.copilot/agents'),
  });
  assert.deepEqual(folders, [
    { dir: path.resolve('/home/me/.copilot/agents'), source: 'User' },
    { dir: path.resolve('/work/one/.github/agents'), source: 'one' },
    { dir: path.resolve('/work/two/.github/agents'), source: 'two' },
  ]);
});
