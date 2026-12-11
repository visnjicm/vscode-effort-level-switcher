// VS Code runs this with Node.js after the extension is uninstalled and VS Code restarts. It removes the
// keyboard shortcuts the extension added to keybindings.json.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { updateKeybindingsText } = require('./shortcuts');

function userDataDir() {
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA, 'Code', 'User');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'Code', 'User');
  }
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'Code', 'User');
}

const file = path.join(userDataDir(), 'keybindings.json');
try {
  const text = fs.readFileSync(file, 'utf8');
  const updated = updateKeybindingsText(text, []);
  if (updated !== text) {
    fs.writeFileSync(file, updated, 'utf8');
  }
} catch (err) {
  if (err.code !== 'ENOENT') {
    console.error(`Effort Level Switcher: could not remove its shortcuts from ${file}: ${err.message}`);
  }
}
