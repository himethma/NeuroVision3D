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

function resolveSystemPython() {
  return isWin ? 'python' : 'python3';
}

function resolveVenvPython() {
  const rel = isWin
    ? path.join(envName, 'Scripts', 'python.exe')
    : path.join(envName, 'bin', 'python');
  return path.join(backendCwd, rel);
}

function prefixStream(label, stream) {
  const rl = readline.createInterface({ input: stream });
  rl.on('line', (line) => {
    process.stdout.write(`[${label}] ${line}\n`);
  });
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

prefixStream('backend', backend.stdout);
prefixStream('backend', backend.stderr);
prefixStream('frontend', frontend.stdout);
prefixStream('frontend', frontend.stderr);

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
