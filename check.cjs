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
      await p.route("https://tiles.openfreemap.org/**", (route) =>
        route.abort(),
      );
      await require("./fixture.cjs")(p);
    await p.goto(
        require("node:url").pathToFileURL(__dirname + "/public/index.html")
          .href,
      );
      await p.evaluate(() => document.fonts.ready);
      await p.screenshot({ path: "../" + width + ".png" });
      assert.equal(await p.locator(".row").count(), 15);
      await p.click("#filterButton");
      await p.screenshot({path:"../panel"+width+".png"});
      for (const [hours, count] of [["1",2],["6",4],["12",5],["24",7],["48",9],["168",11],["336",13],["720",14],["",15]]) {
        await p.selectOption("#period", hours);
        assert.equal(await p.locator(".row").count(), count);
        assert.equal(await p.locator(".pin").count(), count);
        assert.equal(await p.textContent("#count"), String(count));
      }
      await p.selectOption("#period","24");
      await p.selectOption("#region","Europe");
      assert.equal(await p.locator(".row").count(),2);

      await p.getByLabel("Cyber",{exact:true}).check();
      assert.equal(await p.locator(".row").count(),1);
      await p.getByLabel("Civil unrest",{exact:true}).check();
      assert.equal(await p.locator(".row").count(),2);
      await p.getByLabel("Cyber",{exact:true}).uncheck();
      await p.getByLabel("Civil unrest",{exact:true}).uncheck();
      await p.getByLabel("Politics",{exact:true}).check();
      await p.keyboard.press("Escape");
      assert.equal(await p.locator(".row").count(),0);
      await p.click(".empty button");
      assert.equal(await p.locator(".row").count(),15);
      if (width > 800) {
        const pin = p.locator(".pin").first();
        const before = await pin.boundingBox();
        await pin.hover();
        await p.mouse.wheel(0, -100);
        await p.waitForFunction(() => zoom > 1 && zoom < 1.22);
        await p.mouse.wheel(0, -100);
        await p.waitForFunction(() => !frame && zoom > 1.4);
        const after = await pin.boundingBox();
        assert.ok(Math.hypot(after.x - before.x, after.y - before.y) < 1);
        await p.mouse.wheel(0, -120);
        await p.waitForFunction(() => frame && zoom > 1.5);
        await p.mouse.wheel(0, 240);
        await p.waitForFunction(() => !frame && zoom < 1.4);
        await p.mouse.wheel(0, 240);
        await p.waitForFunction(
          () => !frame && zoom === 1 && lon === 9 && lat === 14,
        );
      }
      await p.click(".save");
      await p.reload();
      await p.click("#saved");
      assert.equal(await p.locator(".row").count(), 1);
      await p.click("#monitor");
      await p.click("#filterButton");
      await p.selectOption("#region", "Europe");
      await p.click("#done");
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
      await p.click("#map #filterButton");
      await p.selectOption("#period","24");
      assert.equal(await p.textContent("#filterCount"),"1");
      assert.equal(await p.locator(".pin").count(),7);
      await p.click("#resetFilters");
      await p.click("#done");
      assert.equal(await p.locator(".pin").count(),15);
      await p.click("#expand");
      assert.equal(await p.locator(".top #filterButton").count(),1);
      await p.click("#about");
      await p.keyboard.press("Escape");
      console.log(width, "passed");
      await p.close();
    }
  } finally {
    await browser.close();
  }
})();
