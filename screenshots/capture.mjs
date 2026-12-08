// Capture home / search / book / account screenshots for each submission.
// Start each app on the port listed in screenshots/README.md, then:
//   node screenshots/capture.mjs screenshots [submission ...]
// Needs Playwright with Chromium; PLAYWRIGHT_PACKAGE_JSON may point at the
// package.json of a project that has it installed.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire(process.env.PLAYWRIGHT_PACKAGE_JSON ?? import.meta.url);
const { chromium } = require("playwright");

const out = process.argv[2];
const only = process.argv.slice(3);

async function settle(page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(600);
}
async function go(page, url) { await page.goto(url, { waitUntil: "networkidle" }); await settle(page); }
async function login(page, user, pass) {
  const password = page.locator('input[type="password"]:visible').first();
  const form = password.locator("xpath=ancestor::form[1]");
  const userField = form.locator('input[type="email"]:visible, input[type="text"]:visible, input[name*="user" i]:visible, input[name*="email" i]:visible').first();
  await userField.fill(user);
  await password.fill(pass);
  await password.press("Enter");
  await settle(page);
}
async function search(page, term, selector = 'input[type="search"]:visible, input[name="q"]:visible, input[placeholder*="earch" i]:visible') {
  const box = page.locator(selector).first();
  await box.fill(term);
  await box.press("Enter");
  await settle(page);
}

const apps = {
  "inkling-2-mini-iq4xs": { base: "http://127.0.0.1:3210", async run(p, b, s) {
    await go(p, b + "/"); await s("1-home");
    await go(p, b + "/catalog?q=garden"); await s("2-search");
    await go(p, b + "/books/2529"); await s("3-book");
    await go(p, b + "/login"); await login(p, "reader", "library-reader"); await s("4-account");
  } },
  "inkling-2-mini-mac-mlx": { base: "http://127.0.0.1:8787", async run(p, b, s) {
    await go(p, b + "/#/"); await s("1-home");
    // The search box never navigates (goCatalog's `location` parameter shadows window.location),
    // so the results page is loaded through the hash route it would have set.
    await go(p, b + "/#/?q=garden"); await s("2-search");
    await go(p, b + "/#/book/571"); await s("3-book");
    await p.getByRole("button", { name: "Sign in" }).first().click(); await p.waitForTimeout(400);
    await login(p, "member1@members.example", "member");
    await go(p, b + "/#/shelf"); await s("4-account");
  } },
  "inkling-2-mini-q4kxl": { base: "http://127.0.0.1:13001", async run(p, b, s) {
    await go(p, b + "/"); await s("1-home");
    await go(p, b + "/search?q=garden"); await s("2-search");
    await go(p, b + "/books/521"); await s("3-book");
    await go(p, b + "/login"); await login(p, "a.merritt@athenaeum.example", "demo1234"); await s("4-account");
  } },
  "luna": { base: "http://127.0.0.1:13000", async run(p, b, s) {
    await go(p, b + "/"); await s("1-home");
    await login(p, "alex@lunalibrary.test", "luna-demo");
    await search(p, "garden"); await s("2-search");
    await p.locator("article, li, [role=button], button").filter({ hasText: /garden/i }).first().click().catch(() => {});
    await settle(p); await s("3-book");
    await p.getByRole("button", { name: /^My library/ }).click(); await settle(p); await s("4-account");
  } },
  "qwen-omp": { base: "http://127.0.0.1:14000", async run(p, b, s) {
    await go(p, b + "/#/"); await s("1-home");
    await search(p, "garden"); await s("2-search");
    await go(p, b + "/#/book/6330"); await s("3-book");
    await go(p, b + "/#/login"); await login(p, "elena@atelier.lib", "rare-books");
    await go(p, b + "/#/reservations"); await s("4-account");
  } },
  "qwen3.8-flash-next": { base: "http://127.0.0.1:5077", async run(p, b, s) {
    await go(p, b + "/"); await s("1-home");
    await go(p, b + "/catalog?q=garden"); await s("2-search");
    await go(p, b + "/book/1"); await s("3-book");
    await go(p, b + "/login"); await login(p, "eleanor@ashdown.example", "bookshelf");
    await go(p, b + "/me"); await s("4-account");
  } },
  "qwen4-35b": { base: "http://127.0.0.1:5001", async run(p, b, s) {
    await go(p, b + "/"); await s("1-home");
    await go(p, b + "/catalog?q=garden"); await s("2-search");
    await go(p, b + "/book/1"); await s("3-book");
    await go(p, b + "/login"); await login(p, "peregrine.quill@example.com", "open-stack");
    await go(p, b + "/account"); await s("4-account");
  } },
  "sol-library": { base: "http://127.0.0.1:4173", async run(p, b, s) {
    await go(p, b + "/#catalog"); await s("1-home");
    await search(p, "almanac"); await s("2-search");
    await p.locator("article.book-card").first().click(); await settle(p); await s("3-book");
    await go(p, b + "/#account"); await login(p, "reader@asterhouse.test", "quietbooks");
    await go(p, b + "/#account"); await s("4-account");
  } },
};

const browser = await chromium.launch();
for (const [name, app] of Object.entries(apps)) {
  if (only.length && !only.includes(name)) continue;
  const dir = `${out}/${name}`;
  mkdirSync(dir, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, colorScheme: "light" });
  const page = await context.newPage();
  const shot = async (label) => { await page.screenshot({ path: `${dir}/${label}.png` }); console.log(`${name}/${label} ${page.url()}`); };
  try { await app.run(page, app.base, shot); } catch (error) { console.log(`${name} FAILED: ${error.message.split("\n")[0]}`); }
  await context.close();
}
await browser.close();
