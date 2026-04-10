const fs = require('fs');
const path = require('path');
const readline = require('readline');
const net = require('net');
const { execFileSync } = require('child_process');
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
const backendPort = Number(config.backendPort || 8000);
const frontendPort = Number(config.frontendPort || 5173);
const livekitPort = Number(config.livekitPort || 7880);
const voiceAgentWorker = config.voiceAgentWorker || null;

const backendCwd = path.join(rootDir, backendDir);
const frontendCwd = path.join(rootDir, frontendDir);
const frontendUrlFallback = config.frontendUrl || `http://localhost:${frontendPort}`;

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

function spawnLiveKit() {
  const bin = isWin ? 'livekit-server.exe' : 'livekit-server';
  try {
    execFileSync(isWin ? 'where' : 'which', [bin], { stdio: 'ignore' });
  } catch {
    console.warn(`\n⚠  '${bin}' not found in PATH. Skipping local LiveKit server.`);
    console.warn('   Install it with: brew install livekit  (macOS)  or see https://docs.livekit.io/home/self-hosting/local\n');
    return null;
  }
  return spawn(bin, ['--dev', '--bind', '0.0.0.0', '--port', String(livekitPort)], {
    env: process.env,
  });
}

function spawnVoiceAgent() {
  const script = path.join(backendCwd, voiceAgentWorker);
  if (!fs.existsSync(script)) {
    console.warn(`\n⚠  Voice agent worker not found: ${script}. Skipping.\n`);
    return null;
  }

  if (envProvider === 'conda') {
    return spawn(condaExe, ['run', '-n', envName, 'python', script, 'start'], {
      cwd: backendCwd,
      env: process.env,
    });
  }

  const usesVenv = envProvider === 'venv' || envProvider === 'virtualenv';
  const pythonCmd = usesVenv ? resolveVenvPython() : resolveSystemPython();
  return spawn(pythonCmd, [script, 'start'], {
    cwd: backendCwd,
    env: process.env,
  });
}

function askYesNo(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      const normalized = answer.trim().toLowerCase();
      resolve(normalized === 'y' || normalized === 'yes');
    });
  });
}

function isPortInUse(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    const done = (inUse) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(inUse);
    };
    socket.setTimeout(500);
    socket.on('connect', () => done(true));
    socket.on('timeout', () => done(false));
    socket.on('error', () => done(false));
  });
}

function killPortUnix(port) {
  try {
    const output = execFileSync('lsof', ['-ti', `tcp:${port}`], { encoding: 'utf8' }).trim();
    if (!output) return [];
    const pids = output.split(/\s+/).map((value) => Number(value)).filter(Boolean);
    pids.forEach((pid) => {
      try {
        process.kill(pid, 'SIGTERM');
      } catch (err) {
        console.error(`Failed to kill PID ${pid} on port ${port}: ${err.message}`);
      }
    });
    return pids;
  } catch (err) {
    if (err.stdout && String(err.stdout).trim() === '') return [];
    console.error(`Unable to find process using port ${port}: ${err.message}`);
    return [];
  }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function killPidsUnix(pids, signal) {
  pids.forEach((pid) => {
    try {
      process.kill(pid, signal);
    } catch (err) {
      if (err && err.code !== 'ESRCH') {
        console.error(`Failed to send ${signal} to PID ${pid}: ${err.message}`);
      }
    }
  });
}

function getListeningPidsUnix(port) {
  try {
    const output = execFileSync('lsof', ['-ti', `tcp:${port}`], { encoding: 'utf8' }).trim();
    if (!output) return [];
    return output.split(/\s+/).map((value) => Number(value)).filter(Boolean);
  } catch (err) {
    if (err.stdout && String(err.stdout).trim() === '') return [];
    console.error(`Unable to inspect processes for port ${port}: ${err.message}`);
    return [];
  }
}

function killPortWin(port) {
  let output;
  try {
    output = execFileSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' });
  } catch (err) {
    console.error(`Unable to inspect ports on Windows: ${err.message}`);
    return [];
  }
  const pids = new Set();
  output.split('\n').forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('TCP')) return;
    const parts = trimmed.split(/\s+/);
    if (parts.length < 5) return;
    const localAddress = parts[1];
    const state = parts[3];
    const pid = Number(parts[4]);
    if (!Number.isFinite(pid)) return;
    if (state !== 'LISTENING') return;
    if (localAddress.endsWith(`:${port}`)) {
      pids.add(pid);
    }
  });
  pids.forEach((pid) => {
    try {
      execFileSync('taskkill', ['/PID', String(pid), '/F'], { stdio: 'ignore' });
    } catch (err) {
      console.error(`Failed to kill PID ${pid} on port ${port}: ${err.message}`);
    }
  });
  return Array.from(pids);
}

async function ensurePortFree(name, port) {
  if (!Number.isFinite(port)) return;
  const inUse = await isPortInUse(port);
  if (!inUse) return;
  const approved = await askYesNo(`${name} port ${port} is already in use. Kill the process using it? (y/N) `);
  if (!approved) {
    console.error(`${name} port ${port} is already in use. Aborting.`);
    process.exit(1);
  }
  const killed = isWin ? killPortWin(port) : killPortUnix(port);
  if (!killed.length) {
    console.error(`No processes were killed for ${name} port ${port}. Aborting.`);
    process.exit(1);
  }
  await delay(750);
  let stillInUse = await isPortInUse(port);
  if (stillInUse && !isWin) {
    const stubbornPids = getListeningPidsUnix(port);
    if (stubbornPids.length) {
      killPidsUnix(stubbornPids, 'SIGKILL');
      await delay(500);
      stillInUse = await isPortInUse(port);
    }
  }
  if (stillInUse) {
    console.error(`${name} port ${port} is still in use after attempting to kill processes. Aborting.`);
    process.exit(1);
  }
}

async function start() {
  await ensurePortFree('Backend', backendPort);
  await ensurePortFree('Frontend', frontendPort);

  // Optionally start LiveKit + voice agent if configured
  let livekit = null;
  let voiceAgent = null;

  if (voiceAgentWorker) {
    await ensurePortFree('LiveKit', livekitPort);
    livekit = spawnLiveKit();
    if (livekit) {
      prefixStream('livekit', livekit.stdout);
      prefixStream('livekit', livekit.stderr);
    }
  }

  const backend = spawnBackend();
  const frontend = spawnFrontend();

  if (voiceAgentWorker) {
    voiceAgent = spawnVoiceAgent();
    if (voiceAgent) {
      prefixStream('voice-agent', voiceAgent.stdout);
      prefixStream('voice-agent', voiceAgent.stderr);
    }
  }

  let frontendOpened = false;
  function maybeOpenFrontend(line) {
    if (frontendOpened) return;
    const match = line.match(/https?:\/\/(?:localhost|127\.0\.0\.1):\d+\/?/);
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
    if (voiceAgent && !voiceAgent.killed) voiceAgent.kill('SIGTERM');
    if (livekit && !livekit.killed) livekit.kill('SIGTERM');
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

  // Voice agent/livekit exits are non-fatal — log warning but don't shut down
  if (livekit) {
    livekit.on('exit', (code) => {
      if (!shuttingDown && code !== 0) {
        console.warn(`[livekit] LiveKit server exited with code ${code}`);
      }
    });
  }
  if (voiceAgent) {
    voiceAgent.on('exit', (code) => {
      if (!shuttingDown && code !== 0) {
        console.warn(`[voice-agent] Voice agent worker exited with code ${code}`);
      }
    });
  }

  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
}

start().catch((err) => {
  console.error(`Failed to start dev servers: ${err.message}`);
  process.exit(1);
});
