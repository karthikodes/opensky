// Headless replacement for openProgram in main.js. Names are checked against
// fixed tables and nothing goes through a shell.
const { execFile, spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { promisify } = require("node:util");
const { folders, programs } = require("../commands");
const { windowsApps, openWindowsApp } = require("../windows-apps");

const folderNames = {
  desktop: "Desktop",
  downloads: "Downloads",
  documents: "Documents",
  pictures: "Pictures",
  videos: "Videos",
};
const launchers = { darwin: "/usr/bin/open", win32: "explorer.exe" };
// Linux desktops can rename these folders, often into the system language.
// The app finds them through user-dirs.dirs, so the CLI reads that file too.
const xdgNames = {
  desktop: "DESKTOP",
  downloads: "DOWNLOAD",
  documents: "DOCUMENTS",
  pictures: "PICTURES",
  videos: "VIDEOS",
};
function xdgFolder(name, home, env) {
  const custom = env.XDG_CONFIG_HOME;
  const config = path.isAbsolute(custom || "")
    ? custom
    : path.join(home, ".config");
  let text;
  try {
    text = fs.readFileSync(path.join(config, "user-dirs.dirs"), "utf8");
  } catch {
    return null;
  }
  const line = new RegExp(
    "^XDG_" + xdgNames[name] + '_DIR="(\\$HOME/|/)([^"]*)"',
    "m",
  ).exec(text);
  if (!line) return null;
  return line[1] === "/" ? "/" + line[2] : path.join(home, line[2]);
}

function detach(file, args, run = spawn) {
  return new Promise((resolve, reject) => {
    const child = run(file, args, {
      detached: true,
      stdio: "ignore",
    });
    child.once("error", () =>
      reject(Error("Could not open " + path.basename(file) + ".")),
    );
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}

function createOpen({
  platform = process.platform,
  driver,
  home = os.homedir(),
  env = process.env,
  exec = promisify(execFile),
  run = spawn,
  openApp = openWindowsApp,
} = {}) {
  const mac = platform === "darwin";
  const launcher = launchers[platform] || "xdg-open";
  return async function open(name) {
    if (folders.includes(name)) {
      const folder = mac && name === "videos" ? "Movies" : folderNames[name];
      const dir =
        (platform === "linux" && xdgFolder(name, home, env)) ||
        path.join(home, folder);
      if (!fs.existsSync(dir))
        throw Error("Could not open the " + name + " folder.");
      // explorer.exe exits with 1 even on success, so don't wait on it.
      if (mac) await exec(launcher, [dir]);
      else await detach(launcher, [dir], run);
      return;
    }
    // The same allowlisted launcher as the app, so validate() and open agree.
    if (platform === "win32" && windowsApps.includes(name))
      return openApp(name);
    if (!Object.hasOwn(programs, name)) throw Error("Unsupported app");
    if (platform === "linux") return driver.launch(name);
    const target = programs[name][mac ? 0 : 1];
    if (mac) await exec(launcher, ["-a", target]);
    else if (target.endsWith(".exe")) await detach(target, [], run);
    else await detach(launcher, [target], run);
  };
}

module.exports = { createOpen };
