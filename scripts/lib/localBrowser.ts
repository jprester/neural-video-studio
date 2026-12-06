import { chromium } from "playwright";
import { existsSync } from "node:fs";
import { createServer } from "vite";
export async function localBrowser() {
  const server = await createServer({
    server: { host: "127.0.0.1", port: 5180, strictPort: false },
  });
  await server.listen();
  try {
    const executablePath =
      process.env.CHROMIUM_PATH ||
      (process.platform === "darwin" &&
      existsSync("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
        ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
        : undefined);
    const browser = await chromium.launch({ executablePath });
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
    });
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      return ["127.0.0.1", "localhost"].includes(url.hostname) ||
        ["data:", "blob:"].includes(url.protocol)
        ? route.continue()
        : route.abort();
    });
    return {
      server,
      browser,
      context,
      url: server.resolvedUrls!.local[0]!,
      close: async () => {
        await browser.close();
        await server.close();
      },
    };
  } catch (e) {
    await server.close();
    throw e;
  }
}
export function assetUrl(root: string, file: string) {
  return `/@fs/${encodeURI(`${root}/${file}`)}`;
}
