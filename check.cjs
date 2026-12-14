const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const [width, height] of [
      [1380, 830],
      [390, 844],
    ]) {
      const p = await browser.newPage({
        viewport: { width, height },
        deviceScaleFactor: width > 500 ? 0.7 : 1,
      });
      p.on("pageerror", console.error);
      await p.goto(
        require("node:url").pathToFileURL(__dirname + "/public/index.html")
          .href,
      );
      await p.evaluate(() => document.fonts.ready);
      await p.screenshot({ path: "../" + width + ".png" });
      assert.equal(await p.locator(".row").count(), 15);
      await p.click(".save");
      await p.reload();
      await p.click("#saved");
      assert.equal(await p.locator(".row").count(), 1);
      await p.click("#monitor");
      await p.selectOption("#region", "Europe");
      assert.equal(await p.locator(".pin").count(), 3);
      await p.click("#search");
      await p.fill("#query", "Lisbon");
      assert.equal(await p.locator(".row").count(), 1);
      await p.click(".pin", { timeout: 2000 });
      await p.reload();
      await p.click("#locate", { timeout: 2000 });
      await p.click("#plus");
      await p.click("#home");
      await p.click("#expand");
      await p.click("#expand");
      await p.click("#about");
      await p.keyboard.press("Escape");
      console.log(width, "passed");
      await p.close();
    }
  } finally {
    await browser.close();
  }
})();
