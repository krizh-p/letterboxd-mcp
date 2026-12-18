import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium, type BrowserContext } from "playwright-core";

export const HOME = process.env.LETTERBOXD_MCP_HOME ?? join(homedir(), ".letterboxd-mcp");
export const EXPORT_ZIP = join(HOME, "export.zip");
export const EXPORT_DIR = join(HOME, "export");
const PROFILE_DIR = join(HOME, "profile");

const SIGN_IN_URL = "https://letterboxd.com/sign-in/";
const EXPORT_URL = "https://letterboxd.com/data/export/";

function chromePath(): string {
  const env = process.env;
  const candidates = env.LETTERBOXD_MCP_CHROME
    ? [env.LETTERBOXD_MCP_CHROME]
    : process.platform === "win32"
      ? [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA]
          .filter((dir) => dir !== undefined)
          .map((dir) => join(dir, "Google", "Chrome", "Application", "chrome.exe"))
      : process.platform === "darwin"
        ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
        : ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"];
  const found = candidates.find((path) => existsSync(path));
  if (!found) throw new Error("Google Chrome not found. Set LETTERBOXD_MCP_CHROME to its executable path.");
  return found;
}

async function signedInUser(context: BrowserContext): Promise<string | undefined> {
  const cookies = await context.cookies("https://letterboxd.com");
  return cookies.find((c) => c.name === "letterboxd.signed.in.as")?.value || undefined;
}

async function withBrowser<T>(fn: (context: BrowserContext) => Promise<T>): Promise<T> {
  mkdirSync(PROFILE_DIR, { recursive: true });
  const context = await chromium
    .launchPersistentContext(PROFILE_DIR, { executablePath: chromePath(), headless: false, acceptDownloads: true })
    .catch((e: Error) => {
      throw new Error(`Could not start Chrome on the Letterboxd profile. If the sign-in window is still open, close it and retry. (${e.message})`);
    });
  try {
    return await fn(context);
  } finally {
    await context.close();
  }
}

// Sign-in runs in plain, unautomated Chrome: Letterboxd's sign-in form rejects automated browsers.
// The returned promise settles when the user closes the window, which flushes the session to the profile.
export function openSignIn(): Promise<void> {
  mkdirSync(PROFILE_DIR, { recursive: true });
  const chrome = spawn(
    chromePath(),
    [`--user-data-dir=${PROFILE_DIR}`, "--no-first-run", "--no-default-browser-check", SIGN_IN_URL],
    { stdio: "ignore", detached: true },
  );
  chrome.unref();
  return new Promise((resolve, reject) => chrome.on("exit", () => resolve()).on("error", reject));
}

export function signedInAs(): Promise<string | undefined> {
  return withBrowser(signedInUser);
}

export function downloadExport(): Promise<string> {
  return withBrowser(async (context) => {
    if (!(await signedInUser(context))) {
      throw new Error("Not signed in to Letterboxd. Call `login`, have the user sign in and close the window, then retry.");
    }
    const page = context.pages()[0] ?? (await context.newPage());
    const download = page.waitForEvent("download", { timeout: 60_000 });
    download.catch(() => {});
    await page.goto(EXPORT_URL).catch((e: Error) => {
      if (!e.message.includes("Download is starting")) throw e;
    });
    await (await download).saveAs(EXPORT_ZIP);
    return EXPORT_ZIP;
  });
}
