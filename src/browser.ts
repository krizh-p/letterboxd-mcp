import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium, type BrowserContext } from "playwright-core";

export const HOME = process.env.LETTERBOXD_MCP_HOME ?? join(homedir(), ".letterboxd-mcp");
export const EXPORT_ZIP = join(HOME, "export.zip");
export const EXPORT_DIR = join(HOME, "export");

const SIGN_IN_URL = "https://letterboxd.com/sign-in/";
const EXPORT_URL = "https://letterboxd.com/data/export/";
const LOGIN_TIMEOUT_MS = 5 * 60_000;

async function signedInUser(context: BrowserContext): Promise<string | undefined> {
  const cookies = await context.cookies("https://letterboxd.com");
  return cookies.find((c) => c.name === "letterboxd.signed.in.as")?.value || undefined;
}

async function withBrowser<T>(fn: (context: BrowserContext) => Promise<T>): Promise<T> {
  const profileDir = join(HOME, "profile");
  mkdirSync(profileDir, { recursive: true });
  const context = await chromium.launchPersistentContext(profileDir, {
    channel: process.env.LETTERBOXD_MCP_BROWSER ?? "chrome",
    headless: false,
    acceptDownloads: true,
  });
  try {
    return await fn(context);
  } finally {
    await context.close();
  }
}

export function login(): Promise<string> {
  return withBrowser(async (context) => {
    const existing = await signedInUser(context);
    if (existing) return existing;
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(SIGN_IN_URL);
    const deadline = Date.now() + LOGIN_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const user = await signedInUser(context);
      if (user) return user;
      await page.waitForTimeout(1000);
    }
    throw new Error("Timed out after 5 minutes waiting for Letterboxd sign-in.");
  });
}

export function downloadExport(): Promise<string> {
  return withBrowser(async (context) => {
    if (!(await signedInUser(context))) {
      throw new Error("Not signed in to Letterboxd. Run the `login` tool first.");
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
