const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawn } = require('child_process');

const rootDir = __dirname;
const configPath = path.join(rootDir, 'dev.config.json');

if (!fs.existsSync(configPath)) {
  console.error('Missing dev.config.json in project root.');
  process.exit(1);
}

let config;
try {
  config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
} catch (err) {
  console.error('Failed to parse dev.config.json:', err.message);
  process.exit(1);
}

const isWin = process.platform === 'win32';
const backendDir = config.backendDir || 'backend';
const frontendDir = config.frontendDir || 'frontend';
const backendApp = config.backendApp || 'main:app';
const envProvider = (config.envProvider || 'venv').toLowerCase();
const envName = config.envName || 'venv';
const condaExe = config.condaExe || process.env.CONDA_EXE || (isWin ? 'conda.exe' : 'conda');

const backendCwd = path.join(rootDir, backendDir);
const frontendCwd = path.join(rootDir, frontendDir);
const frontendUrlFallback = config.frontendUrl || 'http://localhost:5173';

function resolveSystemPython() {
  return isWin ? 'python' : 'python3';
}

function resolveVenvPython() {
  const rel = isWin
    ? path.join(envName, 'Scripts', 'python.exe')
    : path.join(envName, 'bin', 'python');
  return path.join(backendCwd, rel);
}

function prefixStream(label, stream, onLine) {
  const rl = readline.createInterface({ input: stream });
  rl.on('line', (line) => {
    process.stdout.write(`[${label}] ${line}\n`);
    if (onLine) onLine(line);
  });
}

function openUrl(url) {
  if (!url) return;
  let cmd;
  let args;
  if (isWin) {
    cmd = 'cmd';
    args = ['/c', 'start', '', url];
  } else if (process.platform === 'darwin') {
    cmd = 'open';
    args = [url];
  } else {
    cmd = 'xdg-open';
    args = [url];
  }
  const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
  child.unref();
}

function spawnBackend() {
  if (envProvider === 'conda') {
    if (!envName) {
      console.error('envName must be set in dev.config.json when envProvider is "conda".');
      process.exit(1);
    }
    return spawn(condaExe, ['run', '-n', envName, 'python', '-m', 'uvicorn', backendApp, '--reload'], {
      cwd: backendCwd,
      env: process.env,
    });
  }

  const usesVenv = envProvider === 'venv' || envProvider === 'virtualenv';
  const pythonCmd = usesVenv ? resolveVenvPython() : resolveSystemPython();
  if (usesVenv && !fs.existsSync(pythonCmd)) {
    console.error(`Virtual environment python not found: ${pythonCmd}`);
    console.error('Update venvName in dev.config.json or create the venv first.');
    process.exit(1);
  }

  return spawn(pythonCmd, ['-m', 'uvicorn', backendApp, '--reload'], {
    cwd: backendCwd,
    env: process.env,
  });
}

function spawnFrontend() {
  const npmCmd = isWin ? 'npm.cmd' : 'npm';
  return spawn(npmCmd, ['run', 'dev'], {
    cwd: frontendCwd,
    env: process.env,
  });
}

const backend = spawnBackend();
const frontend = spawnFrontend();

let frontendOpened = false;
function maybeOpenFrontend(line) {
  if (frontendOpened) return;
  const match = line.match(/https?:\/\/(?:localhost|127\\.0\\.0\\.1):\\d+\\/?/);
  if (match) {
    frontendOpened = true;
    openUrl(match[0]);
    return;
  }
  if (line.includes('ready in') || line.includes('VITE v')) {
    frontendOpened = true;
    openUrl(frontendUrlFallback);
  }
}

prefixStream('backend', backend.stdout);
prefixStream('backend', backend.stderr);
prefixStream('frontend', frontend.stdout, maybeOpenFrontend);
prefixStream('frontend', frontend.stderr, maybeOpenFrontend);

let shuttingDown = false;

function shutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (backend && !backend.killed) backend.kill('SIGTERM');
  if (frontend && !frontend.killed) frontend.kill('SIGTERM');
  process.exit(code);
}

backend.on('exit', (code) => {
  if (code !== 0) {
    console.error(`Backend exited with code ${code}`);
    shutdown(code || 1);
  } else {
    shutdown(0);
  }
});

frontend.on('exit', (code) => {
  if (code !== 0) {
    console.error(`Frontend exited with code ${code}`);
    shutdown(code || 1);
  } else {
    shutdown(0);
  }
});

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
