// The menu bar.
//
// The menus are a tree of 171 commands, and the thing that made them a tree
// was a real defect: flat, the Modify menu was 1057px tall, so on a 720px
// screen eighteen of its commands sat below the bottom edge with no way to
// scroll to them. The first test here is that one, stated as an invariant —
// **no command is ever off the screen** — and it is checked at a laptop size
// rather than at whatever the test runner happens to default to.
//
// The rest pins what a shipped menu does and this one did not: submenus,
// ticks on toggles, greying-out, and keyboard navigation.
import { test, expect } from "@playwright/test";
import { openEditor, loadDoc, sampleDoc, menuActions } from "./helpers.js";

/** Open a top-level menu by name. */
const bar = (page, label) => page.locator(`#menubar .menu-item[data-menu="${label}"]`);
const entry = (page, menu, action) =>
  page.locator(`#menubar .menu-item[data-menu="${menu}"] .menu-entry[data-action="${action}"]`);

test("no menu runs off the bottom of a laptop screen", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openEditor(page);

  const bad = await page.evaluate((vh) => {
    const out = [];
    document.querySelectorAll("#menubar .menu-item").forEach((mi) => {
      const dd = mi.querySelector(".menu-dropdown");
      if (!dd) return;
      mi.click();
      const r = dd.getBoundingClientRect();
      // Either it fits, or it scrolls — what it may never do is put rows
      // past the edge of the screen with no way to reach them.
      const reachable = r.bottom <= vh + 1 || dd.scrollHeight > dd.clientHeight + 1;
      if (!reachable) out.push(`${mi.dataset.menu}: ${Math.round(r.bottom - vh)}px past the edge`);
      document.body.click();
    });
    return out;
  }, 720);
  expect(bad).toEqual([]);
});

test("a flyout that will not fit on the right opens on the left", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 720 });
  await openEditor(page);

  await bar(page, "Window").click();
  const parent = page.locator('#menubar .menu-item[data-menu="Window"] .menu-entry[data-submenu="Other Panels"]');
  await parent.hover();
  const sub = parent.locator(".menu-dropdown.sub");
  await expect(sub).toBeVisible();

  const box = await sub.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(900);
});

test("every command in the tree still reaches the keyboard", async ({ page }) => {
  await openEditor(page);

  const { actions, shortcutable, labelled } = await page.evaluate(() => {
    const actions = [];
    const walk = (items) => (items || []).forEach((it) => {
      if (it.items) return walk(it.items);
      if (it.action) actions.push(it.action);
    });
    (window._flashyEditor.menus || []).forEach((m) => walk(m.items));
    const cmds = window._flashyAI.shortcutCommands();
    return {
      actions,
      shortcutable: cmds.map((c) => c.action),
      // The Shortcuts dialog shows where a command lives, so a nested one
      // has to carry its whole path.
      labelled: cmds.filter((c) => c.label.split("›").length >= 3).length,
    };
  });

  // Nothing in a submenu may drop out of the shortcut table — that is how a
  // regrouping silently unbinds half the editor.
  const missing = actions.filter((a) => !shortcutable.includes(a));
  expect(missing).toEqual([]);
  expect(labelled).toBeGreaterThan(20);
});

test("commands grey out when they cannot do anything", async ({ page }) => {
  await openEditor(page);

  // Nothing selected: Convert to Symbol and Group have nothing to work on.
  await bar(page, "Modify").click();
  await expect(entry(page, "Modify", "convertSym")).toHaveClass(/disabled/);
  await expect(entry(page, "Modify", "group")).toHaveClass(/disabled/);

  /* A greyed command is disabled to the accessibility tree too, which is why
     this needs `force` — Playwright refuses to click it otherwise, and that
     refusal is itself the assertion that it is properly marked. Forced
     through, the handler must still do nothing. */
  await expect(entry(page, "Modify", "convertSym")).toHaveAttribute("aria-disabled", "true");
  await entry(page, "Modify", "convertSym").click({ force: true });
  await expect(page.locator("#fy-dialog")).toHaveCount(0);
  await expect(entry(page, "Modify", "convertSym")).toBeVisible();
  await page.keyboard.press("Escape");

  // With something selected they come back.
  await loadDoc(page, sampleDoc());
  await page.evaluate(() => {
    const F = window._flashyAI;
    F.setCurLayer(0);
    F.setSelection([F.currentLayers()[0].getKeyframeAt(1).objects[0]]);
    F.fullRefresh();
  });
  await bar(page, "Modify").click();
  await expect(entry(page, "Modify", "convertSym")).not.toHaveClass(/disabled/);
  await expect(entry(page, "Modify", "group")).not.toHaveClass(/disabled/);
});

