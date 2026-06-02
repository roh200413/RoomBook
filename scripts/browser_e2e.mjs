import { spawn, spawnSync } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runtimeDir = path.join(root, ".runtime");
const logDir = path.join(runtimeDir, "logs");

async function trace(message) {
  await mkdir(logDir, { recursive: true }).catch(() => {});
  await import("node:fs/promises").then((fs) =>
    fs.appendFile(path.join(logDir, "browser-e2e.trace.log"), `${new Date().toISOString()} ${message}\n`)
  ).catch(() => {});
}

function argValue(name, fallback = "") {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function findBrowser() {
  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  ];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error("Chrome or Edge was not found.");
  return found;
}

function findNpm() {
  return "npm.cmd";
}

async function waitForHttp(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (response.status >= 200 && response.status < 500) return;
    } catch {
      // keep polling while the local dev server starts
    }
    await sleep(300);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function spawnProcess(command, args, options = {}) {
  const shellPath = process.env.ComSpec || "C:\\Windows\\System32\\cmd.exe";
  const spawnCommand = command.toLowerCase().endsWith(".cmd") ? shellPath : command;
  const spawnArgs = command.toLowerCase().endsWith(".cmd") ? ["/d", "/s", "/c", command, ...args] : args;
  const child = spawn(spawnCommand, spawnArgs, {
    cwd: options.cwd || root,
    env: { ...process.env, ...(options.env || {}) },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let stdout = "";
  let stderr = "";
  child.stdout?.on("data", (chunk) => {
    stdout += chunk.toString();
  });
  child.stderr?.on("data", (chunk) => {
    stderr += chunk.toString();
  });
  child.output = () => ({ stdout, stderr });
  child.on("error", (error) => {
    stderr += String(error.stack || error);
  });
  return child;
}

async function stopProcess(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32" && child.pid) {
    spawnSync(process.env.ComSpec || "C:\\Windows\\System32\\cmd.exe", ["/d", "/s", "/c", "taskkill", "/PID", String(child.pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
  } else {
    child.kill("SIGKILL");
  }
  await Promise.race([
    new Promise((resolve) => child.once("exit", resolve)),
    sleep(3000),
  ]);
}

class CdpBrowser {
  constructor(ws, browserProcess, profileDir) {
    this.ws = ws;
    this.browserProcess = browserProcess;
    this.profileDir = profileDir;
    this.nextId = 1;
    this.pending = new Map();
    ws.onmessage = (event) => {
      const payload = JSON.parse(event.data);
      if (payload.id && this.pending.has(payload.id)) {
        const { resolve, reject } = this.pending.get(payload.id);
        this.pending.delete(payload.id);
        if (payload.error) reject(new Error(payload.error.message || JSON.stringify(payload.error)));
        else resolve(payload.result);
      }
    };
  }

  send(method, params = {}, sessionId = undefined) {
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  async newPage(url) {
    const target = await this.send("Target.createTarget", { url: "about:blank" });
    const attached = await this.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
    await this.send("Page.enable", {}, attached.sessionId);
    await this.send("Runtime.enable", {}, attached.sessionId);
    await this.send("Page.navigate", { url }, attached.sessionId);
    await this.waitForFunction(attached.sessionId, "document.readyState === 'complete' || document.readyState === 'interactive'", 10000);
    return attached.sessionId;
  }

  async evaluate(sessionId, expression) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    }, sessionId);
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.text || "Browser evaluation failed.");
    }
    return result.result?.value;
  }

  async waitForFunction(sessionId, expression, timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const ok = await this.evaluate(sessionId, `Boolean(${expression})`);
      if (ok) return;
      await sleep(250);
    }
    const body = await this.evaluate(sessionId, "document.body?.innerText || ''").catch(() => "");
    throw new Error(`Timed out waiting for browser condition: ${expression}\n${body.slice(0, 1000)}`);
  }

  async close() {
    try {
      this.ws.close();
    } catch {
      // ignore close errors
    }
    await stopProcess(this.browserProcess);
    await rm(this.profileDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function launchBrowser(label) {
  await mkdir(logDir, { recursive: true });
  const port = 9222 + Math.floor(Math.random() * 1000);
  const profileDir = path.join(runtimeDir, `${label}-browser-profile`);
  await rm(profileDir, { recursive: true, force: true }).catch(() => {});
  await mkdir(profileDir, { recursive: true });

  const browser = spawnProcess(findBrowser(), [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
    "about:blank",
  ]);

  await waitForHttp(`http://127.0.0.1:${port}/json/version`, 15000);
  const version = await fetch(`http://127.0.0.1:${port}/json/version`).then((response) => response.json());
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error("Failed to connect to browser DevTools."));
  });
  return new CdpBrowser(ws, browser, profileDir);
}

