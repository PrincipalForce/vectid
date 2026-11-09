// The in-app walkthroughs.
//
// What is worth pinning here is not the prose — it is the three things that
// make a tutorial a tutorial rather than a slideshow:
//
//   · every step's target actually resolves to something on screen,
//   · guided mode will not advance until the user has really done the step,
//   · the demonstration does the thing it claims to, through the editor's own
//     seams, so a course cannot drift away from the app it is teaching.
//
// The last one is the whole value of the suite: these specs run every course
// end to end in watch mode, so a renamed action or a moved panel fails here
// instead of in front of a new user.
import { test, expect } from "@playwright/test";
import { openEditor } from "./helpers.js";

/** Open the editor with the welcome card already dismissed. */
async function openQuiet(page) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("flashy_tutorials", JSON.stringify({ done: {}, at: {}, welcomed: true }));
    } catch (e) {}
  });
  return openEditor(page);
}

const COURSES = ["symbols", "tween-basics", "tween-advanced", "scripting"];

test.describe("tutorial engine", () => {
  test("registers the courses and reaches them from the menus", async ({ page }) => {
    await openQuiet(page);

    const ids = await page.evaluate(() => window.Flashy.Tutor.courses().map((c) => c.id));
    expect(ids).toEqual(expect.arrayContaining(COURSES));

    // The Help menu lists them, and the menubar carries a Learn button.
    const help = await page.evaluate(() =>
      window._flashyEditor.menus.find((m) => m.label === "Help").items.map((i) => i.label)
    );
    expect(help.some((l) => /Tutorials/.test(l))).toBe(true);
    await expect(page.locator("#menubar .fy-tut-learn")).toBeVisible();
  });

  test("the Learn button opens the library browser", async ({ page }) => {
    await openQuiet(page);
    await page.locator("#menubar .fy-tut-learn").click();
    await expect(page.locator(".fy-tut-panel")).toBeVisible();
    // One row per course, grouped.
    await expect(page.locator(".fy-tut-item")).toHaveCount(COURSES.length);
    await expect(page.locator(".fy-tut-group").first()).toBeVisible();

    // Search filters it.
    await page.locator(".fy-tut-search").fill("shape hint");
    await expect(page.locator(".fy-tut-item")).toHaveCount(1);
    await expect(page.locator(".fy-tut-item-t")).toHaveText("Advanced tweening");

    await page.keyboard.press("Escape");
    await expect(page.locator(".fy-tut-panel")).toHaveCount(0);
  });

  test("a course loads its practice document without touching the open one", async ({ page }) => {
    await openQuiet(page);
    // Something of the user's own, saved — the tutorial must not eat it.
    await page.evaluate(() => {
      const F = window._flashyAI;
      F.currentLayers()[0].name = "MY OWN WORK";
      F.fullRefresh();
    });

    await page.evaluate(() => window.Flashy.Tutor.start("tween-basics", { mode: "guided" }));
    await expect(page.locator(".fy-tut-card")).toBeVisible();

    const doc = await page.evaluate(() => {
      const F = window._flashyAI;
      return {
        layer: F.currentLayers()[0].name,
        library: Object.keys(F.doc.library),
        dirty: window._flashyEditor.isDirty(),
      };
    });
    expect(doc.layer).toBe("Ball");
    expect(doc.library).toContain("Ball");
    // A practice document nobody asked to save must not start dirty.
    expect(doc.dirty).toBe(false);
  });

  test("the overlay spotlights the step's target", async ({ page }) => {
    await openQuiet(page);
    await page.evaluate(() => window.Flashy.Tutor.start("symbols", { mode: "guided" }));
    await expect(page.locator(".fy-tut-card")).toBeVisible();

    // Step 2 points at the Oval tool: the lit hole should sit over it.
    await page.evaluate(() => window.Flashy.Tutor.start("symbols", { mode: "guided", step: 1 }));
    await expect(page.locator(".fy-tut-ring")).toBeVisible();

    const { hole, tool } = await page.evaluate(() => {
      const h = document.querySelector(".fy-tut-hole").getBoundingClientRect();
      const t = document.querySelector('.tool-btn[data-tool="oval"]').getBoundingClientRect();
      return {
        hole: { x: h.left, y: h.top, w: h.width, h: h.height },
        tool: { x: t.left, y: t.top, w: t.width, h: t.height },
      };
    });
    // The hole is the target plus a few pixels of padding, centred on it.
    expect(Math.abs(hole.x + hole.w / 2 - (tool.x + tool.w / 2))).toBeLessThan(2);
    expect(Math.abs(hole.y + hole.h / 2 - (tool.y + tool.h / 2))).toBeLessThan(2);
    expect(hole.w).toBeGreaterThanOrEqual(tool.w);

    // The four blockers make everything else inert — that is the "heavy"
    // part of the overlay, and the reason a step cannot be clicked past.
    await expect(page.locator(".fy-tut-block")).toHaveCount(4);
  });

  test("guided mode waits for the user, then advances by itself", async ({ page }) => {
    await openQuiet(page);
    // Step 2 of Symbols: pick the Oval tool.
    await page.evaluate(() => window.Flashy.Tutor.start("symbols", { mode: "guided", step: 1 }));
    await expect(page.locator(".fy-tut-gate.waiting")).toBeVisible();
    const nextBtn = page.locator(".fy-tut-btn.primary");
    await expect(nextBtn).toBeDisabled();
    expect(await page.evaluate(() => window.Flashy.Tutor.step())).toBe(1);

    // Do the step for real, the way a user would: click the tool.
    await page.locator('.tool-btn[data-tool="oval"]').click();
    await expect(page.locator(".fy-tut-gate.ok")).toBeVisible();
    // The gate passing carries the course on to the next step.
    await expect.poll(() => page.evaluate(() => window.Flashy.Tutor.step())).toBe(2);
  });

  test("“Show me” demonstrates the step through the editor's own seams", async ({ page }) => {
    const errors = await openQuiet(page);
    await page.evaluate(() => {
      window.Flashy.Tutor.start("symbols", { mode: "guided", step: 1 });
      window.Flashy.Tutor.speed(6);
    });
    await expect(page.locator(".fy-tut-card")).toBeVisible();
    expect(await page.evaluate(() => window._flashyAI.curTool())).not.toBe("oval");

    await page.locator(".fy-tut-btn", { hasText: "Show me" }).click();
    // The demonstration moves a visible cursor and then really picks the tool.
    await expect(page.locator(".fy-tut-ghost.on")).toBeVisible();
    await expect.poll(() => page.evaluate(() => window._flashyAI.curTool())).toBe("oval");
    expect(errors).toEqual([]);
  });

  test("a demonstration abandoned mid-run stops touching the editor", async ({ page }) => {
    await openQuiet(page);
    await page.evaluate(() => {
      // Slow, so there is a middle to interrupt.
      window.Flashy.Tutor.start("symbols", { mode: "guided", step: 2 });
    });
    await expect(page.locator(".fy-tut-card")).toBeVisible();
    await page.locator(".fy-tut-btn", { hasText: "Show me" }).click();
    await expect(page.locator(".fy-tut-ghost.on")).toBeVisible();

    // Leave while it is still drawing.
    await page.evaluate(() => window.Flashy.Tutor.stop());
    await expect(page.locator(".fy-tut-card")).toHaveCount(0);
    const before = await page.evaluate(() => {
      const F = window._flashyAI;
      return F.currentLayers()[0].getKeyframeAt(F.curFrame()).objects.length;
    });
    await page.waitForTimeout(900);
    const after = await page.evaluate(() => {
      const F = window._flashyAI;
      return F.currentLayers()[0].getKeyframeAt(F.curFrame()).objects.length;
    });
    expect(after).toBe(before);
  });

  test("the card can be moved out of the way and stays where it is put", async ({ page }) => {
    await openQuiet(page);
    await page.evaluate(() => window.Flashy.Tutor.start("symbols", { mode: "guided", step: 1 }));
    const card = page.locator(".fy-tut-card");
    await expect(card).toBeVisible();

    const head = page.locator(".fy-tut-head");
    const from = await head.boundingBox();
    await page.mouse.move(from.x + 90, from.y + 8);
    await page.mouse.down();
    await page.mouse.move(from.x + 290, from.y + 180, { steps: 8 });
    await page.mouse.up();

    const moved = await card.boundingBox();
    expect(moved.x).toBeGreaterThan(from.x + 150);
    // And it stays there while the step is live — the engine must not snap it
    // back on the next re-layout.
    await page.waitForTimeout(600);
    const after = await card.boundingBox();
    expect(Math.abs(after.x - moved.x)).toBeLessThan(2);
  });

  test("the mode control switches between doing it and watching it", async ({ page }) => {
    await openQuiet(page);
    await page.evaluate(() => window.Flashy.Tutor.start("symbols", { mode: "guided", step: 1 }));
    await expect(page.locator(".fy-tut-seg button.on")).toHaveText("✋ Guided");

    await page.locator(".fy-tut-seg button", { hasText: "Watching" }).click();
    await expect.poll(() => page.evaluate(() => window.Flashy.Tutor.mode())).toBe("watch");
    // Watching does the step itself, so the tool really gets picked.
    await expect.poll(() => page.evaluate(() => window._flashyAI.curTool()), {
      timeout: 15000,
    }).toBe("oval");
  });

  test("the library browser is reachable from the keyboard", async ({ page }) => {
    await openQuiet(page);
    await page.locator("#menubar .fy-tut-learn").click();
    const row = page.locator(".fy-tut-item", { hasText: "Symbols & the Library" });
    await row.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(".fy-tut-card")).toBeVisible();
    expect(await page.evaluate(() => window.Flashy.Tutor.running())).toBe("symbols");
  });

  test("progress is remembered and resumable", async ({ page }) => {
    await openQuiet(page);
    await page.evaluate(() => window.Flashy.Tutor.start("scripting", { mode: "guided", step: 3 }));
    await expect(page.locator(".fy-tut-card")).toBeVisible();
    await page.evaluate(() => window.Flashy.Tutor.stop());

    const at = await page.evaluate(() => window.Flashy.Tutor.progress().at["scripting"]);
    expect(at).toBe(3);

    // The browser offers to resume rather than to start.
    await page.locator("#menubar .fy-tut-learn").click();
    const row = page.locator(".fy-tut-item", { hasText: "Scripting" });
    await expect(row.locator(".fy-tut-go")).toHaveText("Resume");
    await expect(row.locator(".fy-tut-tag", { hasText: "paused at 4" })).toBeVisible();
  });

  test("the welcome card appears once, and never blocks the editor", async ({ page }) => {
    // No seeded state: a genuinely first run.
    await openEditor(page);
    const welcome = page.locator(".fy-tut-welcome");
    await expect(welcome).toBeVisible({ timeout: 15000 });
    await expect(welcome).toContainText("New to Flashy?");

    /* The invitation must not be a modal. Someone who opened Flashy to work
       has to be able to reach their own document with it on screen — which is
       also what keeps it from intercepting every other spec in this suite —
       and starting work answers the question, so it sees itself out. */
    await expect(welcome.locator(".fy-tut-x")).toBeVisible();
    await page.locator('.tool-btn[data-tool="oval"]').click();
    expect(await page.evaluate(() => window._flashyAI.curTool())).toBe("oval");
    await expect(page.locator(".fy-tut-block")).toHaveCount(0);
    await expect(welcome).toHaveCount(0);

    // And not again, because the choice is remembered.
    await page.reload();
    await page.waitForFunction(() => !!(window._flashyEditor && window._flashyAI));
    await page.waitForSelector("#splash", { state: "detached" });
    await page.waitForTimeout(1500);
    await expect(page.locator(".fy-tut-welcome")).toHaveCount(0);
  });

  test("the welcome card starts the first walkthrough", async ({ page }) => {
    await openEditor(page);
    await expect(page.locator(".fy-tut-welcome")).toBeVisible({ timeout: 15000 });
    // Its own buttons still take a click, click-through or not.
    await page.locator(".fy-tut-welcome .fy-tut-btn.primary").click();
    await expect(page.locator(".fy-tut-card")).toBeVisible();
    expect(await page.evaluate(() => window.Flashy.Tutor.running())).toBe("symbols");
  });
});

