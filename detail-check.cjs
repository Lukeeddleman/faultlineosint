const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch({
    channel: "chrome",
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const p = await b.newPage({ viewport: { width: 1380, height: 830 } });
    if (process.env.TEST_TILE_RELAY)
      await p.route("https://tiles.openfreemap.org/**", async (route) => {
        try {
          const res = await fetch(route.request().url());
          await route.fulfill({
            status: res.status,
            body: Buffer.from(await res.arrayBuffer()),
            headers: {
              "access-control-allow-origin": "*",
              "content-type":
                res.headers.get("content-type") || "application/octet-stream",
            },
          });
        } catch (e) {
          console.log(e.message);
          await route.abort();
        }
      });
    const assert = require("node:assert/strict");
    let errors = 0;
    p.on("console", (m) => {
      if (errors++ < 5) console.log(m.text().slice(0, 180));
    });
    p.on("pageerror", (e) => console.log("error", e.message));
    await require("./fixture.cjs")(p);
    await p.goto(
      require("node:url").pathToFileURL(process.cwd() + "/public/index.html")
        .href,
    );
    await p.waitForFunction(
      () => window.document.querySelector(".vector"),
      null,
      { timeout: 24000 },
    );
    const ready = () =>
      p.waitForFunction(
        () =>
          detailed &&
          !detailed.isMoving() &&
          detailed.loaded() &&
          detailed.areTilesLoaded(),
        null,
        { timeout: 30000 },
      );
    async function checkOverview() {
      await ready();
      await p.waitForTimeout(500);
      const layers = await p.evaluate(() => [...new Set(detailed.queryRenderedFeatures()
        .filter(f => f.layer.type === "symbol").map(f => f.layer.id))]);
      console.log("Overview", p.viewportSize().width, layers);
      assert.ok(layers.every(id => id.startsWith("place_country")));
      if (p.viewportSize().width > 800) assert.ok(layers.length);
    }
    await checkOverview();
    await p.click("#filterButton");
    await p.selectOption("#period","24");
    assert.equal(await p.locator(".pin").count(),7);
    assert.equal(await p.locator(".row").count(),7);
    await p.selectOption("#period","");
    await p.click("#done");
    const start = await p.evaluate(() => detailed.getZoom());
    await p.locator(".cluster").first().click();
    await p.waitForFunction((z) => detailed.getZoom() > z + 0.5, start);
    await p.click("#home");
    await p.waitForFunction(
      (z) => Math.abs(detailed.getZoom() - z) < 0.01,
      start,
    );
    await p.click("#filterButton");
    await p.selectOption("#region", "Europe");
    await p.click("#done");
    await p.locator(".pin:not([hidden])").first().click();
    await p.click("#locate");
    await p.waitForFunction(() => detailed.getZoom() >= 3.99);
    await p.click("#monitor");
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(900);
    await p.click("#home");
    await checkOverview();
    assert.ok(await p.locator(".maplibregl-ctrl-attrib").isVisible());

    await p.setViewportSize({ width: 1380, height: 830 });
    await p.waitForTimeout(500);
    await p.click("#home");
    await ready();
    const pin = p.locator(".pin:not([hidden])").first();
    await pin.hover();
    await p.mouse.wheel(0, -200);
    await p.waitForFunction((z) => detailed.getZoom() > z + 0.05, start);
    for (const [name, center, zoom, match] of [
      ["Sudan", [32.5, 15.5], 7, /Khartoum/],
      ["Norway", [10.5, 60], 7, /Oslo/],
      ["Austin", [-97.743, 30.27], 13, /Guadalupe Street|Lamar Boulevard/],
    ]) {
      await p.evaluate(
        ({ center, zoom }) => detailed.stop().jumpTo({ center, zoom }) && true,
        { center, zoom },
      );
      await ready();
      await p.waitForTimeout(700);

      const labels = await p.evaluate(() =>
        detailed
          .queryRenderedFeatures()
          .filter((f) => f.layer.type === "symbol")
          .map(
            (f) =>
              f.properties["name:en"] ||
              f.properties.name_en ||
              f.properties.name,
          ),
      );
      console.log(
        name,
        labels.length,
        labels.filter((x) => match.test(x)).slice(0, 3),
      );
      assert.ok(labels.some((x) => match.test(x)));
    }
    await p.evaluate(() => detailed.fire("webglcontextlost"));
    await p.waitForFunction(
      () =>
        !detailed &&
        document.querySelectorAll(".pin:not([hidden])").length === 15,
    );
    console.log("Online map and fallback passed");
  } finally {
    await b.close();
  }
})();
