// Settings, shortcut entries and keybindings.json editing. No VS Code API here, so the tests and the
// uninstall script can use it too.

const path = require('path');

const LEVELS = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
  { id: 'xhigh', label: 'Extra High' },
  { id: 'max', label: 'Max' },
];
const LEVEL_IDS = LEVELS.map((level) => level.id);
const DEFAULT_CYCLE = ['low', 'medium', 'high', 'xhigh', 'max'];
const DEFAULT_KEYS = {
  low: 'ctrl+alt+1',
  medium: 'ctrl+alt+2',
  high: 'ctrl+alt+3',
  xhigh: 'ctrl+alt+4',
  max: 'ctrl+alt+5',
  cycle: 'ctrl+alt+e',
};
const COMMANDS = {
  setLevel: 'effortLevelSwitcher.setLevel',
  cycle: 'effortLevelSwitcher.cycle',
  notSetUp: 'effortLevelSwitcher.notSetUp',
};
const OWNED_COMMANDS = new Set(Object.values(COMMANDS));

function levelLabel(level) {
  return LEVELS.find((entry) => entry.id === level)?.label ?? level;
}

function helperAgentName(level) {
  return `effort-${level}`;
}

function helperAgentText(level, eol) {
  return [
    '---',
    `name: ${helperAgentName(level)}`,
    `description: "Sets the reasoning effort of the current chat's model to ${levelLabel(level)}. Used by the ` +
      'Effort Level Switcher VS Code extension, which switches back to the previous agent right away."',
    `reasoning-effort: ${level}`,
    'disable-model-invocation: true',
    '---',
    '',
    'Handle each request the way the default Agent would. This agent only exists so a VS Code keyboard ' +
      "shortcut can set the model's reasoning effort.",
    '',
  ].join(eol);
}

function normalizeSettings({ agents, cycle, keys }) {
  const validAgents = [];
  const skippedAgents = [];
  for (const value of Array.isArray(agents) ? agents : []) {
    const name = typeof value === 'string' ? value.trim() : '';
    if (name === '' || validAgents.includes(name) || skippedAgents.includes(name)) {
      continue;
    }
    // The name goes between single quotes in a when clause.
    if (/['\\\r\n]/.test(name)) {
      skippedAgents.push(name);
    } else {
      validAgents.push(name);
    }
  }

  const validCycle = (Array.isArray(cycle) ? cycle : []).filter(
    (level, index, all) => LEVEL_IDS.includes(level) && all.indexOf(level) === index
  );

  const validKeys = {};
  for (const [name, fallback] of Object.entries(DEFAULT_KEYS)) {
    const value = keys && typeof keys[name] === 'string' ? keys[name].trim() : fallback;
    if (value !== '') {
      validKeys[name] = value;
    }
  }

  return {
    agents: validAgents,
    skippedAgents,
    cycle: validCycle.length > 0 ? validCycle : DEFAULT_CYCLE,
    keys: validKeys,
  };
}

function levelsInUse({ cycle, keys }) {
  return LEVEL_IDS.filter((level) => keys[level] || (keys.cycle && cycle.includes(level)));
}

function nextLevel(cycle, current) {
  return cycle[(cycle.indexOf(current) + 1) % cycle.length];
}

// The extension's globalStorage folder is <profile folder>/globalStorage/<extension id>. A profile other than
// the default one keeps its own keybindings.json only if it doesn't share the default profile's shortcuts.
function userDataDirFor(globalStorageDir, exists) {
  const profileDir = path.dirname(path.dirname(globalStorageDir));
  const at = profileDir.lastIndexOf(`${path.sep}profiles${path.sep}`);
  if (at < 0 || exists(path.join(profileDir, 'keybindings.json'))) {
    return profileDir;
  }
  return profileDir.slice(0, at);
}

function buildEntries({ agents, keys }) {
  const bindings = LEVEL_IDS.filter((level) => keys[level]).map((level) => ({ key: keys[level], level }));
  if (keys.cycle) {
    bindings.push({ key: keys.cycle });
  }

  // VS Code uses the last matching entry, so these only answer when no agent entry below matches.
  const entries = bindings.map(({ key }) => ({
    key,
    command: COMMANDS.notSetUp,
    when: 'chatIsEnabled && inChatInput',
  }));
  for (const agent of agents) {
    const when = `chatIsEnabled && chatModeName == '${agent}'`;
    for (const { key, level } of bindings) {
      entries.push(
        level
          ? { key, command: COMMANDS.setLevel, args: { agent, level }, when }
          : { key, command: COMMANDS.cycle, args: { agent }, when }
      );
    }
  }
  return entries;
}

function endOfString(text, start) {
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === '\\') {
      i++;
    } else if (text[i] === '"') {
      return i;
    }
  }
  throw new Error('a string is not closed');
}

// Index just past the comment that starts at `start`, or `start` if no comment starts there.
function endOfComment(text, start) {
  if (text[start] !== '/') {
    return start;
  }
  if (text[start + 1] === '/') {
    const lineEnd = text.indexOf('\n', start);
    return lineEnd < 0 ? text.length : lineEnd;
  }
  if (text[start + 1] === '*') {
    const end = text.indexOf('*/', start + 2);
    if (end < 0) {
      throw new Error('a comment is not closed');
    }
    return end + 2;
  }
  return start;
}

