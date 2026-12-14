const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const dir = path.resolve(__dirname, "../.faultline");
const stop = path.join(dir, "stop.request");
const log = path.join(dir, "background.log");

async function running() {
  try {
    const response = await fetch("http://127.0.0.1:4317/data", {
      signal: AbortSignal.timeout(1500), redirect: "error"
    });
    const data = await response.json();
    return response.ok && Array.isArray(data.feeds) && Array.isArray(data.reports);
  } catch {
    return false;
  }
}

async function main(action) {
  if (!["start", "stop"].includes(action)) throw Error("Choose start or stop.");
  const start = action === "start";
  if (await running() === start) return;
  fs.mkdirSync(dir, { recursive: true });
  if (start) {
    const off=path.join(dir,"power.off");
    if(fs.existsSync(off)){
      fs.writeFileSync(path.join(dir,"resumed"),String(Date.now()));
      fs.unlinkSync(off);
    }
    fs.rmSync(stop, { force: true });
    const fd = fs.openSync(log, "a");
    const child = spawn(process.execPath, [path.join(__dirname, "server.cjs"), "--background"], {
      detached: true, windowsHide: true, stdio: ["ignore", fd, fd]
    });
    fs.closeSync(fd);
    child.unref();
  } else {
    // Only a background monitor in this directory honors the request.
    fs.writeFileSync(stop, "");
  }
  for (let i = 0; i < 40; i++) {
    await delay(250);
    if (await running() === start) return;
  }
  throw Error(start ? "Monitor did not start. Check " + log :
    "Monitor still running. If started in a terminal, press Ctrl+C there.");
}
main(process.argv[2]).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