test("toggles carry a tick that follows the editor's own state", async ({ page }) => {
  await openEditor(page);

  const snapGrid = page.locator(
    '#menubar .menu-item[data-menu="View"] .menu-entry[data-action="snap"] .menu-check');

  await bar(page, "View").click();
  await page.locator('#menubar .menu-item[data-menu="View"] .menu-entry[data-submenu="Snapping"]').hover();
  const before = (await snapGrid.textContent()).trim();

  await entry(page, "View", "snap").click();
  await bar(page, "View").click();
  await page.locator('#menubar .menu-item[data-menu="View"] .menu-entry[data-submenu="Snapping"]').hover();
  const after = (await snapGrid.textContent()).trim();

  expect(before).not.toBe(after);
  expect([before, after].sort()).toEqual(["", "✓"]);
});

test("the Window menu ticks the panels that are open", async ({ page }) => {
  await openEditor(page);
  const check = page.locator(
    '#menubar .menu-item[data-menu="Window"] .menu-entry[data-action="winLibrary"] .menu-check');

  await page.evaluate(() => window._flashyWorkspace.show("library"));
  await bar(page, "Window").click();
  await expect(check).toHaveText("✓");
  await page.keyboard.press("Escape");

  await page.evaluate(() => window._flashyWorkspace.close("library"));
  await bar(page, "Window").click();
  await expect(check).toHaveText("");
});

test("the keyboard walks the menus and runs a command inside a submenu", async ({ page }) => {
  await openEditor(page);
  await loadDoc(page, sampleDoc());

  await bar(page, "Insert").click();
  // Down to the first entry, right into Timeline ▸, then onto Keyframe.
  await page.keyboard.press("ArrowDown");          // New Symbol...
  await page.keyboard.press("ArrowDown");          // Timeline ▸
  await expect(page.locator(".menu-entry.sel")).toHaveAttribute("data-submenu", "Timeline");
  await page.keyboard.press("ArrowRight");         // open the flyout
  await expect(page.locator(".menu-entry.sel")).toHaveAttribute("data-action", "insKF");

  await page.evaluate(() => window._flashyAI.setCurFrame(5));
  await page.keyboard.press("Enter");

  await expect(page.locator("#menubar .menu-item.open")).toHaveCount(0);
  const madeOne = await page.evaluate(() =>
    (window._flashyAI.currentLayers()[0].keyframes || []).some((k) => k.index === 5));
  expect(madeOne).toBe(true);
});

test("Escape leaves a flyout before it leaves the menu", async ({ page }) => {
  await openEditor(page);
  await bar(page, "Modify").click();
  await page.locator('#menubar .menu-item[data-menu="Modify"] .menu-entry[data-submenu="Shape"]').hover();
  await expect(page.locator('.menu-entry[data-action="shapeSmooth"]')).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.locator('.menu-entry[data-action="shapeSmooth"]')).toBeHidden();
  await expect(page.locator("#menubar .menu-item.open")).toHaveCount(1);

  await page.keyboard.press("Escape");
  await expect(page.locator("#menubar .menu-item.open")).toHaveCount(0);
});

test("sliding along the bar with a menu open opens the next one", async ({ page }) => {
  await openEditor(page);
  await bar(page, "File").click();
  await expect(bar(page, "File")).toHaveClass(/open/);

  await bar(page, "Modify").hover();
  await expect(bar(page, "Modify")).toHaveClass(/open/);
  await expect(bar(page, "File")).not.toHaveClass(/open/);
});

test("the panels that had no menu entry have one", async ({ page }) => {
  await openEditor(page);
  const win = await menuActions(page, "Window");
  // Both were reachable only by dragging a tab back or loading a preset.
  expect(win).toContain("winMotion");
  expect(win).toContain("winCharacter");

  await page.evaluate(() => window._flashyEditor.doAction("winMotion"));
  expect(await page.evaluate(() => window._flashyWorkspace.isOpen("motion"))).toBe(true);
  await page.evaluate(() => window._flashyEditor.doAction("winCharacter"));
  expect(await page.evaluate(() => window._flashyWorkspace.isOpen("character"))).toBe(true);
});