async function runOutageCheck() {
  const frontendPort = Number(argValue("--frontend-port", "5175"));
  const deadApiBase = argValue("--dead-api-base", "http://127.0.0.1:65534/api/v1");
  const frontendBase = `http://127.0.0.1:${frontendPort}`;
  const frontendDir = path.join(root, "frontend");
  let frontend = null;
  let browser = null;

  try {
    console.log("==> Start outage UI frontend");
    await trace("outage: start frontend");
    frontend = spawnProcess(findNpm(), ["run", "dev", "--", "--host", "127.0.0.1", "--port", String(frontendPort), "--strictPort"], {
      cwd: frontendDir,
      env: { VITE_API_BASE_URL: deadApiBase },
    });
    await trace("outage: wait frontend");
    await waitForHttp(frontendBase, 15000);
    console.log("==> Outage UI frontend ready");
    await trace("outage: frontend ready");

    await trace("outage: launch browser");
    browser = await launchBrowser("outage");
    await trace("outage: browser ready");
    const outageText = "\uc11c\ubc84 \uc5f0\uacb0\uc774 \ub04a\uacbc\uc2b5\ub2c8\ub2e4.";

    console.log("==> User outage banner");
    await trace("outage: user page open");
    const user = await browser.newPage(`${frontendBase}/?tab=reservation`);
    await trace("outage: user page wait text");
    await browser.waitForFunction(user, `document.body && document.body.innerText.includes(${JSON.stringify(outageText)})`, 20000);
    await trace("outage: user text found");

    console.log("==> Admin outage banner");
    await trace("outage: admin page open");
    const admin = await browser.newPage(`${frontendBase}/admin`);
    await trace("outage: admin page wait text");
    await browser.waitForFunction(admin, `document.body && document.body.innerText.includes(${JSON.stringify(outageText)})`, 20000);
    await trace("outage: admin text found");

    console.log("Outage UI check passed.");
  } finally {
    await browser?.close();
    if (frontend) {
      const { stdout, stderr } = frontend.output();
      await stopProcess(frontend);
      await import("node:fs/promises").then((fs) => Promise.all([
        fs.writeFile(path.join(logDir, "outage-ui.stdout.log"), stdout),
        fs.writeFile(path.join(logDir, "outage-ui.stderr.log"), stderr),
      ])).catch(() => {});
    }
  }
}

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function toIso(date, minutes) {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${dateKey(date)}T${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:00`;
}

function overlaps(start, end, reservation) {
  if (reservation.cancelled_at) return false;
  const existingStart = new Date(reservation.start_at).getTime();
  const existingEnd = new Date(reservation.end_at).getTime();
  return new Date(start).getTime() < existingEnd && new Date(end).getTime() > existingStart;
}

async function apiJson(apiBase, pathName, options = {}) {
  const response = await fetch(`${apiBase}${pathName}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    },
  });
  if (!response.ok) {
    throw new Error(`${pathName} failed: ${response.status} ${await response.text()}`);
  }
  return response.json();
}

async function findBookingTarget(apiBase) {
  const rooms = await apiJson(apiBase, "/rooms");
  const room = rooms.find((item) => item.is_active) || rooms[0];
  if (!room) throw new Error("No room is available for browser E2E.");

  const targetDate = new Date();
  targetDate.setDate(targetDate.getDate() + 1);
  targetDate.setHours(0, 0, 0, 0);
  const date = dateKey(targetDate);
  const reservations = await apiJson(apiBase, `/reservations?room_id=${room.id}&date=${date}`);

  for (let minutes = 8 * 60; minutes + 60 <= 22 * 60; minutes += 30) {
    const start = toIso(targetDate, minutes);
    const end = toIso(targetDate, minutes + 60);
    if (!reservations.some((reservation) => overlaps(start, end, reservation))) {
      return {
        room,
        date,
        start,
        end,
        startLabel: start.slice(11, 16),
        secondLabel: toIso(targetDate, minutes + 30).slice(11, 16),
        endLabel: end.slice(11, 16),
      };
    }
  }
  throw new Error(`No available one-hour slot for ${room.name} on ${date}.`);
}

