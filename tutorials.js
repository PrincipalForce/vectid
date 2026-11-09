// Flashy Tutorials — the course library.
//
// Data, not machinery: tutorial.js owns the overlay, the spotlight, the
// demonstration cursor and the progress record, and everything here is a list
// of steps saying what to point at, how to do it, and how to tell whether the
// user has done it.
//
// Adding a course is adding one object to this file. That is the whole point:
// the library is going to grow to cover every advanced corner of the editor,
// and none of that growth should need a line of engine code.
//
// A step:
//
//   { title: "…",
//     body: ["Prose. **bold**, `code`, [[F8]] key caps."],
//     target: "#libPanel" | fn -> node | {rect: fn},   // what lights up
//     place: "right"|"left"|"top"|"bottom",            // card side, optional
//     before: function (T) {…},     // put the editor where the step starts
//     demo:   function (T) {…},     // DO it, visibly — async, awaits allowed
//     require:function (T) {…},     // guided mode's gate: true when done
//     hint: "what to do", done: "what just happened" }
//
// `T` is the driver from tutorial.js: T.click, T.type, T.say, T.ghostTo,
// T.action, T.panel, T.cell, T.frame, T.select, T.propsRow, T.tlCell,
// T.stageRect, plus T.F()/T.E()/T.W() for the editor's own seams.
(function (global) {
  var Flashy = global.Flashy;
  if (!Flashy || !Flashy.Tutor) return;
  var T = Flashy.Tutor;

  /* ------------------------------------------------------------------ *
   * Practice documents
   *
   * Every course opens one. The point is not the artwork, it is that a
   * tutorial which moves things and writes scripts must never do that to the
   * document someone was working on — so each course states the movie it
   * wants and the engine loads it (after asking, if there is unsaved work).
   * ------------------------------------------------------------------ */

  function art(type, over) {
    var o = {
      type: type, x: 0, y: 0, width: 80, height: 80,
      rotation: 0, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, alpha: 1,
      fillColor: "#E8554E", fillAlpha: 1, fillType: "solid",
      strokeColor: "#2A2A2A", strokeAlpha: 1, strokeWidth: 1, strokeStyle: "solid"
    };
    for (var k in (over || {})) o[k] = over[k];
    return o;
  }

  function kf(index, over) {
    var k = {
      index: index, duration: 1, tweenType: "none", easing: "linear",
      script: "", label: "", objects: []
    };
    for (var p in (over || {})) k[p] = over[p];
    return k;
  }

  function layer(name, keyframes, over) {
    var l = { name: name, visible: true, locked: false, keyframes: keyframes };
    for (var p in (over || {})) l[p] = over[p];
    return l;
  }

  function movie(over) {
    var d = {
      width: 550, height: 400, fps: 24, backgroundColor: "#FFFFFF",
      totalFrames: 48, layers: [], library: {}, sounds: {}, bitmaps: {},
      guides: { v: [], h: [] }
    };
    for (var p in (over || {})) d[p] = over[p];
    return d;
  }

  /** A library symbol holding one drawing, in the shape the editor revives. */
  function symbolOf(objects, over) {
    var s = {
      objects: objects, layers: null, totalFrames: 24, behavior: "movieclip"
    };
    for (var p in (over || {})) s[p] = over[p];
    return s;
  }

  /* ------------------------------------------------------------------ *
   * Shared step helpers
   * ------------------------------------------------------------------ */

  function F(T_) { return T_.F(); }

  /** The keyframe the playhead is standing on, on the current layer. */
  function here(T_, layerIdx, frameNo) {
    var f = F(T_);
    if (!f) return null;
    var layers = f.currentLayers();
    var l = layers[layerIdx == null ? f.curLayer() : layerIdx];
    if (!l || typeof l.getKeyframeAt !== "function") return null;
    return l.getKeyframeAt(frameNo == null ? f.curFrame() : frameNo);
  }

  /** The keyframe whose own index is exactly `frameNo`, or null. */
  function keyframeAtExactly(T_, layerIdx, frameNo) {
    var f = F(T_);
    if (!f) return null;
    var l = f.currentLayers()[layerIdx];
    if (!l) return null;
    var list = l.keyframes || [];
    for (var i = 0; i < list.length; i++) if (list[i].index === frameNo) return list[i];
    return null;
  }

  function symbolInstances(T_, name) {
    var k = here(T_, 0, 1);
    var out = [];
    if (!k) return out;
    (k.objects || []).forEach(function (o) {
      if (o.type === "symbol" && (!name || o.symbolName === name)) out.push(o);
    });
    return out;
  }

  function libraryNames(T_) {
    var f = F(T_);
    return f ? Object.keys(f.doc.library || {}) : [];
  }

  /**
   * Draw a shape the way a drag would, visibly.
   *
   * Not a synthesised pointer stream: the drawing tools read a live pointer
   * sequence with hit testing and snapping in it, and faking that convincingly
   * would be a second implementation of the tools. The cursor travels corner
   * to corner so the user sees WHERE the shape came from, and the object is
   * then made through the editor's own object model — which is also what makes
   * the step's undo step a normal one.
   */
  function drawVisibly(T_, type, box, over) {
    var f = F(T_);
    if (!f) return Promise.resolve(null);
    var a = T_.stageRect(box.x, box.y, 1, 1);
    var b = T_.stageRect(box.x + box.w, box.y + box.h, 1, 1);
    if (!a || !b) return Promise.resolve(null);
    return T_.ghostTo({ x: a.x, y: a.y, w: 1, h: 1 })
      .then(function () { return T_.say("Drag…", 420); })
      .then(function () { return T_.ghostTo({ x: b.x, y: b.y, w: 1, h: 1 }, { dur: 620 }); })
      .then(function () {
        var k = here(T_);
        if (!k) return null;
        f.pushUndo();
        var o = new f.EditorObject(type);
        o.x = box.x; o.y = box.y; o.width = box.w; o.height = box.h;
        o.fillColor = "#E8554E";
        o.strokeColor = "#2A2A2A";
        o.strokeWidth = 1;
        for (var p in (over || {})) o[p] = over[p];
        k.objects.push(o);
        f.setSelection([o]);
        f.fullRefresh();
        return o;
      })
      .then(function (o) { return T_.say(null).then(function () { return o; }); });
  }

  /** Move an object over a few frames' worth of ticks, so the eye follows it. */
  function slideTo(T_, o, x, y) {
    var f = F(T_);
    if (!f || !o) return Promise.resolve();
    var x0 = o.x, y0 = o.y, n = 14, i = 0;
    return new Promise(function (res) {
      (function tick() {
        i++;
        var k = i / n, e = 1 - Math.pow(1 - k, 3);
        o.x = x0 + (x - x0) * e;
        o.y = y0 + (y - y0) * e;
        f.render();
        if (i < n) setTimeout(tick, 24);
        else { f.fullRefresh(); res(); }
      })();
    });
  }

  /** Set a Properties-panel <select> the way choosing from it does. */
  function chooseInProps(T_, label, value) {
    var row = T_.propsRow(label);
    var sel = row ? row.querySelector("select") : null;
    if (!sel) return Promise.resolve(false);
    return T_.ghostTo(row).then(function () {
      sel.value = String(value);
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      return T_.sleep(320).then(function () { return true; });
    });
  }

  /** Tick a Properties-panel checkbox. */
  function tickInProps(T_, label, on) {
    var row = T_.propsRow(label);
    var cb = row ? row.querySelector('input[type="checkbox"]') : null;
    if (!cb) return Promise.resolve(false);
    if (cb.checked === !!on) return Promise.resolve(true);
    return T_.click(cb).then(function () { return true; });
  }

  /* ================================================================== *
   * 1 · Symbols and the Library
   * ================================================================== */

  T.register({
    id: "symbols",
    title: "Symbols & the Library",
    group: "Getting started",
    level: "beginner",
    icon: "🔶",
    minutes: 8,
    blurb: "Draw something, turn it into a symbol, and watch one edit change every copy of it.",
    keywords: ["symbol", "library", "instance", "movieclip", "graphic", "button", "nested"],
    learned: [
      "turn artwork into a reusable symbol with F8",
      "tell a symbol in the Library from an instance on the stage",
      "edit a symbol once and change every instance",
      "pick between Movie Clip, Graphic and Button"
    ],
    doc: function () {
      return movie({ totalFrames: 24, layers: [layer("Art", [kf(1, { duration: 24 })])] });
    },
    steps: [
      {
        title: "This is the stage",
        target: function () { return T.find.stage(); },
        place: "right",
        body: [
          "The white rectangle is the **stage** — the part of the movie an audience sees. Everything you draw lives on it, at a position and a size you can always change later.",
          "Under it is the **timeline**, and down the left are the **tools**. This walkthrough lights up whatever you need next and dims the rest."
        ],
        read: 4200
      },
      {
        title: "Pick the Oval tool",
        target: function () { return document.querySelector('.tool-btn[data-tool="oval"]'); },
        place: "right",
        pad: 3,
        body: ["Tools live in this strip. Take the **Oval** — we are going to draw a ball."],
        hint: "Click the Oval tool (or press [[O]]).",
        done: "Oval tool selected.",
        demo: function (D) {
          return D.click('.tool-btn[data-tool="oval"]').then(function () {
            return D.say("Each tool's options appear underneath.", 1100);
          });
        },
        require: function (D) { var f = D.F(); return f && f.curTool() === "oval"; }
      },
      {
        title: "Draw a ball",
        target: function () { return T.find.stage(); },
        place: "right",
        body: [
          "Drag on the stage. Hold [[Shift]] while you drag to keep it a perfect circle.",
          "What you get is **artwork**: a shape living on this one frame of this one layer. Useful, but there is only ever one of it."
        ],
        hint: "Drag out an oval anywhere on the stage.",
        done: "There it is — one oval, one frame.",
        demo: function (D) {
          return drawVisibly(D, "oval", { x: 70, y: 140, w: 90, h: 90 });
        },
        require: function (D) {
          var k = here(D);
          return !!(k && k.objects && k.objects.length);
        }
      },
      {
        title: "Make it a symbol",
        target: function () { return T.find.stage(); },
        place: "right",
        body: [
          "Select the ball and press [[F8]] — **Modify ▸ Convert to Symbol**. Give it the name `Ball`.",
          "A symbol is the artwork stored **once, in the Library**. What stays on the stage is an **instance**: a reference to it, with its own position, size, rotation and alpha."
        ],
        hint: "Select the oval, press F8, name it Ball, then OK.",
        done: "Ball is in the Library, and the stage holds an instance of it.",
        before: function (D) {
          var f = D.F();
          var k = here(D);
          // The command works on the selection, so make sure there is one.
          if (f && k && k.objects.length && !f.selection().length) {
            f.setSelection([k.objects[k.objects.length - 1]]);
            f.fullRefresh();
          }
        },
        demo: function (D) {
          var f = D.F();
          return Promise.resolve()
            .then(function () {
              var k = here(D);
              if (k && k.objects.length) f.setSelection([k.objects[0]]);
              f.fullRefresh();
              return D.say("Selected.", 600);
            })
            .then(function () { return D.click(T.find.menu("Modify")); })
            .then(function () { return D.click(T.find.menuItem("convertSym")); })
            .then(function () { return D.say("It asks for a name.", 700); })
            .then(function () { return D.dialogFill(["Ball"]); })
            .then(function () { return D.dialogOK(); });
        },
        require: function (D) { return libraryNames(D).length > 0; }
      },
      {
        title: "The Library",
        target: "#libPanel",
        place: "left",
        before: function (D) { return D.panel("library"); },
        body: [
          "Here is every symbol in the document. This panel is the **master copy** — the stage only ever shows instances of what is in here.",
          "A symbol costs its storage once however many instances you place, which is why a flock of birds is one bird symbol."
        ],
        read: 4200
      },
      {
        title: "Place a second instance",
        target: function () { return T.find.stage(); },
        place: "right",
        body: [
          "Copy the instance and paste it: [[Ctrl+C]] then [[Ctrl+V]]. Drag the copy somewhere else.",
          "You can also drag a symbol straight out of the Library onto the stage. Either way you get another instance of the same symbol — not another copy of the artwork."
        ],
        hint: "Get a second Ball onto the stage (Ctrl+C, Ctrl+V).",
        done: "Two instances, one symbol.",
        demo: function (D) {
          var f = D.F();
          return Promise.resolve()
            .then(function () {
              var inst = symbolInstances(D)[0];
              if (inst) f.setSelection([inst]);
              f.fullRefresh();
              return D.action("copy");
            })
            .then(function () { return D.action("paste"); })
            .then(function () {
              var all = symbolInstances(D);
              var last = all[all.length - 1];
              return last ? slideTo(D, last, 330, 170) : null;
            })
            .then(function () { return D.say("Two instances of one symbol.", 1100); });
        },
        require: function (D) { return symbolInstances(D).length >= 2; }
      },
      {
        title: "An instance has its own look",
        target: "#propsPanel",
        place: "left",
        before: function (D) {
          var f = D.F();
          var all = symbolInstances(D);
          if (f && all.length) { f.setSelection([all[all.length - 1]]); f.fullRefresh(); }
          return D.panel("props");
        },
        body: [
          "With one instance selected, the **Properties** panel shows what belongs to *that instance*: position, size, rotation, alpha, colour effect, blend mode.",
          "Change something here — make this one smaller, or half transparent. The other instance does not move, because none of this is stored in the symbol."
        ],
        hint: "Change the selected instance's size, rotation or alpha.",
        done: "One instance changed, the other untouched.",
        demo: function (D) {
          var f = D.F();
          var all = symbolInstances(D);
          var o = all[all.length - 1];
          if (!o) return Promise.resolve();
          return D.ghostTo("#propsPanel")
            .then(function () { return D.say("Scaling this one only…", 700); })
            .then(function () {
              f.pushUndo();
              var steps = 12, i = 0, w0 = o.width, h0 = o.height;
              return new Promise(function (res) {
                (function tick() {
                  i++;
                  o.width = w0 * (1 - 0.4 * (i / steps));
                  o.height = h0 * (1 - 0.4 * (i / steps));
                  o.alpha = 1 - 0.45 * (i / steps);
                  f.render();
                  if (i < steps) setTimeout(tick, 30);
                  else { f.fullRefresh(); res(); }
                })();
              });
            })
            .then(function () { return D.say("The other Ball is exactly as it was.", 1300); });
        },
        require: function (D) {
          var all = symbolInstances(D);
          if (all.length < 2) return false;
          var a = all[0], b = all[all.length - 1];
          // "Changed anything about one of them" — any route counts.
          return Math.abs(a.width - b.width) > 0.5 || Math.abs(a.height - b.height) > 0.5 ||
                 Math.abs((a.alpha == null ? 1 : a.alpha) - (b.alpha == null ? 1 : b.alpha)) > 0.02 ||
                 Math.abs((a.rotation || 0) - (b.rotation || 0)) > 0.5 ||
                 Math.abs((a.scaleX == null ? 1 : a.scaleX) - (b.scaleX == null ? 1 : b.scaleX)) > 0.02;
        }
      },
      {
        title: "Go inside the symbol",
        target: function () { return document.getElementById("breadcrumb"); },
        place: "bottom",
        body: [
          "**Double-click an instance** on the stage to open the symbol itself. The trail up here says where you are — the stage, then the symbol you are inside.",
          "Inside, the timeline and the layers belong to the symbol. A symbol is a whole little movie, which is what makes a nested animation possible."
        ],
        hint: "Double-click one of the balls on the stage.",
        done: "You are inside Ball.",
        demo: function (D) {
          var f = D.F();
          var inst = symbolInstances(D)[0];
          if (!inst) return Promise.resolve();
          var r = D.stageRect(inst.x, inst.y, inst.width, inst.height);
          return D.ghostTo(r)
            .then(function () { return D.say("Double-click…", 650); })
            .then(function () { f.enterSymbol(inst.symbolName); return D.sleep(500); })
            .then(function () { return D.say("Inside the symbol now.", 1100); });
        },
        require: function (D) {
          var f = D.F();
          return !!(f && f.editPath && f.editPath().length > 0);
        }
      },
      {
        title: "One edit, every instance",
        target: function () { return T.find.stage(); },
        place: "right",
        body: [
          "This is the artwork itself. Change its colour, redraw it, animate it — whatever you do here happens to **every instance in the document**.",
          "That is the whole bargain of a symbol: you fix the wheel once and all four wheels change."
        ],
        hint: "Change the colour or shape of the artwork in here.",
        done: "Edited at the source.",
        demo: function (D) {
          var f = D.F();
          var k = here(D);
          var o = k && k.objects[0];
          if (!o) return Promise.resolve();
          return D.ghostTo(D.stageRect(o.x, o.y, o.width, o.height))
            .then(function () {
              f.pushUndo();
              var colours = ["#E8554E", "#E8A33D", "#54B883", "#3D8FE8", "#7E5BE8"];
              var i = 0;
              return new Promise(function (res) {
                (function tick() {
                  o.fillColor = colours[i % colours.length];
                  f.render();
                  if (++i < 10) setTimeout(tick, 150);
                  else { o.fillColor = "#3D8FE8"; f.fullRefresh(); res(); }
                })();
              });
            })
            .then(function () { return D.say("Now blue — at the source.", 1200); });
        },
        require: function (D) {
          var k = here(D);
          var o = k && k.objects[0];
          // Any edit to the artwork inside: colour, size, or a new object.
          return !!(k && (k.objects.length > 1 ||
            (o && (o.fillColor || "").toUpperCase() !== "#E8554E")));
        },
        optional: true
      },
      {
        title: "Come back out",
        target: function () { return document.getElementById("breadcrumb"); },
        place: "bottom",
        body: [
          "Click the scene name in the trail to leave the symbol — or double-click an empty patch of stage.",
          "Both balls changed, because both are instances of the symbol you just edited."
        ],
        hint: "Click the scene name in the trail above.",
        done: "Back on the main stage — and look at both balls.",
        demo: function (D) {
          var f = D.F();
          return D.ghostTo("#breadcrumb")
            .then(function () { f.exitSymbol(); f.fullRefresh(); return D.sleep(400); })
            .then(function () { return D.say("Both instances changed.", 1500); });
        },
        require: function (D) {
          var f = D.F();
          return !!(f && f.editPath && f.editPath().length === 0);
        }
      },
      {
        title: "Three kinds of symbol",
        target: "#propsPanel",
        place: "left",
        before: function (D) {
          var f = D.F();
          var all = symbolInstances(D);
          if (f && all.length) { f.setSelection([all[0]]); f.fullRefresh(); }
          return D.panel("props");
        },
        body: [
          "An instance's **Behavior** says how its own timeline runs:",
          "**Movie Clip** — its own independent timeline. A script can reach it by instance name. The default, and what you want for anything animated or interactive.",
          "**Graphic** — locked to the parent's playhead, no name, no script. Cheap, and right for scenery.",
          "**Button** — frames 1 to 4 are Up, Over, Down and Hit, and it responds to the pointer."
        ],
        read: 6000
      },
      {
        title: "Symbols inside symbols",
        target: "#libPanel",
        place: "left",
        before: function (D) { return D.panel("library"); },
        body: [
          "Select both balls and press [[F8]] again. The new symbol **contains the two instances** — nesting, and the thing that makes a character out of parts.",
          "A rig is this all the way down: a hand symbol inside an arm symbol inside a body symbol, each with its own timeline."
        ],
        hint: "Select both balls (Ctrl+A) and press F8 to nest them.",
        done: "Two symbols in the Library now — one inside the other.",
        demo: function (D) {
          var f = D.F();
          return Promise.resolve()
            .then(function () {
              var all = symbolInstances(D);
              f.setSelection(all);
              f.fullRefresh();
              return D.say("Both selected.", 700);
            })
            .then(function () { return D.click(T.find.menu("Modify")); })
            .then(function () { return D.click(T.find.menuItem("convertSym")); })
            .then(function () { return D.dialogFill(["BallPair"]); })
            .then(function () { return D.dialogOK(); })
            .then(function () { return D.panel("library"); })
            .then(function () { return D.say("A symbol made of symbols.", 1300); });
        },
        require: function (D) { return libraryNames(D).length >= 2; },
        optional: true
      },
      {
        title: "That is symbols",
        target: null,
        body: [
          "Artwork becomes a **symbol** in the Library; the stage holds **instances** of it. Instance properties are per-copy; everything inside the symbol is shared.",
          "Next: making one of these actually move."
        ],
        read: 4000
      }
    ]
  });

  /* ================================================================== *
   * 2 · Motion tweens
   * ================================================================== */

  T.register({
    id: "tween-basics",
    title: "Tweening: make it move",
    group: "Animation",
    level: "beginner",
    icon: "🏃",
    minutes: 9,
    blurb: "Two keyframes and one tween. Position, scale, alpha, and the easing that stops it looking robotic.",
    keywords: ["tween", "keyframe", "motion", "easing", "timeline", "playhead", "animate"],
    learned: [
      "insert a keyframe with F6 and move the playhead",
      "create a motion tween between two keyframes",
      "tween position, size, rotation and alpha together",
      "apply easing so movement accelerates and settles"
    ],
    doc: function () {
      return movie({
        totalFrames: 36,
        layers: [layer("Ball", [kf(1, {
          duration: 36,
          objects: [art("symbol", {
            symbolName: "Ball", instanceName: "ball",
            x: 60, y: 250, width: 70, height: 70, symbolBehavior: "movieclip"
          })]
        })])],
        library: { Ball: symbolOf([art("oval", { x: 0, y: 0, width: 70, height: 70, fillColor: "#3D8FE8" })]) }
      });
    },
    steps: [
      {
        title: "The timeline",
        target: "#tl-section",
        place: "top",
        body: [
          "Each column is a **frame**; each row is a **layer**. The red marker is the **playhead** — the frame you are looking at.",
          "A filled circle is a **keyframe**: a frame where you have said exactly what things look like. Everything between two keyframes can be worked out for you, and that is a tween."
        ],
        read: 4800
      },
      {
        title: "Stand on frame 24",
        target: function () { return T.find.tlCell(0, 24); },
        place: "top",
        pad: 2,
        body: [
          "Click frame 24 on the Ball layer, then press [[F6]] — **Insert ▸ Timeline ▸ Keyframe**.",
          "That makes a second keyframe, identical to the first for now. Two keyframes is the minimum an animation needs: a start and an end."
        ],
        hint: "Click frame 24 on the Ball layer and press F6.",
        done: "A keyframe at frame 24.",
        demo: function (D) {
          return D.ghostTo(T.find.tlCell(0, 24))
            .then(function () { return D.cell(0, 24); })
            .then(function () { return D.say("Frame 24. Now [[F6]].", 900); })
            .then(function () { return D.action("insKF"); });
        },
        require: function (D) { return !!keyframeAtExactly(D, 0, 24); }
      },
      {
        title: "Move it, on frame 24",
        target: function () { return T.find.stage(); },
        place: "right",
        before: function (D) { return D.cell(0, 24); },
        body: [
          "With the playhead still on 24, drag the ball across to the other side of the stage.",
          "You are editing what frame 24 looks like. Frame 1 still has the ball where it started — which is exactly the difference a tween needs something to do."
        ],
        hint: "Drag the ball somewhere else on the stage.",
        done: "Frame 1 and frame 24 now disagree. Good.",
        demo: function (D) {
          var f = D.F();
          var k = here(D, 0, 24);
          var o = k && k.objects[0];
          if (!o) return Promise.resolve();
          return D.ghostTo(D.stageRect(o.x, o.y, o.width, o.height))
            .then(function () { f.pushUndo(); return D.say("Drag…", 500); })
            .then(function () { return slideTo(D, o, 410, 90); })
            .then(function () { return D.say("Frame 24 looks like this now.", 1100); });
        },
        require: function (D) {
          var a = here(D, 0, 1), b = keyframeAtExactly(D, 0, 24);
          if (!a || !b || !a.objects[0] || !b.objects[0]) return false;
          return Math.abs(a.objects[0].x - b.objects[0].x) > 4 ||
                 Math.abs(a.objects[0].y - b.objects[0].y) > 4;
        }
      },
      {
        title: "Tween the gap",
        target: function () { return T.find.tlCell(0, 1, 23); },
        place: "top",
        before: function (D) { return D.cell(0, 1); },
        body: [
          "Click the **first** keyframe — the tween belongs to the frame it starts on — and choose **Modify ▸ Timeline ▸ Create Motion Tween**.",
          "Flashy now works out all 22 frames in between. The timeline draws the span with an arrow through it to say so."
        ],
        hint: "Select frame 1, then Modify ▸ Timeline ▸ Create Motion Tween.",
        done: "Tweened. The in-between frames are computed, not drawn.",
        demo: function (D) {
          return D.cell(0, 1)
            .then(function () { return D.click(T.find.menu("Modify")); })
            .then(function () { return D.click(T.find.menuItem("motionTween")); })
            .then(function () { return D.say("That arrow is the tween.", 1200); });
        },
        require: function (D) {
          var k = keyframeAtExactly(D, 0, 1);
          return !!(k && k.tweenType === "motion");
        }
      },
      {
        title: "Scrub it",
        target: "#tl-section",
        place: "top",
        body: [
          "Drag the playhead across the frames. The ball travels, and you never drew a single in-between.",
          "Scrubbing is how animation actually gets checked — frame by frame, back and forth, until the timing feels right."
        ],
        hint: "Drag the playhead back and forth across the tween.",
        done: "That is the tween, frame by frame.",
        demo: function (D) {
          var chain = D.ghostTo(T.find.tlCell(0, 1));
          [4, 8, 12, 16, 20, 24, 16, 8, 1].forEach(function (n) {
            chain = chain.then(function () {
              var r = T.find.tlCell(0, n);
              return (r ? D.ghostTo(r, { dur: 150 }) : Promise.resolve()).then(function () {
                return D.frame(n);
              });
            });
          });
          return chain;
        },
        require: function (D) { var f = D.F(); return f && f.curFrame() > 1; },
        optional: true
      },
      {
        title: "Play it",
        target: function () { return T.find.menu("Control"); },
        place: "bottom",
        body: [
          "**Control ▸ Play** ([[Enter]]) runs the movie in the editor at the document's frame rate — 24 frames a second here, so this tween takes a second.",
          "Frame scripts deliberately do **not** run while you scrub or play in the editor. For those you want **Test Movie** ([[Ctrl+Enter]]), exactly as Flash had it."
        ],
        demo: function (D) {
          return D.click(T.find.menu("Control"))
            .then(function () { return D.click(T.find.menuItem("play")); })
            .then(function () { return D.sleep(1700); })
            .then(function () { return D.action("stop"); });
        },
        read: 4000,
        optional: true
      },
      {
        title: "Easing: stop it looking robotic",
        target: function () { return T.find.propsRow("Easing"); },
        place: "left",
        before: function (D) {
          return D.cell(0, 1).then(function () { return D.panel("props"); });
        },
        body: [
          "A linear tween moves at one unvarying speed, which almost nothing real does. With the first keyframe selected, set **Easing** to `cubicInOut`.",
          "Now it accelerates away and settles at the end. `quadOut` for something coming to rest, `bounceOut` for a landing, `elasticOut` for an overshoot."
        ],
        hint: "Set Easing to anything but linear.",
        done: "Eased. Scrub it again and watch the spacing change.",
        demo: function (D) {
          return chooseInProps(D, "Easing", "cubicInOut")
            .then(function () { return D.say("Watch the spacing, not the path.", 900); })
            .then(function () {
              var chain = Promise.resolve();
              [1, 6, 12, 18, 24].forEach(function (n) {
                chain = chain.then(function () { return D.frame(n); });
              });
              return chain;
            })
            .then(function () { return D.cell(0, 1); });
        },
        require: function (D) {
          var k = keyframeAtExactly(D, 0, 1);
          return !!(k && k.easing && k.easing !== "linear");
        }
      },
      {
        title: "A tween is not only movement",
        target: function () { return T.find.stage(); },
        place: "right",
        before: function (D) {
          return D.cell(0, 24).then(function () {
            var f = D.F();
            var k = here(D, 0, 24);
            if (k && k.objects[0]) { f.setSelection([k.objects[0]]); f.fullRefresh(); }
            return D.panel("props");
          });
        },
        body: [
          "On frame 24, change the ball's **size**, **rotation** or **alpha** as well. Every one of those tweens.",
          "A ball that grows as it approaches and fades as it leaves is three tweens in one keyframe pair — and no extra work."
        ],
        hint: "On frame 24, change the ball's size, rotation or alpha.",
        done: "Position, size and fade, all from two keyframes.",
        demo: function (D) {
          var f = D.F();
          var k = here(D, 0, 24);
          var o = k && k.objects[0];
          if (!o) return Promise.resolve();
          return D.ghostTo("#propsPanel")
            .then(function () { f.pushUndo(); return D.say("Bigger, turned, fading…", 700); })
            .then(function () {
              var i = 0, n = 14, w0 = o.width, h0 = o.height;
              return new Promise(function (res) {
                (function tick() {
                  i++;
                  var e = i / n;
                  o.width = w0 * (1 + 0.6 * e);
                  o.height = h0 * (1 + 0.6 * e);
                  o.rotation = 150 * e;
                  o.alpha = 1 - 0.55 * e;
                  f.render();
                  if (i < n) setTimeout(tick, 28);
                  else { f.fullRefresh(); res(); }
                })();
              });
            })
            .then(function () {
              var chain = Promise.resolve();
              [1, 8, 16, 24].forEach(function (fr) {
                chain = chain.then(function () { return D.frame(fr); });
              });
              return chain;
            });
        },
        require: function (D) {
          var a = here(D, 0, 1), b = keyframeAtExactly(D, 0, 24);
          var oa = a && a.objects[0], ob = b && b.objects[0];
          if (!oa || !ob) return false;
          return Math.abs(oa.width - ob.width) > 2 ||
                 Math.abs((oa.rotation || 0) - (ob.rotation || 0)) > 2 ||
                 Math.abs((oa.alpha == null ? 1 : oa.alpha) - (ob.alpha == null ? 1 : ob.alpha)) > 0.05;
        }
      },
      {
        title: "Timing is the duration",
        target: function () { return T.find.propsRow("Duration"); },
        place: "left",
        before: function (D) {
          return D.cell(0, 1).then(function () { return D.panel("props"); });
        },
        body: [
          "A keyframe's **Duration** is how many frames it holds for, and so how long the tween has to get there. Same movement over 48 frames is half the speed.",
          "The other half of timing is the document's frame rate, in the toolbar. 24 is the film convention; 30 and 60 are the web's."
        ],
        read: 4200
      },
      {
        title: "You can animate",
        target: null,
        body: [
          "Two keyframes, one tween, one easing curve. That is most animation, honestly.",
          "The advanced walkthrough goes after the parts that make it look deliberate: per-property curves, rotation that turns the way you meant, motion guides, and shape tweens."
        ],
        read: 4000
      }
    ]
  });

  /* ================================================================== *
   * 3 · Advanced tweening
   * ================================================================== */

  T.register({
    id: "tween-advanced",
    title: "Advanced tweening",
    group: "Animation",
    level: "advanced",
    icon: "🎛",
    minutes: 14,
    blurb: "Custom ease curves, per-property easing in the Motion Editor, rotation and turns, motion guides, shape tweens and hints.",
    keywords: ["easing", "custom", "motion editor", "bezier", "rotate", "turns",
               "orient to path", "motion guide", "shape tween", "shape hint",
               "copy motion", "timeline effect", "reverse"],
    learned: [
      "draw a custom bezier ease curve",
      "give individual properties their own easing in the Motion Editor",
      "make a wheel turn the right way with Rotate and Turns",
      "send a tween along a motion guide and orient it to the path",
      "morph one shape into another and fix it with shape hints",
      "reuse a tween with Copy Motion / Paste Motion"
    ],
    doc: function () {
      return movie({
        totalFrames: 48,
        layers: [
          // Pre-tweened, because this course is about the tween's SETTINGS.
          layer("Rocket", [
            kf(1, {
              duration: 24, tweenType: "motion", easing: "linear",
              objects: [art("symbol", {
                symbolName: "Rocket", instanceName: "rocket",
                x: 50, y: 250, width: 64, height: 64, symbolBehavior: "movieclip"
              })]
            }),
            kf(25, {
              duration: 24,
              objects: [art("symbol", {
                symbolName: "Rocket", instanceName: "rocket",
                x: 420, y: 90, width: 64, height: 64, symbolBehavior: "movieclip"
              })]
            })
          ]),
          // Two different outlines, ready to be morphed into each other.
          layer("Morph", [
            kf(1, {
              duration: 23,
              objects: [art("rect", { x: 60, y: 40, width: 90, height: 90, fillColor: "#54B883" })]
            }),
            kf(24, {
              duration: 25,
              objects: [art("oval", { x: 380, y: 60, width: 130, height: 60, fillColor: "#E8A33D" })]
            })
          ])
        ],
        library: {
          Rocket: symbolOf([
            art("rect", { x: 20, y: 0, width: 24, height: 44, fillColor: "#D8DEE9" }),
            art("oval", { x: 20, y: 44, width: 24, height: 20, fillColor: "#E8554E" })
          ])
        }
      });
    },
    steps: [
      {
        title: "A tween with settings",
        target: "#tl-section",
        place: "top",
        before: function (D) { return D.cell(0, 1); },
        body: [
          "This practice movie already has a motion tween on the **Rocket** layer, frames 1 to 24, and two unrelated shapes on the **Morph** layer.",
          "Everything in this walkthrough is a *setting on the tween*. The tween itself you already know how to make."
        ],
        read: 4500
      },
      {
        title: "Custom ease curves",
        target: function () { return T.find.propsRow("Easing"); },
        place: "left",
        before: function (D) {
          return D.cell(0, 1).then(function () { return D.panel("props"); });
        },
        body: [
          "The named curves are presets. Set **Easing** to `custom curve…` and a bezier editor appears underneath: drag the two handles to shape acceleration however you like.",
          "The curve is time in, progress out. Flat at the start is a slow build; past the top right is an overshoot."
        ],
        hint: "Set Easing to “custom curve…”.",
        done: "Custom curve — drag its handles to taste.",
        demo: function (D) {
          return chooseInProps(D, "Easing", "custom")
            .then(function () { return D.say("Drag the handles to shape it.", 1500); });
        },
        require: function (D) {
          var k = keyframeAtExactly(D, 0, 1);
          return !!(k && k.easing === "custom");
        }
      },
      {
        title: "The Motion Editor: one curve per property",
        target: "#motionPanel",
        place: "left",
        before: function (D) {
          return D.cell(0, 1).then(function () { return D.panel("motion"); });
        },
        body: [
          "One easing curve for the whole tween is a blunt instrument. The **Motion Editor** lists the properties that actually change across this tween and gives each its own curve.",
          "So: `x` eases out while `y` bounces, which is how a thrown thing behaves. Properties you leave alone follow the tween's own easing."
        ],
        hint: "Give one property its own easing in this panel.",
        done: "That property now ignores the tween's curve and follows its own.",
        demo: function (D) {
          var f = D.F();
          var k = keyframeAtExactly(D, 0, 1);
          if (!f || !k) return Promise.resolve();
          return D.ghostTo("#motionPanel")
            .then(function () { return D.say("`y` gets its own curve…", 800); })
            .then(function () {
              f.pushUndo();
              f.setPropEase(k, "y", "bounceOut");
              f.updateMotionPanel();
              f.fullRefresh();
              return D.sleep(400);
            })
            .then(function () {
              var chain = Promise.resolve();
              [1, 6, 12, 18, 24].forEach(function (n) {
                chain = chain.then(function () { return D.frame(n); });
              });
              return chain;
            })
            .then(function () { return D.say("Horizontal eased, vertical bouncing.", 1400); });
        },
        require: function (D) {
          var k = keyframeAtExactly(D, 0, 1);
          return !!(k && k.propEase && Object.keys(k.propEase).length);
        }
      },
      {
        title: "Rotate, and how many turns",
        target: function () { return T.find.propsRow("Rotate"); },
        place: "left",
        before: function (D) {
          return D.cell(0, 1).then(function () { return D.panel("props"); });
        },
        body: [
          "A tween takes the **shortest way round** between two angles. So 0° to 350° rolls *backwards*, and 0° to 360° does not move at all — which is why a wheel cannot be made to spin by rotation alone.",
          "**Rotate** forces the direction, and **Turns** adds whole revolutions on top. Clockwise × 3 is three real turns, whatever the two angles say."
        ],
        hint: "Set Rotate to Clockwise.",
        done: "Forced clockwise — and Turns adds full revolutions.",
        demo: function (D) {
          return chooseInProps(D, "Rotate", "cw")
            .then(function () {
              // Turns only appears once a direction is forced.
              var row = D.propsRow("Turns");
              var inp = row && row.querySelector("input");
              if (!inp) return null;
              return D.type(inp, "2");
            })
            .then(function () { return D.say("Two full clockwise turns.", 1200); });
        },
        require: function (D) {
          var k = keyframeAtExactly(D, 0, 1);
          return !!(k && k.rotateDir && k.rotateDir !== "none");
        }
      },
      {
        title: "Snap, Sync and Scale",
        target: function () { return T.find.propsRow("Snap"); },
        place: "left",
        before: function (D) {
          return D.cell(0, 1).then(function () { return D.panel("props"); });
        },
        body: [
          "Three checkboxes worth knowing:",
          "**Snap** pulls the object onto its motion guide every frame, not just at the keyframes — the difference shows on tight curves.",
          "**Sync** re-times a Graphic symbol's own animation to fit this tween's span, so a 12-frame walk stretched over 24 plays at half speed instead of looping twice.",
          "**Scale** is whether size is allowed to tween at all. Off, the object jumps to its new size at the end."
        ],
        read: 6000
      },
      {
        title: "A motion guide",
        target: function () { return T.find.propsRow("Type"); },
        place: "left",
        before: function (D) {
          var f = D.F();
          if (f) { f.setSelection([]); f.fullRefresh(); }
          return D.panel("props");
        },
        body: [
          "Straight lines are the giveaway of a tween nobody shaped. A **motion guide** is a layer holding one stroke, and the layer beneath it follows that stroke instead.",
          "With nothing selected, the Properties panel shows **Layer** properties. Add a layer above the Rocket, set its **Type** to `Motion Guide`, draw a curve on it, and set the Rocket's layer to `Guided`."
        ],
        hint: "Set a layer's Type to Motion Guide, with a curve on it, and the layer below to Guided.",
        done: "Guided. The tween follows the stroke.",
        demo: function (D) {
          var f = D.F();
          if (!f) return Promise.resolve();
          return D.ghostTo("#propsPanel")
            .then(function () { return D.say("A layer above, as a guide…", 800); })
            .then(function () {
              f.pushUndo();
              var layers = f.currentLayers();
              var guide = new f.Layer("Guide");
              guide.layerType = "motionguide";
              var gk = guide.getKeyframeAt(1);
              gk.duration = 48;
              /* One pencil stroke: a sagging arc from the rocket's start to
                 its end. `points` are in the object's own box, which is what
                 Flashy.MotionGuide.polyline flattens. */
              var stroke = new f.EditorObject("pencil");
              stroke.x = 70; stroke.y = 110; stroke.width = 370; stroke.height = 180;
              stroke.strokeColor = "#8FB8DC";
              stroke.strokeWidth = 2;
              // A stroke, not a filled shape: the guide is a line to follow.
              stroke.fillAlpha = 0;
              var pts = [];
              for (var i = 0; i <= 20; i++) {
                var t = i / 20;
                pts.push(t * 370, 180 - Math.sin(t * Math.PI * 0.85) * 170);
              }
              stroke.points = pts;
              gk.objects.push(stroke);
              layers.splice(0, 0, guide);
              // The layer that was index 0 is now 1, and it is the guided one.
              layers[1].layerType = "guided";
              f.setCurLayer(1);
              f.fullRefresh();
              return D.sleep(500);
            })
            .then(function () { return D.say("Rocket layer set to Guided.", 1200); })
            .then(function () {
              var chain = Promise.resolve();
              [1, 6, 12, 18, 24].forEach(function (n) {
                chain = chain.then(function () { return D.frame(n); });
              });
              return chain;
            });
        },
        require: function (D) {
          var f = D.F();
          if (!f) return false;
          var layers = f.currentLayers();
          var hasGuide = false, hasGuided = false;
          layers.forEach(function (l) {
            if (l.layerType === "motionguide") hasGuide = true;
            if (l.layerType === "guided") hasGuided = true;
          });
          return hasGuide && hasGuided;
        },
        optional: true
      },
      {
        title: "Orient to path",
        target: function () { return T.find.propsRow("Orient"); },
        place: "left",
        before: function (D) {
          var f = D.F();
          if (!f) return D.panel("props");
          // The guided layer is the one that carries the tween.
          var layers = f.currentLayers();
          var idx = 0;
          layers.forEach(function (l, i) { if (l.layerType === "guided") idx = i; });
          return D.cell(idx, 1).then(function () { return D.panel("props"); });
        },
        body: [
          "A rocket that slides along a curve still facing due north is worse than one that never curved. **Orient to Path** rotates the object to face along the guide.",
          "It only appears on a guided layer, because nowhere else does it mean anything."
        ],
        hint: "Tick Orient to Path on the tweened keyframe.",
        done: "Facing along the path now.",
        demo: function (D) {
          return tickInProps(D, "Orient", true)
            .then(function () {
              var chain = Promise.resolve();
              [1, 8, 14, 20, 24].forEach(function (n) {
                chain = chain.then(function () { return D.frame(n); });
              });
              return chain;
            })
            .then(function () { return D.say("Rotation comes from the curve.", 1300); });
        },
        require: function (D) {
          var f = D.F();
          if (!f) return false;
          var layers = f.currentLayers();
          for (var i = 0; i < layers.length; i++) {
            var list = layers[i].keyframes || [];
            for (var j = 0; j < list.length; j++) if (list[j].orientToPath) return true;
          }
          return false;
        },
        optional: true
      },
      {
        title: "Shape tweens morph outlines",
        target: function () {
          var f = T.find;
          return f.tlCell(morphLayer(), 1, 23) || "#tl-section";
        },
        place: "top",
        before: function (D) { return D.cell(morphLayer(), 1); },
        body: [
          "A motion tween moves an object. A **shape tween** turns one outline *into another* — a square into an ellipse, a mouth into a different mouth.",
          "It works on raw artwork, never on symbols. The Morph layer has a square on frame 1 and an ellipse on frame 24; set this keyframe's **Tween** to `Shape`."
        ],
        hint: "On the Morph layer, frame 1, set Tween to Shape.",
        done: "Morphing. Scrub it and watch the outline change.",
        demo: function (D) {
          return D.cell(morphLayer(), 1)
            .then(function () { return D.panel("props"); })
            .then(function () { return chooseInProps(D, "Tween", "shape"); })
            .then(function () {
              var chain = Promise.resolve();
              [1, 7, 13, 19, 24].forEach(function (n) {
                chain = chain.then(function () { return D.frame(n); });
              });
              return chain;
            });
        },
        require: function (D) {
          var k = keyframeAtExactly(D, morphLayer(), 1);
          return !!(k && k.tweenType === "shape");
        }
      },
      {
        title: "Shape hints",
        target: function () { return T.find.stage(); },
        place: "right",
        before: function (D) { return D.cell(morphLayer(), 1); },
        body: [
          "Left alone, a morph decides for itself which part of the start becomes which part of the end, and on anything more complicated than a blob it decides wrongly — the shape folds through itself.",
          "**Add Shape Hint** ([[Ctrl+Shift+H]]) drops a lettered pair of markers: drag `a` to a spot on the start shape and its twin to the matching spot on the end. Add hints until the morph goes the way you meant."
        ],
        hint: "Add a shape hint with Ctrl+Shift+H.",
        done: "A hint pair placed — drag each marker onto the matching feature.",
        demo: function (D) {
          return D.click(T.find.menu("Modify"))
            .then(function () { return D.click(T.find.menuItem("addShapeHint")); })
            .then(function () { return D.say("Drag each letter onto matching features.", 1600); });
        },
        require: function (D) {
          var k = keyframeAtExactly(D, morphLayer(), 1);
          return !!(k && k.shapeHints && k.shapeHints.length);
        },
        optional: true
      },
      {
        title: "Reuse a tween",
        target: function () { return T.find.menu("Edit"); },
        place: "bottom",
        before: function (D) { return D.cell(0, 1); },
        body: [
          "**Edit ▸ Timeline ▸ Copy Motion** takes a tween's whole movement — the transforms, the easing, the per-property curves — and **Paste Motion** applies it to another object.",
          "Which is how six things end up moving with exactly the same timing without six goes at the same settings."
        ],
        demo: function (D) {
          return D.click(T.find.menu("Edit"))
            .then(function () { return D.click(T.find.menuItem("copyMotion")); })
            .then(function () { return D.say("Copied — Paste Motion puts it on anything else.", 1500); });
        },
        read: 4500,
        optional: true
      },
      {
        title: "Timeline effects and reversing",
        target: function () { return T.find.menu("Modify"); },
        place: "bottom",
        body: [
          "**Modify ▸ Timeline Effects** builds a span of keyframes for you — blur in, explode, drop shadow, spin. Real keyframes afterwards, so you can take them apart and fix the bits you disagree with.",
          "**Edit ▸ Timeline ▸ Reverse Frames** turns a span back to front. Animate a door opening, duplicate the span, reverse it, and it closes."
        ],
        read: 5000
      },
      {
        title: "That is the deliberate half",
        target: null,
        body: [
          "Custom curves, per-property easing, forced rotation, motion guides, orient-to-path, shape tweens with hints, and copied motion.",
          "What is left is making it respond to someone: scripting."
        ],
        read: 4000
      }
    ]
  });

  /** Which layer holds the morph pair — by name, so an added layer cannot shift it. */
  function morphLayer() {
    var f = global._flashyAI;
    if (!f) return 1;
    var layers = f.currentLayers();
    for (var i = 0; i < layers.length; i++) if (layers[i].name === "Morph") return i;
    return Math.min(1, layers.length - 1);
  }

  /* ================================================================== *
   * 4 · Scripting
   * ================================================================== */

  T.register({
    id: "scripting",
    title: "Scripting: make it respond",
    group: "Interactivity",
    level: "intermediate",
    icon: "⌨",
    minutes: 13,
    blurb: "Frame scripts, labels, stop and gotoAndPlay, buttons, trace and the Output panel, and where to find the debugger.",
    keywords: ["script", "actions", "frame script", "stop", "gotoAndPlay", "label",
               "button", "behaviors", "trace", "output", "debugger", "test movie",
               "onClipEvent", "as2", "as3"],
    learned: [
      "write a frame script in the Actions panel",
      "stop a timeline and send it somewhere with gotoAndPlay",
      "name a frame and jump to the name instead of the number",
      "make a button respond to a click",
      "trace values into the Output panel and run Test Movie"
    ],
    doc: function () {
      return movie({
        totalFrames: 24,
        layers: [
          layer("Ball", [
            kf(1, {
              duration: 12, tweenType: "motion", easing: "quadOut",
              objects: [art("symbol", {
                symbolName: "Ball", instanceName: "ball",
                x: 60, y: 160, width: 70, height: 70, symbolBehavior: "movieclip"
              })]
            }),
            kf(13, {
              duration: 12,
              objects: [art("symbol", {
                symbolName: "Ball", instanceName: "ball",
                x: 380, y: 160, width: 70, height: 70, symbolBehavior: "movieclip"
              })]
            })
          ]),
          layer("UI", [
            kf(1, {
              duration: 24,
              objects: [art("symbol", {
                symbolName: "GoButton", instanceName: "goBtn",
                x: 225, y: 300, width: 100, height: 40, symbolBehavior: "button"
              })]
            })
          ])
        ],
        library: {
          Ball: symbolOf([art("oval", { x: 0, y: 0, width: 70, height: 70, fillColor: "#3D8FE8" })]),
          GoButton: symbolOf([
            art("rect", { x: 0, y: 0, width: 100, height: 40, fillColor: "#54B883" }),
            art("text", {
              x: 30, y: 10, width: 44, height: 20, text: "GO",
              fillColor: "#FFFFFF", fontSize: 18, strokeWidth: 0,
              font: "Arial", textAlign: "left", lineHeight: 1.2, textType: "static"
            })
          ], { behavior: "button" })
        }
      });
    },
    steps: [
      {
        title: "Code lives on frames",
        target: "#frame-script",
        place: "top",
        before: function (D) {
          return D.cell(0, 1).then(function () { return D.panel("actions"); });
        },
        body: [
          "This is the **Actions** panel ([[F9]]). A script here belongs to **one keyframe**, and it runs the moment the playhead arrives on that frame.",
          "The strip above it says which script you are editing — a keyframe's, or the selected object's handlers. Flash had one panel for both and never said which; this one does."
        ],
        read: 5000
      },
      {
        title: "stop() holds the playhead",
        target: "#frame-script",
        place: "top",
        before: function (D) {
          return D.cell(0, 1).then(function () { return D.panel("actions"); });
        },
        body: [
          "Type `stop();` into the editor. The timeline reaches frame 1, runs this, and stays there — which is how a movie waits for the viewer instead of racing past them.",
          "`play()` starts it again, `gotoAndStop(n)` and `gotoAndPlay(n)` jump. All four are in scope, with `root` and `stage`."
        ],
        hint: "Type stop(); into the Actions panel.",
        done: "Frame 1 now holds until something tells it to play.",
        demo: function (D) {
          return D.type("#frame-script", "stop();")
            .then(function () { return D.say("The keyframe keeps it the moment you leave the field.", 1400); });
        },
        require: function (D) {
          var k = keyframeAtExactly(D, 0, 1);
          return !!(k && /stop\s*\(/.test(k.script || ""));
        }
      },
      {
        title: "The editor checks as you type",
        target: "#code-hints",
        place: "top",
        body: [
          "The chips insert the calls you reach for most; the gutter numbers lines and marks a syntax error on the line that has it; clicking a line number sets a **breakpoint**.",
          "`+ Snippet` saves what you have selected under a name, and it then appears here in every document."
        ],
        read: 4800
      },
      {
        title: "Name the frame, not the number",
        target: function () { return T.find.propsRow("Label"); },
        place: "left",
        before: function (D) {
          return D.cell(0, 13).then(function () { return D.panel("props"); });
        },
        body: [
          "Select frame 13 and give it a **Label** of `again`. The timeline draws the name on the frame.",
          "Now a script can say `gotoAndPlay(\"again\")`. Insert five frames earlier in the movie and every numbered jump is wrong, while every named one is still right."
        ],
        hint: "Label frame 13 (any name will do).",
        done: "Labelled. Jumps can use the name now.",
        demo: function (D) {
          var row = D.propsRow("Label");
          var inp = row && row.querySelector("input");
          if (!inp) return Promise.resolve();
          return D.type(inp, "again")
            .then(function () { return D.say("Exported as a real timeline label.", 1200); });
        },
        require: function (D) {
          var f = D.F();
          if (!f) return false;
          var list = f.currentLayers()[0].keyframes || [];
          for (var i = 0; i < list.length; i++) {
            if ((list[i].label || "").trim()) return true;
          }
          return false;
        }
      },
      {
        title: "Loop it with a jump",
        target: "#frame-script",
        place: "top",
        before: function (D) {
          return D.cell(0, 13).then(function () { return D.panel("actions"); });
        },
        body: [
          "On the last keyframe, `gotoAndPlay(\"again\")` sends the playhead back and the movie loops forever — the two-line animation loop, and the oldest trick in the format.",
          "A frame script runs **on arrival at its frame**, once. Not every frame; for that you want an `enterFrame` handler."
        ],
        hint: "Write a gotoAndPlay(…) on frame 13.",
        done: "It loops.",
        demo: function (D) {
          return D.type("#frame-script", 'gotoAndPlay("again");')
            .then(function () { return D.say("Arrive here, go back there.", 1200); });
        },
        require: function (D) {
          var k = keyframeAtExactly(D, 0, 13);
          return !!(k && /gotoAnd(Play|Stop)\s*\(/.test(k.script || ""));
        }
      },
      {
        title: "trace() and the Output panel",
        target: "#outputLog",
        place: "left",
        before: function (D) {
          return D.panel("output").then(function () {
            return D.cell(0, 1).then(function () { return D.panel("actions"); });
          });
        },
        body: [
          "`trace(\"anything\")` writes to the **Output** panel ([[F2]]). It is the oldest debugging tool in Flash and still the fastest: print the value, look at it, move on.",
          "Output is also where a script's errors land, so a blank panel when you expected a line is itself information."
        ],
        hint: "Add a trace(…) call to a frame script.",
        done: "It will print there when the movie runs.",
        demo: function (D) {
          return D.type("#frame-script", 'stop();\ntrace("frame 1 reached");')
            .then(function () { return D.panel("output"); })
            .then(function () { return D.say("Printed here when the movie runs.", 1400); });
        },
        require: function (D) {
          var f = D.F();
          if (!f) return false;
          var list = f.currentLayers()[0].keyframes || [];
          for (var i = 0; i < list.length; i++) {
            if (/trace\s*\(/.test(list[i].script || "")) return true;
          }
          return false;
        }
      },
      {
        title: "A button that does something",
        target: "#frame-script",
        place: "top",
        before: function (D) {
          var f = D.F();
          if (!f) return D.panel("actions");
          // Exactly one object selected: that is what switches the Actions
          // panel from the keyframe's script to the object's handlers.
          var k = here(D, 1, 1);
          var btn = k && k.objects[0];
          if (btn) { f.setCurLayer(1); f.setSelection([btn]); f.fullRefresh(); }
          return D.panel("actions");
        },
        body: [
          "Select the green **GO** button and look at the strip above the editor — the panel has switched to that *object's* handlers.",
          "Write `on(release) { … }`. Those are the AS2 object handlers, which is how a decade of Flash buttons were made, and they run in Test Movie and in exports."
        ],
        hint: "With the button selected, write an on(release){…} handler.",
        done: "The button has a handler.",
        demo: function (D) {
          return D.type("#frame-script", 'on(release) {\n  _root.gotoAndPlay("again");\n}')
            .then(function () { return D.say("Click it in Test Movie and the ball runs.", 1500); });
        },
        require: function (D) {
          var k = here(D, 1, 1);
          var o = k && k.objects[0];
          return !!(o && /on\s*\(/.test(o.clipScript || ""));
        }
      },
      {
        title: "Or no code at all",
        target: "#behaviorsPanel",
        place: "left",
        before: function (D) { return D.panel("behaviors"); },
        body: [
          "The **Behaviors** panel writes the common handlers for you: go to a frame, play, stop, open a page, set a text field, trace something. Pick the event, fill the blanks.",
          "What it produces is ordinary script on the object, so you can open the Actions panel afterwards and edit it by hand."
        ],
        read: 4800
      },
      {
        title: "Test Movie is where scripts run",
        target: function () { return T.find.menu("Control"); },
        place: "bottom",
        body: [
          "Frame scripts and handlers deliberately do **not** run while you scrub or play on the authoring stage — the same split Flash had, and the reason you can scrub past a `stop()` while building.",
          "**Control ▸ Test Movie** ([[Ctrl+Enter]]) opens the movie properly: scripts run, buttons respond, `trace()` prints. Try it whenever something ought to be happening and is not."
        ],
        hint: "Press Ctrl+Enter to try it (it opens a window — close it to come back).",
        read: 5200,
        optional: true
      },
      {
        title: "When it goes wrong",
        target: "#debuggerPanel",
        place: "left",
        before: function (D) { return D.panel("debugger"); },
        body: [
          "Click a line number in the Actions gutter to set a **breakpoint**, then **Control ▸ Debug Frame Script**: the script stops there and this panel shows the variables, with step and continue.",
          "Alongside it, **Window ▸ Other Panels ▸ Movie Explorer** lists every script in the document — which is the only sane way to find code inside forty symbols."
        ],
        read: 5000
      },
      {
        title: "Dialects",
        target: function () { return T.find.menu("File"); },
        place: "bottom",
        body: [
          "Frame scripts are **JavaScript** by default. A document can be switched to **ActionScript 3** instead, and **File ▸ ActionScript 3 Document Class** gives the movie a class with a constructor and frame methods.",
          "Imported Flash movies bring their own: AS2 `onClipEvent` blocks run as they are, and AS3 inside a `.swf` comes back as a readable outline of its classes."
        ],
        read: 5200
      },
      {
        title: "It responds now",
        target: null,
        body: [
          "Frame scripts, labels, jumps, button handlers, `trace()`, Test Movie and the debugger. That is interactive Flashy.",
          "Browse the library from **🎓 Learn** whenever you want another one — it fills up as the editor does."
        ],
        read: 4200
      }
    ]
  });

  /* The Help menu lists the courses, so it is built now that they exist —
     still during parse, which is before buildMenuBar() runs. */
  T.installMenu();
})(typeof window !== "undefined" ? window : this);