// Index of the next character that is not whitespace or part of a comment.
function nextToken(text, from) {
  let i = from;
  while (i < text.length) {
    if (/\s/.test(text[i])) {
      i++;
      continue;
    }
    const end = endOfComment(text, i);
    if (end === i) {
      return i;
    }
    i = end;
  }
  return i;
}

function toStrictJson(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] === '"') {
      const end = endOfString(text, i);
      out += text.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    const commentEnd = endOfComment(text, i);
    if (commentEnd > i) {
      out += ' ';
      i = commentEnd;
      continue;
    }
    // VS Code accepts a comma before a closing bracket; JSON.parse does not.
    const trailingComma = text[i] === ',' && ']}'.includes(text[nextToken(text, i + 1)] ?? '?');
    out += trailingComma ? ' ' : text[i];
    i++;
  }
  return out;
}

function parseJsonc(text) {
  return JSON.parse(toStrictJson(text.replace(/^\uFEFF/, '')));
}

// Positions of the root array's brackets and the [start, end) range of each element.
function scanArray(text) {
  const elements = [];
  let open = -1;
  let depth = 0;
  let elementStart = -1;
  let lastEnd = 0;
  for (let i = nextToken(text, 0); i < text.length; i = nextToken(text, i + 1)) {
    const ch = text[i];
    if (depth === 0) {
      if (open >= 0 || ch !== '[') {
        break;
      }
      open = i;
      depth = 1;
    } else if (depth === 1 && (ch === ',' || ch === ']')) {
      if (elementStart >= 0) {
        elements.push({ start: elementStart, end: lastEnd });
        elementStart = -1;
      }
      if (ch === ']') {
        if (nextToken(text, i + 1) < text.length) {
          break;
        }
        return { open, close: i, elements };
      }
    } else {
      if (depth === 1 && elementStart < 0) {
        elementStart = i;
      }
      if (ch === '"') {
        i = endOfString(text, i);
      } else if (ch === '{' || ch === '[') {
        depth++;
      } else if (ch === '}' || ch === ']') {
        depth--;
      }
    }
    lastEnd = i + 1;
  }
  throw new Error('keybindings.json must contain one JSON array');
}

function isOwnedEntry(text) {
  try {
    const value = parseJsonc(text);
    return typeof value?.command === 'string' && OWNED_COMMANDS.has(value.command);
  } catch {
    return false;
  }
}

// Length of the spaces and `//` comment that end the line at `from`, or 0 if other text follows.
function restOfLine(text, from) {
  const match = /^[ \t]*(?:\/\/[^\r\n]*)?(?=\r?\n|$)/.exec(text.slice(from));
  return match ? match[0].length : 0;
}

function removeElement(text, { open, elements }, index) {
  const element = elements[index];
  if (index > 0) {
    // Drop the comma in front of the entry, but keep a comment on the comma's line.
    const comma = nextToken(text, elements[index - 1].end);
    const keep = comma + 1 + restOfLine(text, comma + 1);
    return text.slice(0, comma) + text.slice(comma + 1, keep) + text.slice(element.end);
  }
  if (elements.length > 1) {
    return text.slice(0, element.start) + text.slice(elements[1].start);
  }
  const next = nextToken(text, element.end);
  return text.slice(0, open + 1) + text.slice(text[next] === ',' ? next + 1 : element.end);
}

function indentOf(text, element) {
  if (!element) {
    return undefined;
  }
  const indent = text.slice(text.lastIndexOf('\n', element.start - 1) + 1, element.start);
  return /^[ \t]+$/.test(indent) ? indent : undefined;
}

function appendEntries(text, entries, eol) {
  const { open, elements } = scanArray(text);
  const indent = indentOf(text, elements[0]) ?? '    ';
  const block = entries
    .map((entry) =>
      JSON.stringify(entry, null, indent)
        .split('\n')
        .map((line) => indent + line)
        .join(eol)
    )
    .join(`,${eol}`);
  if (elements.length === 0) {
    return text.slice(0, open + 1) + eol + block + text.slice(open + 1);
  }
  const last = elements[elements.length - 1];
  const cut = last.end + restOfLine(text, last.end);
  return text.slice(0, last.end) + ',' + text.slice(last.end, cut) + eol + block + text.slice(cut);
}

// Replaces this extension's entries in keybindings.json with `entries`, leaving every other entry and
// comment as it is.
function updateKeybindingsText(text, entries) {
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
  let body = text.slice(bom.length);
  if (body.trim() === '' && entries.length === 0) {
    return text;
  }
  const eol = body.includes('\r\n') ? '\r\n' : '\n';
  if (body.trim() === '') {
    body = `[${eol}]${eol}`;
  }
  try {
    parseJsonc(body);
  } catch (err) {
    throw new Error(`keybindings.json was not changed because it has an error: ${err.message}`);
  }

  for (;;) {
    const array = scanArray(body);
    const index = array.elements.findLastIndex((element) => isOwnedEntry(body.slice(element.start, element.end)));
    if (index < 0) {
      break;
    }
    body = removeElement(body, array, index);
  }
  if (entries.length > 0) {
    body = appendEntries(body, entries, eol);
  }
  parseJsonc(body);
  return bom + body;
}

module.exports = {
  LEVELS,
  COMMANDS,
  levelLabel,
  helperAgentName,
  helperAgentText,
  normalizeSettings,
  levelsInUse,
  nextLevel,
  userDataDirFor,
  buildEntries,
  parseJsonc,
  updateKeybindingsText,
};
