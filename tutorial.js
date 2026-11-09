// Flashy Tutorials — the in-app walkthrough engine.
//
//   Flashy.Tutor.register({id, title, group, steps:[…]})   // see tutorials.js
//   Flashy.Tutor.start("symbols", {mode:"guided"|"watch"})
//   Flashy.Tutor.openBrowser()
//
// Why an engine and not four hand-written tours: the courses are the part that
// will keep growing (every advanced feature wants one), so they are DATA —
// a list of steps, each naming the thing to point at and the way to check the
// user actually did it. Everything about pointing, dimming, driving the editor
// and remembering where someone got to lives here, once.
//
// It drives the editor through the same published seams the specs and the
// desktop shell use (`_flashyEditor`, `_flashyAI`, `_flashyWorkspace`), never
// by reaching into editor-app.js's IIFE. A tutorial that went around the front
// door is a tutorial that teaches a UI the app no longer has.
(function (global) {
  var Flashy = (global.Flashy = global.Flashy || {});
  if (Flashy.Tutor) return;

  var STORE = "flashy_tutorials";

  /* The dim sits BELOW the editor's own dialogs (z 10000) so a dialog a step
     asks you to fill in is never greyed out, and the wizard card sits above
     them so the instructions are never buried by one. */
  var Z_DIM = 9000;
  var Z_UI = 20000;

  var courses = [];
  var index = {};
  var session = null;

  /* ------------------------------------------------------------------ *
   * Progress
   *
   * localStorage, same as the workspace layout and the saved commands: a
   * tutorial you half-finished on Tuesday should offer to resume on Friday,
   * and none of it is worth a file on disk.
   * ------------------------------------------------------------------ */

  function state() {
    try {
      var raw = localStorage.getItem(STORE);
      var s = raw ? JSON.parse(raw) : null;
      if (!s || typeof s !== "object") s = {};
      if (!s.done || typeof s.done !== "object") s.done = {};
      if (!s.at || typeof s.at !== "object") s.at = {};
      return s;
    } catch (e) {
      return { done: {}, at: {} };
    }
  }

  function saveState(s) {
    try {
      localStorage.setItem(STORE, JSON.stringify(s));
    } catch (e) {
      /* Private browsing, or a full quota. Losing tutorial progress must
         never be an error the user has to deal with. */
    }
  }

  function isDone(id) {
    return !!state().done[id];
  }

  /** Where someone stopped, so the browser can offer Resume rather than Start. */
  function resumeAt(id) {
    var n = state().at[id];
    return typeof n === "number" && n > 0 ? n : 0;
  }

  function rememberAt(id, i) {
    var s = state();
    if (i > 0) s.at[id] = i;
    else delete s.at[id];
    saveState(s);
  }

  function markDone(id) {
    var s = state();
    s.done[id] = true;
    delete s.at[id];
    saveState(s);
  }

  /* ------------------------------------------------------------------ *
   * Styles
   *
   * Injected rather than added to editor.css, the way feedback.js does it:
   * the module stays one file you can drop in or leave out, and the editor's
   * stylesheet does not grow a section for a feature it knows nothing about.
   * ------------------------------------------------------------------ */

  var styled = false;
  function installStyles() {
    if (styled) return;
    styled = true;
    var css = [
      /* The dim is one element with an enormous spread shadow, so the lit
         area is a real hole: no mask, no four-rect arithmetic to keep in step
         with it, and it animates as a single transform-free box. */
      ".fy-tut-hole{position:fixed;pointer-events:none;z-index:" + Z_DIM + ";",
      "  border-radius:5px;box-shadow:0 0 0 9999px rgba(8,8,12,0.74);",
      "  transition:left .28s cubic-bezier(.4,0,.2,1),top .28s cubic-bezier(.4,0,.2,1),",
      "    width .28s cubic-bezier(.4,0,.2,1),height .28s cubic-bezier(.4,0,.2,1);}",
      ".fy-tut-hole.none{box-shadow:0 0 0 9999px rgba(8,8,12,0.8);}",
      /* The ring is separate from the hole because it has to be able to pulse
         without re-running the hole's position transition every beat. */
      ".fy-tut-ring{position:fixed;pointer-events:none;z-index:" + (Z_DIM + 1) + ";",
      "  border:2px solid #6CB4FF;border-radius:6px;",
      "  box-shadow:0 0 0 1px rgba(0,0,0,.6),0 0 14px 2px rgba(108,180,255,.75),inset 0 0 10px rgba(108,180,255,.35);",
      "  transition:left .28s cubic-bezier(.4,0,.2,1),top .28s cubic-bezier(.4,0,.2,1),",
      "    width .28s cubic-bezier(.4,0,.2,1),height .28s cubic-bezier(.4,0,.2,1);",
      "  animation:fy-tut-pulse 1.9s ease-in-out infinite;}",
      ".fy-tut-ring.hidden,.fy-tut-hole.hidden{opacity:0;}",
      "@keyframes fy-tut-pulse{0%,100%{box-shadow:0 0 0 1px rgba(0,0,0,.6),0 0 10px 1px rgba(108,180,255,.55),inset 0 0 8px rgba(108,180,255,.25);}",
      "  50%{box-shadow:0 0 0 1px rgba(0,0,0,.6),0 0 22px 5px rgba(108,180,255,.95),inset 0 0 14px rgba(108,180,255,.45);}}",
      /* Input gating. Four blockers around the lit area rather than one
         full-screen sheet, so the one control a step is about stays clickable
         and everything else is inert — which is the whole point of pointing
         at it. */
      ".fy-tut-block{position:fixed;z-index:" + (Z_DIM + 2) + ";background:transparent;}",

      /* ── the wizard card ── */
      ".fy-tut-card{position:fixed;z-index:" + Z_UI + ";width:336px;max-width:calc(100vw - 24px);",
      "  max-height:calc(100vh - 24px);display:flex;flex-direction:column;",
      "  background:linear-gradient(180deg,var(--chrome-lt,#4A4A4A) 0%,var(--chrome,#3C3C3C) 100%);",
      "  color:var(--text,#D8D8D8);",
      "  border:1px solid var(--bevel-lo,#1A1A1A);border-radius:6px;",
      "  box-shadow:0 2px 0 rgba(255,255,255,.06) inset,0 10px 34px rgba(0,0,0,.62);",
      "  font:11px Tahoma,Verdana,'Segoe UI',sans-serif;user-select:none;",
      "  transition:left .26s cubic-bezier(.4,0,.2,1),top .26s cubic-bezier(.4,0,.2,1);}",
      ".fy-tut-card.center{transition:none;}",
      ".fy-tut-card.dragging{transition:none;}",
      /* Each step arrives rather than cutting, which is what makes a long
         walkthrough feel like one thing instead of a slide deck. */
      ".fy-tut-card .fy-tut-body{animation:fy-tut-step .26s ease both;}",
      "@keyframes fy-tut-step{from{opacity:0;transform:translateY(5px);}to{opacity:1;transform:none;}}",
      ".fy-tut-head{display:flex;align-items:center;gap:6px;padding:6px 8px;flex:0 0 auto;",
      "  cursor:move;border-bottom:1px solid var(--divider,#222);",
      "  background:linear-gradient(180deg,#3A3A3A 0%,var(--chrome-dk,#2A2A2A) 100%);",
      "  box-shadow:0 1px 0 var(--bevel-hi,#555) inset;border-radius:5px 5px 0 0;}",
      /* The gripper. Every Flash panel had one, and it is the thing that says
         a title bar can be dragged without a tooltip having to. */
      ".fy-tut-grip{width:3px;height:11px;flex:0 0 auto;border-left:1px solid var(--bevel-hi,#555);",
      "  border-right:1px solid var(--bevel-lo,#1A1A1A);margin-right:1px;}",
      ".fy-tut-badge{font-size:13px;line-height:1;}",
      ".fy-tut-course{flex:1;min-width:0;color:#F0F0F0;font-weight:bold;",
      "  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
      ".fy-tut-count{color:#999;font-size:10px;}",
      ".fy-tut-x{cursor:pointer;color:#999;padding:0 2px;border-radius:3px;}",
      ".fy-tut-x:hover{color:#fff;background:#4A4A4A;}",
      ".fy-tut-bar{height:3px;background:#262626;flex:0 0 auto;}",
      ".fy-tut-bar i{display:block;height:3px;background:linear-gradient(90deg,#4488CC,#6CB4FF);",
      "  transition:width .3s ease;}",
      /* The body is the only part that scrolls: a step with five paragraphs on
         a short window must not push its own buttons off the screen. */
      ".fy-tut-body{padding:9px 10px 4px;overflow:auto;min-height:0;}",
      ".fy-tut-title{color:#F0F0F0;font-size:12px;font-weight:bold;margin-bottom:5px;}",
      ".fy-tut-p{line-height:1.5;margin-bottom:6px;color:#CFCFCF;user-select:text;}",
      ".fy-tut-p b{color:#F0F0F0;}",
      ".fy-tut-p code{font-family:Consolas,'Courier New',monospace;font-size:10px;",
      "  background:#2A2A2A;border:1px solid #222;border-radius:3px;padding:0 3px;color:#DCDCAA;}",
      ".fy-tut-kbd{display:inline-block;font:bold 10px Tahoma,sans-serif;color:#F0F0F0;",
      "  background:linear-gradient(180deg,#5A5A5A,#464646);border:1px solid #222;",
      "  border-bottom-width:2px;border-radius:3px;padding:0 4px;margin:0 1px;}",
      /* The live gate. Guided mode will not let Next through until the step's
         own check passes, and this is where it says what it is waiting for —
         a tutorial that silently refuses to advance is indistinguishable from
         a broken one. */
      ".fy-tut-gate{display:flex;align-items:center;gap:6px;margin:4px 0 8px;padding:5px 7px;",
      "  border-radius:4px;background:#2B2B2B;border:1px solid #222;line-height:1.4;}",
      ".fy-tut-gate.waiting{color:#E0C27A;}",
      ".fy-tut-gate.ok{color:#8BD48B;border-color:#2F4F2F;background:#243024;}",
      ".fy-tut-dot{width:7px;height:7px;border-radius:50%;background:#E0C27A;flex:0 0 auto;",
      "  animation:fy-tut-blink 1s ease-in-out infinite;}",
      ".fy-tut-gate.ok .fy-tut-dot{background:#8BD48B;animation:none;}",
      "@keyframes fy-tut-blink{0%,100%{opacity:.35;}50%{opacity:1;}}",
      ".fy-tut-foot{display:flex;align-items:center;gap:5px;padding:6px 8px 8px;flex:0 0 auto;}",
      /* Watch mode's own clock, drawn rather than described: an overlay that
         moves on by itself has to show that it is about to. */
      ".fy-tut-auto{height:2px;background:#2A2A2A;margin:0 0 6px;border-radius:2px;overflow:hidden;}",
      ".fy-tut-auto i{display:block;height:2px;width:0;background:linear-gradient(90deg,#4488CC,#6CB4FF);",
      "  animation:fy-tut-auto var(--fy-auto,2s) linear forwards;}",
      "@keyframes fy-tut-auto{from{width:0;}to{width:100%;}}",
      ".fy-tut-seg{display:inline-flex;border:1px solid #1A1A1A;border-radius:3px;overflow:hidden;}",
      ".fy-tut-seg button{font:10px Tahoma,sans-serif;color:#B8B8B8;cursor:pointer;",
      "  background:#454545;border:0;padding:3px 6px;}",
      ".fy-tut-seg button + button{border-left:1px solid #1A1A1A;}",
      ".fy-tut-seg button.on{background:#336699;color:#fff;}",
      ".fy-tut-keys{color:#7E7E7E;font-size:9px;margin-left:2px;letter-spacing:.04em;}",
      ".fy-tut-sp{flex:1;}",
      ".fy-tut-btn{font:11px Tahoma,sans-serif;color:var(--text,#D8D8D8);cursor:pointer;",
      "  background:linear-gradient(180deg,var(--chrome-xlt,#565656),var(--chrome,#3C3C3C));",
      "  border:1px solid var(--bevel-lo,#1A1A1A);",
      "  box-shadow:0 1px 0 rgba(255,255,255,.07) inset;",
      "  border-radius:3px;padding:3px 9px;}",
      ".fy-tut-btn:active:not(:disabled){background:linear-gradient(180deg,#363636,#424242);",
      "  box-shadow:0 1px 2px rgba(0,0,0,.4) inset;}",
      ".fy-tut-btn:focus-visible,.fy-tut-item:focus-visible{outline:1px dotted var(--text,#D8D8D8);",
      "  outline-offset:1px;}",
      ".fy-tut-btn:hover:not(:disabled){background:linear-gradient(180deg,#5A5A5A,#464646);color:#fff;}",
      ".fy-tut-btn:disabled{opacity:.42;cursor:default;}",
      ".fy-tut-btn.primary{background:linear-gradient(180deg,#4A90D0,var(--accent-dk,#336699));",
      "  color:#fff;border-color:#1A3A55;font-weight:bold;}",
      ".fy-tut-btn.primary:hover:not(:disabled){background:linear-gradient(180deg,#5AA0E0,#3C76A8);}",
      ".fy-tut-btn.ghost{background:none;border-color:transparent;color:#9A9A9A;padding:3px 5px;}",
      ".fy-tut-btn.ghost:hover{color:#fff;background:#4A4A4A;}",
      /* The arrow is drawn on the card, not on the ring: it has to survive the
         card being clamped to the viewport, and a border triangle moves with
         the box it is on for free. */
      ".fy-tut-arrow{position:absolute;width:0;height:0;}",
      ".fy-tut-arrow.l{border:7px solid transparent;border-right-color:#3F3F3F;left:-14px;}",
      ".fy-tut-arrow.r{border:7px solid transparent;border-left-color:#3F3F3F;right:-14px;}",
      ".fy-tut-arrow.t{border:7px solid transparent;border-bottom-color:#2E2E2E;top:-14px;}",
      ".fy-tut-arrow.b{border:7px solid transparent;border-top-color:#383838;bottom:-14px;}",

      /* ── the demonstration cursor ── */
      ".fy-tut-ghost{position:fixed;z-index:" + (Z_UI + 2) + ";pointer-events:none;",
      "  width:20px;height:20px;margin:-2px 0 0 -2px;opacity:0;",
      "  transition:opacity .2s ease;filter:drop-shadow(0 1px 3px rgba(0,0,0,.8));}",
      ".fy-tut-ghost.on{opacity:1;}",
      ".fy-tut-ripple{position:fixed;z-index:" + (Z_UI + 1) + ";pointer-events:none;",
      "  width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;",
      "  border:2px solid #6CB4FF;opacity:.9;animation:fy-tut-ripple .5s ease-out forwards;}",
      "@keyframes fy-tut-ripple{to{transform:scale(3.2);opacity:0;}}",
      /* Narration that belongs to the pointer rather than the card: in watch
         mode the eye is on the cursor, so that is where the word goes. */
      ".fy-tut-say{position:fixed;z-index:" + (Z_UI + 3) + ";pointer-events:none;max-width:230px;",
      "  background:#1E1E1E;color:#F0F0F0;border:1px solid #4488CC;border-radius:4px;",
      "  padding:4px 7px;font:11px Tahoma,sans-serif;line-height:1.4;",
      "  box-shadow:0 6px 18px rgba(0,0,0,.6);opacity:0;transition:opacity .18s ease;}",
      ".fy-tut-say.on{opacity:1;}",

      /* ── the library browser / welcome ── */
      ".fy-tut-sheet{position:fixed;inset:0;z-index:" + (Z_UI + 4) + ";background:rgba(8,8,12,.72);",
      "  display:flex;align-items:center;justify-content:center;",
      "  font:11px Tahoma,Verdana,'Segoe UI',sans-serif;}",
      ".fy-tut-panel{width:660px;max-width:calc(100vw - 32px);max-height:calc(100vh - 48px);",
      "  display:flex;flex-direction:column;background:var(--chrome,#3C3C3C);",
      "  color:var(--text,#D8D8D8);border:1px solid var(--bevel-lo,#1A1A1A);border-radius:7px;",
      "  box-shadow:0 1px 0 var(--bevel-hi,#555) inset,0 18px 50px rgba(0,0,0,.65);}",
      ".fy-tut-panel-head{padding:12px 14px 10px;border-bottom:1px solid var(--divider,#222);",
      "  background:linear-gradient(180deg,#3A3A3A 0%,var(--chrome-dk,#2A2A2A) 100%);",
      "  box-shadow:0 1px 0 var(--bevel-hi,#555) inset;border-radius:6px 6px 0 0;}",
      ".fy-tut-h1{font-size:15px;color:#F0F0F0;font-weight:bold;}",
      ".fy-tut-sub{color:#999;margin-top:3px;line-height:1.5;}",
      ".fy-tut-panel-body{padding:10px 14px 14px;overflow:auto;}",
      ".fy-tut-group{color:#8FB8DC;font-weight:bold;text-transform:uppercase;",
      "  letter-spacing:.07em;font-size:10px;margin:12px 0 6px;}",
      ".fy-tut-group:first-child{margin-top:2px;}",
      ".fy-tut-item{display:flex;align-items:flex-start;gap:9px;padding:8px 9px;margin-bottom:5px;",
      "  background:#343434;border:1px solid #262626;border-radius:5px;cursor:pointer;",
      "  transition:background .12s ease,border-color .12s ease;}",
      ".fy-tut-item:hover{background:#3E3E3E;border-color:var(--accent,#4488CC);}",
      ".fy-tut-item.done{opacity:.82;}",
      ".fy-tut-item-ico{font-size:17px;line-height:1.1;width:20px;text-align:center;flex:0 0 auto;}",
      ".fy-tut-item-main{flex:1;min-width:0;}",
      ".fy-tut-item-t{color:#F0F0F0;font-weight:bold;margin-bottom:2px;}",
      ".fy-tut-item-b{color:#A8A8A8;line-height:1.45;}",
      ".fy-tut-tags{display:flex;align-items:center;gap:5px;margin-top:4px;flex-wrap:wrap;}",
      ".fy-tut-tag{font-size:9px;color:#9A9A9A;background:#2A2A2A;border:1px solid #242424;",
      "  border-radius:9px;padding:1px 6px;}",
      ".fy-tut-tag.lvl-beginner{color:#8BD48B;border-color:#2F4F2F;}",
      ".fy-tut-tag.lvl-intermediate{color:#E0C27A;border-color:#4F452F;}",
      ".fy-tut-tag.lvl-advanced{color:#E09A9A;border-color:#4F2F2F;}",
      ".fy-tut-tag.done{color:#8BD48B;border-color:#2F4F2F;}",
      ".fy-tut-go{flex:0 0 auto;align-self:center;}",
      ".fy-tut-panel-foot{display:flex;align-items:center;gap:8px;padding:9px 14px;",
      "  border-top:1px solid var(--divider,#222);background:var(--chrome-dk,#2A2A2A);",
      "  box-shadow:0 1px 0 var(--bevel-hi,#555) inset;border-radius:0 0 6px 6px;}",
      ".fy-tut-search{flex:1;background:#2E2E2E;border:1px solid #1A1A1A;border-radius:3px;",
      "  color:#D8D8D8;font:11px Tahoma,sans-serif;padding:4px 6px;}",
      ".fy-tut-mode{display:flex;align-items:center;gap:0;}",
      ".fy-tut-mode button{font:11px Tahoma,sans-serif;color:#C8C8C8;cursor:pointer;",
      "  background:#454545;border:1px solid #1A1A1A;padding:3px 8px;}",
      ".fy-tut-mode button:first-child{border-radius:3px 0 0 3px;}",
      ".fy-tut-mode button:last-child{border-radius:0 3px 3px 0;border-left:none;}",
      ".fy-tut-mode button.on{background:#336699;color:#fff;}",
      ".fy-tut-empty{color:#999;padding:14px 2px;line-height:1.6;}",
      /* The menubar entry point. Styled to sit beside the Report button
         rather than inside a dropdown, because the people who need it most
         are the ones who have not found the menus yet. */
      "#menubar .fy-tut-learn{display:flex;align-items:center;gap:4px;padding:0 8px;",
      "  cursor:pointer;color:#D8D8D8;white-space:nowrap;}",
      "#menubar .fy-tut-learn:hover{background:#4A4A4A;color:#fff;}",
      "#menubar .fy-tut-learn.pulse{color:#9CCBF5;animation:fy-tut-blink 2.4s ease-in-out 3;}",
      /* First run. A corner card, not a sheet: someone who opened Flashy to
         finish yesterday's animation should not have to dismiss a modal to
         reach their own document, and the heavy overlay belongs to the
         walkthroughs themselves rather than to the invitation. */
      ".fy-tut-welcome{position:fixed;right:14px;bottom:14px;z-index:" + Z_UI + ";width:320px;",
      "  max-width:calc(100vw - 28px);background:linear-gradient(180deg,#434343 0%,#383838 100%);",
      "  color:#D8D8D8;border:1px solid #1A1A1A;border-radius:6px;",
      "  box-shadow:0 2px 0 rgba(255,255,255,.06) inset,0 12px 34px rgba(0,0,0,.6);",
      "  font:11px Tahoma,Verdana,'Segoe UI',sans-serif;",
      /* Transparent to the pointer except for its own buttons: an invitation
         that swallows a click meant for the panel underneath it is worse than
         no invitation. */
      "  pointer-events:none;",
      "  animation:fy-tut-rise .35s cubic-bezier(.2,.9,.3,1) both;}",
      ".fy-tut-welcome .fy-tut-btn,.fy-tut-welcome .fy-tut-x{pointer-events:auto;}",
      "@keyframes fy-tut-rise{from{opacity:0;transform:translateY(14px);}to{opacity:1;transform:none;}}",
      "@media (prefers-reduced-motion:reduce){",
      "  .fy-tut-hole,.fy-tut-ring,.fy-tut-card{transition:none;}",
      "  .fy-tut-ring,.fy-tut-dot,.fy-tut-ripple,.fy-tut-welcome{animation:none;}}"
    ].join("");
    var s = document.createElement("style");
    s.id = "fy-tut-style";
    s.textContent = css;
    document.head.appendChild(s);
  }

  /* ------------------------------------------------------------------ *
   * Small shared helpers
   * ------------------------------------------------------------------ */

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function reducedMotion() {
    try {
      return global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (e) {
      return false;
    }
  }

  function F() { return global._flashyAI || null; }
  function E() { return global._flashyEditor || null; }
  function W() { return global._flashyWorkspace || null; }

  /**
   * Paragraph text with the three bits of markup a step actually needs:
   * `**bold**`, `` `code` `` and `[[Ctrl+Enter]]` for a key cap.
   *
   * Built as nodes rather than innerHTML — course text is authored in this
   * repo, but a tutorial that renders arbitrary markup is one import away
   * from being an injection site, and nodes cost nothing here.
   */
  function markup(host, text) {
    var re = /\*\*([^*]+)\*\*|`([^`]+)`|\[\[([^\]]+)\]\]/g;
    var at = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > at) host.appendChild(document.createTextNode(text.slice(at, m.index)));
      if (m[1]) host.appendChild(el("b", null, m[1]));
      else if (m[2]) host.appendChild(el("code", null, m[2]));
      else host.appendChild(el("span", "fy-tut-kbd", m[3]));
      at = m.index + m[0].length;
    }
    if (at < text.length) host.appendChild(document.createTextNode(text.slice(at)));
    return host;
  }

  /* ------------------------------------------------------------------ *
   * Targets
   *
   * A step says what to point at. Three shapes, because the editor has three
   * kinds of thing worth pointing at:
   *
   *   "#libPanel"                     a CSS selector
   *   function(){ return node|rect }  anything computed — a props row found
   *                                   by its label, a menu by its text
   *   {rect:function(){…}}            a region of a CANVAS, which has no
   *                                   elements at all: a timeline cell, a
   *                                   patch of stage
   *
   * Everything resolves to a viewport rect, which is the only thing the
   * spotlight, the card and the ghost cursor care about.
   * ------------------------------------------------------------------ */

  function asRect(v) {
    if (!v) return null;
    if (typeof v.getBoundingClientRect === "function") {
      var r = v.getBoundingClientRect();
      if (!r.width && !r.height) return null;
      return { x: r.left, y: r.top, w: r.width, h: r.height, el: v };
    }
    if (typeof v.x === "number" && typeof v.w === "number") {
      return { x: v.x, y: v.y, w: v.w, h: v.h, el: v.el || null };
    }
    return null;
  }

  /**
   * The part of an element that is actually on screen.
   *
   * Panels scroll. A Properties row three rows below the fold still has a
   * perfectly good bounding rect — it is just somewhere else on the page,
   * underneath whichever panel is sitting there — and lighting that up points
   * confidently at the wrong control. Every scrolling ancestor clips the rect;
   * nothing left means the target needs scrolling to, not pointing at.
   */
  function visibleRect(node, rect) {
    var r = { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
    var p = node && node.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      var st;
      try { st = global.getComputedStyle(p); } catch (e) { st = null; }
      if (st && /auto|scroll|hidden/.test(st.overflowY + " " + st.overflowX)) {
        var b = p.getBoundingClientRect();
        var x0 = Math.max(r.x, b.left), y0 = Math.max(r.y, b.top);
        var x1 = Math.min(r.x + r.w, b.right), y1 = Math.min(r.y + r.h, b.bottom);
        r = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
        if (r.w <= 1 || r.h <= 1) return null;
      }
      p = p.parentElement;
    }
    return r;
  }

  /** The nearest ancestor that actually scrolls, or null. */
  function scrollParent(node) {
    var p = node && node.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      var st;
      try { st = global.getComputedStyle(p); } catch (e) { st = null; }
      if (st && /auto|scroll/.test(st.overflowY) && p.scrollHeight > p.clientHeight + 1) return p;
      p = p.parentElement;
    }
    return null;
  }

  /**
   * Bring a target into its panel's view.
   *
   * Done by hand rather than with scrollIntoView: the panels are nested in
   * docks whose own overflow is `hidden`, and the browser's idea of the
   * "nearest" scroll container there is not the one that holds the rows —
   * so it did nothing at all, and the step quietly lost its spotlight.
   */
  function scrollToTarget(node) {
    var p = scrollParent(node);
    if (!p) return false;
    var n = node.getBoundingClientRect(), b = p.getBoundingClientRect();
    var before = p.scrollTop;
    if (n.top < b.top + 2) p.scrollTop += n.top - b.top - 8;
    else if (n.bottom > b.bottom - 2) p.scrollTop += n.bottom - b.bottom + 8;
    return p.scrollTop !== before;
  }

  function resolveTarget(t) {
    if (!t) return null;
    try {
      if (typeof t === "string") return asRect(document.querySelector(t));
      if (typeof t === "function") return asRect(t());
      if (typeof t.rect === "function") return asRect(t.rect());
      return asRect(t);
    } catch (e) {
      /* A target that throws (a panel that is closed, a layer that is gone)
         is a step without a spotlight, not a broken tutorial. */
      return null;
    }
  }

  /* ------------------------------------------------------------------ *
   * The overlay
   * ------------------------------------------------------------------ */

  function makeOverlay() {
    var o = {};
    o.hole = el("div", "fy-tut-hole");
    o.ring = el("div", "fy-tut-ring");
    o.blocks = [el("div", "fy-tut-block"), el("div", "fy-tut-block"),
                el("div", "fy-tut-block"), el("div", "fy-tut-block")];
    o.card = el("div", "fy-tut-card");
    o.ghost = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    o.ghost.setAttribute("class", "fy-tut-ghost");
    o.ghost.setAttribute("viewBox", "0 0 20 20");
    var p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    /* An arrow pointer, drawn rather than a system cursor: the real cursor
       cannot be moved from script, and a demonstration has to show WHERE it
       is acting or it is just the UI changing by itself. */
    p.setAttribute("d", "M2 1 L2 15.2 L5.9 11.6 L8.3 17.6 L11 16.4 L8.6 10.6 L13.8 10.2 Z");
    p.setAttribute("fill", "#F4F8FF");
    p.setAttribute("stroke", "#13293D");
    p.setAttribute("stroke-width", "1.1");
    o.ghost.appendChild(p);
    o.say = el("div", "fy-tut-say");

    var frag = document.createDocumentFragment();
    frag.appendChild(o.hole);
    frag.appendChild(o.ring);
    o.blocks.forEach(function (b) { frag.appendChild(b); });
    frag.appendChild(o.card);
    frag.appendChild(o.ghost);
    frag.appendChild(o.say);
    document.body.appendChild(frag);
    return o;
  }

  function removeOverlay(o) {
    [o.hole, o.ring, o.card, o.ghost, o.say].concat(o.blocks).forEach(function (n) {
      if (n && n.parentNode) n.parentNode.removeChild(n);
    });
  }

  /** Put the hole, the ring and the four blockers around a rect (or nowhere). */
  function layoutSpotlight(o, rect, pad) {
    var vw = global.innerWidth, vh = global.innerHeight;
    if (!rect) {
      /* No target: dim everything and block everything. A step with no
         spotlight is a reading step, and reading steps want the editor still
         rather than clickable. */
      o.hole.classList.add("none");
      o.hole.style.left = "50%"; o.hole.style.top = "50%";
      o.hole.style.width = "0px"; o.hole.style.height = "0px";
      o.ring.classList.add("hidden");
      place(o.blocks[0], 0, 0, vw, vh);
      place(o.blocks[1], 0, 0, 0, 0);
      place(o.blocks[2], 0, 0, 0, 0);
      place(o.blocks[3], 0, 0, 0, 0);
      return;
    }
    pad = pad == null ? 5 : pad;
    var x = Math.max(0, rect.x - pad), y = Math.max(0, rect.y - pad);
    var w = Math.min(vw - x, rect.w + pad * 2), h = Math.min(vh - y, rect.h + pad * 2);
    o.hole.classList.remove("none");
    o.ring.classList.remove("hidden");
    place(o.hole, x, y, w, h);
    place(o.ring, x - 1, y - 1, w + 2, h + 2);
    // Blockers: everything above, below, left and right of the lit area.
    place(o.blocks[0], 0, 0, vw, y);
    place(o.blocks[1], 0, y + h, vw, Math.max(0, vh - (y + h)));
    place(o.blocks[2], 0, y, x, h);
    place(o.blocks[3], x + w, y, Math.max(0, vw - (x + w)), h);
  }

  function place(n, x, y, w, h) {
    n.style.left = Math.round(x) + "px";
    n.style.top = Math.round(y) + "px";
    n.style.width = Math.max(0, Math.round(w)) + "px";
    n.style.height = Math.max(0, Math.round(h)) + "px";
  }

  /**
   * Where the card goes: beside the lit area on whichever side has room,
   * clamped into the viewport, centred when there is no target.
   */
  function layoutCard(o, rect, prefer, moved) {
    var card = o.card;
    // Moved by hand: the user's placement outranks ours until the next step.
    if (moved) return;
    var cw = card.offsetWidth || 330, ch = card.offsetHeight || 220;
    var vw = global.innerWidth, vh = global.innerHeight, gap = 16, m = 10;
    var old = card.querySelector(".fy-tut-arrow");
    if (old) old.parentNode.removeChild(old);

    if (!rect) {
      card.classList.add("center");
      card.style.left = Math.round((vw - cw) / 2) + "px";
      card.style.top = Math.round(Math.max(m, (vh - ch) / 2)) + "px";
      return;
    }
    card.classList.remove("center");

    var room = {
      right: vw - (rect.x + rect.w) - gap,
      left: rect.x - gap,
      bottom: vh - (rect.y + rect.h) - gap,
      top: rect.y - gap
    };
    var order = prefer ? [prefer, "right", "bottom", "left", "top"] : ["right", "bottom", "left", "top"];
    var side = null;
    for (var i = 0; i < order.length; i++) {
      var s = order[i];
      if ((s === "right" || s === "left") && room[s] >= cw) { side = s; break; }
      if ((s === "top" || s === "bottom") && room[s] >= ch) { side = s; break; }
    }
    // Nothing fits: take the roomiest side and let the clamp sort it out.
    if (!side) {
      side = "right";
      var best = -Infinity;
      Object.keys(room).forEach(function (k) {
        var v = (k === "right" || k === "left") ? room[k] - cw : room[k] - ch;
        if (v > best) { best = v; side = k; }
      });
    }

    var x, y, arrow;
    if (side === "right") { x = rect.x + rect.w + gap; y = rect.y + rect.h / 2 - ch / 2; arrow = "l"; }
    else if (side === "left") { x = rect.x - gap - cw; y = rect.y + rect.h / 2 - ch / 2; arrow = "r"; }
    else if (side === "bottom") { x = rect.x + rect.w / 2 - cw / 2; y = rect.y + rect.h + gap; arrow = "t"; }
    else { x = rect.x + rect.w / 2 - cw / 2; y = rect.y - gap - ch; arrow = "b"; }

    x = Math.max(m, Math.min(x, vw - cw - m));
    y = Math.max(m, Math.min(y, vh - ch - m));
    card.style.left = Math.round(x) + "px";
    card.style.top = Math.round(y) + "px";

    /* The arrow tracks the target even after the clamp has slid the card, so
       it keeps pointing at the thing rather than at the middle of the card. */
    var a = el("div", "fy-tut-arrow " + arrow);
    if (arrow === "l" || arrow === "r") {
      a.style.top = Math.max(8, Math.min(ch - 22, rect.y + rect.h / 2 - y - 7)) + "px";
    } else {
      a.style.left = Math.max(8, Math.min(cw - 22, rect.x + rect.w / 2 - x - 7)) + "px";
    }
    card.appendChild(a);
  }

  /* ------------------------------------------------------------------ *
   * The driver handed to a step
   *
   * `before`, `demo` and `require` all receive this. It is the only way a
   * course touches the editor, which means a course reads as a list of user
   * actions rather than a list of API pokes.
   * ------------------------------------------------------------------ */

  /**
   * One driver per chain of work, carrying that chain's identity.
   *
   * A demonstration is a promise chain several seconds long, and Next, Back
   * and Exit can all land in the middle of one. The identity has to belong to
   * the CHAIN rather than the session, or an abandoned demo carries on typing
   * into the next step: every `await` inside it checks `sess.chain` against
   * the id it was built with, and a superseded chain throws instead.
   */
  function newChain(sess) {
    var id = ++sess.chainId;
    sess.chain = id;
    sess.drive = makeDriver(sess, id);
    return sess.drive;
  }

  function makeDriver(sess, chainId) {
    var o = sess.overlay;

    /** Every await in a demo passes through here, so Exit stops it dead. */
    function alive() {
      if (!session || session !== sess || sess.chain !== chainId) {
        var e = new Error("tutorial-cancelled");
        e.fyCancelled = true;
        throw e;
      }
    }

    function sleep(ms) {
      return new Promise(function (res) {
        if (reducedMotion()) ms = Math.min(ms, 60);
        setTimeout(res, Math.max(0, ms / sess.speed));
      }).then(alive);
    }

    function node(t) {
      if (!t) return null;
      if (typeof t === "string") return document.querySelector(t);
      if (typeof t === "function") { var v = t(); return v && v.nodeType ? v : null; }
      return t.nodeType ? t : null;
    }

    function ghostAt(x, y) {
      o.ghost.style.left = Math.round(x) + "px";
      o.ghost.style.top = Math.round(y) + "px";
    }

    /** Glide the pointer. Eased in JS rather than CSS so `await` lands when
        the cursor actually arrives, which is what a click has to wait for. */
    function ghostTo(t, opts) {
      opts = opts || {};
      var r = resolveTarget(t);
      /* A demonstration that clicks a row nobody can see has demonstrated
         nothing, so the panel is scrolled first and the rect re-read. */
      if (r && r.el && !visibleRect(r.el, r)) {
        for (var tries = 0; tries < 3 && scrollToTarget(r.el); tries++) {
          r = resolveTarget(t) || r;
          if (visibleRect(r.el, r)) break;
        }
      }
      if (!r) return Promise.resolve(null);
      var tx = r.x + (opts.fx == null ? 0.5 : opts.fx) * r.w;
      var ty = r.y + (opts.fy == null ? 0.5 : opts.fy) * r.h;
      o.ghost.classList.add("on");
      var from = sess.ghost || { x: tx, y: Math.max(0, ty - 140) };
      var dur = reducedMotion() ? 1 : (opts.dur || 460) / sess.speed;
      var t0 = (global.performance || Date).now();
      return new Promise(function (res) {
        (function step() {
          if (!session || session !== sess || sess.chain !== chainId) return res(null);
          var k = Math.min(1, ((global.performance || Date).now() - t0) / dur);
          var e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
          var x = from.x + (tx - from.x) * e, y = from.y + (ty - from.y) * e;
          ghostAt(x, y);
          sess.ghost = { x: x, y: y };
          if (k < 1) requestAnimationFrame(step);
          else res(r);
        })();
      }).then(function (v) { alive(); return v; });
    }

    function ripple() {
      if (reducedMotion() || !sess.ghost) return;
      var d = el("div", "fy-tut-ripple");
      d.style.left = sess.ghost.x + "px";
      d.style.top = sess.ghost.y + "px";
      document.body.appendChild(d);
      setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 600);
    }

    /**
     * Point at something and click it for real.
     *
     * A dispatched click, not a synthesised pointer stream: these targets are
     * buttons, menu entries and panel tabs, whose handlers are click
     * handlers. The one place that is not true — the stage and the timeline
     * canvas — is driven through the editor's own seams instead, because
     * faking a drag teaches nothing the user can see anyway.
     */
    function click(t, opts) {
      return ghostTo(t, opts).then(function (r) {
        var n = r && r.el ? r.el : node(t);
        ripple();
        return sleep(150).then(function () {
          if (n && n.click) n.click();
          else if (n) n.dispatchEvent(new MouseEvent("click", { bubbles: true }));
          return sleep(220);
        });
      });
    }

    /** A word next to the pointer. Cleared by the next say() or step. */
    function say(text, ms) {
      if (!text) { o.say.classList.remove("on"); return Promise.resolve(); }
      o.say.textContent = "";
      markup(o.say, text);
      var g = sess.ghost || { x: global.innerWidth / 2, y: global.innerHeight / 2 };
      o.say.classList.add("on");
      // Measured after it is visible, so the clamp uses the real box.
      var w = o.say.offsetWidth, h = o.say.offsetHeight;
      o.say.style.left = Math.max(8, Math.min(g.x + 18, global.innerWidth - w - 8)) + "px";
      o.say.style.top = Math.max(8, Math.min(g.y + 18, global.innerHeight - h - 8)) + "px";
      return sleep(ms == null ? 950 : ms);
    }

    /**
     * Type into a field a character at a time.
     *
     * `input` per character and `change` at the end, which is the pair the
     * editor's own fields listen for: the Actions panel highlights on input
     * and commits the script on change. Setting .value and firing nothing is
     * the classic way a scripted demo appears to work and changes nothing.
     */
    function type(t, text, opts) {
      opts = opts || {};
      var n = node(t);
      if (!n) return Promise.resolve(false);
      return ghostTo(n).then(function () {
        n.focus();
        if (opts.replace !== false) n.value = "";
        var i = 0;
        return new Promise(function (res) {
          (function tick() {
            if (!session || session !== sess || sess.chain !== chainId) return res(false);
            n.value += text.charAt(i++);
            try { n.selectionStart = n.selectionEnd = n.value.length; } catch (e) {}
            n.dispatchEvent(new Event("input", { bubbles: true }));
            if (i < text.length) setTimeout(tick, reducedMotion() ? 0 : (opts.cps || 26) / sess.speed);
            else {
              n.dispatchEvent(new Event("change", { bubbles: true }));
              res(true);
            }
          })();
        });
      }).then(function (v) { alive(); return v; });
    }

    /* ---- editor-shaped conveniences ---------------------------------- */

    function action(name) {
      var ed = E();
      if (ed) ed.doAction(name);
      return sleep(180);
    }

    function panel(id) {
      var w = W();
      if (w) w.show(id);
      return sleep(240);
    }

    function frame(n) {
      var f = F();
      if (!f) return Promise.resolve();
      f.setCurFrame(n);
      f.fullRefresh();
      return sleep(160);
    }

    function layer(n) {
      var f = F();
      if (!f) return Promise.resolve();
      f.setCurLayer(n);
      f.fullRefresh();
      return sleep(120);
    }

    /** Select a keyframe the way clicking a timeline cell does. */
    function cell(layerIdx, frameNo) {
      var f = F();
      if (!f) return Promise.resolve();
      f.setCurLayer(layerIdx);
      f.setCurFrame(frameNo);
      if (f.selectKeyframe) f.selectKeyframe(layerIdx, frameNo);
      f.fullRefresh();
      return sleep(180);
    }

    function select(objs) {
      var f = F();
      if (!f) return Promise.resolve();
      f.setSelection([].concat(objs || []));
      f.fullRefresh();
      return sleep(140);
    }

    function refresh() {
      var f = F();
      if (f) f.fullRefresh();
      return sleep(80);
    }

    /** Fill and accept the editor's own dialog, for steps that open one. */
    function dialogFill(values) {
      var box = document.getElementById("fy-dialog");
      if (!box) return Promise.resolve(false);
      var inputs = box.querySelectorAll("input,select,textarea");
      var list = [].concat(values || []);
      var chain = Promise.resolve();
      list.forEach(function (v, i) {
        if (!inputs[i]) return;
        chain = chain.then(function () {
          if (inputs[i].tagName === "SELECT") {
            inputs[i].value = String(v);
            inputs[i].dispatchEvent(new Event("change", { bubbles: true }));
            return sleep(160);
          }
          return type(inputs[i], String(v));
        });
      });
      return chain.then(function () { return true; });
    }

    function dialogOK() {
      var btn = document.querySelector("#fy-dialog .fy-dialog-btn.primary");
      if (!btn) return Promise.resolve(false);
      return click(btn).then(function () { return true; });
    }

    return {
      /* The seams, for a step that needs something this driver has no verb
         for. Courses should prefer the verbs: they animate, and a demo the
         user cannot see is not a demonstration. */
      F: F, E: E, W: W,
      alive: alive, sleep: sleep, ghostTo: ghostTo, click: click, say: say,
      type: type, action: action, panel: panel, frame: frame, layer: layer,
      cell: cell, select: select, refresh: refresh,
      dialogFill: dialogFill, dialogOK: dialogOK,
      /* Pointing at something without moving the step's spotlight: used when
         a demo touches two places and only one of them is the lesson. */
      peek: function (t) { return ghostTo(t); },
      hideGhost: function () { o.ghost.classList.remove("on"); o.say.classList.remove("on"); },
      rect: resolveTarget,
      /* Target finders for the controls the editor builds without ids. The
         props panel is rows of label+input, so a step says which row by the
         label it can read on screen. */
      propsRow: propsRow,
      propsField: function (label) {
        var r = propsRow(label);
        return r ? r.querySelector("input,select") : null;
      },
      menu: menuTarget,
      menuItem: menuItemTarget,
      tool: function (id) { return document.querySelector('.tool-btn[data-tool="' + id + '"]'); },
      panelTab: function (id) { return document.querySelector('.dock-tab[data-panel="' + id + '"]'); },
      tlCell: tlCellRect,
      stageRect: stageRect
    };
  }

  /* ---- target finders shared by the driver and the course data ------- */

  /** A Properties-panel row by the label the user can read on it. */
  function propsRow(label, host) {
    var pp = document.getElementById(host || "propsPanel");
    if (!pp) return null;
    var want = String(label).toLowerCase().replace(/:$/, "");
    var rows = pp.querySelectorAll(".props-row,.props-row-pair");
    for (var i = 0; i < rows.length; i++) {
      var lab = rows[i].querySelector(".props-label");
      if (!lab) continue;
      var got = lab.textContent.toLowerCase().replace(/:$/, "").trim();
      if (got === want || got.indexOf(want) === 0) return rows[i];
    }
    return null;
  }

  /** A top-level menu by its name, e.g. menuTarget("Modify"). */
  function menuTarget(name) {
    var items = document.querySelectorAll("#menubar .menu-item");
    for (var i = 0; i < items.length; i++) {
      var lbl = items[i].querySelector("span");
      if (lbl && lbl.textContent.trim() === name) return items[i];
    }
    return null;
  }

  /**
   * An entry inside a menu, by the action it dispatches.
   *
   * The menus are a tree, so the entry may be two flyouts deep and invisible
   * until its ancestors are open. Opening them here is what makes a step able
   * to say "Modify ▸ Timeline ▸ Create Motion Tween" and then point at the
   * actual command rather than at the word Modify.
   */
  function menuItemTarget(action) {
    var e = document.querySelector('#menubar .menu-entry[data-action="' + action + '"]');
    if (e) openMenuChainFor(e);
    return e;
  }

  /** Open every dropdown between the menu bar and this entry. */
  function openMenuChainFor(entry) {
    var chain = [], n = entry;
    while (n && n.id !== "menubar") {
      if (n.classList) {
        if (n.classList.contains("menu-dropdown")) chain.unshift(n);
        if (n.classList.contains("menu-item")) chain.unshift(n);
      }
      n = n.parentNode;
    }
    chain.forEach(function (node) {
      if (node.classList.contains("menu-item")) {
        var dd = node.querySelector(".menu-dropdown");
        if (dd && dd.style.display !== "block") node.click();
        return;
      }
      // A flyout: its owner is the entry it hangs off.
      var owner = node.parentNode;
      if (node.style.display !== "block" && owner && owner.classList &&
          owner.classList.contains("has-sub")) {
        owner.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false }));
      }
    });
  }

  /**
   * A timeline cell as a viewport rect.
   *
   * The timeline is a canvas, so there is no element to point at: the rect is
   * computed from the published frame width and layer rows, plus the frame
   * strip's own scroll. Returns null when the cell is scrolled out of sight,
   * which the spotlight reads as "no target" rather than pointing at nothing.
   */
  function tlCellRect(layerIdx, frameNo, span) {
    var f = F();
    var wrap = document.getElementById("tl-frames");
    if (!f || !wrap || !f.layerRows || !f.tlFrameWidth) return null;
    var rows = f.layerRows();
    var row = null;
    for (var i = 0; i < rows.length; i++) if (rows[i].index === layerIdx) row = rows[i];
    if (!row) return null;
    var fw = f.tlFrameWidth();
    var box = wrap.getBoundingClientRect();
    var x = box.left + (frameNo - 1) * fw - wrap.scrollLeft;
    var y = box.top + row.y - wrap.scrollTop;
    var w = fw * (span || 1), h = row.h;
    // Off the visible strip: better no spotlight than one on the wrong cell.
    if (x + w < box.left - 2 || x > box.right + 2 || y + h < box.top - 2 || y > box.bottom + 2) return null;
    return { x: x, y: y, w: w, h: h };
  }

  /** A document-space rect on the stage, as a viewport rect. */
  function stageRect(x, y, w, h) {
    var f = F();
    var c = document.getElementById("stageCanvas");
    if (!f || !c) return null;
    var b = c.getBoundingClientRect();
    var ox = b.left + (c.clientWidth - f.doc.width) / 2;
    var oy = b.top + (c.clientHeight - f.doc.height) / 2;
    if (x == null) return { x: ox, y: oy, w: f.doc.width, h: f.doc.height };
    return { x: ox + x, y: oy + y, w: w, h: h };
  }

  /* ------------------------------------------------------------------ *
   * A session
   * ------------------------------------------------------------------ */

  function start(id, opts) {
    opts = opts || {};
    var course = index[id];
    if (!course) return false;
    installStyles();
    if (session) stop({ silent: true });

    var begin = function (fromStep) {
      var sess = {
        course: course,
        i: 0,
        mode: opts.mode === "watch" ? "watch" : "guided",
        speed: opts.speed || 1,
        /* `token` is the step generation (timers check it); `chain`/`chainId`
           is the identity of the one promise chain allowed to keep going. */
        token: 0,
        chainId: 0,
        chain: 0,
        paused: false,
        ghost: null,
        gate: null,
        overlay: makeOverlay(),
        raf: 0,
        busy: false,
        lastRect: null
      };
      session = sess;
      newChain(sess);
      installKeys(sess);
      loop(sess);
      goTo(sess, fromStep || 0);
    };

    var at = opts.step != null ? opts.step : resumeAt(id);
    var total = course.steps.length;
    if (at > 0 && at < total && opts.step == null) {
      ask({
        title: course.title,
        lines: ["You stopped on step " + (at + 1) + " of " + total + " last time."],
        buttons: [
          { label: "Resume there", primary: true, onClick: function () { prepare(course, opts, function () { begin(at); }); } },
          { label: "Start over", onClick: function () { prepare(course, opts, function () { begin(0); }); } }
        ],
        cancel: "Cancel"
      });
      return true;
    }
    prepare(course, opts, function () { begin(at >= total ? 0 : at); });
    return true;
  }

  /**
   * Make a safe place to practise.
   *
   * A course that moves artwork around and writes scripts must never do that
   * to the document someone was working on. So a course declares a practice
   * document and this asks before loading it — and only asks when there is
   * something to lose, because a modal in front of a brand new editor is a
   * modal in front of nothing.
   */
  function prepare(course, opts, next) {
    var ed = E();
    if (!course.doc || opts.inPlace) return next();
    var load = function () {
      try {
        var d = course.doc();
        if (d && ed) {
          ed.loadDoc(d);
          /* Loaded as pristine: the practice document is the tutorial's, not
             the user's, and leaving it dirty means the next thing they do is
             answer a save prompt about a document they never wrote. */
          if (ed.markSaved) ed.markSaved();
        }
      } catch (e) {
        if (global.console) console.warn("Flashy tutorial: practice document failed —", e);
      }
      next();
    };
    var dirty = false;
    try { dirty = !!(ed && ed.isDirty && ed.isDirty()); } catch (e) {}
    if (!dirty) return load();
    installStyles();
    ask({
      title: course.title,
      lines: [
        "This tutorial works in a **practice document**, so nothing here touches what you have open.",
        "**You have unsaved changes.** Save them first, or carry on in the document you have open and the steps will still make sense — they will just be working on your artwork."
      ],
      buttons: [
        { label: "Use a practice document", primary: true, onClick: load },
        { label: "Stay in my document", onClick: next }
      ],
      cancel: "Cancel"
    });
  }

  function goTo(sess, i) {
    if (!session || session !== sess) return;
    var steps = sess.course.steps;
    if (i >= steps.length) return finish(sess);
    sess.i = Math.max(0, i);
    sess.token++;
    sess.gate = null;
    sess.busy = false;
    sess.scrolled = 0;
    sess.moved = false;
    sess.autoMs = 0;
    clearTimeout(sess.autoTimer);
    clearTimeout(sess.gateTimer);
    var T = newChain(sess);
    T.hideGhost();
    rememberAt(sess.course.id, sess.i);

    var step = steps[sess.i];
    var tok = sess.token;
    var run = Promise.resolve();
    if (step.before) {
      /* A step that cannot set itself up still has to be readable: swallowed
         here rather than at the end of the chain, so the card and the
         spotlight below still happen. */
      run = run.then(function () { return step.before(T); }).catch(swallow);
    }
    run.then(function () {
      if (!session || session !== sess || sess.token !== tok) return;
      renderCard(sess);
      pin(sess, true);
      if (sess.mode === "watch" && step.demo) return runDemo(sess, { auto: true });
      if (sess.mode === "guided" && step.require) startGate(sess);
      else if (sess.mode === "watch" && !step.demo) autoAdvance(sess, step.read || 2600);
    }).catch(swallow);
  }

  function swallow(e) {
    if (e && e.fyCancelled) return;
    if (global.console) console.warn("Flashy tutorial step failed —", e);
  }

  /** Watch mode reads a step with no demonstration, then moves on by itself. */
  function autoAdvance(sess, ms) {
    var tok = sess.token;
    sess.autoMs = reducedMotion() ? Math.min(ms, 900) : ms / sess.speed;
    sess.autoTimer = setTimeout(function () {
      if (session === sess && sess.token === tok && !sess.paused) next(sess);
    }, reducedMotion() ? Math.min(ms, 900) : ms / sess.speed);
  }

  function runDemo(sess, opts) {
    opts = opts || {};
    var step = sess.course.steps[sess.i];
    if (!step.demo || sess.busy) return Promise.resolve();
    sess.busy = true;
    renderCard(sess);
    var tok = sess.token;
    var T = newChain(sess);
    return Promise.resolve()
      .then(function () { return T.sleep(opts.auto ? 520 : 200); })
      .then(function () { return step.demo(T); })
      .then(function () {
        if (session !== sess || sess.token !== tok) return;
        sess.busy = false;
        T.hideGhost();
        if (step.after) step.after(T);
        renderCard(sess);
        pin(sess, true);
        /* A demonstration ends with the thing done, so in guided mode the
           gate is satisfied and in watch mode the step is over. */
        if (sess.mode === "watch" && !sess.paused) autoAdvance(sess, step.beat || 1500);
        else if (step.require) startGate(sess);
      })
      .catch(function (e) {
        sess.busy = false;
        if (session !== sess || sess.token !== tok) return swallow(e);
        renderCard(sess);
        /* Watch mode is unattended: a demonstration that threw must not leave
           the tour parked on one step forever. */
        if (sess.mode === "watch" && !sess.paused) autoAdvance(sess, 1200);
        swallow(e);
      });
  }

  /**
   * Guided mode's gate: poll the step's own check until it passes.
   *
   * Polling rather than hooking the editor's events, because what a step
   * waits for is a STATE ("there is a symbol in the library now"), not an
   * event — and a state check keeps working when the user gets there by a
   * route the course never thought of, which is most of them.
   */
  function startGate(sess) {
    var step = sess.course.steps[sess.i];
    var tok = sess.token;
    sess.gate = { ok: false };
    var poll = function () {
      if (session !== sess || sess.token !== tok) return;
      var ok = false;
      try { ok = !!step.require(sess.drive); } catch (e) { ok = false; }
      if (ok && !sess.gate.ok) {
        sess.gate.ok = true;
        renderCard(sess);
        if (step.hold) return;
        setTimeout(function () {
          if (session === sess && sess.token === tok) next(sess);
        }, 800);
        return;
      }
      sess.gateTimer = setTimeout(poll, 160);
    };
    poll();
  }

  function next(sess) {
    goTo(sess, sess.i + 1);
  }

  function back(sess) {
    goTo(sess, sess.i - 1);
  }

  function finish(sess) {
    markDone(sess.course.id);
    var course = sess.course;
    stop({ silent: true });
    installStyles();
    var nextUp = courses.filter(function (c) { return c.id !== course.id && !isDone(c.id); })[0];
    var lines = ["**" + course.title + " — done.**"];
    if (course.learned && course.learned.length) {
      lines.push("You now know how to:");
      course.learned.forEach(function (l) { lines.push("•  " + l); });
    }
    var buttons = [];
    if (nextUp) {
      buttons.push({
        label: "Next: " + nextUp.title, primary: true,
        onClick: function () { start(nextUp.id, { mode: "guided" }); }
      });
    }
    buttons.push({ label: "Browse tutorials", onClick: function () { openBrowser(); } });
    ask({ title: "Tutorial complete", lines: lines, buttons: buttons, cancel: "Close", icon: "🎉" });
  }

  function stop(opts) {
    opts = opts || {};
    var sess = session;
    if (!sess) return;
    session = null;
    sess.chain = -1;
    if (sess.raf) cancelAnimationFrame(sess.raf);
    clearTimeout(sess.autoTimer);
    clearTimeout(sess.gateTimer);
    removeKeys(sess);
    removeOverlay(sess.overlay);
    /* Where they got to, unless they finished — finish() clears it. */
    if (!opts.silent) rememberAt(sess.course.id, sess.i);
  }

  /** Exit asks, because losing your place to a stray Escape is infuriating. */
  function confirmExit() {
    var sess = session;
    if (!sess) return;
    var i = sess.i, course = sess.course;
    stop({ silent: true });
    rememberAt(course.id, i);
    installStyles();
    ask({
      title: "Tutorial paused",
      lines: ["Saved at step " + (i + 1) + " of " + course.steps.length +
              ". **Help ▸ Tutorials** picks it up from here."],
      buttons: [{ label: "Resume now", primary: true, onClick: function () { start(course.id, { step: i, inPlace: true }); } }],
      cancel: "Close"
    });
  }

  /* ---- the live position loop --------------------------------------- */

  /**
   * Re-point at the target every frame.
   *
   * Panels dock, the timeline scrolls, the window resizes and a props row
   * appears only once something is selected — so the target's rect is a
   * moving thing, not something to measure once per step.
   */
  function loop(sess) {
    var tick = function () {
      if (session !== sess) return;
      pin(sess, false);
      sess.raf = requestAnimationFrame(tick);
    };
    sess.raf = requestAnimationFrame(tick);
  }

  function pin(sess, force) {
    var step = sess.course.steps[sess.i];
    if (!step) return;
    var r = resolveTarget(step.target);
    if (r && r.el) {
      var vis = visibleRect(r.el, r);
      if (!vis) {
        /* Scrolled out of its panel. Scroll to it — pointing at where it would
           have been is worse than not pointing at all. Capped, because a
           target that cannot be brought into view must not turn into a loop
           that fights the user's own scrolling. */
        if ((sess.scrolled || 0) < 4) {
          sess.scrolled = (sess.scrolled || 0) + 1;
          scrollToTarget(r.el);
        }
        r = null;
      } else {
        r = { x: vis.x, y: vis.y, w: vis.w, h: vis.h, el: r.el };
      }
    }
    var same = sameRect(r, sess.lastRect);
    if (same && !force) return;
    sess.lastRect = r;
    layoutSpotlight(sess.overlay, r, step.pad);
    layoutCard(sess.overlay, r, step.place, sess.moved);
  }

  function sameRect(a, b) {
    if (!a && !b) return true;
    if (!a || !b) return false;
    return Math.abs(a.x - b.x) < 0.6 && Math.abs(a.y - b.y) < 0.6 &&
           Math.abs(a.w - b.w) < 0.6 && Math.abs(a.h - b.h) < 0.6;
  }

  /* ---- keyboard ----------------------------------------------------- */

  function installKeys(sess) {
    sess.onKey = function (e) {
      /* Never while they are typing: half these steps are about typing into
         the Actions panel, and stealing a key there would be the rudest thing
         this module could do. */
      var t = e.target, tag = t && t.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (t && t.isContentEditable)) return;
      if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); confirmExit(); }
      else if (e.key === "ArrowRight" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.stopPropagation(); e.preventDefault(); if (canNext(sess)) next(sess);
      } else if (e.key === "ArrowLeft" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.stopPropagation(); e.preventDefault(); if (sess.i > 0) back(sess);
      }
    };
    // Capture, so the editor's global shortcut handler never sees these.
    document.addEventListener("keydown", sess.onKey, true);
  }

  function removeKeys(sess) {
    if (sess.onKey) document.removeEventListener("keydown", sess.onKey, true);
  }

  /**
   * Whether Next is allowed.
   *
   * In guided mode a step with a check stays shut until the check passes —
   * except that `Show me` satisfies it by doing the thing, and a step the
   * user has already satisfied some other way opens on its own.
   */
  function canNext(sess) {
    var step = sess.course.steps[sess.i];
    if (sess.busy) return false;
    if (sess.mode !== "guided" || !step.require || step.optional) return true;
    if (sess.gate && sess.gate.ok) return true;
    try { return !!step.require(sess.drive); } catch (e) { return false; }
  }

  /* ---- the card ----------------------------------------------------- */

  function renderCard(sess) {
    var card = sess.overlay.card;
    var step = sess.course.steps[sess.i];
    var total = sess.course.steps.length;
    card.textContent = "";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", sess.course.title + ", step " + (sess.i + 1) + " of " + total);

    /* ── title bar ── */
    var head = el("div", "fy-tut-head");
    head.appendChild(el("span", "fy-tut-grip"));
    head.appendChild(el("span", "fy-tut-badge", sess.course.icon || "🎓"));
    head.appendChild(el("span", "fy-tut-course", sess.course.title));
    head.appendChild(el("span", "fy-tut-count", (sess.i + 1) + " / " + total));
    var x = el("span", "fy-tut-x", "✕");
    x.title = "Pause the tutorial (Esc). Your place is kept.";
    x.setAttribute("role", "button");
    x.addEventListener("click", confirmExit);
    head.appendChild(x);
    installDrag(sess, head);
    card.appendChild(head);

    var bar = el("div", "fy-tut-bar");
    var fill = el("i");
    fill.style.width = Math.round(((sess.i + (sess.gate && sess.gate.ok ? 1 : 0)) / total) * 100) + "%";
    bar.appendChild(fill);
    card.appendChild(bar);

    /* ── the step ── */
    var body = el("div", "fy-tut-body");
    if (step.title) body.appendChild(el("div", "fy-tut-title", step.title));
    [].concat(step.body || []).forEach(function (line) {
      body.appendChild(markup(el("div", "fy-tut-p"), line));
    });

    if (sess.busy) {
      var g = el("div", "fy-tut-gate waiting");
      g.setAttribute("aria-live", "polite");
      g.appendChild(el("span", "fy-tut-dot"));
      g.appendChild(markup(el("span"), step.watching || "Watch — doing it now."));
      body.appendChild(g);
    } else if (sess.mode === "guided" && step.require && !step.optional) {
      var ok = !!(sess.gate && sess.gate.ok);
      var gate = el("div", "fy-tut-gate " + (ok ? "ok" : "waiting"));
      gate.setAttribute("aria-live", "polite");
      gate.appendChild(el("span", "fy-tut-dot"));
      gate.appendChild(markup(el("span"), ok ? (step.done || "Done — nicely done.")
                                             : (step.hint || "Your turn: do it on the stage.")));
      body.appendChild(gate);
    }
    card.appendChild(body);

    /* ── how it is being taken: mode, pause, and what the keys do ── */
    var opts = el("div", "fy-tut-foot");
    var seg = el("div", "fy-tut-seg");
    [["guided", "✋ Guided", "You do each step; it waits for you."],
     ["watch", "👁 Watching", "Flashy does each step while you read."]].forEach(function (m) {
      var b = el("button", sess.mode === m[0] ? "on" : null, m[1]);
      b.type = "button";
      b.title = m[2];
      b.addEventListener("click", function () {
        if (sess.mode === m[0]) return;
        sess.mode = m[0];
        clearTimeout(sess.autoTimer);
        clearTimeout(sess.gateTimer);
        goTo(sess, sess.i);
      });
      seg.appendChild(b);
    });
    opts.appendChild(seg);

    if (sess.mode === "watch") {
      var pause = el("button", "fy-tut-btn ghost", sess.paused ? "▶" : "⏸");
      pause.title = sess.paused
        ? "Carry on advancing by itself"
        : "Stop advancing by itself — Next still works";
      pause.addEventListener("click", function () {
        sess.paused = !sess.paused;
        clearTimeout(sess.autoTimer);
        renderCard(sess);
        if (!sess.paused && !sess.busy) autoAdvance(sess, 600);
      });
      opts.appendChild(pause);
    }

    opts.appendChild(el("span", "fy-tut-sp"));
    opts.appendChild(el("span", "fy-tut-keys", "← →  step · Esc  pause"));
    card.appendChild(opts);

    /* Watch mode's countdown to the next step, so an overlay that moves on by
       itself is never a surprise. */
    if (sess.mode === "watch" && !sess.paused && sess.autoMs) {
      var auto = el("div", "fy-tut-auto");
      auto.style.setProperty("--fy-auto", Math.max(0.2, sess.autoMs / 1000) + "s");
      auto.appendChild(el("i"));
      card.appendChild(auto);
    }

    /* ── where it goes next ── */
    var foot = el("div", "fy-tut-foot");
    var backBtn = el("button", "fy-tut-btn", "◀ Back");
    backBtn.title = "Previous step (←)";
    backBtn.disabled = sess.i === 0 || sess.busy;
    backBtn.addEventListener("click", function () { back(sess); });
    foot.appendChild(backBtn);

    if (step.demo) {
      var show = el("button", "fy-tut-btn", sess.mode === "watch" ? "↻ Replay" : "▶ Show me");
      show.title = sess.mode === "watch"
        ? "Run the demonstration again"
        : "Watch Flashy do this step, then carry on yourself";
      show.disabled = sess.busy;
      show.addEventListener("click", function () {
        clearTimeout(sess.autoTimer);
        runDemo(sess, {});
      });
      foot.appendChild(show);
    }

    foot.appendChild(el("span", "fy-tut-sp"));

    var nextBtn = el("button", "fy-tut-btn primary", sess.i === total - 1 ? "Finish" : "Next ▶");
    nextBtn.disabled = !canNext(sess);
    nextBtn.title = nextBtn.disabled
      ? (sess.busy ? "Demonstration running…" : "Do the step above and this opens up")
      : "Next step (→)";
    nextBtn.addEventListener("click", function () {
      clearTimeout(sess.autoTimer);
      next(sess);
    });
    foot.appendChild(nextBtn);
    card.appendChild(foot);

    /* Re-place it now the content is in: the card's height changes with the
       step, and the pointer arrow is a child of the card, so a re-render
       without this leaves the card off-centre and the arrow gone. */
    if (session === sess) pin(sess, true);
  }

  /**
   * Drag the card by its title bar.
   *
   * A wizard that points at something is a wizard that will eventually sit on
   * top of something else you need to see. Moving it must not be a reason to
   * abandon the walkthrough, so it moves — and the step's own placement takes
   * over again at the next step.
   */
  function installDrag(sess, head) {
    head.addEventListener("pointerdown", function (e) {
      if (e.button !== 0) return;
      if (e.target && e.target.classList && e.target.classList.contains("fy-tut-x")) return;
      var card = sess.overlay.card;
      var box = card.getBoundingClientRect();
      var dx = e.clientX - box.left, dy = e.clientY - box.top;
      card.classList.add("dragging");
      var move = function (ev) {
        sess.moved = true;
        var w = card.offsetWidth, h = card.offsetHeight;
        card.style.left = Math.max(4, Math.min(ev.clientX - dx, global.innerWidth - w - 4)) + "px";
        card.style.top = Math.max(4, Math.min(ev.clientY - dy, global.innerHeight - h - 4)) + "px";
        /* The arrow stops meaning anything once the card is no longer on the
           side it was pointing from. */
        var a = card.querySelector(".fy-tut-arrow");
        if (a) a.parentNode.removeChild(a);
      };
      var up = function () {
        card.classList.remove("dragging");
        document.removeEventListener("pointermove", move, true);
        document.removeEventListener("pointerup", up, true);
      };
      document.addEventListener("pointermove", move, true);
      document.addEventListener("pointerup", up, true);
      e.preventDefault();
    });
  }

  /* ------------------------------------------------------------------ *
   * Sheets: the library browser, the welcome, and the little asks
   * ------------------------------------------------------------------ */

  function sheet() {
    var back = el("div", "fy-tut-sheet");
    var panel = el("div", "fy-tut-panel");
    back.appendChild(panel);
    var close = function () {
      document.removeEventListener("keydown", onKey, true);
      if (back.parentNode) back.parentNode.removeChild(back);
    };
    var onKey = function (e) {
      if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close(); }
    };
    document.addEventListener("keydown", onKey, true);
    back.addEventListener("mousedown", function (e) { if (e.target === back) close(); });
    document.body.appendChild(back);
    return { back: back, panel: panel, close: close };
  }

  /** The small question sheets: resume, practice document, completion. */
  function ask(opts) {
    installStyles();
    var s = sheet();
    s.panel.style.width = "430px";
    var head = el("div", "fy-tut-panel-head");
    head.appendChild(el("div", "fy-tut-h1", (opts.icon ? opts.icon + "  " : "") + (opts.title || "Tutorials")));
    s.panel.appendChild(head);
    var body = el("div", "fy-tut-panel-body");
    (opts.lines || []).forEach(function (l) {
      body.appendChild(markup(el("div", "fy-tut-p"), l));
    });
    s.panel.appendChild(body);
    var foot = el("div", "fy-tut-panel-foot");
    foot.appendChild(el("span", "fy-tut-sp"));
    if (opts.cancel) {
      var c = el("button", "fy-tut-btn", opts.cancel);
      c.addEventListener("click", function () { s.close(); if (opts.onCancel) opts.onCancel(); });
      foot.appendChild(c);
    }
    (opts.buttons || []).slice().reverse().forEach(function (b) {
      var btn = el("button", "fy-tut-btn" + (b.primary ? " primary" : ""), b.label);
      btn.addEventListener("click", function () { s.close(); if (b.onClick) b.onClick(); });
      foot.appendChild(btn);
    });
    s.panel.appendChild(foot);
    return s;
  }

  var browseMode = "guided";

  function openBrowser(opts) {
    opts = opts || {};
    installStyles();
    if (session) stop({});
    var s = sheet();

    var head = el("div", "fy-tut-panel-head");
    head.appendChild(el("div", "fy-tut-h1", "🎓  Flashy Tutorials"));
    head.appendChild(markup(el("div", "fy-tut-sub"),
      "Pick a walkthrough. **Guided** puts you in the driving seat and waits for each step; " +
      "**Watching** does it for you while you read. Every tutorial opens its own practice " +
      "document, so your work is never touched."));
    s.panel.appendChild(head);

    var body = el("div", "fy-tut-panel-body");
    s.panel.appendChild(body);

    var foot = el("div", "fy-tut-panel-foot");
    var search = el("input", "fy-tut-search");
    search.type = "text";
    search.placeholder = "Search tutorials…";
    foot.appendChild(search);
    var modeWrap = el("div", "fy-tut-mode");
    var gBtn = el("button", null, "✋ Guided");
    var wBtn = el("button", null, "👁 Watching");
    var syncMode = function () {
      gBtn.className = browseMode === "guided" ? "on" : "";
      wBtn.className = browseMode === "watch" ? "on" : "";
    };
    gBtn.addEventListener("click", function () { browseMode = "guided"; syncMode(); });
    wBtn.addEventListener("click", function () { browseMode = "watch"; syncMode(); });
    syncMode();
    modeWrap.appendChild(gBtn);
    modeWrap.appendChild(wBtn);
    foot.appendChild(modeWrap);
    var closeBtn = el("button", "fy-tut-btn", "Close");
    closeBtn.addEventListener("click", s.close);
    foot.appendChild(closeBtn);
    s.panel.appendChild(foot);

    var draw = function () {
      var q = search.value.trim().toLowerCase();
      body.textContent = "";
      var groups = [];
      var seen = {};
      courses.forEach(function (c) {
        var g = c.group || "Tutorials";
        if (!seen[g]) { seen[g] = []; groups.push(g); }
        seen[g].push(c);
      });
      var shown = 0;
      groups.forEach(function (g) {
        var list = seen[g].filter(function (c) {
          if (!q) return true;
          return (c.title + " " + (c.blurb || "") + " " + (c.keywords || []).join(" "))
            .toLowerCase().indexOf(q) >= 0;
        });
        if (!list.length) return;
        body.appendChild(el("div", "fy-tut-group", g));
        list.forEach(function (c) {
          shown++;
          body.appendChild(courseRow(c, s.close));
        });
      });
      if (!shown) {
        body.appendChild(markup(el("div", "fy-tut-empty"),
          q ? "Nothing matches “" + search.value.trim() + "”." : "No tutorials are registered."));
      }
    };
    search.addEventListener("input", draw);
    draw();
    if (opts.focus !== false) setTimeout(function () { search.focus(); }, 0);
    return s;
  }

  function courseRow(c, close) {
    var at = resumeAt(c.id), done = isDone(c.id);
    var row = el("div", "fy-tut-item" + (done ? " done" : ""));
    row.tabIndex = 0;
    row.setAttribute("role", "button");
    row.setAttribute("aria-label", c.title + (done ? ", completed" : "") + ". " + (c.blurb || ""));
    row.appendChild(el("div", "fy-tut-item-ico", c.icon || "🎓"));
    var main = el("div", "fy-tut-item-main");
    main.appendChild(el("div", "fy-tut-item-t", c.title));
    if (c.blurb) main.appendChild(markup(el("div", "fy-tut-item-b"), c.blurb));
    var tags = el("div", "fy-tut-tags");
    if (c.level) tags.appendChild(el("span", "fy-tut-tag lvl-" + c.level, c.level));
    tags.appendChild(el("span", "fy-tut-tag", c.steps.length + " steps"));
    if (c.minutes) tags.appendChild(el("span", "fy-tut-tag", "~" + c.minutes + " min"));
    if (done) tags.appendChild(el("span", "fy-tut-tag done", "✓ completed"));
    else if (at > 0) tags.appendChild(el("span", "fy-tut-tag", "paused at " + (at + 1)));
    main.appendChild(tags);
    row.appendChild(main);
    var go = el("button", "fy-tut-btn primary fy-tut-go",
      done ? "Replay" : (at > 0 ? "Resume" : "Start"));
    row.appendChild(go);
    var launch = function () {
      close();
      start(c.id, { mode: browseMode, step: done ? 0 : undefined });
    };
    go.addEventListener("click", function (e) { e.stopPropagation(); launch(); });
    row.addEventListener("click", launch);
    row.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); launch(); }
    });
    return row;
  }

  /**
   * First run.
   *
   * Shown once, after the splash has gone, and only when the editor looks
   * untouched — someone who opened the app to finish yesterday's animation
   * does not want a tour in front of it.
   */
  function maybeWelcome() {
    var s = state();
    if (s.welcomed || !courses.length) return;
    var ed = E();
    try { if (ed && ed.isDirty && ed.isDirty()) return; } catch (e) {}
    s.welcomed = true;
    saveState(s);
    installStyles();
    var first = courses[0];

    var card = el("div", "fy-tut-welcome");
    var head = el("div", "fy-tut-head");
    head.appendChild(el("span", "fy-tut-badge", "👋"));
    head.appendChild(el("span", "fy-tut-course", "New to Flashy?"));
    var x = el("span", "fy-tut-x", "✕");
    x.title = "Dismiss — the 🎓 Learn button is always there";
    head.appendChild(x);
    card.appendChild(head);

    var body = el("div", "fy-tut-body");
    body.appendChild(markup(el("div", "fy-tut-p"),
      "There are **walkthroughs for all of it**, and they run inside the editor: the thing to click lights up and the rest dims."));
    body.appendChild(markup(el("div", "fy-tut-p"),
      "Do each step yourself, or sit back and watch Flashy do it."));
    card.appendChild(body);

    var foot = el("div", "fy-tut-foot");
    var browse = el("button", "fy-tut-btn", "Browse");
    foot.appendChild(browse);
    foot.appendChild(el("span", "fy-tut-sp"));
    var go = el("button", "fy-tut-btn primary", "Start: " + first.title);
    foot.appendChild(go);
    card.appendChild(foot);

    var close = function (pulse) {
      if (card.parentNode) card.parentNode.removeChild(card);
      if (pulse) pulseLearn();
    };
    x.addEventListener("click", function () { close(true); });
    browse.addEventListener("click", function () { close(false); openBrowser(); });
    go.addEventListener("click", function () { close(false); start(first.id, { mode: "guided" }); });
    document.body.appendChild(card);

    /* It goes away on its own, and the moment the user does anything else:
       somebody who has started working has answered the question. */
    var dismiss = function (e) {
      if (card.contains(e.target)) return;
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("keydown", dismiss, true);
      close(true);
    };
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("keydown", dismiss, true);
    setTimeout(function () {
      if (card.parentNode) { dismiss({ target: document.body }); }
    }, 45000);
  }

  /* ------------------------------------------------------------------ *
   * Entry points in the editor's chrome
   * ------------------------------------------------------------------ */

  /**
   * Help menu entries.
   *
   * `_flashyEditor.menus` is the live array buildMenuBar() reads on
   * DOMContentLoaded, and this file executes before that — the same seam and
   * the same timing desktop.js uses to add Save As.
   */
  var menuInstalled = false;
  function extendHelpMenu() {
    var ed = E();
    if (menuInstalled || !ed || !Array.isArray(ed.menus)) return;
    menuInstalled = true;
    var help = ed.menus.filter(function (m) { return m.label === "Help"; })[0];
    if (!help) {
      help = { label: "Help", items: [] };
      ed.menus.push(help);
    }
    var items = [
      { label: "Tutorials...", handler: function () { openBrowser(); }, shortcut: "F1" },
      { label: "Welcome Tour", handler: function () { if (courses[0]) start(courses[0].id, { mode: "guided" }); } }
    ];
    courses.forEach(function (c) {
      items.push({
        label: "   " + (c.icon || "🎓") + " " + c.title,
        handler: function () { start(c.id, { mode: "guided" }); }
      });
    });
    items.push({ type: "sep" });
    items.push({
      label: "Reset Tutorial Progress",
      handler: function () {
        ask({
          title: "Reset tutorial progress",
          lines: ["Forget which tutorials are finished and where each one was paused. The tutorials themselves are unchanged."],
          buttons: [{
            label: "Reset", primary: true,
            onClick: function () { saveState({ done: {}, at: {}, welcomed: true }); openBrowser(); }
          }],
          cancel: "Cancel"
        });
      }
    });
    // Ahead of Report a Bug: learning comes before complaining.
    help.items = items.concat([{ type: "sep" }], help.items);
  }

  /** A "Learn" button in the menubar, beside Report. */
  function installLearnButton() {
    var bar = document.getElementById("menubar");
    if (!bar || bar.querySelector(".fy-tut-learn")) return;
    var b = el("div", "menu-item fy-tut-learn");
    b.title = "Tutorials and walkthroughs (F1)";
    b.textContent = "🎓 Learn";
    b.addEventListener("click", function (e) {
      e.stopPropagation();
      openBrowser();
    });
    var report = bar.querySelector(".menu-report");
    if (report) bar.insertBefore(b, report);
    else bar.appendChild(b);
  }

  function pulseLearn() {
    var b = document.querySelector("#menubar .fy-tut-learn");
    if (!b) return;
    b.classList.add("pulse");
    setTimeout(function () { b.classList.remove("pulse"); }, 8000);
  }

  function installF1() {
    document.addEventListener("keydown", function (e) {
      if (e.key !== "F1" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (session) return;
      e.preventDefault();
      openBrowser();
    });
  }

  /* ------------------------------------------------------------------ *
   * Public surface
   * ------------------------------------------------------------------ */

  Flashy.Tutor = {
    /**
     * Add a course. Shape:
     *
     *   {id, title, group, level, icon, blurb, minutes, keywords:[],
     *    learned:[…],            // the completion card's "you can now…"
     *    doc: function(){…},     // the practice document, or omit to work in place
     *    steps:[{
     *      title, body:[…],      // **bold**, `code`, [[Key]]
     *      target, place, pad,   // what to light up, and where the card goes
     *      before(T), demo(T),   // prepare; demonstrate (async)
     *      require(T), hint, done,  // guided mode's gate and its wording
     *      watching, read, beat, optional, hold
     *    }]}
     */
    register: function (course) {
      if (!course || !course.id || !Array.isArray(course.steps)) return false;
      if (index[course.id]) {
        // Re-registering replaces, so a course file can be reloaded in place.
        courses = courses.filter(function (c) { return c.id !== course.id; });
      }
      index[course.id] = course;
      courses.push(course);
      return true;
    },
    courses: function () {
      return courses.map(function (c) {
        return {
          id: c.id, title: c.title, group: c.group, level: c.level,
          steps: c.steps.length, done: isDone(c.id), at: resumeAt(c.id)
        };
      });
    },
    start: start,
    stop: function () { stop({}); },
    next: function () { if (session) next(session); },
    back: function () { if (session) back(session); },
    step: function () { return session ? session.i : -1; },
    running: function () { return session ? session.course.id : null; },
    mode: function (m) {
      if (session && (m === "watch" || m === "guided")) { session.mode = m; goTo(session, session.i); }
      return session ? session.mode : null;
    },
    /** Faster than real time, for the specs: speed 8 runs a course in seconds. */
    speed: function (v) {
      if (session && v > 0) session.speed = v;
      return session ? session.speed : 1;
    },
    openBrowser: openBrowser,
    /** Called by the course file once it has registered everything. */
    installMenu: extendHelpMenu,
    progress: state,
    reset: function () { saveState({ done: {}, at: {}, welcomed: true }); },
    /* Target finders, published because a course file is data and should not
       have to know how the editor builds its panels either. */
    find: {
      propsRow: propsRow, menu: menuTarget, menuItem: menuItemTarget,
      tlCell: tlCellRect, stage: stageRect
    }
  };

  /* ------------------------------------------------------------------ *
   * Init
   * ------------------------------------------------------------------ */

  /* The Help menu is NOT extended here: this file parses before the course
     files do, and the menu lists the courses. tutorials.js calls installMenu()
     once it has registered them — still during parse, so still before
     buildMenuBar() runs on DOMContentLoaded. init() calls it as a backstop for
     a build that ships the engine with no courses at all. */

  function init() {
    if (!document.getElementById("menubar")) return; // not the editor page
    installStyles();
    extendHelpMenu();
    installLearnButton();
    installF1();
    /* After the splash: it is a fixed full-viewport overlay that removes
       itself on a timer, and a welcome card behind it is a welcome card
       nobody sees. */
    var waited = 0;
    var when = function () {
      if (!document.getElementById("splash") || waited > 8000) return maybeWelcome();
      waited += 200;
      setTimeout(when, 200);
    };
    setTimeout(when, 400);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})(typeof window !== "undefined" ? window : this);