/* Every course, start to finish, in watch mode.
 *
 * Reduced motion collapses every pause in the engine, so a course that takes
 * ten minutes to read runs in seconds. This is the spec that earns its keep:
 * the demonstrations drive the real editor through its real seams, so each
 * course is checked by what it LEAVES BEHIND in the document. Rename an
 * action or move a panel and this fails here, rather than in front of
 * somebody's first ten minutes with the app. */
test.describe("every course runs end to end", () => {
  async function watch(page, id) {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const errors = await openQuiet(page);
    await page.evaluate((courseId) => {
      window.Flashy.Tutor.start(courseId, { mode: "watch", step: 0 });
      window.Flashy.Tutor.speed(10);
    }, id);
    await expect
      .poll(() => page.evaluate((c) => !!window.Flashy.Tutor.progress().done[c], id), {
        timeout: 120000,
      })
      .toBe(true);
    await expect(page.locator(".fy-tut-h1")).toContainText("Tutorial complete");
    expect(errors).toEqual([]);
  }

  test("Symbols leaves a symbol, two instances and a nested symbol", async ({ page }) => {
    test.slow();
    await watch(page, "symbols");

    const out = await page.evaluate(() => {
      const F = window._flashyAI;
      const kf = F.currentLayers()[0].getKeyframeAt(1);
      return {
        library: Object.keys(F.doc.library),
        symbolObjects: kf.objects.filter((o) => o.type === "symbol").length,
        insideNothing: F.editPath().length,
      };
    });
    expect(out.library).toContain("Ball");
    // The nesting step wraps both instances in a second symbol.
    expect(out.library.length).toBeGreaterThanOrEqual(2);
    expect(out.symbolObjects).toBeGreaterThanOrEqual(1);
    // It must put the user back on the main stage, not inside a symbol.
    expect(out.insideNothing).toBe(0);
  });

  test("Tweening leaves a real eased motion tween", async ({ page }) => {
    test.slow();
    await watch(page, "tween-basics");

    const out = await page.evaluate(() => {
      const F = window._flashyAI;
      const l = F.currentLayers()[0];
      const first = l.keyframes.find((k) => k.index === 1);
      const second = l.keyframes.find((k) => k.index === 24);
      return {
        tween: first.tweenType,
        easing: first.easing,
        moved: second ? Math.abs(second.objects[0].x - first.objects[0].x) : 0,
        keyframes: l.keyframes.length,
      };
    });
    expect(out.keyframes).toBeGreaterThanOrEqual(2);
    expect(out.tween).toBe("motion");
    expect(out.easing).not.toBe("linear");
    expect(out.moved).toBeGreaterThan(50);
  });

  test("Advanced tweening leaves per-property easing, forced rotation, a guide and a shape tween", async ({ page }) => {
    test.slow();
    await watch(page, "tween-advanced");

    const out = await page.evaluate(() => {
      const F = window._flashyAI;
      const layers = F.currentLayers();
      const rocket = layers.find((l) => l.name === "Rocket");
      const morph = layers.find((l) => l.name === "Morph");
      const rk = rocket.keyframes.find((k) => k.index === 1);
      const mk = morph.keyframes.find((k) => k.index === 1);
      return {
        easing: rk.easing,
        propEase: rk.propEase ? Object.keys(rk.propEase) : [],
        rotateDir: rk.rotateDir,
        shapeTween: mk.tweenType,
        types: layers.map((l) => l.layerType || "normal"),
        orient: rocket.keyframes.some((k) => !!k.orientToPath),
      };
    });
    expect(out.easing).toBe("custom");
    expect(out.propEase).toContain("y");
    expect(out.rotateDir).toBe("cw");
    expect(out.shapeTween).toBe("shape");
    // The motion-guide step builds the guide layer and marks the one below it.
    expect(out.types).toContain("motionguide");
    expect(out.types).toContain("guided");
    expect(out.orient).toBe(true);
  });

  test("Scripting leaves frame scripts, a label and a button handler", async ({ page }) => {
    test.slow();
    await watch(page, "scripting");

    const out = await page.evaluate(() => {
      const F = window._flashyAI;
      const ball = F.currentLayers()[0];
      const ui = F.currentLayers()[1];
      const scripts = ball.keyframes.map((k) => k.script || "").join(" ");
      const btn = ui.getKeyframeAt(1).objects[0];
      return {
        scripts,
        labels: ball.keyframes.map((k) => k.label || "").filter(Boolean),
        handler: btn ? btn.clipScript || "" : "",
      };
    });
    expect(out.scripts).toMatch(/stop\s*\(/);
    expect(out.scripts).toMatch(/trace\s*\(/);
    expect(out.scripts).toMatch(/gotoAndPlay\s*\(/);
    expect(out.labels).toContain("again");
    expect(out.handler).toMatch(/on\s*\(\s*release\s*\)/);
  });
});