async function runBookingE2E() {
  const apiBase = argValue("--api-base", "http://127.0.0.1:8000/api/v1").replace(/\/$/, "");
  const frontendBase = argValue("--frontend-base", "http://127.0.0.1:5174").replace(/\/$/, "");
  const pin = "9090";
  const purpose = `Browser E2E ${Date.now()}`;
  const target = await findBookingTarget(apiBase);
  let browser = null;
  let created = null;

  try {
    browser = await launchBrowser("booking");
    console.log("==> Browser booking page");
    const page = await browser.newPage(`${frontendBase}/?tab=reservation&room=${target.room.id}&date=${target.date}`);
    await browser.waitForFunction(page, "document.querySelector('.reservation-page-v2')", 15000);

    console.log("==> Click and input reservation");
    await browser.evaluate(page, `
      (() => {
        const clickSlot = (label) => {
          const button = [...document.querySelectorAll('.reservation-slot.open')]
            .find((item) => item.querySelector('span')?.textContent.trim() === label);
          if (!button) throw new Error('slot not found: ' + label);
          button.click();
        };
        clickSlot(${JSON.stringify(target.startLabel)});
      })()
    `);
    await sleep(350);
    await browser.evaluate(page, `
      (() => {
        const clickSlot = (label) => {
          const button = [...document.querySelectorAll('.reservation-slot.open')]
            .find((item) => item.querySelector('span')?.textContent.trim() === label);
          if (!button) throw new Error('slot not found: ' + label);
          button.click();
        };
        clickSlot(${JSON.stringify(target.secondLabel)});
        const setValue = (selector, value) => {
          const input = document.querySelector(selector);
          if (!input) throw new Error('input not found: ' + selector);
          input.focus();
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(input, value);
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        };
        setValue('input[name="reserver_name"]', 'Browser E2E');
        setValue('input[name="team_name"]', 'QA');
        setValue('input[name="purpose"]', ${JSON.stringify(purpose)});
        setValue('input[name="pin"]', ${JSON.stringify(pin)});
      })()
    `);
    await browser.waitForFunction(page, "!document.querySelector('.booking-submit')?.disabled", 10000);
    await browser.evaluate(page, "document.querySelector('.booking-submit').click()");
    await browser.waitForFunction(page, "document.querySelector('.reservation-success-card')", 15000);

    const reservations = await apiJson(apiBase, `/reservations?room_id=${target.room.id}&date=${target.date}`);
    created = reservations.find((reservation) => reservation.purpose === purpose);
    if (!created) throw new Error("Browser-created reservation was not found through API.");

    console.log("==> Calendar reflects reservation");
    const calendar = await browser.newPage(`${frontendBase}/?tab=calendar`);
    await browser.waitForFunction(calendar, `document.body && document.body.innerText.includes(${JSON.stringify(purpose)})`, 15000);
    await browser.evaluate(calendar, `
      (() => {
        const event = [...document.querySelectorAll('.cal-event, .cal-month-event')]
          .find((item) => item.innerText.includes(${JSON.stringify(purpose)}));
        if (!event) throw new Error('calendar event not found');
        event.click();
      })()
    `);
    await browser.waitForFunction(calendar, `document.querySelector('.reservation-page-v2') && document.body.innerText.includes(${JSON.stringify(purpose)})`, 10000);

    console.log("==> Room board reflects reservation");
    const board = await browser.newPage(`${frontendBase}/?tab=tablet&room=${target.room.id}&date=${target.date}`);
    await browser.waitForFunction(board, `document.querySelector('.board-v2') && document.body.innerText.includes(${JSON.stringify(purpose)})`, 15000);

    console.log("Browser booking E2E passed.");
    console.log(`Room: ${target.room.name}`);
    console.log(`Reservation: ${created.id}`);
    console.log(`Slot: ${target.startLabel}-${target.endLabel}`);
  } finally {
    if (created) {
      await fetch(`${apiBase}/reservations/${created.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      }).catch(() => {});
    }
    await browser?.close();
  }
}

const command = process.argv[2];
if (command === "outage") {
  await runOutageCheck();
} else if (command === "booking") {
  await runBookingE2E();
} else {
  throw new Error("Usage: node scripts/browser_e2e.mjs <outage|booking>");
}
