// Finds the custom agents the chat Agent picker shows by reading their agent files. VS Code has no public
// API for this list, so this follows the folders VS Code reads agents from.

const fs = require('fs');
const path = require('path');

const BUILT_IN_AGENTS = [
  { name: 'agent', label: 'Agent', source: 'Built-in' },
  { name: 'ask', label: 'Ask', source: 'Built-in' },
];

// Default of VS Code's chat.agentFilesLocations setting.
const DEFAULT_LOCATIONS = { '.github/agents': true, '.claude/agents': true, '~/.copilot/agents': true };

function agentFolders({ locations, workspaceFolders, homeDir, userPromptsDir }) {
  const folders = [];
  const add = (dir, source) => {
    if (!folders.some((folder) => path.relative(folder.dir, dir) === '')) {
      folders.push({ dir, source });
    }
  };
  if (userPromptsDir) {
    add(userPromptsDir, 'User');
  }
  for (const [location, enabled] of Object.entries(locations ?? DEFAULT_LOCATIONS)) {
    if (!enabled) {
      continue;
    }
    if (location === '~' || location.startsWith('~/')) {
      add(path.join(homeDir, location.slice(2)), 'User');
    } else if (path.isAbsolute(location)) {
      add(location, 'User');
    } else {
      for (const folder of workspaceFolders) {
        add(path.join(folder.path, location), folder.name);
      }
    }
  }
  return folders;
}

function isAgentFile(dir, fileName) {
  if (/\.agent\.md$/i.test(fileName)) {
    return true;
  }
  // Claude agents are plain Markdown files.
  return /\.md$/i.test(fileName) && /[\\/]\.claude[\\/]agents$/i.test(dir);
}

function unquote(value) {
  if (/^"(?:[^"\\]|\\.)*"$/.test(value)) {
    try {
      return JSON.parse(value);
    } catch {
      return value.slice(1, -1);
    }
  }
  if (/^'.*'$/.test(value)) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  return value;
}

function parseAgentFile(text, fileName) {
  const fields = {};
  const header = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  for (const line of header ? header[1].split(/\r?\n/) : []) {
    const field = /^([A-Za-z][\w-]*):[ \t]*(.*?)[ \t]*$/.exec(line);
    if (field) {
      fields[field[1]] = unquote(field[2]);
    }
  }
  return {
    name: fields.name || fileName.replace(/(\.agent)?\.md$/i, ''),
    description: fields.description ?? '',
    userInvocable: fields['user-invocable'] !== 'false',
  };
}

// Every agent file in `folders` that the user can pick, including ones with the same name.
function findAgents(folders) {
  const found = [];
  for (const { dir, source } of folders) {
    let fileNames;
    try {
      fileNames = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const fileName of fileNames.sort()) {
      if (!isAgentFile(dir, fileName)) {
        continue;
      }
      const file = path.join(dir, fileName);
      try {
        const agent = parseAgentFile(fs.readFileSync(file, 'utf8'), fileName);
        if (agent.userInvocable) {
          found.push({ ...agent, label: agent.name, source, file });
        }
      } catch {
        // Not readable as a file; skip it.
      }
    }
  }
  return found;
}

module.exports = { BUILT_IN_AGENTS, agentFolders, parseAgentFile, findAgents };
