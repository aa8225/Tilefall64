/*
 * TILEFALL 64 - game code
 * (c) 2026 AA Software Ltd. All rights reserved.
 *
 * An 8-bit tile-catching arcade game. Catch tiles on the paddle, drop them
 * into the bin and line up three or more of a colour to clear them.
 *
 * Everything is drawn on a tiny 180 x 320 pixel canvas that is scaled up to
 * fill the screen, and all music and sound is synthesised live in the browser.
 * There are no image or sound files for the game itself.
 *
 * Contents:
 *   1. Screen geometry and colours
 *   2. Saved data and game state
 *   3. Drawing helpers
 *   4. Pixel-art scenes
 *   5. Sound and music
 *   6. Game rules
 *   7. Drawing each frame
 *   8. Controls, sharing and screen layout
 *
 * The whole file sits inside one { } block so none of its names clash with
 * anything else on the page.
 */
{

    // ======================================================================
    // 1. SCREEN GEOMETRY AND COLOURS
    // The game is drawn on a tiny 180 x 320 pixel canvas, then scaled up
    // to fill the screen. All positions below are in those game pixels.
    // ======================================================================
  const W = 180, // canvas width
    H = 320, // canvas height
    RT = 34, // top of the conveyor ramp
    RB = 176, // bottom of the ramp, where tiles reach the paddle
    STEPS = 10, // tumbles a tile takes to travel down the ramp
    PY = 186, // paddle height on screen
    BY = 200, // top of the bin
    CH = 22; // height of one bin row

  // The visible game canvas and its drawing context.
  const cv = document.getElementById("c"),
    ctx = cv.getContext("2d");

  // Off-screen canvas holding the current scene, painted once per wave.
  const bgc = document.createElement("canvas");
  bgc.width = W;
  bgc.height = H;
  const g = bgc.getContext("2d");

  // Tile colours: red, blue, green, yellow, purple, orange, white.
  // (Colour number 7 is used for the flashing wild tile.)
  const COLS = ["#e8403c", "#3c8cff", "#3ad35a", "#ffd23a", "#c45cff", "#ff8a2a", "#f0f0f0"];

  // A 3x3 pixel symbol stamped on each colour, so tiles can be told apart
  // without relying on colour alone. Each 9-bit number is one symbol.
  const GLY = [0b010111010, 0b101010101, 0b111101111, 0b010101010, 0b100010001, 0b111000111, 0b000010000];

  // Convert '#rrggbb' into [red, green, blue].
  const rgb = (h) => {
    const n = parseInt(h.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  };

  // Lighten (a > 0) or darken (a < 0) a colour; returns a CSS rgb() string.
  const shade = (h, a) =>
    "rgb(" +
    rgb(h)
      .map((v) => Math.max(0, Math.min(255, Math.round(a > 0 ? v + (255 - v) * a : v * (1 + a)))))
      .join(",") +
    ")";

  // Ready-made shades for every tile colour: base, highlight, glint, lower half,
  // shadow, edge.
  const PAL = COLS.map((b, i) => ({
    b,
    hi: shade(b, 0.45),
    gl: shade(b, 0.8),
    md: shade(b, -0.2),
    lo: shade(b, -0.45),
    dk: shade(b, -0.7),
    g: GLY[i],
  }));

    // ======================================================================
    // 2. SAVED DATA AND GAME STATE
    // Scores and settings are stored on the player's own device only
    // (localStorage). Every read is wrapped in try/catch because storage
    // can be switched off or unavailable.
    // ======================================================================

  // Best score ever (also checks the key used by the very first version).
  let hi = 0;
  try {
    hi = +localStorage.getItem("tt_hi") || 0;
  } catch (e) {}

  // Top-10 high score table and the last initials entered, cleaned up in
  // case the saved data was edited or damaged.
  let table = [],
    lastName = "AAA";
  try {
    const v = JSON.parse(localStorage.getItem("tf_scores") || "[]");
    if (Array.isArray(v))
      table = v
        .filter((e) => e && typeof e.n === "string" && typeof e.s === "number")
        .map((e) => ({
          n: e.n
            .replace(/[^A-Z0-9 ]/g, "")
            .slice(0, 3)
            .padEnd(3, " "),
          s: e.s | 0,
          w: e.w | 0,
        }))
        .slice(0, 10);
    lastName = (localStorage.getItem("tf_name") || "AAA")
      .replace(/[^A-Z]/g, "")
      .padEnd(3, "A")
      .slice(0, 3);
  } catch (e) {}
  if (table.length) hi = Math.max(hi, table[0].s);

  // Does a score earn a place in the top 10?
  const qualifies = (sc) => sc > 0 && (table.length < 10 || sc > table[table.length - 1].s);

  // Letters available when entering initials.
  const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

  // Music on/off preference, remembered between visits.
  let musicOn = true;
  try {
    musicOn = localStorage.getItem("tt_mus") !== "0";
  } catch (e) {}

  // S holds the entire live state of the game.
  // S.state is the current screen: boot, title, intro, play, clear (wave
  // complete), over (game over), entry (typing initials) or pause.
  const S = {
    state: "boot", // which screen is showing
    level: 1, // current wave number
    score: 0,
    goal: 3, // target for this wave (lines, points, seconds...)
    drops: 0, // tiles missed this wave
    maxDrops: 3, // misses allowed before game over
    grid: [[], [], [], [], []], // the bin: 5 columns, colours listed bottom-up
    stack: [], // tiles held on the paddle (max 5)
    tiles: [], // tiles tumbling down the ramp
    fallers: [], // tiles dropping from the paddle into the bin
    debris: [], // missed tiles falling off screen
    fx: [], // sparkle particles
    ghosts: [], // cleared tiles flashing and shrinking away
    beams: [], // light along each completed line
    slide: [[], [], [], [], []], // how far above its slot each bin tile is drawn
    slideT: 0, // short pause before the tiles above a cleared line slide down
    land: null, // the bin tile that has just landed (for a little squash)
    dip: 0, // paddle recoil time left after a catch
    shown: 0, // score as displayed, which counts up to the real score
    pops: [], // floating scores and messages
    lane: 2, // paddle lane, 0-4
    px: 75, // paddle's drawn position (glides towards its lane)
    spawnT: 0, // milliseconds until the next tile
    stateT: 0, // seconds spent on the current screen
    shake: 0, // screen shake time left
    flash: 0, // red flash after a miss
    scroll: 0, // conveyor belt animation
    bgOff: 0, // scenes skipped with the SCENE button
    theme: 0, // current scene number
    parts: [], // scene particles (rain, snow, bats...)
    toast: null, // short message, e.g. a scene name
    prev: "play", // screen to return to after pausing
    bonus: 0, // end-of-wave bonus
    newHi: false, // did this game beat the best score?
  };

  // Time in milliseconds, updated every frame (drives all animation).
  let now = 0;

  // ======================================================================
  // 3. DRAWING HELPERS
  // ======================================================================
  // Draw one tile: a glossy, bevelled block with clipped corners and its
  // symbol engraved in the middle. back = true shows its darker underside
  // while it tumbles. Colour 7 is the wild tile: moving rainbow stripes and a
  // flashing white border.
  function tile(x, y, w, h, ci, back) {
    x = Math.round(x);
    y = Math.round(y);
    w = Math.round(w);
    h = Math.max(1, Math.round(h));
    const fl = ci === 7,
      p = PAL[fl ? ((now / 90) | 0) % 7 : ci],
      cut = w >= 12 && h >= 5 ? 1 : 0; // clip the corners of larger tiles
    const row = (c, yy, hh, inset) => {
      ctx.fillStyle = c;
      ctx.fillRect(x + inset, y + yy, w - inset * 2, hh);
    };
    row(back ? p.lo : p.b, 0, h, cut);
    if (cut) row(back ? p.lo : p.b, 1, h - 2, 0);
    if (fl && !back) {
      const off = (now / 60) | 0;
      for (let i = 0; i < w - cut * 2; i++) {
        ctx.fillStyle = PAL[(((i + off) / 4) | 0) % 6].b;
        ctx.fillRect(x + cut + i, y, 1, h);
      }
    }
    if (h >= 3) {
      // Darker lower half, joined to the top with a dithered row.
      if (!back && !fl && h >= 7 && w >= 12) {
        const m = Math.floor(h * 0.55);
        row(p.md, m, h - m - 1, 1);
        for (let i = 1; i < w - 1; i += 2) ctx.fillRect(x + i, y + m - 1, 1, 1);
      }
      row(back ? p.b : p.hi, 0, 1, cut);
      ctx.fillRect(x, y + cut, 1, h - cut * 2);
      row(p.dk, h - 1, 1, cut);
      ctx.fillRect(x + w - 1, y + cut, 1, h - cut * 2);
      if (!back && h >= 12 && w >= 18) {
        // Inner shadow and a corner glint give big tiles some depth.
        row(p.lo, h - 2, 1, 1);
        ctx.fillRect(x + w - 2, y + 1, 1, h - 2);
        ctx.fillStyle = p.gl;
        ctx.fillRect(x + 2, y + 2, 5, 1);
        ctx.fillRect(x + 2, y + 3, 1, 2);
      }
    }
    if (!back && w >= 18 && h >= 9) {
      const u = h >= 15 ? 3 : 2, // symbol pixel size
        ox = x + Math.floor((w - u * 3) / 2),
        oy = y + Math.floor((h - u * 3) / 2),
        bits = fl ? 0b101010101 : p.g;
      for (const [d, c] of [
        [1, p.hi],
        [0, p.dk],
      ]) {
        ctx.fillStyle = c;
        for (let i = 0; i < 9; i++)
          if ((bits >> (8 - i)) & 1) ctx.fillRect(ox + (i % 3) * u + d, oy + Math.floor(i / 3) * u + d, u, u);
      }
    }
    if (fl && ((now / 110) | 0) % 2) {
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, Math.max(1, h - 1));
    }
  }

  // Draw text in the pixel font with a drop shadow. Large text (16px) also
  // gets a deeper shadow and a lighter top half.
  function txt(s, x, y, c, a, sz) {
    sz = sz || 8;
    c = c || "#ffffff";
    ctx.font = sz + 'px "Press Start 2P", monospace';
    ctx.textAlign = a || "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#000";
    if (sz > 8) ctx.fillText(s, x + 2, y + 2);
    ctx.fillText(s, x + 1, y + 1);
    ctx.fillStyle = c;
    ctx.fillText(s, x, y);
    if (sz > 8 && c.length === 7) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, y, W, sz * 0.45);
      ctx.clip();
      ctx.fillStyle = shade(c, 0.45);
      ctx.fillText(s, x, y);
      ctx.restore();
    }
  }

  // Floating score text: outlined so it reads over any scene, and it pops up
  // a few pixels as it appears.
  function popTxt(p) {
    const age = p.max - p.life,
      y = Math.round(p.y + Math.max(0, 1 - age / 0.12) * 6);
    ctx.globalAlpha = Math.min(1, p.life * 4);
    ctx.font = '8px "Press Start 2P", monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    // Keep the message inside the screen when it belongs to an outer lane.
    const hw = p.s.length * 4 + 2,
      x = Math.max(hw, Math.min(W - hw, p.x));
    ctx.fillStyle = "#000";
    for (const [dx, dy] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
      [1, 1],
    ])
      ctx.fillText(p.s, x + dx, y + dy);
    ctx.fillStyle = age < 0.08 ? "#fff" : p.c;
    ctx.fillText(p.s, x, y);
    ctx.globalAlpha = 1;
  }

  // Format a score as six digits, e.g. 001250.
  const pad6 = (n) => String(n).padStart(6, "0");

  // ======================================================================
  // 4. PIXEL-ART SCENES
  // Each scene is painted once onto the off-screen canvas (g) when a wave
  // starts. The helpers below draw chunky pixels and 'dithered' gradients
  // (checkerboard blends) for an authentic 8-bit look.
  // ======================================================================
  // 4x4 ordered-dither pattern: blends gradient bands the way old
  // hardware did, with a fine checkerboard instead of smooth shading.
  const BAY = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

  // Fill rows y0 to y1 with a dithered vertical gradient through the colours.
  function grad(im, stops, y0, y1) {
    const cs = stops.map(rgb),
      d = im.data;
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) {
      const f = ((y - y0) / (y1 - y0)) * (cs.length - 1),
        i = Math.min(cs.length - 2, Math.floor(f)),
        fr = Math.round((f - i) * 4) / 4;
      for (let x = 0; x < W; x++) {
        const c = fr > (BAY[(y & 3) * 4 + (x & 3)] + 0.5) / 16 ? cs[i + 1] : cs[i],
          k = (y * W + x) * 4;
        d[k] = c[0];
        d[k + 1] = c[1];
        d[k + 2] = c[2];
        d[k + 3] = 255;
      }
    }
  }

  // Filled rectangle on the scene canvas, snapped to whole pixels.
  const R = (c, x, y, w, h) => {
    g.fillStyle = c;
    g.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  };

  // Filled pixel circle on the scene canvas.
  const circ = (c, cx, cy, r) => {
    r = Math.floor(r);
    for (let dy = -r; dy <= r; dy++) {
      const w = Math.floor(Math.sqrt(r * r - dy * dy));
      R(c, cx - w, cy + dy, w * 2 + 1, 1);
    }
  };

  // Fill everything below the curve y = f(x): hills, dunes, sea beds.
  const ridge = (c, f) => {
    for (let x = 0; x < W; x++) {
      const y = Math.round(f(x));
      R(c, x, y, 1, H - y);
    }
  };

  // Upward-pointing triangle: mountains, pyramids, crystals, trees.
  const tri = (c, px, py, by, hw) => {
    for (let y = py; y <= by; y++) {
      const w = ((y - py) / (by - py)) * hw;
      R(c, px - w, y, w * 2 + 1, 1);
    }
  };

  // Downward-pointing triangle: icicles and stalactites.
  const triD = (c, px, ty, len, hw) => {
    for (let y = 0; y <= len; y++) {
      const w = (1 - y / len) * hw;
      R(c, px - w, ty + y, w * 2 + 1, 1);
    }
  };

  // Paint the background gradient, plus an optional second band (e.g. sea).
  const sky = (stops, y0, y1, more) => {
    const im = g.createImageData(W, H);
    grad(im, stops, y0, y1);
    if (more) grad(im, more[0], more[1], more[2]);
    g.putImageData(im, 0, 0);
  };

  // Seeded random numbers, so each scene looks the same every time.
  function rng(s) {
    return () => {
      s |= 0;
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // TH is the list of scenes. Waves move through them in order. Each has:
  //   name    shown when the wave starts
  //   acc     accent colour for the ramp and bin edges
  //   part, n type and number of moving particles (rain, snow, bats...)
  //   th      the two-line thought shown on the wave intro
  //   draw()  paints the still picture once
  //   live()  optional: animated details drawn every frame, given the
  //           wave progress from 0 to 1
  //   calm    optional: particles thin out as the wave progresses
  const TH = [
    // Night sky, moon and mountains.
    {
      name: "STARLIGHT",
      acc: "#9a8aff",
      part: "twinkle",
      n: 26,
      draw(r) {
        sky(["#04041a", "#140f45", "#2e2170", "#4a2f86"], 0, H);
        for (let i = 0; i < 80; i++) R(["#fff", "#a8b8ff", "#ffe890"][i % 3], r() * W, r() * 240, 1, 1);
        circ("#f2eec8", 140, 52, 13);
        circ("#d4cfa0", 136, 47, 3);
        circ("#d4cfa0", 145, 57, 2);
        circ("#d4cfa0", 139, 60, 1);
        ridge("#221a52", (x) => 250 + 14 * Math.sin(x * 0.05) + 9 * Math.sin(x * 0.13 + 1));
        ridge("#0e0b2a", (x) => 280 + 10 * Math.sin(x * 0.07 + 2) + 6 * Math.sin(x * 0.21));
        // The Milky Way, a constellation and a cabin on the hill.
        g.globalAlpha = 0.5;
        for (let i = 0; i < 170; i++) {
          const x = r() * W;
          R(i % 4 ? "#6a5ab8" : "#c8b8ff", x, 176 - x * 0.75 + (r() + r() - 1) * 26, 1, 1);
        }
        g.globalAlpha = 1;
        const plough = [[5, 62], [12, 58], [18, 62], [24, 66], [25, 75], [35, 76], [36, 66]];
        plough.forEach(([x, y], i) => {
          const [nx, ny] = plough[(i + 1) % 7];
          if (i < 6) for (let k = 2; k < 8; k += 2) R("#4a4a90", x + ((nx - x) * k) / 9, y + ((ny - y) * k) / 9, 1, 1);
          R("#ffffff", x, y, 2, 2);
        });
      },
      live(pf, t) {
        // Moon glow, and a shooting star every few seconds.
        ctx.globalAlpha = 0.07 + 0.03 * Math.sin(t);
        cc("#f2eec8", 140, 52, 24);
        cc("#f2eec8", 140, 52, 19);
        ctx.globalAlpha = 1;
        const c = t % 6,
          k = Math.floor(t / 6) % 4;
        if (c < 0.7)
          for (let i = 0; i < 12; i++) {
            ctx.globalAlpha = (1 - i / 12) * (1 - c / 0.7);
            dot("#ffffff", 172 - k * 22 - c * 150 + i * 2, 40 + k * 26 + c * 60 - i * 0.8, 2, 1);
          }
        ctx.globalAlpha = 1;
        // A lantern-lit airship drifting through the gap above the bin.
        const ax = ((t * 6) % 230) - 30;
        spr(["....vvvvvvvv....", "..vvsssvvvvvvv..", ".vvvvvvvvvvvvvvd", "..vvvvvvvvvvvv.d", "....vvvvvvvv....", "......n..n......", "......nyyn......"], ax, 183 + Math.sin(t) * 2);
        if (fr(t, 1.5)) dot("#ff5050", ax + 15, 185 + Math.sin(t) * 2, 1, 1);
      },
    },
    // Sun setting over the sea, with gulls.
    {
      name: "SUNSET BAY",
      acc: "#ffb060",
      part: "none",
      n: 0,
      draw(r) {
        sky(["#2a0f4f", "#8a1f6a", "#e8505a", "#ff9a40", "#ffd870"], 0, 212, [
          ["#5a2470", "#2a1050", "#0e0626"],
          212,
          H,
        ]);
        g.save();
        g.beginPath();
        g.rect(0, 0, W, 212);
        g.clip();
        circ("#fff2a0", 90, 190, 34);
        for (const [y, h] of [
          [194, 2],
          [201, 3],
          [207, 3],
        ])
          R("#ff9a40", 50, y, 80, h);
        g.restore();
        for (let y = 216; y < 300; y += 3) {
          const w = (30 - (y - 216) * 0.3) * (0.6 + r() * 0.5);
          R("#ffd870", 90 - w + (r() - 0.5) * 6, y, w * 2, 1);
        }
        // Streaky clouds, a palm on the shore and a distant island.
        for (const [x, y, w] of [[0, 70, 34], [6, 74, 22], [150, 96, 30], [140, 100, 34], [0, 128, 20], [160, 140, 20]])
          R("#ff9a70", x, y, w, 2);
        for (let x = 0; x < 34; x++) R("#6a2a5a", 146 + x, 211 - 9 * Math.sin((x / 34) * Math.PI), 1, 10);
        for (let y = 104; y < 214; y++) R("#3a1438", 3 + Math.sin((y - 104) * 0.02) * 5, y, 3, 1);
        for (const [dx, dy] of [[-12, 3], [13, 3], [-10, -5], [12, -6], [2, -9], [17, 9]])
          for (let k = 0; k < 14; k++)
            R(k % 3 ? "#3a1438" : "#5a2450", 5 + (dx * k) / 14, 103 + (dy * k) / 14 + (k * k) / 26, 3, 2);
        R("#8a4a20", 3, 106, 3, 3);
        R("#8a4a20", 7, 107, 3, 3);
      },
      live(pf, t) {
        // Glitter on the water, a passing sailboat and wheeling gulls.
        for (let i = 0; i < 26; i++) {
          const v = Math.sin(t * 2 + i * 2.4);
          if (v > 0) dot(v > 0.7 ? "#fff2a0" : "#ff9a40", 8 + ((i * 53) % 164), 216 + ((i * 29) % 90), 2 + v * 5, 1);
        }
        const x = ((t * 5) % 230) - 25;
        for (let i = 0; i < 13; i++) dot("#fff0d0", x + 1, 194 + i, i * 0.6 + 1, 1);
        dot("#5a2a3a", x, 192, 1, 17);
        dot("#5a2a3a", x - 6, 208, 15, 2);
        dot("#5a2a3a", x - 4, 210, 11, 1);
        for (let i = 0; i < 4; i++) {
          const gx = ((t * (7 + i * 2) + i * 60) % 200) - 10,
            gy = 48 + i * 27 + Math.sin(t + i) * 4,
            up = Math.sin(t * 5 + i * 2) > 0 ? -1 : 1;
          dot("#2a0f4f", gx - 3, gy + up, 3, 1);
          dot("#2a0f4f", gx, gy, 1, 1);
          dot("#2a0f4f", gx + 1, gy + up, 3, 1);
        }
        // A dolphin leaping past the setting sun.
        const d = (t % 7) / 1.6;
        if (d < 1)
          spr(d < 0.5 ? ["....kk..", "..kkkkkk", ".kkkkkk.", "kk......"] : ["kk......", ".kkkkk..", "..kkkkkk", "....k.kk"], 110 + d * 34, 196 - Math.sin(d * Math.PI) * 15);
      },
    },
    // Blue sky, clouds, rolling hills and trees.
    {
      name: "GREEN HILLS",
      acc: "#ffffff",
      part: "cloud",
      n: 3,
      draw(r) {
        sky(["#2a6ae0", "#4a9af4", "#9ad4ff"], 0, H);
        for (let i = 0; i < 5; i++) {
          const cx = r() * W,
            cy = 40 + r() * 90;
          for (let j = 0; j < 4; j++) circ("#ffffff", cx + j * 7 - 10, cy - (j % 2) * 4, 6 + r() * 3);
          R("#d8ecff", cx - 16, cy + 4, 36, 3);
        }
        ridge("#6ad860", (x) => 205 + 18 * Math.sin(x * 0.03 + 1));
        ridge("#3aa040", (x) => 235 + 14 * Math.sin(x * 0.05 + 2));
        for (let i = 0; i < 10; i++) {
          const x = r() * W,
            y = Math.round(235 + 14 * Math.sin(x * 0.05 + 2));
          tri("#14501e", x, y - 12, y, 4);
          R("#5a3a1a", x, y, 1, 2);
        }
        ridge("#1e6e2a", (x) => 270 + 10 * Math.sin(x * 0.08 + 4));
      },
      live(pf, t) {
        // A sun with turning rays and a windmill on the hill.
        for (let i = 0; i < 8; i++) {
          const a = t * 0.25 + (i * Math.PI) / 4;
          for (let d = 15; d < 20; d += 2) dot("#fff0a0", 22 + Math.cos(a) * d, 56 + Math.sin(a) * d, 2, 2);
        }
        cc("#ffe060", 22, 56, 11);
        cc("#fff4b0", 20, 54, 6);
        for (let i = 0; i < 30; i++) dot("#f4ead0", 160 - i * 0.12, 184 + i, 4 + i * 0.24, 1);
        dot("#a83a2a", 159, 181, 6, 3);
        dot("#5a3a1a", 160, 208, 4, 6);
        for (let i = 0; i < 4; i++) {
          const a = t * 0.9 + (i * Math.PI) / 2;
          for (let d = 2; d < 17; d++)
            dot(d > 5 ? "#ffffff" : "#8a6a4a", 161 + Math.cos(a) * d, 185 + Math.sin(a) * d, d > 5 ? 2 : 1, d > 5 ? 2 : 1);
        }
        // A kite on the breeze, grazing sheep and butterflies.
        const kx = 156 + Math.sin(t * 0.9) * 6,
          ky = 96 + Math.cos(t * 1.3) * 7;
        for (let i = 0; i < 16; i++) dot("#ffffff", kx + 4 + i * 0.9, ky + 9 + i * 4 + Math.sin(i * 0.4 + t * 2) * 1.5, 1, 1);
        spr(["...r...", "..rry..", ".rrryy.", "rrrryyy", ".yyyrr.", "..yyr..", "...y..."], kx, ky);
        for (let i = 0; i < 3; i++) {
          const x = 104 + i * 17 + Math.sin(t * 0.3 + i * 2) * 5,
            y = Math.round(205 + 18 * Math.sin((x + 4) * 0.03 + 1)) - 6;
          spr(fr(t + i, 0.7) ? [".www...", "wwwwwkk", "wwwwwk.", ".k.k..."] : [".www...", "wwwww..", "wwwwwkk", ".k.k.k."], x, y, i === 1);
        }
        for (let i = 0; i < 4; i++) {
          const x = (i % 2 ? 158 : 4) + Math.sin(t * 0.8 + i * 3) * 9 + 6,
            y = 130 + i * 12 + Math.sin(t * 2 + i) * 5,
            o = fr(t + i * 0.1, 7);
          dot(["#ffd23a", "#ff8ac0", "#ffffff", "#ff8a2a"][i], x - 2 + o, y, 5 - o * 2, 2);
          dot("#14101f", x, y, 1, 3);
        }
      },
    },
    // Early morning at a hot-air balloon festival. They rise as you progress.
    {
      name: "BALLOON FAIR",
      seed: 40,
      acc: "#ffe27a",
      part: "none",
      n: 0,
      th: ["TO GO UP,", "LET SOMETHING GO."],
      draw(r) {
        sky(["#3a6ac8", "#7ab0f0", "#ffd8b0", "#ffeccc"], 0, 230);
        for (let i = 0; i < 9; i++) R("#ffffff", r() * W, 40 + r() * 130, 14 + r() * 22, 2);
        ridge("#8ab0c8", (x) => 196 + 7 * Math.sin(x * 0.05) + 3 * Math.sin(x * 0.17));
        ridge("#7ac060", (x) => 212 + 3 * Math.sin(x * 0.06 + 1));
        for (let y = 216; y < H; y += 9) for (let x = 0; x < W; x += 24) R((x / 24 + y) % 2 ? "#a8d860" : "#e0c850", x, y, 24, 9);
        for (let i = 0; i < 8; i++) {
          const x = i * 24 + 4;
          tri(["#e8403c", "#ffffff", "#3c8cff"][i % 3], x, 206, 215, 7);
        }
      },
      live(pf, t) {
        const bal = (x, y, z, a, b) => {
          for (let j = -z; j <= z * 1.35; j++) {
            const w = j <= 0 ? Math.sqrt(z * z - j * j) : z * (1 - Math.pow(j / (z * 1.5), 2));
            dot(a, x - w, y + j, w * 2, 1);
            dot(b, x - w * 0.55, y + j, w * 0.36, 1);
            dot(b, x + w * 0.2, y + j, w * 0.36, 1);
          }
          dot("#5a3a1a", x - z * 0.4, y + z * 1.35, 1, z * 0.5);
          dot("#5a3a1a", x + z * 0.4 - 1, y + z * 1.35, 1, z * 0.5);
          dot("#8a5a2a", x - z * 0.4, y + z * 1.85, z * 0.8, z * 0.4);
          if (Math.sin(t * 1.5 + x) > 0.4) dot("#ffb040", x - 1, y + z * 1.4, 2, 2);
        };
        const up = pf * 26;
        bal(66 + Math.sin(t * 0.3) * 6, 176 - up * 0.3, 5, "#c45cff", "#ffffff");
        bal(118 + Math.sin(t * 0.25 + 2) * 5, 172 - up * 0.2, 6, "#3ad35a", "#ffd23a");
        bal(17 + Math.sin(t * 0.4) * 4, 92 - up + Math.sin(t * 0.8) * 3, 13, "#e8403c", "#ffd23a");
        bal(164 + Math.sin(t * 0.35 + 1) * 4, 110 - up + Math.sin(t * 0.7 + 1) * 3, 11, "#3c8cff", "#ffffff");
        bal(8, 152 - up * 0.6 + Math.sin(t * 0.6 + 3) * 3, 6, "#ff8a2a", "#ffffff");
        for (let x = 0; x < W; x += 6) dot(["#e8403c", "#ffd23a", "#3c8cff", "#ffffff"][(x / 6) % 4], x, 192 + Math.sin(x * 0.1) * 2 + Math.sin(t * 4 + x) * 0.6, 4, 3);
      },
    },
    // Night skyline with lit windows and falling rain.
    {
      name: "RAIN CITY",
      acc: "#60e0ff",
      part: "rain",
      n: 60,
      draw(r) {
        sky(["#08081e", "#1e1444", "#46205e", "#7a2f6a"], 0, H);
        let x = 0;
        while (x < W) {
          const w = (8 + r() * 14) | 0,
            h = (60 + r() * 100) | 0;
          R("#1e1a3c", x, H - h - 40, w, h + 40);
          x += w + 1;
        }
        x = -4;
        while (x < W) {
          const w = (12 + r() * 20) | 0,
            h = (40 + r() * 110) | 0,
            y = H - h;
          R("#0b0b18", x, y, w, h);
          if (r() < 0.3) R("#0b0b18", x + w / 2, y - 8, 1, 8);
          for (let wy = y + 4; wy < H - 4; wy += 6)
            for (let wx = x + 2; wx < x + w - 2; wx += 4)
              if (r() < 0.35) R(r() < 0.7 ? "#ffd860" : "#60e0ff", wx, wy, 2, 3);
          x += w + 2;
        }
        // Rooftop water tower and a lit billboard frame.
        R("#0b0b18", 150, 150, 30, 60);
        R("#2a2448", 154, 126, 14, 14);
        tri("#2a2448", 161, 120, 126, 8);
        R("#2a2448", 155, 140, 2, 10);
        R("#2a2448", 165, 140, 2, 10);
      },
      live(pf, t) {
        // Windows switching on and off, a neon sign and evening traffic.
        for (let i = 0; i < 14; i++)
          if (Math.sin(t * 0.7 + i * 1.9) > 0.3)
            dot(i % 4 ? "#ffd860" : "#60e0ff", (i % 2 ? 169 : 2) + ((i * 7) % 8), 214 + ((i * 31) % 84), 2, 3);
        dot("#0b0b18", 1, 176, 12, 38);
        const on = Math.sin(t * 1.3) > -0.8;
        [..."HOTEL"].forEach((c, i) => {
          dot(on ? "#ff4a9a" : "#5a1a3a", 3, 179 + i * 7, 8, 5);
          dot("#0b0b18", 5, 180 + i * 7, 4, 3);
          dot(on ? "#ffb0d8" : "#5a1a3a", 6, 181 + i * 7, 2, 1);
        });
        dot("#08080f", 0, 312, W, 8);
        for (let i = 0; i < 5; i++) {
          const a = ((t * 30 + i * 47) % 210) - 15,
            b = 195 - ((t * 24 + i * 53) % 210);
          dot("#fff0b0", a, 313, 2, 1);
          dot("#8a7a4a", a + 2, 313, 5, 1);
          dot("#ff3a3a", b, 317, 2, 1);
        }
        // Helicopter with a searchlight, forked lightning and a cat on a roof.
        const hx = 150 - ((t * 11) % 330) * 0.6 + 40,
          hy = 70 + Math.sin(t * 0.8) * 6;
        ctx.globalAlpha = 0.16;
        ctx.fillStyle = "#fff8c0";
        poly([[hx + 4, hy + 6], [hx - 12 + Math.sin(t) * 10, hy + 90], [hx + 12 + Math.sin(t) * 10, hy + 90]]);
        ctx.globalAlpha = 1;
        spr(["..kkkkk....", ".kcckkkkkkk", ".kckkkkk..k", "..kkkkk...."], hx, hy);
        dot("#9aa0b4", hx + (fr(t, 14) ? 0 : 2), hy - 1, fr(t, 14) ? 9 : 5, 1);
        dot(fr(t, 2) ? "#ff3a3a" : "#5a1a1a", hx + 10, hy, 1, 1);
        const lz = t % 9;
        if (lz < 0.25)
          for (let i = 0, x = 22; i < 15; i++) {
            x += [-2, 3, -1, 2, -3][i % 5];
            dot(lz < 0.12 ? "#ffffff" : "#a8a0ff", x, 32 + i * 5, 2, 5);
          }
        spr(["k..k...", "kkkk...", "ykyk..k", ".kkkkkk", ".kkkkk.", ".k.k.k."], 157, 144, fr(t, 0.2));
      },
    },
    // Desert pyramids and drifting sand.
    {
      name: "DUNE SEA",
      acc: "#ffe0a0",
      part: "sand",
      n: 40,
      draw(r) {
        sky(["#e0602a", "#ff9a4a", "#ffd08a", "#fff0c0"], 0, 250);
        circ("#fff8d8", 42, 62, 16);
        for (let y = 160; y <= 245; y++) {
          const w = (y - 160) * 0.9;
          R("#e0a050", 120 - w, y, w, 1);
          R("#a86a30", 120, y, w, 1);
        }
        for (let y = 200; y <= 245; y++) {
          const w = (y - 200) * 0.9;
          R("#d89848", 52 - w, y, w, 1);
          R("#9a6028", 52, y, w, 1);
        }
        ridge("#e8b060", (x) => 238 + 6 * Math.sin(x * 0.04));
        ridge("#d09040", (x) => 262 + 10 * Math.sin(x * 0.035 + 2));
        ridge("#a86a30", (x) => 292 + 8 * Math.sin(x * 0.05 + 1));
        // Palms round a small oasis at the edge of the desert.
        for (const [px, py] of [[172, 168], [178, 182], [4, 186]]) {
          for (let y = py; y < 246; y++) R("#7a4a28", px + Math.sin(y * 0.06) * 2, y, 2, 1);
          for (const dx of [-9, -6, 6, 9]) for (let k = 0; k < 9; k++) R("#2a7a3a", px + (dx * k) / 9, py - 2 + (k * k) / (Math.abs(dx) + 4), 2, 2);
        }
      },
      live(pf, t) {
        // Shimmering sun and a camel train crossing the far dune.
        ctx.globalAlpha = 0.16;
        cc("#fff8d8", 42, 62, 21 + Math.sin(t * 1.5) * 2);
        cc("#fff8d8", 42, 62, 27 + Math.sin(t * 1.5 + 1) * 2);
        ctx.globalAlpha = 1;
        for (let i = 0; i < 4; i++) {
          const x = ((t * 4 + i * 17) % 260) - 30,
            y = Math.round(238 + 6 * Math.sin(x * 0.04)) - 10,
            st = Math.sin(t * 5 + i) > 0 ? 1 : 0,
            k = "#5a3018";
          dot(k, x, y + 2, 9, 3);
          dot(k, x + 3, y, 3, 2);
          dot(k, x + 9, y, 1, 4);
          dot(k, x + 9, y - 1, 3, 2);
          dot(k, x + st, y + 5, 1, 5);
          dot(k, x + 7 - st, y + 5, 1, 5);
          if (i % 2) dot("#c83a3a", x + 3, y - 3, 3, 3);
        }
        // Circling vultures and a wandering dust devil.
        for (let i = 0; i < 3; i++) {
          const a = t * 0.5 + i * 2.1,
            x = 158 + Math.cos(a) * 14,
            y = 62 + i * 12 + Math.sin(a) * 6;
          dot("#5a3018", x - 4, y - (fr(t + i * 0.3, 2) ? 1 : 0), 4, 1);
          dot("#5a3018", x, y, 2, 2);
          dot("#5a3018", x + 2, y - (fr(t + i * 0.3, 2) ? 1 : 0), 4, 1);
        }
        const dx = 14 + Math.sin(t * 0.3) * 9;
        ctx.globalAlpha = 0.55;
        for (let i = 0; i < 26; i++) dot("#fff0c0", dx + Math.sin(t * 9 + i * 0.7) * (1 + i * 0.28), 184 - i * 2, 2 + i * 0.25, 1);
        ctx.globalAlpha = 1;
      },
    },
    // A waterfall deep in the rainforest.
    {
      name: "JUNGLE FALLS",
      seed: 41,
      acc: "#7af0a0",
      part: "none",
      n: 0,
      th: ["WATER ALWAYS FINDS", "A WAY THROUGH."],
      draw(r) {
        sky(["#d8f0b0", "#7ac890", "#2a7a5a", "#0e3a30"], 0, H);
        for (let i = 0; i < 12; i++) {
          const x = r() * W;
          R("#3a8a64", x, 30, 3 + r() * 4, 190);
          circ("#4aa070", x + 2, 40 + r() * 40, 10 + r() * 8);
        }
        // Cliffs either side of the falls.
        for (const [x0, x1] of [[0, 9], [32, 46]]) for (let y = 74; y < 200; y++) R((y >> 3) % 2 ? "#4a5a48" : "#5a6a54", x0, y, x1 - x0 + Math.sin(y * 0.3) * 1.5, 1);
        R("#6ad860", 0, 71, 10, 4);
        R("#6ad860", 32, 71, 15, 4);
        R("#4ab0c8", 0, 194, W, 126);
        for (let i = 0; i < 40; i++) R("#7ad8e0", r() * W, 198 + r() * 120, 8 + r() * 12, 1);
        // Big leaves framing the right-hand side, and hanging vines.
        for (const [x, y, n, d] of [[180, 60, 26, -1], [180, 96, 24, -1], [180, 136, 20, -1], [180, 300, 14, -1], [0, 300, 14, 1]])
          for (let k = 0; k < n; k++) {
            const w = Math.sin((k / n) * Math.PI) * 7;
            R("#1a6a3a", x + d * k, y + (k * k) / 40 - w / 2, 1, w);
            R("#3aa050", x + d * k, y + (k * k) / 40, 1, 1);
          }
        for (const [x, n] of [[150, 40], [158, 62], [174, 50], [4, 34]])
          for (let y = 30; y < 30 + n; y++) {
            R("#1a6a3a", x + Math.sin(y * 0.2) * 2, y, 1, 1);
            if (y % 7 === 0) R("#5ac860", x - 1 + Math.sin(y * 0.2) * 2, y, 3, 2);
          }
      },
      live(pf, t) {
        // The falls, spray and ripples.
        dot("#a8ecf4", 9, 74, 23, 122);
        for (let i = 0; i < 40; i++) {
          const x = 9 + ((i * 7) % 23),
            y = 74 + ((t * 95 + i * 41) % 116);
          dot(i % 3 ? "#ffffff" : "#5ac0d8", x, y, 1 + (i % 2), 5);
        }
        for (let i = 0; i < 16; i++) {
          const f = (t * 0.8 + i / 16) % 1;
          ctx.globalAlpha = 0.8 * (1 - f);
          cc("#f0ffff", 6 + ((i * 11) % 30) + (i % 2 ? f * 6 : -f * 6), 196 - f * 12, 1 + f * 3);
        }
        ctx.globalAlpha = 1;
        // Parrots crossing the clearing and a frog on a lily pad.
        for (let i = 0; i < 3; i++) {
          const x = W + 20 - ((t * (15 + i * 4) + i * 90) % 260),
            y = 74 + i * 34 + Math.sin(t * 2 + i) * 5,
            c = ["r", "b", "y"][i];
          spr((fr(t + i * 0.1, 6) ? ["....y...", "...xx...", "kxxxxx..", ".xxxxxgg"] : ["........", "kxxxxx..", ".xxxxxgg", "...yx..."]).map((q) => q.replace(/x/g, c)), x, y);
        }
        for (const x of [70, 104, 146]) dot("#2a9a50", x, 194 + Math.sin(t + x), 14, 2);
        const hop = Math.max(0, Math.sin(t * 1.1) - 0.8) * 45;
        spr([".w..w.", "gkggkg", "gggggg", "gyyyyg", "g.gg.g"], 108, 189 - hop + Math.sin(t + 104));
        spr([".ppp.", "pypyp", ".ppp."], 74, 191 + Math.sin(t + 70));
        for (let i = 0; i < 6; i++)
          if (Math.sin(t * 2 + i * 1.7) > 0.2) dot("#f0ff90", (i % 2 ? 160 : 6) + Math.sin(t * 0.6 + i * 2) * 8, 150 + i * 24, 1, 1);
      },
    },
    // Icicles, crystals and falling snow.
    {
      name: "ICE CAVERN",
      acc: "#c8f4ff",
      part: "snow",
      n: 50,
      draw(r) {
        sky(["#041a30", "#0a3a64", "#1a6a9a", "#5ab8d8"], 0, H);
        for (let i = 0; i < 14; i++) {
          const x = r() * W,
            len = 15 + r() * 50,
            hw = 3 + r() * 6;
          triD("#8adcf0", x, 0, len, hw);
          triD("#d8f8ff", x - hw * 0.4, 0, len * 0.7, 1);
        }
        for (let i = 0; i < 9; i++) {
          const x = r() * W,
            h = 30 + r() * 60,
            hw = 5 + r() * 8;
          tri("#3a9ad0", x, H - h, H, hw);
          tri("#c8f4ff", x - 1, H - h, H - h * 0.3, hw * 0.3);
        }
        // An ice shelf between the ramp and the bin, and shapes in the ice.
        for (let x = 0; x < W; x++) {
          const y = 195 + Math.round(Math.sin(x * 0.12) + Math.sin(x * 0.31));
          R("#e8fbff", x, y, 1, 2);
          R("#8adcf0", x, y + 2, 1, 8);
        }
        for (const [x, y] of [[8, 126], [160, 138]]) {
          R("#2a86b4", x, y, 14, 12);
          R("#5ab8d8", x + 2, y + 2, 3, 3);
        }
      },
      live(pf, t) {
        // Glints travelling over the ice.
        for (let i = 0; i < 12; i++) {
          const v = Math.sin(t * 1.4 + i * 2.1);
          if (v < 0.6) continue;
          const x = (i * 47 + 6) % W,
            y = i % 2 ? 40 + ((i * 13) % 40) : 262 + ((i * 17) % 50),
            r = v > 0.9 ? 2 : 1;
          dot("#ffffff", x - r, y, r * 2 + 1, 1);
          dot("#ffffff", x, y - r, 1, r * 2 + 1);
        }
        // Penguins waddling and sliding along the shelf, and melting drips.
        for (let i = 0; i < 4; i++) {
          const d = i % 2 ? 1 : -1,
            q = (t * (6 + i * 2) + i * 58) % 210,
            x = d > 0 ? q - 14 : W + 14 - q,
            slide = i === 3;
          if (slide) spr(["..kkkkkk.", "okwwwwkkk", "..wwwww.o"], x, 192, d > 0);
          else spr([".kkk.", "okwk.", ".kkk.", "kwwwk", "kwwwk", ".www.", fr(t + i, 5) ? "oo.o." : ".o.oo"], x, 188 + (fr(t + i, 5) ? 0 : 1), d > 0);
        }
        for (let i = 0; i < 5; i++) {
          const f = (t * 0.5 + i * 0.37) % 1;
          dot("#d8f8ff", [6, 24, 150, 163, 174][i], 60 + f * f * 110, 1, 2 + f * 2);
        }
      },
    },
    // Volcano with lava streams and rising embers.
    {
      name: "MAGMA PEAK",
      acc: "#ff7a1a",
      part: "ember",
      n: 40,
      draw(r) {
        sky(["#120404", "#3a0808", "#7a1408", "#d0400c"], 0, H);
        circ("#ff5010", 90, 118, 14);
        circ("#ffb040", 90, 120, 6);
        for (let y = 120; y < H; y++) {
          const w = 12 + (y - 120) * 0.55;
          R("#2a0c0c", 90 - w, y, w * 2, 1);
          R("#3a1410", 90 - w, y, w * 0.6, 1);
        }
        for (let k = 0; k < 3; k++) {
          let x = 84 + k * 6;
          for (let y = 122; y < H; y++) {
            x += (r() - 0.5) * 2 + (k - 1) * 0.25;
            R("#ff7a1a", x, y, 2, 1);
            if (r() < 0.3) R("#ffd040", x, y, 1, 1);
          }
        }
      },
      live(pf, t) {
        // Pulsing crater glow and bright lava sliding down the slopes.
        ctx.globalAlpha = 0.14 + 0.06 * Math.sin(t * 3);
        cc("#ff7a1a", 90, 116, 34);
        cc("#ffb040", 90, 116, 24);
        ctx.globalAlpha = 1;
        for (let i = 0; i < 18; i++) {
          const f = (t * 0.09 + i / 18) % 1,
            y = 122 + f * 198,
            sd = i % 2 ? 1 : -1;
          dot(i % 3 ? "#ff7a1a" : "#ffe070", 90 + sd * (8 + f * 88 + Math.sin(f * 20 + i) * 3), y, 2, 3);
        }
        // Lava bombs, a leaning smoke plume and a gliding pterosaur.
        for (let i = 0; i < 9; i++) {
          const f = (t * 0.08 + i / 9) % 1;
          ctx.globalAlpha = 0.3 * (1 - f);
          cc("#2a1010", 90 + f * 74 + Math.sin(f * 9 + i) * 3, 108 - f * 66, 5 + f * 11);
        }
        ctx.globalAlpha = 1;
        for (let i = 0; i < 5; i++) {
          const f = (t * 0.45 + i * 0.2) % 1,
            d = i % 2 ? 1 : -1,
            x = 90 + d * f * (54 + i * 8),
            y = 114 - Math.sin(f * 2.6) * (56 + i * 5) + f * f * 60;
          dot("#ff7a1a", x, y, 3, 3);
          dot("#ffe070", x, y, 2, 1);
          dot("#8a2a10", x - d * 3, y - 1, 2, 2);
        }
        const x = W + 20 - ((t * 14) % 280),
          y = 88 + Math.sin(t) * 8;
        spr(fr(t, 2) ? ["......k......", "kk...kkk...kk", ".kkkkkkkkkkk.", "...kkkkkk....", "......kk....."] : ["......k......", ".....kkk.....", "..kkkkkkkkk..", ".kkk.kkkk.kkk", "kk....kk....k"], x, y);
      },
    },
    // Northern lights over a still lake. They brighten as you progress.
    {
      name: "AURORA LAKE",
      seed: 42,
      acc: "#7affc8",
      part: "twinkle",
      n: 22,
      th: ["STAY UP LATE.", "LOOK UP OFTEN."],
      draw(r) {
        sky(["#020a1e", "#08203a", "#12405a", "#1a5a6a"], 0, 196, [["#0e3a4a", "#06182a", "#020a16"], 196, H]);
        for (let i = 0; i < 70; i++) R(i % 3 ? "#c8e8ff" : "#ffffff", r() * W, 30 + r() * 120, 1, 1);
        // Mountains and forest with their reflections in the water.
        for (let x = 0; x < W; x++) {
          const h = 18 + 11 * Math.sin(x * 0.045 + 2) + 5 * Math.sin(x * 0.13);
          R("#16344a", x, 196 - h, 1, h);
          R("#0c2638", x, 196, 1, h * 0.7);
        }
        for (let i = 0; i < 34; i++) {
          const x = r() * W,
            h = 9 + r() * 13;
          tri("#061420", x, 196 - h, 196, 3);
          triD("#071a28", x, 196, h * 0.7, 3);
        }
        // A cabin on the far shore.
        R("#2a1a14", 128, 186, 14, 10);
        tri("#1a100c", 135, 179, 186, 9);
        R("#ffd060", 131, 189, 3, 3);
        R("#ffd060", 136, 189, 3, 3);
      },
      live(pf, t) {
        const a = 0.2 + pf * 0.25;
        for (let k = 0; k < 3; k++)
          for (let x = 0; x < W; x += 2) {
            const y = 62 + k * 22 + Math.sin(x * 0.035 + t * 0.5 + k * 2) * 14 + Math.sin(x * 0.09 - t * 0.7) * 5,
              h = 24 + 12 * Math.sin(x * 0.11 + t * 0.9 + k),
              c = ["#5affb0", "#5ad8ff", "#c47aff"][k];
            ctx.globalAlpha = a;
            dot(c, x, y, 2, h * 0.4);
            ctx.globalAlpha = a * 0.55;
            dot(c, x, y - h * 0.6, 2, h * 0.6);
            ctx.globalAlpha = a * 0.3;
            dot(c, x, 206 + k * 22 + Math.sin(x * 0.035 + t * 0.5 + k * 2) * 7, 2, 12);
          }
        ctx.globalAlpha = 1;
        // Chimney smoke, a canoe with a lantern, and a fish rising.
        for (let i = 0; i < 4; i++) {
          const f = (t * 0.25 + i / 4) % 1;
          ctx.globalAlpha = 0.4 * (1 - f);
          cc("#a8c0c8", 139 + f * 6, 178 - f * 16, 1 + f * 2);
        }
        ctx.globalAlpha = 1;
        const x = ((t * 4) % 230) - 25,
          b = Math.sin(t * 1.4);
        spr(["......kk.......", "......kt....y..", ".....rrrr...n..", "nn...rrr....nnn", ".nnnnnnnnnnnnn.", "..mmmmmmmmmmm.."], x, 191 + b * 0.6);
        dot("#e0b060", x + (fr(t, 1) ? 3 : 9), 189, 1, 9);
        const q = (t * 0.4) % 1;
        ctx.globalAlpha = 1 - q;
        dot("#c8f4ff", 6 - q * 5, 240 - q * 2, 2 + q * 8, 1);
        dot("#c8f4ff", 172 - q * 4, 276, 2 + q * 7, 1);
        ctx.globalAlpha = 1;
      },
    },
    // Underwater light rays, seaweed, fish and bubbles.
    {
      name: "DEEP BLUE",
      acc: "#40d0ff",
      part: "bubble",
      n: 30,
      draw(r) {
        sky(["#0a4a7a", "#063256", "#031a34", "#010a1a"], 0, H);
        g.globalAlpha = 0.08;
        for (let k = 0; k < 5; k++)
          for (let y = 0; y < 240; y++) R("#bfefff", 20 + k * 35 + y * 0.25, y, 7, 1);
        g.globalAlpha = 1;
        ridge("#2e2a20", (x) => 300 + 4 * Math.sin(x * 0.08));
        for (let i = 0; i < 10; i++) {
          const x0 = r() * W,
            h = 30 + r() * 60;
          for (let y = 0; y < h; y++)
            R(i % 2 ? "#1a6a4a" : "#2a8a5a", x0 + Math.sin(y * 0.15 + i) * 3, 300 - y, 2, 1);
        }
        // Corals and a half-buried treasure chest on the sea bed.
        for (const [x, c] of [[3, "#ff6a8a"], [172, "#ff9a5a"], [9, "#c45cff"], [178, "#ff6a8a"]])
          for (let k = 0; k < 5; k++) {
            const h = 8 + r() * 26;
            R(c, x - 5 + k * 3, 302 - h, 2, h);
            circ(c, x - 4 + k * 3, 302 - h, 1);
          }
      },
      live(pf, t) {
        // Shoals of fish and a slow pulsing jellyfish.
        for (let i = 0; i < 8; i++) {
          const d = i % 2 ? 1 : -1,
            q = (t * (8 + i * 2) + i * 61) % 220,
            x = d > 0 ? q - 20 : W + 20 - q,
            y = 46 + i * 31 + Math.sin(t * 1.5 + i) * 4,
            c = ["#ffa040", "#ffe060", "#ff6a8a", "#7af0d0"][i % 4],
            tail = Math.sin(t * 9 + i) > 0 ? 1 : 0;
          dot(c, x, y, 7, 4);
          dot(c, x + 1, y - 1, 5, 6);
          dot(c, d > 0 ? x - 3 : x + 7, y - 1 + tail, 3, 5 - tail);
          dot("#ffffff", x + 3, y - 1, 1, 6);
          dot("#000000", d > 0 ? x + 5 : x + 1, y + 1, 1, 1);
        }
        const jy = 150 + Math.sin(t * 0.6) * 40,
          sq = Math.sin(t * 2.4) > 0 ? 1 : 0;
        ctx.globalAlpha = 0.75;
        for (let i = 0; i < 6; i++) dot("#e0a0ff", 8 - i * 0.8 - sq + 4, jy + i, 3 + i * 1.6 + sq * 2, 1);
        for (let i = 0; i < 4; i++)
          for (let k = 0; k < 9; k++) dot("#b070e0", 8 + i * 3 + Math.sin(t * 3 + k * 0.6 + i), jy + 6 + k, 1, 1);
        ctx.globalAlpha = 1;
        // A little yellow submarine and a far-off whale.
        const x = ((t * 12) % 260) - 40,
          y = 183 + Math.sin(t * 1.2) * 2;
        ctx.globalAlpha = 0.18;
        ctx.fillStyle = "#fff8c0";
        poly([[x + 21, y + 6], [x + 70, y - 4], [x + 70, y + 18]]);
        ctx.globalAlpha = 1;
        spr(["........kk............", "........yk............", "......yyyyyy..........", "...yyyyyyyyyyyyyyy....", "d.yyyyyyyyyyyyyyyyyy..", "dyyyckyyyckyyyckyyyyy.", "dyyycckyycckyycckyyyyw", "d.ooooooooooooooooooo.", "...ooooooooooooooo...."], x, y);
        for (let i = 0; i < 4; i++) {
          const f = (t * 0.9 + i * 0.25) % 1;
          dot("#c8f4ff", x - 2 - f * 10, y + 4 - f * 9, 2, 2);
        }
        const wx = W + 40 - ((t * 5) % 290);
        ctx.globalAlpha = 0.5;
        for (let i = 0; i < 46; i++) dot("#04182c", wx + i, 128 - Math.sin((i / 46) * Math.PI) * 9, 1, Math.sin((i / 46) * Math.PI) * 15 + 2);
        dot("#04182c", wx + 44, 122 + Math.sin(t * 2) * 3, 9, 3);
        dot("#04182c", wx + 50, 118 + Math.sin(t * 2) * 3, 3, 10);
        ctx.globalAlpha = 1;
      },
    },
    // Ringed planet and an orbiting space station.
    {
      name: "SPACE DOCK",
      acc: "#ff9a6a",
      part: "twinkle",
      n: 30,
      draw(r) {
        sky(["#000008", "#0a0a2a", "#1a1040"], 0, H);
        for (let i = 0; i < 90; i++) R(["#fff", "#a8b8ff", "#ffd0a0"][i % 3], r() * W, r() * H, 1, 1);
        g.save();
        g.beginPath();
        g.rect(0, 0, W, H);
        g.clip();
        circ("#c8603a", 36, 250, 50);
        for (let y = 210; y < 300; y += 9) R("#a04a2a", 0, y, 90, 3);
        circ("#e8885a", 22, 228, 10);
        g.restore();
        for (let x = -20; x < 100; x++) {
          const y = 250 + (x - 36) * 0.18;
          R("#ffd0a0", x, y, 1, 1);
        }
        R("#6a6a84", 96, 56, 64, 10);
        R("#9a9ab4", 96, 56, 64, 2);
        R("#3a6ad8", 104, 44, 14, 34);
        R("#3a6ad8", 138, 44, 14, 34);
        R("#c8c8e0", 123, 46, 10, 30);
        R("#ff5050", 127, 40, 2, 6);
      },
      live(pf, t) {
        // Winking beacons and a shuttle flying past.
        if (t % 1.2 < 0.6) dot("#ff8080", 126, 38, 4, 4);
        if ((t + 0.6) % 1.2 < 0.6) dot("#80ffb0", 157, 60, 2, 2);
        for (let i = 0; i < 8; i++) dot(Math.sin(t + i * 2) > 0 ? "#ffe890" : "#4a4a60", 100 + i * 8, 61, 3, 2);
        const x = W + 20 - ((t * 16) % 260),
          y = 296 - (W - x) * 0.12;
        dot("#e8e8f4", x, y, 12, 4);
        dot("#e8e8f4", x - 3, y + 1, 3, 2);
        dot("#60c0ff", x + 1, y + 1, 3, 1);
        dot("#ff5a4a", x + 7, y - 3, 4, 3);
        dot("#9a9ab4", x + 2, y + 3, 10, 1);
        dot("#ffd040", x + 12, y + 1, 2 + ((t * 20) | 0) % 4, 2);
        // An astronaut on a tether and a tumbling asteroid belt.
        const ax = 18 + Math.sin(t * 0.5) * 7,
          ay = 92 + Math.cos(t * 0.4) * 12;
        for (let i = 0; i < 22; i++) dot("#9aa0b4", ax * (i / 22), 58 + (ay - 54) * (i / 22) + Math.sin(i * 0.5 + t) * 2, 1, 1);
        spr(["..wwww..", ".wccccw.", ".wccccw.", "..wwww..", "wwwwwwww", "w.wrbw.w", "..wwww..", "..w..w..", ".ww..ww."], ax, ay, fr(t, 0.15));
        for (let i = 0; i < 12; i++) {
          const x = ((t * (5 + (i % 4) * 2) + i * 37) % 200) - 10,
            y = 180 + ((i * 7) % 13),
            z = 2 + (i % 3);
          dot("#6a5a5a", x, y, z + 1, z);
          dot("#a89090", x, y, z - 1, 1);
        }
      },
    },
    // Orange trees and falling leaves.
    {
      name: "AUTUMN WOODS",
      acc: "#ffe0a0",
      part: "leaf",
      n: 36,
      draw(r) {
        sky(["#ff9a5a", "#ffc890", "#fff0d0"], 0, H);
        circ("#fff4d8", 130, 60, 14);
        ridge("#c86a30", (x) => 200 + 14 * Math.sin(x * 0.04 + 1));
        for (let i = 0; i < 9; i++) {
          const x = 10 + i * 20 + r() * 8,
            y = 210 + r() * 40;
          R("#5a3018", x - 1, y, 3, 60);
          circ(["#d8501a", "#f08a20", "#b8301a"][i % 3], x, y - 6, 9 + r() * 5);
          circ(["#ffb040", "#ff7a1a", "#e8501a"][i % 3], x - 3, y - 9, 4);
        }
        ridge("#7a4a20", (x) => 285 + 5 * Math.sin(x * 0.09));
        for (let i = 0; i < 30; i++) R(["#d8501a", "#ffb040"][i % 2], r() * W, 288 + r() * 30, 2, 1);
        // Leafy boughs in both corners and a fallen log across the gap.
        for (const sd of [0, 1])
          for (let i = 0; i < 40; i++) {
            const k = i * 0.95,
              x = sd ? W - k : k,
              y = 52 + Math.sin(k * 0.12) * 5 + sd * 8;
            if (i % 2 === 0) R("#5a3018", x - 1, y, 2, 3 - i / 20);
            if (i < 36) circ(["#d8501a", "#f08a20", "#b8301a", "#ffb040"][(r() * 4) | 0], x, y - 3 + (r() - 0.5) * 12, 2 + r() * 2);
          }
        R("#6a3a1c", 0, 194, W, 6);
        R("#8a5530", 0, 194, W, 1);
        for (let i = 0; i < 9; i++) R("#4a2812", r() * W, 196 + r() * 3, 8, 1);
        for (const x of [20, 128, 150]) {
          R("#f0e0c0", x + 2, 191, 2, 3);
          R("#c83a2a", x, 189, 6, 2);
          R("#ffffff", x + 1, 189, 1, 1);
        }
      },
      live(pf, t) {
        // Low sunbeams, and geese heading south.
        ctx.globalAlpha = 0.1 + 0.03 * Math.sin(t * 0.8);
        ctx.fillStyle = "#fff4d8";
        for (let i = 0; i < 4; i++)
          poly([
            [130, 60],
            [130 - 60 - i * 45, 320],
            [130 - 40 - i * 45, 320],
          ]);
        ctx.globalAlpha = 1;
        const x = ((t * 9) % 260) - 30;
        for (let i = -3; i <= 3; i++) {
          const gx = x - Math.abs(i) * 7,
            gy = 90 + i * 5,
            up = Math.sin(t * 6 + i) > 0 ? -1 : 1;
          dot("#5a3018", gx, gy, 4, 1);
          dot("#5a3018", gx + 1, gy + up, 2, 1);
        }
        // A squirrel dashing along the log, and an owl keeping watch.
        const q = t % 12,
          d = q < 6,
          sx = d ? -16 + q * 36 : 200 - (q - 6) * 36;
        spr(fr(t, 9) ? [".oo.......", "oooo...oo.", "oo.o..oooo", ".oooooook.", "..ooooot..", ".o....o..."] : ["..oo......", ".oooo..oo.", ".oo.o.oooo", "..ooooook.", "..ooooot..", "...o.o...."], sx, 188, !d);
        spr(t % 4 < 0.2 ? ["n...n", "nnnnn", "nknkn", "nnonn", "ntttn", "ntttn", ".y.y."] : ["n...n", "nnnnn", "ynnny", "nnonn", "ntttn", "ntttn", ".y.y."], 164, 47);
      },
    },
    // A glowing arcade on a Saturday night.
    {
      name: "NEON ARCADE",
      seed: 43,
      acc: "#ff6ad8",
      part: "none",
      n: 0,
      th: ["ONE MORE COIN,", "ONE MORE TRY."],
      draw(r) {
        sky(["#12082a", "#24104a", "#1a0a34"], 0, 196);
        for (let y = 34; y < 196; y += 8) for (let x = (y >> 3) % 2 ? 0 : 8; x < W; x += 16) R("#2c1656", x, y, 15, 7);
        // Star-patterned carpet.
        R("#1c0c3c", 0, 196, W, 124);
        for (let i = 0; i < 90; i++) R(["#ff6ad8", "#5ae0ff", "#ffd23a", "#7a4ae0"][i % 4], r() * W, 200 + r() * 118, 2 + (i % 2), 2);
        // Game cabinets down both walls.
        for (const [x, y, c] of [[-6, 98, "#c83a5a"], [-10, 142, "#2c6ad8"], [152, 98, "#2a9a5a"], [160, 142, "#d8902a"]]) {
          R(c, x, y, 34, 42);
          R(shade(c, -0.4), x, y + 34, 34, 8);
          R(shade(c, 0.4), x, y, 34, 2);
          R("#0a0a14", x + 8, y + 11, 18, 14);
          R("#d8d8e8", x + 6, y + 27, 22, 3);
          R("#e8403c", x + 10, y + 25, 2, 3);
          R("#ffd23a", x + 20, y + 27, 2, 2);
        }
      },
      live(pf, t) {
        // Tiny games playing themselves on each screen.
        const scr = (x, y, i) => {
          dot("#04101a", x, y, 18, 14);
          if (i === 0) {
            for (let k = 0; k < 8; k++) dot(COLS[k % 7], x + 1 + (k % 4) * 4, y + 1 + (k >> 2) * 2, 3, 1);
            const bx = Math.abs(((t * 14) % 28) - 14);
            dot("#ffffff", x + 1 + bx, y + 6 + Math.abs(((t * 9) % 10) - 5), 1, 1);
            dot("#ffffff", x + Math.min(13, bx), y + 12, 5, 1);
          } else if (i === 1) {
            for (let k = 0; k < 4; k++) dot("#5ae07a", x + 1 + ((t * 6 + k * 5) % 16), y + 2 + k * 2, 2, 1);
            dot("#ffd23a", x + 8 + Math.sin(t * 2) * 6, y + 11, 3, 2);
            dot("#ffffff", x + 9 + Math.sin(t * 2) * 6, y + 10 - ((t * 14) % 9), 1, 2);
          } else if (i === 2) {
            for (let k = 0; k < 6; k++) {
              const f = (t * 0.8 + k / 6) % 1;
              dot(k % 2 ? "#ffffff" : "#e8403c", x + 9 - f * 8, y + 5 + f * 8, 1 + f, 1);
              dot(k % 2 ? "#ffffff" : "#e8403c", x + 9 + f * 7, y + 5 + f * 8, 1 + f, 1);
            }
            dot("#e8403c", x + 7 + Math.sin(t * 1.3) * 3, y + 10, 4, 2);
          } else {
            for (let k = 0; k < 9; k++) dot("#5ae0ff", x + k * 2, y + 7 + Math.sin(t * 3 + k * 0.8) * 4, 2, 6);
            dot("#ffd23a", x + 4, y + 4 + Math.sin(t * 3 + 1.6) * 4, 3, 2);
          }
        };
        scr(2, 109, 0);
        scr(-2, 153, 1);
        scr(160, 109, 2);
        scr(168, 153, 3);
        // Neon signs: an arrow, a star and a buzzing strip light.
        const n = ((t * 5) | 0) % 5;
        for (let k = 0; k < 5; k++) spr(["y....", ".y...", "..y..", ".y...", "y...."].map((q) => (k === n ? q : q.replace(/y/g, "n"))), 3 + k * 6, 62);
        const on = Math.sin(t * 2.2) > -0.6;
        spr(["....x....", "....x....", "...x.x...", "xxxx.xxxx", ".x.....x.", "..x...x..", ".x..x..x.", ".xxx.xxx."].map((q) => q.replace(/x/g, on ? "c" : "d")), 160, 58);
        ctx.globalAlpha = on ? 0.16 : 0.04;
        cc("#7ae8ff", 164, 62, 13);
        ctx.globalAlpha = 1;
        for (let x = 0; x < W; x += 4) dot(Math.sin(x * 0.08 - t * 3) > 0 ? "#ff6ad8" : "#5ae0ff", x, 193, 3, 2);
        // A little robot sweeping the floor.
        const rx = ((t * 8) % 220) - 20;
        spr(["...r....", "..ssss..", ".scsscs.", ".ssssss.", "dssssssd", ".dddddd.", fr(t, 6) ? ".k.kk.k." : "k.kk.k.k"], rx, 186);
        dot("#5a5a6e", rx + 9, 187, 1, 6);
        dot("#ffd23a", rx + 8, 192, 4, 1);
      },
    },
    // Pastel sky, lollipops and confetti.
    {
      name: "CANDY CLOUDS",
      acc: "#ffffff",
      part: "confetti",
      n: 34,
      draw(r) {
        sky(["#ff8ac8", "#ffc0e0", "#c0e4ff"], 0, H);
        for (let i = 0; i < 6; i++) {
          const cx = r() * W,
            cy = 30 + r() * 200;
          for (let j = 0; j < 4; j++) circ("#ffffff", cx + j * 7 - 10, cy - (j % 2) * 4, 6 + r() * 3);
          R("#ffe4f4", cx - 16, cy + 4, 36, 3);
        }
        for (const [x, c] of [
          [24, "#ff5a8a"],
          [156, "#5ad0ff"],
          [90, "#ffd23a"],
        ]) {
          R("#ffffff", x, 250, 2, 70);
          circ(c, x + 1, 244, 12);
          circ("#ffffff", x + 1, 244, 7);
          circ(c, x + 1, 244, 4);
        }
        ridge("#ff9ad0", (x) => 298 + 5 * Math.sin(x * 0.1));
        for (let x = 0; x < W; x += 8) R("#ffffff", x, 302, 4, 18);
        // A rainbow behind the ramp and the track for the sweet train.
        ["#ff5a5a", "#ffa040", "#ffe060", "#5ad87a", "#5aa0ff", "#b07aff"].forEach((c, i) => {
          for (let a = 0; a < 360; a++) {
            const q = Math.PI + (a / 360) * Math.PI;
            R(c, 90 + Math.cos(q) * (88 - i * 3), 150 + Math.sin(q) * (100 - i * 3), 3, 3);
          }
        });
        R("#ffffff", 0, 195, W, 2);
        for (let x = 0; x < W; x += 6) R("#ff5a8a", x, 195, 3, 2);
      },
      live(pf, t) {
        // Lollipop swirls turning, and little hearts floating up.
        for (const [x, c] of [
          [25, "#ff5a8a"],
          [157, "#5ad0ff"],
          [91, "#ffd23a"],
        ])
          for (let i = 0; i < 26; i++) {
            const a = t * 0.8 + i * 0.42;
            dot(i % 2 ? c : "#ffffff", x + Math.cos(a) * i * 0.42, 244 + Math.sin(a) * i * 0.42, 2, 2);
          }
        for (let i = 0; i < 6; i++) {
          const x = (i % 2 ? 160 : 6) + Math.sin(t + i * 2) * 5,
            y = 300 - ((t * 14 + i * 47) % 280);
          heart(x, y, i % 3 ? "#ff5a8a" : "#ffffff");
        }
        // The sweet train: an engine pulling cupcake wagons.
        const x = ((t * 18) % 300) - 90,
          w = fr(t, 6);
        spr(["......ww..rr", "bbbb...w..rr", "bccb......rr", "bccbbbbbbbbb", "bbbbbbbbbbby", "bbbbbbbbbbbb", w ? ".kk..kk..kk." : ".kw..kw..kw."], x + 60, 188);
        for (let i = 0; i < 3; i++) {
          const c = i * 19 + 3;
          spr([".....r.....", "...ppppp...", "..pwppppp..", ".ppppwpppp.", "ttttttttttt", "nttnttnttnt", w ? "..kk...kk.." : "..kw...kw.."], x + c, 188);
          dot("#8a4a6a", x + c + 11, 193, 8, 1);
        }
        for (let i = 0; i < 4; i++) {
          const f = (t * 0.7 + i / 4) % 1;
          ctx.globalAlpha = 0.8 * (1 - f);
          cc("#ffffff", x + 71 - f * 26, 186 - f * 9, 1 + f * 3);
        }
        ctx.globalAlpha = 1;
      },
    },
    // Castle silhouette, full moon and bats.
    {
      name: "HAUNTED HILL",
      acc: "#c88aff",
      part: "bat",
      n: 10,
      draw(r) {
        sky(["#0a0418", "#2a0a3a", "#4a1a5a"], 0, H);
        for (let i = 0; i < 40; i++) R("#c8b8ff", r() * W, r() * 160, 1, 1);
        circ("#e8e0ff", 128, 66, 22);
        circ("#c8bce8", 120, 60, 4);
        circ("#c8bce8", 136, 74, 3);
        ridge("#160a22", (x) => 220 + 12 * Math.sin(x * 0.035));
        const k = "#08040e";
        R(k, 40, 150, 60, 80);
        R(k, 32, 120, 16, 110);
        R(k, 92, 120, 16, 110);
        R(k, 58, 100, 24, 60);
        for (const [x, y] of [
          [32, 114],
          [92, 114],
          [58, 94],
        ])
          for (let i = 0; i < 4; i++) R(k, x + i * 5, y, 3, 6);
        for (const [x, y] of [
          [38, 140],
          [98, 140],
          [66, 116],
          [54, 170],
          [80, 170],
        ])
          R("#ffd040", x, y, 3, 5);
        ridge("#0c0614", (x) => 270 + 6 * Math.sin(x * 0.07));
        for (let i = 0; i < 6; i++) {
          const x = 10 + r() * 160;
          R("#3a2a4a", x, 262, 6, 9);
          R("#3a2a4a", x + 1, 260, 4, 2);
        }
        // A bare twisted tree and a crooked fence.
        for (let y = 100; y < 224; y++) R("#08040e", 8 + Math.sin(y * 0.06) * 3, y, 4, 1);
        for (const [y, dx, n] of [[104, 1.3, 20], [122, 1.2, 14], [112, -1.2, 9]])
          for (let k = 0; k < n; k++) R("#08040e", 9 + dx * k, y - k * 0.9, 2, 2);
        R("#08040e", 0, 192, W, 1);
        for (let x = 1; x < W; x += 7) {
          R("#08040e", x, 185 + ((x * 5) % 4), 2, 14);
          R("#08040e", x - 1, 188 + ((x * 5) % 4), 4, 1);
        }
      },
      live(pf, t) {
        // Candlelit windows, a ghost at large and drifting mist.
        ctx.globalAlpha = 0.09;
        cc("#e8e0ff", 128, 66, 28);
        ctx.globalAlpha = 1;
        [
          [38, 140],
          [98, 140],
          [66, 116],
          [54, 170],
          [80, 170],
        ].forEach(([x, y], i) => {
          if (Math.sin(t * 3 + i * 2) + Math.sin(t * 7.3 + i) > 0.5) dot("#fff0a0", x, y + 1, 3, 3);
        });
        const gx = 12 + Math.sin(t * 0.35) * 8,
          gy = 176 + Math.sin(t * 1.1) * 12;
        ctx.globalAlpha = 0.7;
        dot("#f0e8ff", gx + 1, gy, 6, 1);
        dot("#f0e8ff", gx, gy + 1, 8, 9);
        for (let i = 0; i < 4; i++) dot("#f0e8ff", gx + i * 2, gy + 10, 1, 1 + ((((t * 4) | 0) + i) % 2));
        dot("#160a22", gx + 2, gy + 3, 1, 2);
        dot("#160a22", gx + 5, gy + 3, 1, 2);
        ctx.globalAlpha = 0.12;
        for (let i = 0; i < 6; i++) dot("#c8b8ff", ((t * (4 + i) + i * 70) % 260) - 70, 252 + i * 10, 70, 4);
        ctx.globalAlpha = 1;
        // A spider on its thread, a prowling black cat and watching eyes.
        const sy = 62 + Math.sin(t * 0.7) * 24;
        dot("#8a7aa8", 166, 30, 1, sy - 30);
        spr(fr(t, 4) ? ["k.kkk.k", ".kkkkk.", "k.rkr.k", ".kkkkk.", "k.....k"] : [".kkkkk.", "k.kkk.k", ".krkrk.", "k.kkk.k", ".k...k."], 163, sy);
        const cx = ((t * 9) % 230) - 25;
        spr(fr(t, 5) ? ["k.........k.k", "k.........kkk", ".k........yky", ".kkkkkkkkkkkk", "..kkkkkkkk...", "..k.k..k.k..."] : [".k........k.k", "k.........kkk", "k.........yky", ".kkkkkkkkkkkk", "..kkkkkkkk...", "...kk...kk..."], cx, 180);
        for (let i = 0; i < 4; i++)
          if ((t + i * 1.7) % 5 > 1.4) {
            const x = [3, 172, 2, 170][i],
              y = [236, 226, 286, 280][i];
            dot("#ffd23a", x, y, 2, 1);
            dot("#ffd23a", x + 4, y, 2, 1);
          }
      },
    },
    // Inside a great clock. The hands reach twelve as the wave completes.
    {
      name: "CLOCK TOWER",
      seed: 44,
      acc: "#ffc870",
      part: "none",
      n: 0,
      th: ["TIME IS MADE OF", "SMALL TURNS."],
      draw(r) {
        sky(["#2a1a14", "#4a2e20", "#3a2218"], 0, H);
        for (let y = 30; y < H; y += 10) for (let x = (y / 10) % 2 ? 0 : 12; x < W; x += 24) R("#50342a", x, y, 23, 9);
        for (let i = 0; i < 30; i++) R("#5a3c30", ((r() * 8) | 0) * 24, 30 + ((r() * 29) | 0) * 10, 11, 9);
        R("#6a4428", 0, 194, W, 6);
        R("#8a5c38", 0, 194, W, 1);
        for (const x of [0, 176]) R("#6a4428", x, 30, 4, H);
        // Pipes and rivets.
        R("#a8683a", 10, 200, 3, 120);
        R("#a8683a", 168, 200, 3, 120);
        for (let y = 206; y < H; y += 14) {
          R("#d89858", 8, y, 7, 2);
          R("#d89858", 166, y, 7, 2);
        }
      },
      live(pf, t) {
        const gear = (x, y, z, n, a, c, c2) => {
          for (let i = 0; i < n; i++) {
            const q = a + (i / n) * Math.PI * 2;
            dot(c, x + Math.cos(q) * (z + 1) - 1.5, y + Math.sin(q) * (z + 1) - 1.5, 4, 4);
          }
          cc(c, x, y, z);
          cc(c2, x, y, z * 0.72);
          for (let i = 0; i < 4; i++)
            for (let d = 0; d < z * 0.8; d++) dot(c, x + Math.cos(a + (i * Math.PI) / 2) * d, y + Math.sin(a + (i * Math.PI) / 2) * d, 2, 2);
          cc("#ffe8a8", x, y, 2);
        };
        gear(16, 128, 14, 12, t * 0.5, "#b87838", "#4a2e20");
        gear(3, 158, 11, 10, -t * 0.64, "#8a8a9a", "#3a2a28");
        gear(168, 134, 13, 12, -t * 0.5, "#c89048", "#4a2e20");
        gear(178, 162, 10, 9, t * 0.7, "#9a6a48", "#3a2218");
        gear(30, 100, 7, 8, -t, "#d8b068", "#4a2e20");
        gear(148, 102, 6, 8, t * 1.1, "#8a8a9a", "#3a2a28");
        // The clock face, seen from inside, counting down to twelve.
        cc("#b87838", 163, 66, 17);
        cc("#fff4d0", 163, 66, 14);
        for (let i = 0; i < 12; i++) {
          const q = (i / 12) * Math.PI * 2;
          dot("#4a2e20", 162.5 + Math.sin(q) * 12, 65.5 - Math.cos(q) * 12, i % 3 ? 1 : 2, i % 3 ? 1 : 2);
        }
        const mh = (pf - 1) * Math.PI * 2,
          hh = (pf - 1) * (Math.PI / 6);
        for (let d = 0; d < 11; d++) dot("#14101f", 163 + Math.sin(mh) * d, 66 - Math.cos(mh) * d, 1, 1);
        for (let d = 0; d < 7; d++) dot("#c8302a", 163 + Math.sin(hh) * d, 66 - Math.cos(hh) * d, 2, 1);
        // Pendulum, steam from the pipes and a mouse on the beam.
        const a = Math.sin(t * 2.4) * 0.3;
        for (let d = 0; d < 44; d++) dot("#d8b068", 16 + Math.sin(a) * d, 32 + Math.cos(a) * d, 1, 1);
        cc("#ffd870", 16 + Math.sin(a) * 46, 32 + Math.cos(a) * 46, 5);
        cc("#fff4c0", 15 + Math.sin(a) * 46, 31 + Math.cos(a) * 46, 2);
        for (let i = 0; i < 8; i++) {
          const f = (t * 0.6 + i / 8) % 1;
          ctx.globalAlpha = 0.4 * (1 - f);
          cc("#ffffff", (i % 2 ? 169 : 11) + (i % 2 ? 1 : -1) * f * 5, 206 - f * 24, 1 + f * 4);
        }
        ctx.globalAlpha = 1;
        const q = t % 10,
          d = q < 5,
          mx = d ? -12 + q * 41 : 194 - (q - 5) * 41;
        spr(fr(t, 10) ? ["......ss.", "..sssssks", "s.ssssssp", ".s.s..s.."] : [".......ss", "s.sssssks", ".sssssssp", "...s.s..."], mx, 190, !d);
      },
    },
    // STORY SCENE 1 - volcanic dawn. The sun rises as the wave progresses.
    {
      name: "FIRST LIGHT",
      acc: "#ffb070",
      part: "none",
      n: 0,
      th: ["IT ALL STARTED", "WITH ONE SPARK."],
      draw(r) {
        sky(["#1a0a2a", "#5a1a3a", "#c8503a", "#ffb070"], 0, 210, [["#2a1030", "#120818"], 210, H]);
        tri("#140810", 28, 168, 211, 30);
        tri("#1a0a14", 156, 184, 211, 24);
        for (let i = 0; i < 6; i++) circ("#3a2a3a", 30 + i * 3, 160 - i * 9, 3 + i);
        for (let y = 216; y < H; y += 5) R("#3a1a3a", r() * W, y, 8 + r() * 20, 1);
      },
      live(pf, t) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, W, 210);
        ctx.clip();
        const y = 232 - pf * 112;
        ctx.globalAlpha = 0.25;
        cc("#ffd080", 100, y, 26);
        ctx.globalAlpha = 1;
        cc("#fff0a0", 100, y, 15);
        ctx.restore();
        ctx.globalAlpha = 0.25 + pf * 0.5;
        ctx.fillStyle = "#ffd080";
        for (let i = 0; i < 10; i++) {
          const w = 14 - i;
          ctx.fillRect(100 - w, 214 + i * 5, w * 2, 1);
        }
        ctx.globalAlpha = 1;
        // Smoke from the old cone, birds waking as the sun climbs, and a
        // small fish trying out the shore.
        for (let i = 0; i < 6; i++) {
          const f = (t * 0.07 + i / 6) % 1;
          ctx.globalAlpha = 0.45 * (1 - f);
          cc("#6a4a5a", 28 + f * 14 + Math.sin(t + i) * 2, 166 - f * 100, 3 + f * 7);
        }
        ctx.globalAlpha = 1;
        dot(fr(t, 3) ? "#ff7a1a" : "#ffb040", 26, 167, 5, 2);
        for (let i = 0; i < 6; i++) {
          if (pf < 0.15 + i * 0.12) continue;
          const x = ((t * 10 + i * 13) % 220) - 20,
            y = 78 + ((i * 17) % 50) + Math.sin(t + i) * 3,
            u = fr(t + i * 0.2, 4) ? -1 : 1;
          dot("#1a0a1a", x - 3, y + u, 3, 1);
          dot("#1a0a1a", x, y, 1, 1);
          dot("#1a0a1a", x + 1, y + u, 3, 1);
        }
        const h = (t % 5) / 1.2;
        if (h < 1) spr(["..cc..", "ccccck", ".cccc.", "cc...."], 44 + h * 20, 208 - Math.sin(h * Math.PI) * 20);
      },
    },
    // STORY SCENE 2 - standing stones. The sun sets and stars appear.
    {
      name: "STONE CIRCLE",
      acc: "#ffc880",
      part: "none",
      n: 0,
      th: ["WE'VE ALWAYS STACKED", "STONES TO COUNT TIME."],
      draw(r) {
        sky(["#1a1a40", "#5a3a6a", "#e07a5a", "#ffc880"], 0, 222);
        ridge("#2a3a20", (x) => 222 + 4 * Math.sin(x * 0.05));
        ridge("#1c2a16", (x) => 262 + 6 * Math.sin(x * 0.04 + 1));
        const k = "#1a1814",
          e = "#3a342c";
        for (const [x, h] of [
          [4, 64],
          [36, 64],
          [132, 58],
          [162, 58],
        ]) {
          R(k, x, 222 - h, 11, h);
          R(e, x, 222 - h, 2, h);
        }
        R(k, 2, 152, 47, 9);
        R(e, 2, 152, 47, 2);
        R(k, 130, 160, 45, 8);
        R(e, 130, 160, 45, 2);
        for (let i = 0; i < 5; i++) {
          const x = 58 + i * 16;
          R(k, x, 200 - (i % 2) * 6, 9, 30);
        }
      },
      live(pf, t) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, W, 221);
        ctx.clip();
        cc("#fff0c0", 26, 168 + pf * 58, 9);
        ctx.restore();
        ctx.fillStyle = "#fff";
        const rs = rng(77);
        for (let i = 0; i < 34; i++) {
          const x = rs() * W,
            y = 34 + rs() * 110;
          if (rs() < pf) ctx.fillRect(x | 0, y | 0, 1, 1);
        }
        // Druids round a fire that glows brighter as night falls.
        const fx = 90,
          fl = fr(t, 8);
        ctx.globalAlpha = 0.1 + pf * 0.14;
        cc("#ff9a40", fx, 194, 26 + fl);
        ctx.globalAlpha = 1;
        spr(fl ? ["...y...", "..yo...", ".yoyo..", ".oyyoo.", "ooyyroo", "nmnmnmn"] : ["....y..", "...oy..", "..oyoy.", ".ooyyo.", "oryyyoo", "nmnmnmn"], fx - 3, 188);
        for (let i = 0; i < 4; i++) {
          const x = [52, 68, 108, 124][i],
            b = fr(t + i * 0.4, 1);
          spr(["..ss.", ".sssd", ".stts", ".sssd", "ssssd", "ssssd", "ssssd", "ssssd"], x, 187 - b, i > 1);
        }
        for (let i = 0; i < 6; i++) {
          const f = (t * 0.5 + i / 6) % 1;
          dot("#ffb040", fx + Math.sin(t * 2 + i * 2) * 7, 188 - f * 30, 1, 1);
        }
        for (let i = 0; i < 7; i++)
          if (i / 7 < pf && Math.sin(t * 3 + i * 2) > 0)
            dot("#d8ff80", (i % 2 ? 164 : 6) + Math.sin(t * 0.7 + i) * 6, 205 + i * 14 + Math.cos(t + i) * 5, 1, 1);
      },
    },
    // STORY SCENE 3 - a sweeping beam. The storm calms as you progress.
    {
      name: "LIGHTHOUSE",
      acc: "#fff8c0",
      part: "rain",
      n: 70,
      calm: 1,
      th: ["SOMEONE KEEPS A LIGHT", "ON FOR STRANGERS."],
      draw(r) {
        sky(["#0a1020", "#1a2a40", "#2e3e54"], 0, 222, [["#0a1a2a", "#04101a"], 222, H]);
        for (let i = 0; i < 7; i++) {
          const cx = r() * W,
            cy = 40 + r() * 80;
          for (let j = 0; j < 3; j++) circ("#141c2c", cx + j * 9 - 9, cy, 8 + r() * 4);
        }
        ridge("#10100e", (x) => (x < 56 ? 150 + x * 0.5 : 232 + 4 * Math.sin(x * 0.1)));
        for (let y = 66; y < 150; y++) {
          const w = 7 - (y - 66) * 0.03;
          R(((y - 66) >> 3) % 2 ? "#c83030" : "#e8e8e8", 24 - w, y, w * 2, 1);
        }
        R("#2a2a2a", 14, 58, 20, 8);
        R("#ffe890", 17, 60, 14, 6);
        R("#2a2a2a", 15, 54, 18, 4);
        for (let y = 228; y < H; y += 6) R("#4a6a8a", r() * W, y, 6 + r() * 14, 1);
      },
      live(pf, t) {
        const a = t * 1.3,
          s = 0.18,
          L = 260;
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = "#fff8c0";
        ctx.beginPath();
        ctx.moveTo(24, 63);
        ctx.lineTo(24 + Math.cos(a - s) * L, 63 + Math.sin(a - s) * L * 0.35);
        ctx.lineTo(24 + Math.cos(a + s) * L, 63 + Math.sin(a + s) * L * 0.35);
        ctx.fill();
        ctx.globalAlpha = 1;
        if (Math.cos(a) > 0.7) {
          ctx.fillStyle = "#fff";
          ctx.fillRect(17, 60, 14, 6);
        }
        // Rolling waves, a ship making for harbour and far lightning.
        const sx = 170 - pf * 90 + Math.sin(t * 0.4) * 4,
          roll = Math.round(Math.sin(t * 1.6) * 2 * (1.2 - pf));
        spr(["......k.......", "......kww.....", "......kwwww...", "......kwwwww..", "......k.......", "nnnnnnnnnnnnnn", ".nynnnynnnyn..", "..mmmmmmmmm..."], sx, 188 + roll);
        for (let k = 0; k < 3; k++)
          for (let x = 40 - k * 4; x < W; x += 2) {
            const y = 196 + k * 7 + Math.sin(x * 0.12 + t * (1.6 - pf) + k * 2) * (3 - pf * 2);
            dot(["#2a4a64", "#1e3a52", "#16304a"][k], x, y, 2, 8);
            if (Math.sin(x * 0.12 + t * (1.6 - pf) + k * 2) < -0.85) dot("#c8e0f0", x, y, 2, 1);
          }
        const z = t % 7;
        if (z < 0.22 && pf < 0.7)
          for (let i = 0, x = 158; i < 14; i++) {
            x += [3, -2, 2, -3, 1][i % 5];
            dot("#e8f0ff", x, 36 + i * 5, 1 + (i < 8), 5);
          }
      },
    },
    // STORY SCENE 4 - the computer loads, then shows a tiny Tilefall.
    {
      name: "BEDROOM 1985",
      acc: "#ffd23a",
      part: "none",
      n: 0,
      th: ["THE WAIT WAS", "HALF THE MAGIC."],
      draw(r) {
        sky(["#2a1e3a", "#1e1630"], 0, H);
        for (let y = 0; y < 300; y += 10) R("#251b35", 0, y, W, 1);
        R("#5a4a3a", 4, 38, 38, 44);
        sky0(6, 40, 34, 40, "#0a0a28");
        circ("#e8e8c8", 30, 50, 5);
        for (let i = 0; i < 8; i++) R("#fff", 8 + r() * 30, 44 + r() * 34, 1, 1);
        R("#5a4a3a", 22, 40, 2, 40);
        R("#5a4a3a", 6, 59, 34, 2);
        R("#6a4a2a", 134, 100, 46, 6);
        R("#4a321c", 136, 106, 4, 70);
        R("#4a321c", 174, 106, 4, 70);
        R("#c8bc9c", 142, 60, 34, 38);
        R("#8a7e64", 142, 96, 34, 2);
        R("#0a0a0a", 146, 64, 26, 24);
        R("#b0a484", 152, 98, 22, 3);
        R("#c8bc9c", 138, 92, 42, 6);
        for (let x = 140; x < 178; x += 3) R("#8a7e64", x, 93, 2, 2);
        R("#ff5050", 172, 89, 2, 2);
        R("#3a2a20", 0, 300, W, 20);
        R("#8a2a4a", 20, 304, 140, 10);
        R("#e8d8b0", 4, 96, 26, 34);
        R("#3a6ad8", 6, 98, 22, 30);
        R("#ffffff", 16, 104, 2, 14);
        R("#ff8a2a", 15, 118, 4, 4);
        R("#c8c8e0", 13, 112, 2, 6);
        R("#c8c8e0", 19, 112, 2, 6);
        // The end of the bed, a shelf of tapes and a cactus.
        R("#4a321c", 0, 190, W, 8);
        R("#c83a5a", 0, 192, W, 10);
        for (let x = 4; x < W; x += 12) R("#ffd23a", x, 195, 4, 3);
        R("#f0e8f8", 0, 189, 26, 6);
        R("#6a4a2a", 0, 158, 17, 3);
        ["#e8403c", "#3ad35a", "#3c8cff", "#ffd23a", "#c45cff"].forEach((c, i) => R(c, 1 + i * 3, 149, 2, 9));
        R("#a85a30", 167, 170, 9, 6);
        R("#3aa050", 169, 158, 5, 12);
        R("#3aa050", 165, 162, 3, 2);
        R("#3aa050", 175, 160, 3, 2);
      },
      live(pf, t) {
        // The cat asleep on the bed, a moth round the light of the screen.
        spr(["...........k.k.", "..ssssssss.sss.", ".sssssssssssss.", "sssdssdssdsksk.", "ssssssssssssps.", ".sssssssssssss."], 112, fr(t, 0.6) ? 186 : 185);
        dot("#9aa0b4", 108 - fr(t, 0.8), 190 - fr(t, 0.8) * 2, 5, 2);
        for (let i = 0; i < 2; i++) {
          const f = (t * 0.35 + i / 2) % 1;
          spr(["www", "..w", ".w.", "w..", "www"], 128 + f * 10 + i * 3, 181 - f * 7);
        }
        dot("#e8d8b0", 158 + Math.sin(t * 3) * 12, 54 + Math.cos(t * 4.3) * 6, 2, 1 + fr(t, 12));
        if (pf < 0.12 || (S.state === "title" && t % 6 < 2)) {
          for (let y = 64; y < 88; y += 2) {
            ctx.fillStyle = TAPE[(Math.random() * TAPE.length) | 0];
            ctx.fillRect(146, y, 26, 2);
          }
          ctx.fillStyle = "#0a0a0a";
          ctx.fillRect(150, 70, 18, 12);
          return;
        }
        ctx.fillStyle = "#04101a";
        ctx.fillRect(146, 64, 26, 24);
        ctx.fillStyle = "#5ee6a0";
        ctx.fillRect(149, 84, 20, 1);
        for (let i = 0; i < 3; i++) {
          const y = 66 + ((t * 12 + i * 7) % 17);
          ctx.fillStyle = COLS[i];
          ctx.fillRect(151 + i * 6, y | 0, 4, 2);
        }
        for (let i = 0; i < Math.round(pf * 5); i++) {
          ctx.fillStyle = COLS[(i + 2) % 7];
          ctx.fillRect(150 + i * 4, 82, 3, 2);
        }
        if (((t * 2) | 0) % 2) {
          ctx.fillStyle = "#5ee6a0";
          ctx.fillRect(168, 65, 2, 3);
        }
      },
    },
    // STORY SCENE 5 - countdown runs; the rocket lifts off on wave clear.
    {
      name: "LAUNCH PAD",
      acc: "#ffffff",
      part: "twinkle",
      n: 24,
      th: ["EVERY GIANT LEAP", "STARTS ON THE GROUND."],
      draw(r) {
        sky(["#020818", "#0a1a3a", "#1a2a50"], 0, H);
        for (let i = 0; i < 70; i++) R("#c8d8ff", r() * W, r() * 200, 1, 1);
        ridge("#14141a", (x) => 288 + 2 * Math.sin(x * 0.2));
        for (let y = 40; y < 288; y += 6) {
          R("#5a5a6a", 168, y, 1, 6);
          R("#5a5a6a", 176, y, 1, 6);
          R("#5a5a6a", 168, y, 9, 1);
        }
        R("#5a5a6a", 158, 84, 10, 1);
        R("#5a5a6a", 158, 140, 10, 1);
        R("#2a2a34", 140, 282, 40, 6);
        R("#ff5050", 170, 38, 2, 2);
      },
      live(pf, t) {
        const go = S.state === "clear",
          k = go ? S.stateT : 0,
          dy = go ? k * k * 60 : 0,
          x = 152,
          y = 80 - dy;
        if (go) {
          for (let i = 0; i < 8; i++) {
            ctx.globalAlpha = 0.6;
            cc(
              "#8a8a9a",
              x + 5 + (Math.random() - 0.5) * 16,
              286 - Math.random() * 10,
              4 + Math.random() * 4,
            );
          }
          ctx.globalAlpha = 1;
          ctx.fillStyle = Math.random() < 0.5 ? "#ffd23a" : "#ff7a1a";
          ctx.fillRect(x + 2, y + 96, 7, 8 + Math.random() * 10);
          ctx.fillStyle = "#fff";
          ctx.fillRect(x + 4, y + 96, 3, 5);
        }
        ctx.fillStyle = "#e8e8f0";
        ctx.fillRect(x, y + 12, 11, 84);
        ctx.fillStyle = "#a8a8b8";
        ctx.fillRect(x + 8, y + 12, 3, 84);
        ctx.fillStyle = "#c83030";
        ctx.fillRect(x + 2, y + 4, 7, 8);
        ctx.fillRect(x + 4, y, 3, 4);
        ctx.fillRect(x - 4, y + 84, 4, 12);
        ctx.fillRect(x + 11, y + 84, 4, 12);
        ctx.fillStyle = "#3a6ad8";
        ctx.fillRect(x + 3, y + 30, 5, 5);
        if (!go && S.state !== "title")
          txt(
            "T-" + String(Math.max(0, Math.ceil(10 * (1 - pf)))).padStart(2, "0"),
            4,
            36,
            "#ff6060",
            "left",
          );
        // Searchlights, venting steam and the fuel truck driving off.
        ctx.globalAlpha = 0.1;
        ctx.fillStyle = "#c8e0ff";
        for (const [x, q] of [[6, 1], [174, -1]]) {
          const a = Math.sin(t * 0.5 + q) * 22 + q * 14;
          poly([[x, 288], [x + a - 9, 34], [x + a + 9, 34]]);
        }
        ctx.globalAlpha = 1;
        if (!go)
          for (let i = 0; i < 5; i++) {
            const f = (t * 0.6 + i / 5) % 1;
            ctx.globalAlpha = 0.55 * (1 - f);
            cc("#e8f0ff", x - 3 - f * 16, 160 + f * 16, 1 + f * 4);
          }
        ctx.globalAlpha = 1;
        dot("#3a3a48", 0, 196, W, 2);
        const tx = 150 - ((t * 9) % 200);
        spr(["....wwwwwwwwwww", ".rr.wwbwwwbwwww", "rcrrwwwwwwwwwww", "rrrrddddddddddd", ".kk..kk....kk.."], tx, 191);
        dot(fr(t, 3) ? "#ffb040" : "#7a4a10", tx + 1, 190, 2, 1);
      },
    },
    // STORY SCENE 6 - deep space and one tiny blue pixel.
    {
      name: "PALE DOT",
      acc: "#6ab4ff",
      part: "twinkle",
      n: 30,
      th: ["EVERYONE YOU KNOW,", "ON ONE TINY PIXEL."],
      draw(r) {
        sky(["#000004", "#05051a", "#0a0a24"], 0, H);
        for (let i = 0; i < 120; i++) R(["#fff", "#c8c8ff", "#ffe0c0"][i % 3], r() * W, r() * H, 1, 1);
        g.globalAlpha = 0.07;
        for (const [x0, c] of [
          [110, "#ffc890"],
          [140, "#ff9a6a"],
          [166, "#ffc890"],
        ])
          for (let y = 0; y < H; y++) R(c, x0 - y * 0.35, y, 6, 1);
        g.globalAlpha = 1;
      },
      live(pf, t) {
        const x = 150,
          y = 58,
          ph = (t % 2) / 2;
        ctx.strokeStyle = "rgba(106,180,255," + (0.7 - ph * 0.7).toFixed(2) + ")";
        ctx.lineWidth = 1;
        ctx.strokeRect(x - 2 - ph * 8, y - 2 - ph * 8, 5 + ph * 16, 5 + ph * 16);
        ctx.fillStyle = "#6ab4ff";
        ctx.fillRect(x, y, 1, 1);
        ctx.globalAlpha = 0.4 + pf * 0.6;
        ctx.fillStyle = "#c8e4ff";
        ctx.fillRect(x + 6, y + 6, 6, 1);
        ctx.fillRect(x + 6, y + 6, 1, 6);
        ctx.globalAlpha = 1;
        // The old probe, still listening, and a comet far behind it.
        const px = 14 + Math.sin(t * 0.2) * 5,
          py = 104 + Math.cos(t * 0.25) * 8;
        spr(["....www....", "..wwssww...", ".wwsssddw..", "...wdd.....", "....dd.....", "..yyyyydddd", "..yoyoy....", "....dd.....", "...d..d....", "..d....d..."], px, py);
        if (fr(t, 1)) dot("#ff5050", px + 5, py - 1, 1, 1);
        const cx = ((t * 3) % 240) - 30;
        for (let i = 0; i < 22; i++) {
          ctx.globalAlpha = 1 - i / 22;
          dot(i < 2 ? "#ffffff" : "#8ac8ff", cx - i, 184 + i * 0.3, 1, i < 3 ? 2 : 1);
        }
        ctx.globalAlpha = 1;
      },
    },
  ];

  // Thoughts for the 12 original scenes (all the others define their own).
  const THO = [
    ["THE LIGHT YOU SEE", "LEFT LONG AGO."],
    ["ENDINGS CAN BE", "BEAUTIFUL TOO."],
    ["SLOW DOWN.", "THE HILLS WILL WAIT."],
    ["A MILLION WINDOWS,", "A MILLION STORIES."],
    ["THEY BUILT THESE", "WITHOUT A SCREEN."],
    ["STILL WATER,", "HOLDING ITS BREATH."],
    ["NEW LAND IS BORN", "FROM FIRE."],
    ["MOST OF OUR WORLD", "IS STILL UNSEEN."],
    ["HOME IS A PLACE", "YOU CAN LEAVE."],
    ["TREES LET GO", "AND GROW BACK."],
    ["REMEMBER WHEN", "THIS WAS ENOUGH?"],
    ["THE DARK IS JUST", "LIGHT, RESTING."],
  ];

  // Give every scene its thought.
  // seed keeps each scene's scattered details the same wherever it sits in
  // the list; later additions set their own.
  TH.filter((t) => t.seed == null).forEach((t, i) => {
    t.seed = i;
    if (!t.th) t.th = THO[i];
  });

  // Plain rectangle on the scene canvas (used for the bedroom window).
  function sky0(x, y, w, h, c) {
    R(c, x, y, w, h);
  }

  // Filled pixel circle drawn straight onto the game canvas, for the
  // animated parts of scenes (suns, smoke, the rocket).
  const cc = (c, cx, cy, r) => {
    ctx.fillStyle = c;
    r = Math.max(0, r | 0);
    for (let dy = -r; dy <= r; dy++) {
      const w = Math.floor(Math.sqrt(r * r - dy * dy));
      ctx.fillRect(Math.round(cx - w), Math.round(cy + dy), w * 2 + 1, 1);
    }
  };

  // Filled rectangle drawn straight onto the game canvas, snapped to pixels.
  const dot = (c, x, y, w, h) => {
    ctx.fillStyle = c;
    ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  };

  // Tiny pixel sprites for the creatures and vehicles in the scenes. Each
  // string is one row of pixels, each letter a colour from INK, "." is clear.
  const INK = {
    k: "#14101f", w: "#ffffff", s: "#9aa0b4", d: "#5a5a6e", r: "#e8403c", o: "#ff8a2a", y: "#ffd23a",
    b: "#3c8cff", n: "#7a4a28", t: "#d09a60", p: "#ff8ac0", g: "#3ad35a", e: "#1e6e3a", c: "#7ae8ff",
    v: "#8a5ad8", m: "#4a2a18",
  };
  const spr = (rows, x, y, flip) => {
    x = Math.round(x);
    y = Math.round(y);
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++)
        if (row[i] !== ".") dot(INK[row[i]], x + (flip ? row.length - 1 - i : i), y + j, 1, 1);
    });
  };

  // Pick one of two animation frames, swapping n times a second.
  const fr = (t, n) => ((t * n) | 0) % 2;

  // A tiny 5x5 heart, used for lives in the top bar.
  const heart = (x, y, c) => {
    dot(c, x, y + 1, 5, 2);
    dot(c, x, y, 2, 1);
    dot(c, x + 3, y, 2, 1);
    dot(c, x + 1, y + 3, 3, 1);
    dot(c, x + 2, y + 4, 1, 1);
  };

  // How far through the current wave the player is, from 0 to 1.
  // This drives the scenes that change as you play.
  function pfrac() {
    if (S.state === "title" || S.state === "boot") return 0;
    if (S.state === "clear") return 1;
    return Math.max(0, Math.min(1, S.goal ? S.prog / S.goal : 0));
  }

  // Choose this wave's scene, paint it, and scatter its particles.
  function buildBg() {
    S.theme = (S.level - 1 + S.bgOff) % TH.length;
    const T = TH[S.theme];
    g.clearRect(0, 0, W, H);
    T.draw(rng(T.seed * 977 + 13));
    // The monitor bezel glows softly in the scene's accent colour.
    document.documentElement.style.setProperty("--glow", rgb(T.acc).join(", "));
    S.parts = Array.from({ length: T.n }, () => ({
      x: Math.random() * W,
      y: T.part === "sand" ? 200 + Math.random() * 120 : Math.random() * H,
      ph: Math.random() * 6.28,
      s: 0.5 + Math.random(),
    }));
  }

  // Move and draw the scene's particles; each particle type moves its own way.
  function drawParts(dt) {
    const T = TH[S.theme],
      t = now / 1000,
      lim = T.calm ? Math.ceil(S.parts.length * (1 - 0.85 * pfrac())) : S.parts.length;
    for (let pi = 0; pi < lim; pi++) {
      const p = S.parts[pi];
      switch (T.part) {
        case "twinkle": {
          const v = Math.sin(t * 2 * p.s + p.ph),
            x = p.x | 0,
            y = (p.y * 0.7) | 0;
          if (v > 0.2) {
            ctx.fillStyle = "#fff";
            ctx.fillRect(x, y, 1, 1);
            if (v > 0.93) {
              ctx.fillRect(x - 1, y, 3, 1);
              ctx.fillRect(x, y - 1, 1, 3);
            }
          }
          break;
        }
        case "rain":
          p.y += 230 * dt * p.s;
          p.x -= 50 * dt;
          if (p.y > H) {
            p.y = -4;
            p.x = Math.random() * W * 1.3;
          }
          ctx.fillStyle = "rgba(150,180,255,.55)";
          ctx.fillRect(p.x | 0, p.y | 0, 1, 3);
          ctx.fillRect((p.x | 0) - 1, (p.y | 0) + 3, 1, 2);
          break;
        case "snow":
          p.y += 18 * dt * p.s;
          p.x += Math.sin(t + p.ph) * 8 * dt;
          if (p.y > H) p.y = -2;
          ctx.fillStyle = "#e8fbff";
          ctx.fillRect(p.x | 0, p.y | 0, p.s > 1 ? 2 : 1, p.s > 1 ? 2 : 1);
          break;
        case "ember":
          p.y -= 28 * dt * p.s;
          p.x += Math.sin(t * 2 + p.ph) * 10 * dt;
          if (p.y < 0) {
            p.y = H;
            p.x = Math.random() * W;
          }
          ctx.fillStyle = p.s > 1 ? "#ffd040" : "#ff5a10";
          ctx.fillRect(p.x | 0, p.y | 0, 1, 1);
          break;
        case "bubble": {
          p.y -= 22 * dt * p.s;
          p.x += Math.sin(t * 3 + p.ph) * 6 * dt;
          if (p.y < 0) {
            p.y = H;
            p.x = Math.random() * W;
          }
          const x = p.x | 0,
            y = p.y | 0;
          ctx.fillStyle = "rgba(180,240,255,.7)";
          ctx.fillRect(x + 1, y, 1, 1);
          ctx.fillRect(x, y + 1, 1, 1);
          ctx.fillRect(x + 2, y + 1, 1, 1);
          ctx.fillRect(x + 1, y + 2, 1, 1);
          break;
        }
        case "sand":
          p.x += 80 * dt * p.s;
          if (p.x > W) {
            p.x = -2;
            p.y = 200 + Math.random() * 120;
          }
          ctx.fillStyle = "rgba(255,240,192,.7)";
          ctx.fillRect(p.x | 0, p.y | 0, 2, 1);
          break;
        case "leaf": {
          p.y += 20 * dt * p.s;
          p.x += Math.sin(t * 2 + p.ph) * 20 * dt;
          if (p.y > H) {
            p.y = -2;
            p.x = Math.random() * W;
          }
          ctx.fillStyle = ["#d8501a", "#f08a20", "#ffd040"][((p.ph * 10) | 0) % 3];
          const fl = Math.sin(t * 5 + p.ph) > 0;
          ctx.fillRect(p.x | 0, p.y | 0, fl ? 2 : 1, fl ? 1 : 2);
          break;
        }
        case "confetti": {
          p.y += 24 * dt * p.s;
          p.x += Math.sin(t * 3 + p.ph) * 12 * dt;
          if (p.y > H) {
            p.y = -2;
            p.x = Math.random() * W;
          }
          ctx.fillStyle = COLS[((p.ph * 10) | 0) % 7];
          ctx.fillRect(p.x | 0, p.y | 0, 2, 2);
          break;
        }
        case "bat": {
          p.x += 26 * dt * p.s;
          if (p.x > W + 6) {
            p.x = -6;
            p.y = Math.random() * H;
          }
          const x = p.x | 0,
            y = (20 + p.y * 0.4 + Math.sin(t * 2 + p.ph) * 6) | 0,
            up = Math.sin(t * 14 + p.ph) > 0;
          ctx.fillStyle = "#000";
          ctx.fillRect(x, y, 2, 2);
          ctx.fillRect(x - 3, y + (up ? -1 : 1), 3, 1);
          ctx.fillRect(x + 2, y + (up ? -1 : 1), 3, 1);
          break;
        }
        case "cloud": {
          p.x += 5 * dt * p.s;
          if (p.x > W + 20) p.x = -30;
          const x = p.x | 0,
            y = (30 + p.y * 0.25) | 0;
          ctx.fillStyle = "rgba(255,255,255,.85)";
          ctx.fillRect(x, y, 22, 4);
          ctx.fillRect(x + 4, y - 3, 10, 3);
          ctx.fillRect(x + 12, y - 2, 6, 2);
          break;
        }
      }
    }
  }

  // ======================================================================
  // 5. SOUND AND MUSIC
  // Nothing is recorded: every note is synthesised live. Pulse waves give
  // the classic chip sound, triangle waves the bass, white noise the drums.
  // Browsers only allow sound after the first tap, which is why the game
  // opens with TAP TO LOAD.
  // ======================================================================
  // The audio system, music and effects volume controls, a noise sample,
  // two pulse-wave shapes, and the music scheduler's position.
  let ac = null,
    mGain,
    sGain,
    nBuf,
    P25,
    P12,
    P50,
    mTimer = null,
    nextT = 0,
    step = 0;

  // Build a pulse wave with the given duty cycle (0.5 = square wave).
  // Thinner pulses (12.5%, 25%) give the nasal 8-bit tone.
  function pw(du) {
    const n = 48,
      re = new Float32Array(n),
      im = new Float32Array(n);
    for (let k = 1; k < n; k++) re[k] = (2 * Math.sin(k * Math.PI * du)) / (k * Math.PI);
    return ac.createPeriodicWave(re, im);
  }

  // Create the audio system on the first tap (browsers require a tap first).
  function initAudio() {
    const A = window.AudioContext || window.webkitAudioContext;
    if (!A) return;
    try {
      ac = new A();
    } catch (e) {
      return;
    }
    const m = ac.createGain();
    m.gain.value = 0.6;
    m.connect(ac.destination);
    mGain = ac.createGain();
    mGain.gain.value = musicOn ? 0.3 : 0;
    mGain.connect(m);
    sGain = ac.createGain();
    sGain.gain.value = 0.5;
    sGain.connect(m);
    nBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = nBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    P25 = pw(0.25);
    P12 = pw(0.125);
    P50 = pw(0.5);
  }

  // MIDI note number to frequency in Hz (note 69 = A = 440Hz).
  const mf = (m) => 440 * Math.pow(2, (m - 69) / 12);

  // Play one note.
  //   w    waveform        f    frequency (Hz)    t    start time
  //   dur  length (s)      v    volume            dst  music or effects channel
  //   f2   optional pitch to slide to             vib  add vibrato (long notes)
  function tone(w, f, t, dur, v, dst, f2, vib) {
    const o = ac.createOscillator(),
      gn = ac.createGain();
    if (typeof w === "string") o.type = w;
    else o.setPeriodicWave(w);
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    if (vib) {
      const l = ac.createOscillator(),
        lg = ac.createGain();
      l.frequency.value = 6;
      lg.gain.setValueAtTime(0, t);
      lg.gain.linearRampToValueAtTime(f * 0.008, t + dur * 0.6);
      l.connect(lg);
      lg.connect(o.frequency);
      l.start(t);
      l.stop(t + dur + 0.05);
    }
    gn.gain.setValueAtTime(0.0001, t);
    gn.gain.exponentialRampToValueAtTime(v, t + 0.006);
    gn.gain.setValueAtTime(v, t + dur * 0.75);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(gn);
    gn.connect(dst);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  // Play a burst of filtered white noise: drums, crashes, tape hiss.
  function noise(t, dur, v, hp, dst) {
    const s = ac.createBufferSource(),
      f = ac.createBiquadFilter(),
      gn = ac.createGain();
    s.buffer = nBuf;
    f.type = "highpass";
    f.frequency.value = hp;
    gn.gain.setValueAtTime(v, t);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(gn);
    gn.connect(dst);
    s.start(t);
    s.stop(t + dur + 0.02);
  }

  // THE MUSIC
  // Songs are 8 bars of 16 steps. Each melody note is
  //   [step within the bar (0-15), MIDI note number, length in steps]
  //
  // Main game melody, over the chords Am  F  C  G  Am  F  C  E.
  const MEL = [
    [
      [0, 76, 2],
      [2, 81, 2],
      [4, 79, 2],
      [6, 76, 2],
      [8, 72, 2],
      [10, 74, 2],
      [12, 76, 4],
    ],
    [
      [0, 77, 2],
      [2, 76, 2],
      [4, 74, 2],
      [6, 72, 2],
      [8, 74, 4],
      [12, 69, 4],
    ],
    [
      [0, 72, 2],
      [2, 76, 2],
      [4, 79, 2],
      [6, 84, 2],
      [8, 83, 2],
      [10, 79, 2],
      [12, 76, 4],
    ],
    [
      [0, 74, 2],
      [2, 76, 1],
      [3, 74, 1],
      [4, 71, 2],
      [6, 67, 2],
      [8, 71, 2],
      [10, 74, 2],
      [12, 79, 4],
    ],
    [
      [0, 81, 3],
      [3, 81, 1],
      [4, 79, 2],
      [6, 81, 2],
      [8, 84, 4],
      [12, 83, 2],
      [14, 81, 2],
    ],
    [
      [0, 79, 3],
      [3, 77, 1],
      [4, 76, 2],
      [6, 77, 2],
      [8, 81, 4],
      [12, 77, 4],
    ],
    [
      [0, 79, 3],
      [3, 79, 1],
      [4, 76, 2],
      [6, 79, 2],
      [8, 84, 2],
      [10, 83, 2],
      [12, 79, 2],
      [14, 76, 2],
    ],
    [
      [0, 74, 2],
      [2, 71, 2],
      [4, 74, 2],
      [6, 79, 2],
      [8, 80, 4],
      [12, 76, 4],
    ],
  ];

  // Alternative, bouncier melody over the same chords (used on even waves).
  const MEL2 = [
    [
      [0, 69, 1],
      [1, 72, 1],
      [2, 76, 2],
      [4, 76, 1],
      [6, 74, 1],
      [7, 76, 3],
      [10, 79, 2],
      [12, 76, 2],
      [14, 74, 2],
    ],
    [
      [0, 72, 3],
      [3, 69, 1],
      [4, 72, 2],
      [6, 77, 2],
      [8, 76, 3],
      [11, 74, 1],
      [12, 72, 4],
    ],
    [
      [0, 67, 1],
      [1, 72, 1],
      [2, 76, 2],
      [4, 79, 1],
      [6, 79, 1],
      [7, 81, 3],
      [10, 79, 2],
      [12, 76, 4],
    ],
    [
      [0, 74, 2],
      [2, 79, 2],
      [4, 83, 2],
      [6, 81, 2],
      [8, 79, 3],
      [11, 74, 1],
      [12, 71, 4],
    ],
    [
      [0, 81, 1],
      [1, 84, 1],
      [2, 88, 2],
      [4, 84, 2],
      [6, 81, 2],
      [8, 76, 2],
      [10, 79, 2],
      [12, 81, 4],
    ],
    [
      [0, 77, 1],
      [1, 81, 1],
      [2, 84, 2],
      [4, 81, 2],
      [6, 77, 2],
      [8, 76, 2],
      [10, 77, 2],
      [12, 72, 4],
    ],
    [
      [0, 76, 2],
      [2, 79, 1],
      [3, 84, 3],
      [6, 83, 2],
      [8, 79, 2],
      [10, 76, 2],
      [12, 79, 2],
      [14, 84, 2],
    ],
    [
      [0, 83, 3],
      [3, 80, 1],
      [4, 76, 2],
      [6, 80, 2],
      [8, 83, 4],
      [12, 88, 2],
      [14, 83, 2],
    ],
  ];

  // Title screen melody in C major, over C  G  Am  F.
  const TMEL = [
    [
      [0, 72, 2],
      [2, 72, 1],
      [3, 76, 1],
      [4, 79, 2],
      [6, 76, 2],
      [8, 84, 3],
      [11, 83, 1],
      [12, 79, 4],
    ],
    [
      [0, 74, 2],
      [2, 74, 1],
      [3, 79, 1],
      [4, 83, 2],
      [6, 79, 2],
      [8, 86, 3],
      [11, 84, 1],
      [12, 83, 4],
    ],
    [
      [0, 81, 2],
      [2, 79, 2],
      [4, 76, 2],
      [6, 72, 2],
      [8, 76, 2],
      [10, 79, 2],
      [12, 81, 4],
    ],
    [
      [0, 77, 2],
      [2, 76, 2],
      [4, 74, 2],
      [6, 72, 2],
      [8, 74, 4],
      [12, 79, 4],
    ],
    [
      [0, 72, 2],
      [2, 72, 1],
      [3, 76, 1],
      [4, 79, 2],
      [6, 76, 2],
      [8, 84, 3],
      [11, 83, 1],
      [12, 79, 4],
    ],
    [
      [0, 74, 2],
      [2, 74, 1],
      [3, 79, 1],
      [4, 83, 2],
      [6, 79, 2],
      [8, 86, 3],
      [11, 84, 1],
      [12, 83, 4],
    ],
    [
      [0, 81, 2],
      [2, 84, 2],
      [4, 81, 2],
      [6, 77, 2],
      [8, 76, 2],
      [10, 77, 2],
      [12, 81, 4],
    ],
    [
      [0, 79, 2],
      [2, 83, 2],
      [4, 86, 2],
      [6, 83, 2],
      [8, 86, 2],
      [10, 83, 2],
      [12, 79, 2],
      [14, 74, 2],
    ],
  ];

  // Game bass notes (GB) and chord notes for the arpeggios (GC), one per bar.
  const GB = [45, 41, 48, 43, 45, 41, 48, 40],
    GC = [
      [57, 60, 64],
      [53, 57, 60],
      [55, 60, 64],
      [55, 59, 62],
      [57, 60, 64],
      [53, 57, 60],
      [55, 60, 64],
      [56, 59, 64],
    ];

  // The title tune: its bass, chords, melody and speed, plus
  //   bs bass style, as arpeggio pattern, ds drum pattern,
  //   lw lead sound, echo = repeat the melody quietly like a delay pedal.
  const TITLE = {
    id: "title",
    bass: [48, 43, 45, 41, 48, 43, 41, 43],
    ch: [
      [60, 64, 67],
      [59, 62, 67],
      [57, 60, 64],
      [57, 60, 65],
      [60, 64, 67],
      [59, 62, 67],
      [57, 60, 65],
      [59, 62, 67],
    ],
    mel: TMEL,
    tempo: 150,
    tr: 0,
    bs: 3,
    as: 2,
    ds: 1,
    lw: 0,
    echo: true,
  };

  // Key change for each wave (in semitones), arpeggio patterns, and a
  // cache so each wave's song is only built once.
  const TR = [0, 2, -3, 5, 0, 3, -2, 4],
    ARPS = [
      [0, 1, 2],
      [2, 1, 0],
      [0, 1, 2, 1],
      [0, 2, 1, 2],
    ],
    songs = {};

  // Choose what to play: silence during start-up, the title tune on the
  // title screen, a faster title tune in bonus rounds, otherwise a version of
  // the game tune whose melody, bass, drums and sound change every wave.
  function curSong() {
    if (S.state === "boot") return null;
    if (S.state === "title") return TITLE;
    const L = S.level;
    if (S.wtype === "bonus" && S.state !== "over" && S.state !== "entry")
      return (
        songs["b" + L] ||
        (songs["b" + L] = Object.assign({}, TITLE, { id: "b" + L, tempo: 170, tr: TR[(L - 1) % 8] }))
      );
    if (songs[L]) return songs[L];
    const v = L - 1;
    return (songs[L] = {
      id: "g" + L,
      bass: GB,
      ch: GC,
      mel: v % 2 ? MEL2 : MEL,
      tempo: Math.min(176, 132 + v * 4),
      tr: TR[v % 8],
      bs: Math.floor(v / 2) % 3,
      as: v % 4,
      ds: Math.floor(v / 3) % 3,
      lw: Math.floor(v / 2) % 3,
      echo: v % 3 === 2,
    });
  }

  // Play one 16th-note step of a song: bass, arpeggio, melody, then drums.
  function playStep(sg, s, t, sp) {
    const b = s >> 4,
      st = s & 15,
      tr = sg.tr,
      rt = sg.bass[b] + tr;
    if (sg.bs === 0) {
      if (st % 2 === 0) tone("triangle", mf(rt + (st % 4 ? 12 : 0)), t, sp * 1.7, 0.42, mGain);
    } else if (sg.bs === 1) {
      const k = st % 4;
      if (k !== 1) tone("triangle", mf(rt + (k ? 12 : 0)), t, sp * 0.9, 0.42, mGain);
    } else if (sg.bs === 2) {
      if (st % 4 === 0) tone("triangle", mf(rt + [0, 7, 12, 7][st >> 2]), t, sp * 3.5, 0.42, mGain);
    } else if (st % 2 === 0)
      tone("triangle", mf(rt + [0, 12, 7, 12][(st >> 1) % 4]), t, sp * 1.6, 0.42, mGain);
    const ap = ARPS[sg.as];
    tone(P12, mf(sg.ch[b][ap[st % ap.length]] + 12 + tr), t, sp * 0.8, 0.05, mGain);
    const lw = [P25, P50, P12][sg.lw];
    for (const e of sg.mel[b])
      if (e[0] === st) {
        tone(lw, mf(e[1] + tr), t, e[2] * sp * 0.92, 0.15, mGain, 0, e[2] >= 3);
        if (sg.echo) tone(lw, mf(e[1] + tr), t + sp * 3, e[2] * sp * 0.8, 0.05, mGain);
      }
    const kick = () => tone("sine", 150, t, 0.13, 0.7, mGain, 40),
      snare = (v) => noise(t, 0.12, v, 1800, mGain),
      hat = (d, v) => noise(t, d, v, 7000, mGain);
    if (sg.ds === 0) {
      if (st === 0 || st === 8 || (b & 1 && st === 14)) kick();
      if (st === 4 || st === 12) snare(0.25);
      else if (st % 2 === 0) hat(0.03, 0.06);
    } else if (sg.ds === 1) {
      if (st % 4 === 0) kick();
      if (st === 4 || st === 12) snare(0.25);
      if (st % 4 === 2) hat(0.09, 0.08);
      else hat(0.02, 0.03);
    } else {
      if (st === 0 || st === 6 || st === 10) kick();
      if (st === 4 || st === 12) snare(0.25);
      else if (st === 15) snare(0.08);
      hat(0.02, 0.035);
    }
  }

  // The scheduler. Every 25ms it queues the notes due in the next 150ms,
  // which keeps the rhythm tight even if the page briefly stutters.
  let playing = "";
  function seqTick() {
    if (!ac || ac.state !== "running") return;
    const sg = curSong();
    if (!sg) {
      playing = "";
      nextT = ac.currentTime + 0.05;
      return;
    }
    if (sg.id !== playing) {
      playing = sg.id;
      step = 0;
      nextT = Math.max(nextT, ac.currentTime + 0.05);
    }
    const sp = 60 / sg.tempo / 4;
    if (nextT < ac.currentTime - 0.2) nextT = ac.currentTime + 0.05;
    while (nextT < ac.currentTime + 0.15) {
      playStep(sg, step, nextT, sp);
      nextT += sp;
      step = (step + 1) % 128;
    }
  }

  // Start the scheduler (only once).
  function startMusic() {
    if (!ac || mTimer) return;
    nextT = ac.currentTime + 0.08;
    mTimer = setInterval(seqTick, 25);
  }

  // Run a sound effect only when audio is up and running.
  const sf = (fn) => {
    if (ac && ac.state === "running") fn(ac.currentTime);
  };

  // Sound effects.
  const SFX = {
    catch: () => sf((t) => tone("square", 660, t, 0.07, 0.25, sGain, 1320)),
    drop: () => sf((t) => tone("square", 520, t, 0.12, 0.22, sGain, 160)),
    buzz: () => sf((t) => tone("square", 110, t, 0.12, 0.2, sGain)),
    toss: () => sf((t) => tone("square", 300, t, 0.1, 0.2, sGain, 1000)),
    miss: () =>
      sf((t) => {
        noise(t, 0.35, 0.5, 150, sGain);
        tone("sawtooth", 220, t, 0.35, 0.18, sGain, 40);
      }),
    match: (ch) =>
      sf((t) =>
        [0, 4, 7, 12, 16].forEach((n, i) => tone(P25, mf(72 + n + ch * 3), t + i * 0.045, 0.1, 0.25, sGain)),
      ),
    clear: () =>
      sf((t) =>
        [72, 76, 79, 84, 79, 84, 88].forEach((n, i) =>
          tone(P25, mf(n), t + i * 0.1, i === 6 ? 0.5 : 0.12, 0.25, sGain),
        ),
      ),
    zap: () =>
      sf((t) => {
        for (let i = 0; i < 12; i++) tone("square", mf(60 + i * 3), t + i * 0.03, 0.05, 0.18, sGain);
        noise(t, 0.45, 0.3, 700, sGain);
      }),
    over: () =>
      sf((t) => [72, 67, 64, 60, 55].forEach((n, i) => tone(P25, mf(n), t + i * 0.16, 0.18, 0.25, sGain))),
  };

  // The AA Software ident: tape-loading chirps, then a jingle with two
  // punchy hits for the two A's.
  function identAudio() {
    if (!ac) return;
    ac.resume();
    const t0 = ac.currentTime + 0.06;
    for (let i = 0; i < 36; i++) {
      const t = t0 + i * 0.042;
      tone("square", [420, 840, 1260, 630, 980][(Math.random() * 5) | 0], t, 0.04, 0.05, sGain);
      if (i % 3 === 0) noise(t, 0.03, 0.05, 3000, sGain);
    }
    const t = t0 + 1.6;
    [64, 68, 71, 76, 80, 83, 88, 92].forEach((n, i) => tone(P12, mf(n), t + i * 0.045, 0.09, 0.12, sGain));
    const L = [
      [0.45, 76, 0.14],
      [0.62, 76, 0.14],
      [0.95, 83, 0.12],
      [1.1, 81, 0.12],
      [1.25, 80, 0.12],
      [1.4, 83, 0.7],
    ];
    L.forEach(([d, n, len]) => {
      tone(P25, mf(n), t + d, len, 0.22, sGain, 0, len > 0.3);
      tone(P25, mf(n), t + d + 0.18, len * 0.8, 0.06, sGain);
    });
    [
      [0.45, 40, 0.14],
      [0.62, 40, 0.14],
      [0.95, 45, 0.12],
      [1.1, 47, 0.12],
      [1.25, 44, 0.12],
      [1.4, 40, 0.7],
    ].forEach(([d, n, len]) => tone("triangle", mf(n), t + d, len, 0.45, sGain));
    [
      [0.45, 52, 56, 59],
      [1.4, 64, 68, 71],
    ].forEach(([d, ...ns]) => ns.forEach((n) => tone(P50, mf(n), t + d, d > 1 ? 0.7 : 0.12, 0.06, sGain)));
    [0.45, 0.62, 0.95, 1.4].forEach((d) => tone("sine", 150, t + d, 0.13, 0.6, sGain, 40));
    [1.1, 1.17, 1.25, 1.32].forEach((d) => noise(t + d, 0.06, 0.2, 1800, sGain));
    noise(t + 1.4, 0.9, 0.25, 5000, sGain);
  }

  // Called on every tap: creates or resumes audio so sound can play.
  function unlock() {
    if (!ac) {
      initAudio();
      startMusic();
    } else if (ac.state === "suspended" && S.state !== "pause") ac.resume();
  }

  // ======================================================================
  // 6. GAME RULES
  // ======================================================================
  // Set up a new wave: tile speed, number of colours, wave type and goal,
  // lives, an empty bin and the next scene.
  function startLevel() {
    const L = S.level;
    // Pace: tiles speed up steadily for the first 8 waves, then more gently,
    // so there is time to enjoy all the scenes. Top speed arrives at wave 22.
    const quick = Math.min(L - 1, 7),
      slow = Math.max(0, L - 8);
    S.stepMs = Math.max(180, 560 - quick * 30 - slow * 12);
    S.spawnMs = Math.max(1000, 2900 - quick * 160 - slow * 56);
    S.ncol = Math.min(7, 3 + Math.ceil(L / 2));
    S.wtype = WT[(L - 1) % WT.length];
    S.goal = {
      lines: Math.min(12, 2 + L),
      diag: Math.min(4, 1 + Math.floor(L / 6)),
      score: Math.min(9000, 1000 + L * 400),
      catch: Math.min(44, 12 + L * 2),
      rows: Math.min(8, 1 + Math.floor(L / 2)),
      big: Math.min(3, 1 + Math.floor(L / 10)),
      survive: Math.min(75, 40 + L * 2),
      bonus: 40,
      clearbin: 0,
    }[S.wtype];
    S.prog = 0;
    S.timer = S.goal;
    if (S.wtype === "bonus") S.ncol = 3;
    // Score waves pick a gold colour: lines of that colour score triple.
    S.gold = S.wtype === "score" ? (Math.random() * S.ncol) | 0 : -1;
    S.maxDrops = 3 + Math.floor((L - 1) / 3);
    S.grid = [[], [], [], [], []];
    S.stack = [];
    S.tiles = [];
    S.fallers = [];
    S.ghosts = [];
    S.beams = [];
    S.slide = [[], [], [], [], []];
    S.land = null;
    S.drops = 0;
    S.spawnT = 600;
    if (S.wtype === "clearbin") prefill();
    buildBg();
    S.state = "intro";
    S.stateT = 0;
  }

  // The order of wave types; the cycle repeats every 16 waves.
  //   lines    match a number of lines        catch    catch a number of tiles
  //   score    reach a points target          rows     make across lines
  //   diag     make diagonal lines            big      make lines of 4 or more
  //   survive  last until the clock runs out  clearbin clear a pre-filled bin
  //   bonus    clock runs, misses cost nothing, every catch scores
  const WT = [
    "lines",
    "lines",
    "catch",
    "lines",
    "score",
    "rows",
    "diag",
    "bonus",
    "lines",
    "clearbin",
    "big",
    "survive",
    "lines",
    "score",
    "diag",
    "bonus",
  ];

  // For clear-the-bin waves: fill the bin with random tiles that don't
  // already make a line. The goal is to clear all of them.
  function prefill() {
    const n = Math.min(14, 7 + Math.floor(S.level / 2));
    for (let a = 0; a < 80; a++) {
      S.grid = [[], [], [], [], []];
      for (let i = 0; i < n; i++) {
        const ok = [0, 1, 2, 3, 4].filter((c) => S.grid[c].length < 3);
        S.grid[ok[(Math.random() * ok.length) | 0]].push((Math.random() * S.ncol) | 0);
      }
      if (!findLines().lines.length) break;
    }
    S.goal = S.grid.reduce((a, c) => a + c.length, 0);
  }

  // Survive and bonus waves run against a clock.
  const timed = () => S.wtype === "survive" || S.wtype === "bonus";

  // Words describing this wave's goal, for the intro banner.
  function goalText() {
    const g = S.goal,
      pl = g > 1 ? "S" : "";
    return {
      rows: "MAKE " + g + " ACROSS LINE" + pl,
      big: "MAKE " + g + " LINE" + pl + " OF 4+",
      survive: "SURVIVE " + g + " SECONDS",
      clearbin: "CLEAR ALL " + g + " TILES",
      bonus: "NO LIVES LOST. GO!",
      lines: "MATCH " + S.goal + " LINES",
      diag: "MAKE " + S.goal + " DIAGONAL" + (S.goal > 1 ? "S" : ""),
      score: "SCORE " + S.goal + " PTS",
      catch: "CATCH " + S.goal + " TILES",
    }[S.wtype];
  }

  // Progress shown in the top bar, e.g. LINES 2/5 or TIME 32.
  function progText() {
    const p = Math.min(S.prog, S.goal);
    if (timed()) return "TIME " + Math.ceil(S.timer);
    return S.wtype === "score"
      ? "NEED " + (S.goal - p)
      : { lines: "LINES ", diag: "DIAG ", catch: "CATCH ", rows: "ACROSS ", big: "BIG ", clearbin: "CLEAR " }[
          S.wtype
        ] +
          p +
          "/" +
          S.goal;
  }

  // End the wave once its goal is met (timed waves end when the clock does).
  function checkGoal() {
    if (S.state === "play" && !timed() && S.prog >= S.goal) levelClear();
  }

  // Add points (these also count towards score waves).
  function addPts(p) {
    S.score += p;
    if (S.wtype === "score") S.prog += p;
  }

  // Start a fresh game from wave 1.
  function newGame() {
    S.level = 1;
    S.score = 0;
    S.lane = 2;
    startLevel();
  }

  // Send a new tile down a lane that isn't busy at the top. About 1 in 12
  // is a flashing wild tile (never more than one in play at once).
  function spawn() {
    const busy = new Set(S.tiles.filter((t) => t.t < 0.3).map((t) => t.lane)),
      free = [0, 1, 2, 3, 4].filter((l) => !busy.has(l));
    if (!free.length) return;
    const bomb = !S.tiles.some((t) => t.col === 7) && !S.stack.includes(7) && Math.random() < 0.08;
    S.tiles.push({
      lane: free[(Math.random() * free.length) | 0],
      col: bomb ? 7 : (Math.random() * S.ncol) | 0,
      t: 0,
      acc: 0,
    });
  }

  // Throw out sparkle particles from a point.
  function burst(x, y, col, n) {
    for (let i = 0; i < n; i++)
      S.fx.push({
        x,
        y,
        vx: (Math.random() - 0.5) * 130,
        vy: 20 - Math.random() * 150,
        life: 0.4 + Math.random() * 0.4,
        col: col === 7 ? (Math.random() * 7) | 0 : col,
      });
  }

  // Can the paddle catch this tile? Includes a short grace period when the
  // paddle has only just left the lane, matching what the player sees.
  function canCatch(tl) {
    return S.stack.length < 5 && (tl.lane === S.lane || (tl.lane === S.prevLane && now - S.laneT < 150));
  }

  // A tile has reached the bottom of the ramp. Catch it now, or let it
  // hang for a moment in case the paddle arrives a split second late.
  function arrive(tl) {
    if (S.state !== "play") {
      tl.dead = true;
      return;
    }
    if (canCatch(tl)) {
      tl.dead = true;
      catchT(tl);
    } else tl.hang = 0.15;
  }

  // Add a caught tile to the paddle.
  function catchT(tl) {
    S.stack.push(tl.col);
    SFX.catch();
    S.dip = 0.14;
    if (S.wtype === "bonus") addPts(50);
    burst(S.px + 15, PY - S.stack.length * 6, tl.col, 4);
    if (S.wtype === "catch") {
      S.prog++;
      checkGoal();
    }
  }

  // A tile was missed. Costs a life, except for wild tiles and bonus rounds.
  // Says PADDLE FULL! when the paddle was underneath but already held 5.
  function missT(tl) {
    if (S.state !== "play") return;
    const full = tl.lane === S.lane && S.stack.length >= 5;
    if (tl.col === 7) {
      S.debris.push({ x: 15 + tl.lane * 30 + 1, y: RB - 4, vy: -50, col: 7 });
      S.pops.push({ x: 15 + tl.lane * 30 + 15, y: RB - 10, s: "LOST IT", c: "#fff", life: 1 });
    } else if (S.wtype === "bonus") {
      S.debris.push({ x: 15 + tl.lane * 30 + 1, y: RB - 4, vy: -50, col: tl.col });
      S.pops.push({ x: 15 + tl.lane * 30 + 15, y: RB - 10, s: "MISS", c: "#b8b0d0", life: 0.8 });
      SFX.buzz();
    } else {
      S.drops++;
      S.debris.push({ x: 15 + tl.lane * 30 + 1, y: RB - 4, vy: -50, col: tl.col });
      SFX.miss();
      S.shake = 0.25;
      S.flash = 0.25;
      S.pops.push({
        x: full ? 90 : 15 + tl.lane * 30 + 15,
        y: RB - 10,
        s: full ? "PADDLE FULL!" : "MISS",
        c: "#ff6060",
        life: 1.2,
      });
      if (S.drops >= S.maxDrops) gameOver();
    }
  }

  // Number of tiles in a bin column, including any still falling into it.
  function colH(c) {
    return S.grid[c].length + S.fallers.filter((f) => f.c === c).length;
  }

  // Move the paddle to a lane, remembering the old one for the grace period.
  function setLane(l) {
    if (l !== S.lane) {
      S.prevLane = S.lane;
      S.laneT = now;
      S.lane = l;
    }
  }

  // Move the paddle one lane left (-1) or right (+1).
  function move(d) {
    setLane(Math.max(0, Math.min(4, S.lane + d)));
  }

  // Drop the paddle's top tile into the bin column below.
  // A wild tile can always be dropped, even onto a full column.
  function drop() {
    if (S.state !== "play") return;
    if (!S.stack.length || (S.stack[S.stack.length - 1] !== 7 && colH(S.lane) >= 5)) {
      SFX.buzz();
      return;
    }
    S.fallers.push({ c: S.lane, col: S.stack.pop(), y: PY, vy: 60 });
    SFX.drop();
  }

  // Throw the paddle's top tile back up the ramp.
  function toss() {
    if (S.state !== "play" || !S.stack.length) return;
    S.tiles.push({ lane: S.lane, col: S.stack.pop(), t: 0.3, acc: 0 });
    SFX.toss();
  }

  // Screen y of a bin row (row 0 is the bottom).
  const rowY = (r) => BY + (4 - r) * CH + 1;

  // Find every run of 3 or more same-coloured tiles across (h), down (v)
  // or diagonally (d). Returns the lines and a grid marking cells to clear.
  function findLines() {
    const at = (c, r) => (c >= 0 && c < 5 && r >= 0 && r < 5 ? S.grid[c][r] : undefined),
      mark = [[], [], [], [], []],
      lines = [];
    const dirs = [
      [1, 0, "h"],
      [0, 1, "v"],
      [1, 1, "d"],
      [1, -1, "d"],
    ];
    for (let c = 0; c < 5; c++)
      for (let r = 0; r < 5; r++) {
        const v = at(c, r);
        if (v == null) continue;
        for (const [dc, dr, k] of dirs) {
          if (at(c - dc, r - dr) === v) continue;
          let n = 1;
          while (at(c + dc * n, r + dr * n) === v) n++;
          if (n >= 3) {
            lines.push({ k, n, c, r, d: [dc, dr] });
            for (let i = 0; i < n; i++) mark[c + dc * i][r + dr * i] = 1;
          }
        }
      }
    return { lines, mark };
  }

  // Leave a flashing, shrinking copy of a bin tile where it was cleared.
  function ghost(c, r) {
    S.ghosts.push({ x: 15 + c * 30 + 1, y: rowY(r), col: S.grid[c][r], life: 0.32 });
  }

  // Clear every line, score it, let tiles settle, then repeat for chain
  // reactions. Also counts progress towards the current wave's goal.
  function resolve() {
    let chain = 0;
    for (;;) {
      const { lines, mark } = findLines();
      if (!lines.length) break;
      chain++;
      let pts = 0;
      // Base points: down 100, across 250, diagonal 500, more for longer
      // lines and chain reactions. Gold-colour lines score triple.
      for (const l of lines)
        pts += { h: 250, v: 100, d: 500 }[l.k] * (l.n - 2) * chain * (S.grid[l.c][l.r] === S.gold ? 3 : 1);
      if (lines.some((l) => S.grid[l.c][l.r] === S.gold))
        S.pops.push({ x: 90, y: BY - 44, s: "GOLD x3!", c: "#ffd23a", life: 1.2 });
      addPts(pts);
      if (S.wildRes && chain === 1 && ["lines", "rows", "diag", "big"].includes(S.wtype)) S.prog += 1;
      else if (S.wtype === "lines") S.prog += lines.length;
      else if (S.wtype === "diag") S.prog += lines.filter((l) => l.k === "d").length;
      else if (S.wtype === "rows") S.prog += lines.filter((l) => l.k === "h").length;
      else if (S.wtype === "big") S.prog += lines.filter((l) => l.n >= 4).length;
      else if (S.wtype === "clearbin") for (const m of mark) S.prog += m.filter(Boolean).length;
      for (let c = 0; c < 5; c++)
        for (let r = 0; r < 5; r++) if (mark[c][r]) {
            burst(15 + c * 30 + 15, rowY(r) + 10, S.grid[c][r], 9);
            ghost(c, r);
          }
      for (const l of lines) {
        const [dc, dr] = l.d;
        S.beams.push({
          x: 30 + l.c * 30,
          y: rowY(l.r) + 10,
          x2: 30 + (l.c + dc * (l.n - 1)) * 30,
          y2: rowY(l.r + dr * (l.n - 1)) + 10,
          life: 0.3,
        });
      }
      const l0 = lines[0];
      S.pops.push({ x: 15 + l0.c * 30 + 15, y: rowY(l0.r), s: "+" + pts, c: "#ffd23a", life: 1.2 });
      if (lines.some((l) => l.k === "d"))
        S.pops.push({ x: 90, y: BY - 14, s: "DIAGONAL!", c: "#c45cff", life: 1.2 });
      if (chain > 1) S.pops.push({ x: 90, y: BY - 24, s: "CHAIN x" + chain, c: "#3ad35a", life: 1.2 });
      // Tiles above a cleared one are drawn sliding down into their new slot.
      for (let c = 0; c < 5; c++) {
        let gone = 0;
        const sl = [];
        S.grid[c].forEach((v, r) => {
          if (mark[c][r]) gone++;
          else sl.push((S.slide[c][r] || 0) + gone * CH);
        });
        S.slide[c] = sl;
        S.grid[c] = S.grid[c].filter((v, r) => !mark[c][r]);
      }
      S.slideT = 0.2;
      SFX.match(chain);
    }
    checkGoal();
  }

  // A wild tile has landed. Try each colour: if one completes a line through
  // this spot, become that colour and clear the line (counts as one
  // completion). Returns false if no colour works.
  function wild(c) {
    const r = S.grid[c].length;
    if (r >= 5) return false;
    let best = -1,
      bn = 0;
    for (let k = 0; k < 7; k++) {
      S.grid[c].push(k);
      const { mark } = findLines();
      S.grid[c].pop();
      if (mark[c][r]) {
        const n = mark.reduce((a, m) => a + m.filter(Boolean).length, 0);
        if (n > bn) {
          bn = n;
          best = k;
        }
      }
    }
    if (best < 0) return false;
    S.grid[c].push(best);
    S.wflash = 0.3;
    S.pops.push({ x: 90, y: BY - 34, s: "WILD!", c: "#fff", life: 1.3 });
    S.wildRes = true;
    resolve();
    S.wildRes = false;
    // Completing a line with a wild tile earns a 1,000 point bonus.
    addPts(1000);
    S.pops.push({ x: 90, y: BY - 54, s: "WILD BONUS +1000", c: "#fff", life: 1.4 });
    SFX.clear();
    checkGoal();
    return true;
  }

  // Clear a whole bin column (a wild tile that couldn't complete a line).
  function zap(c) {
    const n = S.grid[c].length,
      pts = n ? n * 200 : 100;
    for (let r = 0; r < n; r++) {
      burst(15 + c * 30 + 15, rowY(r) + 10, S.grid[c][r], 10);
      ghost(c, r);
    }
    S.beams.push({ x: 30 + c * 30, y: BY, x2: 30 + c * 30, y2: BY + CH * 5, life: 0.35 });
    S.grid[c] = [];
    S.slide[c] = [];
    addPts(pts);
    if (S.wtype === "clearbin") S.prog += n;
    S.wflash = 0.35;
    S.shake = 0.15;
    S.pops.push({ x: 90, y: BY - 14, s: n ? "COLUMN CLEAR!" : "ZAP!", c: "#fff", life: 1.3 });
    S.pops.push({ x: 15 + c * 30 + 15, y: BY + 40, s: "+" + pts, c: "#ffd23a", life: 1.2 });
    SFX.zap();
    checkGoal();
  }

  // Wave complete: bonus points for every unused life.
  function levelClear() {
    S.state = "clear";
    S.stateT = 0;
    S.fw = 0;
    S.bonus = (S.maxDrops - S.drops) * 1000 + S.level * 500;
    S.score += S.bonus;
    SFX.clear();
  }

  // Out of lives. Check whether the score makes the top 10.
  function gameOver() {
    S.state = "over";
    S.stateT = 0;
    S.qual = qualifies(S.score);
    S.newHi = S.score > hi;
    if (S.newHi) {
      hi = S.score;
      try {
        localStorage.setItem("tt_hi", hi);
      } catch (e) {}
    }
    SFX.over();
  }

  // Start entering initials for the high score table.
  function startEntry() {
    S.state = "entry";
    S.stateT = 0;
    S.ini = lastName.split("");
    S.pos = 0;
  }

  // Save the new high score, then show the table on the title screen.
  function saveEntry() {
    const n = S.ini.join("");
    lastName = n;
    table.push({ n, s: S.score, w: S.level });
    table.sort((a, b) => b.s - a.s);
    table = table.slice(0, 10);
    S.rank = table.findIndex((e) => e.n === n && e.s === S.score);
    hi = Math.max(hi, table[0].s);
    try {
      localStorage.setItem("tf_scores", JSON.stringify(table));
      localStorage.setItem("tf_name", n);
    } catch (e) {}
    S.state = "title";
    S.stateT = 9;
    S.level = 1;
    buildBg();
    SFX.clear();
  }

  // Initials controls: left/right change the letter, DROP moves on, TOSS goes back.
  function entryAct(a) {
    const i = ABC.indexOf(S.ini[S.pos]);
    if (a === "L") S.ini[S.pos] = ABC[(i + 25) % 26];
    else if (a === "R") S.ini[S.pos] = ABC[(i + 1) % 26];
    else if (a === "T") {
      if (S.pos > 0) S.pos--;
    } else {
      S.pos++;
      if (S.pos > 2) saveEntry();
    }
    SFX.catch();
  }

  // Pause and resume (the music pauses too).
  function pause() {
    if (S.state === "play" || S.state === "intro") {
      S.prev = S.state;
      S.state = "pause";
      if (ac) ac.suspend();
    }
  }
  function resume() {
    if (S.state !== "pause") return;
    S.state = S.prev;
    if (ac) ac.resume();
  }

  // Move the game forward by dt seconds. Runs every frame: effects, screen
  // changes, new tiles, tiles on the ramp, tiles falling into the bin, timers.
  function update(dt) {
    const ms = dt * 1000;
    S.stateT += dt;
    S.px += (15 + S.lane * 30 - S.px) * Math.min(1, dt * 22);
    S.shake = Math.max(0, S.shake - dt);
    S.flash = Math.max(0, S.flash - dt * 1.5);
    S.wflash = Math.max(0, (S.wflash || 0) - dt * 1.5);
    if (S.toast) {
      S.toast.t -= dt;
      if (S.toast.t <= 0) S.toast = null;
    }
    for (const f of S.fx) {
      f.vy += 300 * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.life -= dt;
    }
    S.fx = S.fx.filter((f) => f.life > 0);
    for (const q of [S.ghosts, S.beams]) for (const e of q) e.life -= dt;
    S.ghosts = S.ghosts.filter((e) => e.life > 0);
    S.beams = S.beams.filter((e) => e.life > 0);
    S.slideT = Math.max(0, S.slideT - dt);
    if (!S.slideT) S.slide = S.slide.map((a) => a.map((o) => Math.max(0, o - dt * 260)));
    if (S.land && (S.land.t -= dt) <= 0) S.land = null;
    S.dip = Math.max(0, S.dip - dt);
    S.shown = S.shown > S.score ? S.score : S.shown + (S.score - S.shown) * Math.min(1, dt * 10);
    if (S.score - S.shown < 5) S.shown = S.score;
    // Fireworks while the wave-clear banner is up.
    if (S.state === "clear" && S.fw < 6 && S.stateT > 0.15 + S.fw * 0.35) {
      burst(25 + Math.random() * 130, (S.fw % 2 ? 180 : 50) + Math.random() * 25, (S.fw * 2 + S.level) % 7, 22);
      S.fw++;
    }
    for (const p of S.pops) {
      p.max = p.max || p.life + dt;
      p.y -= 18 * dt;
      p.life -= dt;
    }
    S.pops = S.pops.filter((p) => p.life > 0);
    for (const d of S.debris) {
      d.vy += 600 * dt;
      d.y += d.vy * dt;
    }
    S.debris = S.debris.filter((d) => d.y < H);
    if (S.state === "boot" && !S.booted) S.stateT = 0;
    if (S.state === "boot" && S.stateT > 5) {
      S.state = "title";
      S.stateT = 0;
      S.armed = true;
    }
    if (S.state === "intro" && S.stateT > 3.2) {
      S.state = "play";
      S.stateT = 0;
    }
    if (S.state === "clear" && S.stateT > 3) {
      S.level++;
      startLevel();
    }
    if (S.state === "over" && S.qual && S.stateT > 2.2) startEntry();
    if (S.state !== "play") return;
    S.scroll = (S.scroll + (dt * 1000) / (S.stepMs * STEPS)) % 1;
    S.spawnT -= ms;
    if (S.spawnT <= 0) {
      spawn();
      S.spawnT =
        S.spawnMs *
        (S.wtype === "bonus" ? 0.45 : S.wtype === "survive" ? 0.8 : 1) *
        (0.75 + Math.random() * 0.5);
    }
    if (timed()) {
      S.timer -= dt;
      S.prog = S.goal - Math.max(0, S.timer);
      if (S.timer <= 0) {
        S.timer = 0;
        levelClear();
        return;
      }
    }
    for (const tl of S.tiles) {
      if (tl.dead) continue;
      if (tl.hang != null) {
        tl.hang -= dt;
        if (canCatch(tl)) {
          tl.dead = true;
          catchT(tl);
        } else if (tl.hang <= 0) {
          tl.dead = true;
          missT(tl);
        }
        continue;
      }
      tl.acc += ms;
      while (tl.acc >= S.stepMs && !tl.dead && tl.hang == null) {
        tl.acc -= S.stepMs;
        tl.t += 1 / STEPS;
        if (tl.t >= 1 - 1e-6) {
          tl.t = 1;
          tl.acc = 0;
          arrive(tl);
        }
      }
    }
    S.tiles = S.tiles.filter((t) => !t.dead);
    for (const f of S.fallers) {
      f.vy += 900 * dt;
      f.y += f.vy * dt;
      const ty = rowY(S.grid[f.c].length);
      const ty2 = rowY(Math.min(4, S.grid[f.c].length));
      if (f.y >= (f.col === 7 ? ty2 : ty) && !f.dead) {
        f.dead = true;
        if (f.col === 7) {
          if (!wild(f.c)) zap(f.c);
          continue;
        }
        if (S.grid[f.c].length < 5) {
          S.grid[f.c].push(f.col);
          S.land = { c: f.c, r: S.grid[f.c].length - 1, t: 0.14 };
        }
        burst(15 + f.c * 30 + 15, ty + CH - 2, f.col, 3);
      }
    }
    if (S.fallers.some((f) => f.dead)) {
      S.fallers = S.fallers.filter((f) => !f.dead);
      resolve();
    }
  }

  // ======================================================================
  // 7. DRAWING EACH FRAME
  // ======================================================================
  // x position of lane edge e (0-5) at ramp position t (0 top, 1 bottom).
  // The ramp widens towards the bottom to give a sense of perspective.
  const ex = (e, t) => 90 + (e - 2.5) * (18 + 12 * t);

  // Fill a polygon on the game canvas.
  function poly(pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]);
    ctx.closePath();
    ctx.fill();
  }

  // Draw the playfield: ramp, tumbling tiles, bin, paddle, effects, top bar.
  function drawPlay() {
    const T = TH[S.theme];
    drawRamp(T);
    // Tiles on the ramp, each with a soft shadow on the belt below it.
    for (const tl of S.tiles) {
      const p = tl.acc / S.stepMs,
        tt = Math.min(1, tl.t + p / STEPS),
        lw = 18 + 12 * tt,
        cx = 90 + (tl.lane - 2) * lw,
        y = RT + tt * (RB - RT),
        bh = 5 + tt * 7,
        c = Math.cos(p * Math.PI),
        hh = Math.max(1, bh * Math.abs(c));
      ctx.globalAlpha = 0.45;
      dot("#000000", cx - lw / 2 + 3, y, lw - 4, 2 + (1 - Math.abs(c)) * 3);
      ctx.globalAlpha = 1;
      tile(cx - lw / 2 + 1.5, y - hh, lw - 3, hh, tl.col, c < 0);
    }
    drawBin(T);
    drawPaddle(T);
    for (const d of S.debris) tile(d.x, d.y, 28, 6, d.col);
    // Sparkles shrink and cool from white to the tile's colour.
    for (const f of S.fx) {
      const z = f.life > 0.45 ? 3 : f.life > 0.2 ? 2 : 1;
      dot(f.life > 0.6 ? "#ffffff" : f.life > 0.3 ? PAL[f.col].hi : PAL[f.col].b, f.x, f.y, z, z);
    }
    for (const p of S.pops) if (p.max) popTxt(p);
    drawHud(T);
  }

  // The conveyor ramp: a dark glass belt with moving bands, a spotlight on
  // the paddle's lane and side rails with lights that run with the belt.
  function drawRamp(T) {
    const quad = (a, b, t0, t1) =>
        poly([
          [ex(a, t0), RT + t0 * (RB - RT)],
          [ex(b, t0), RT + t0 * (RB - RT)],
          [ex(b, t1), RT + t1 * (RB - RT)],
          [ex(a, t1), RT + t1 * (RB - RT)],
        ]),
      fade = (a0, a1, c) => {
        const gr = ctx.createLinearGradient(0, RT, 0, RB),
          v = rgb(c).join(",");
        gr.addColorStop(0, "rgba(" + v + "," + a0 + ")");
        gr.addColorStop(1, "rgba(" + v + "," + a1 + ")");
        return gr;
      };
    ctx.fillStyle = fade(0.88, 0.72, "#080614");
    quad(0, 5, 0, 1);
    // Every other section of the belt is slightly lighter.
    ctx.fillStyle = fade(0.03, 0.12, HEX(T.acc));
    for (let k = 0; k < 10; k += 2) {
      const a = (k / 10 + S.scroll) % 1;
      quad(0, 5, a, Math.min(1, a + 0.1));
      if (a > 0.9) quad(0, 5, 0, a - 0.9);
    }
    // Spotlight on the current lane, following the paddle as it glides.
    const l = (S.px - 15) / 30;
    ctx.fillStyle = fade(0.05, 0.38, HEX(T.acc));
    quad(l, l + 1, 0, 1);
    ctx.strokeStyle = T.acc;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.3;
    for (let e = 1; e < 5; e++) {
      ctx.beginPath();
      ctx.moveTo(ex(e, 0), RT);
      ctx.lineTo(ex(e, 1), RB);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // Side rails.
    for (const sd of [0, 1])
      for (let y = RT; y < RB; y++) {
        const x = Math.round(ex(sd * 5, (y - RT) / (RB - RT))) + (sd ? 0 : -3);
        dot("#14101f", x, y, 3, 1);
        dot("#6a6484", x + (sd ? 2 : 0), y, 1, 1);
      }
    for (let k = 0; k < 10; k++) {
      const a = (k / 10 + S.scroll) % 1,
        y = RT + a * (RB - RT);
      for (const sd of [0, 1]) dot(k % 2 ? T.acc : "#5a5470", ex(sd * 5, a) + (sd ? 0 : -3), y, 3, 2);
    }
    // Lit bars at the top and bottom of the ramp.
    const x0 = Math.round(ex(0, 0)) - 4,
      w0 = Math.round(ex(5, 0) - ex(0, 0)) + 8;
    dot(T.acc, x0, RT - 3, w0, 2);
    dot("#14101f", x0, RT - 1, w0, 1);
    ctx.globalAlpha = 0.25;
    dot(T.acc, 12, RB - 2, 156, 6);
    ctx.globalAlpha = 1;
    dot(T.acc, 11, RB, 158, 2);
    ctx.globalAlpha = 0.6;
    dot("#ffffff", 11, RB, 158, 1);
    ctx.globalAlpha = 1;
  }

  // Scene accents are all '#rrggbb'; this guards against short forms.
  const HEX = (c) => (c.length === 7 ? c : "#ffffff");

  // The bin and everything in it.
  function drawBin(T) {
    const bh = CH * 5;
    dot("rgba(8,6,20,.82)", 14, BY - 1, 152, bh + 2);
    // Faint slots show where tiles will sit; the current lane is lit.
    for (let c = 0; c < 5; c++)
      for (let r = 0; r < 5; r++) {
        ctx.globalAlpha = c === S.lane ? 0.13 : 0.05;
        dot(T.acc, 17 + c * 30, rowY(r) + 1, 26, CH - 4);
      }
    // Frame: dark outer edge, accent line and bright corners.
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#14101f";
    ctx.strokeRect(11.5, BY - 3.5, 157, bh + 7);
    ctx.strokeStyle = T.acc;
    ctx.globalAlpha = 0.75;
    ctx.strokeRect(12.5, BY - 2.5, 155, bh + 5);
    ctx.globalAlpha = 1;
    for (const x of [12, 160]) for (const y of [BY - 3, BY + bh + 2]) dot("#ffffff", x, y, 8, 1);
    for (const x of [12, 167]) for (const y of [BY - 3, BY + bh - 5]) dot("#ffffff", x, y, 1, 8);
    ctx.save();
    ctx.beginPath();
    ctx.rect(13, 0, 154, BY + bh + 2);
    ctx.clip();
    for (let c = 0; c < 5; c++)
      for (let r = 0; r < S.grid[c].length; r++) {
        const sq = S.land && S.land.c === c && S.land.r === r ? Math.round(Math.sin((S.land.t / 0.14) * Math.PI) * 4) : 0;
        tile(15 + c * 30 + 1, rowY(r) + sq - (S.slide[c][r] || 0), 28, CH - 2 - sq, S.grid[c][r]);
      }
    // Cleared tiles flash white, then shrink away.
    for (const q of S.ghosts) {
      const k = q.life / 0.32,
        w = Math.round(28 * Math.min(1, k * 1.4)),
        h = Math.round((CH - 2) * Math.min(1, k * 1.4));
      dot(k > 0.65 ? "#ffffff" : PAL[q.col === 7 ? 6 : q.col].hi, q.x + (28 - w) / 2, q.y + (CH - 2 - h) / 2, w, h);
    }
    ctx.restore();
    // A streak of light through each completed line.
    for (const b of S.beams) {
      const n = Math.max(Math.abs(b.x2 - b.x), Math.abs(b.y2 - b.y)),
        z = Math.ceil(b.life * 14);
      ctx.globalAlpha = Math.min(1, b.life * 4);
      for (let i = 0; i <= n; i += 2)
        dot("#ffffff", b.x + ((b.x2 - b.x) * i) / n - z / 2, b.y + ((b.y2 - b.y) * i) / n - z / 2, z, z);
      ctx.globalAlpha = 1;
    }
    // Falling tiles leave a short trail of their own colour.
    for (const f of S.fallers) {
      const x = 15 + f.c * 30 + 1,
        c = PAL[f.col === 7 ? ((now / 90) | 0) % 7 : f.col].b;
      for (let i = 1; i < 4; i++) {
        ctx.globalAlpha = 0.32 - i * 0.08;
        dot(c, x + i * 2, f.y - i * 6, 28 - i * 4, 6);
      }
      ctx.globalAlpha = 1;
      tile(x, f.y, 28, CH - 2, f.col);
    }
  }

  // The paddle, the tiles it holds and the dotted aiming line below it.
  function drawPaddle(T) {
    const px = Math.round(S.px),
      y = PY + (S.dip > 0 ? Math.round(Math.sin((S.dip / 0.14) * Math.PI) * 2) : 0);
    ctx.globalAlpha = 0.6;
    for (let k = 0; k < 3; k++) dot(T.acc, px + 14, PY + 6 + ((k * 3 + now / 60) % 8), 2, 1);
    ctx.globalAlpha = 1;
    for (let i = 0; i < S.stack.length; i++) tile(px + 1, y - (i + 1) * 6, 28, 6, S.stack[i]);
    if (S.stack.length >= 5 && S.state === "play" && blink()) txt("FULL", px + 15, PY - 40, "#ff6060");
    // Glow, metal body, accent end caps and a pulsing gold core.
    ctx.globalAlpha = 0.22 + (S.dip > 0 ? 0.4 : 0);
    dot(T.acc, px - 2, y - 1, 34, 8);
    ctx.globalAlpha = 1;
    dot("#14101f", px - 1, y, 32, 6);
    dot("#b8b8cc", px, y, 30, 5);
    dot("#ffffff", px + 1, y, 28, 1);
    dot("#8a8aa4", px, y + 3, 30, 1);
    dot("#4a4a64", px, y + 4, 30, 1);
    for (const x of [px, px + 26]) {
      dot(T.acc, x, y + 1, 4, 3);
      dot("#ffffff", x + 1, y + 1, 2, 1);
    }
    dot("#5a3a00", px + 11, y + 1, 8, 3);
    dot(Math.sin(now / 200) > 0 ? "#ffe890" : "#ffd23a", px + 12, y + 1, 6, 3);
  }

  // The top bar: score, wave, lives, goal and a progress line.
  function drawHud(T) {
    dot("rgba(6,4,16,.8)", 0, 0, W, 30);
    txt(pad6(Math.round(S.shown)), 4, 4, "#ffffff", "left");
    txt("WAVE " + S.level, 90, 4, "#ffd23a");
    // One heart per life; lost lives turn dark.
    for (let i = 0; i < S.maxDrops; i++) heart(176 - (S.maxDrops - i) * 7, 5, i < S.drops ? "#3a3450" : "#ff4a5a");
    txt(progText(), 4, 17, "#9eefff", "left");
    // On score waves, show the gold colour next to the target.
    if (S.gold >= 0 && S.state !== "title") tile(84, 17, 12, 8, S.gold);
    txt("HI " + pad6(Math.max(hi, S.score)), 176, 17, "#b8b0d0", "right");
    dot("#2a2440", 0, 28, W, 2);
    const w = Math.round(W * pfrac());
    if (w) {
      dot(T.acc, 0, 28, w, 2);
      dot("#ffffff", w - 2, 28, 2, 2);
    }
  }

  // Dark panel behind on-screen messages, edged with lines of light that
  // sweep open. open is how long the panel has been up, in seconds.
  function banner(y, h, open) {
    const k = 1 - Math.pow(1 - Math.min(1, open / 0.35), 3),
      w = W * k,
      c = TH[S.theme].acc;
    dot("rgba(6,4,16,.82)", 0, y, W, h);
    if (w < 1) return;
    ctx.globalAlpha = 0.3;
    for (const yy of [y - 1, y + h - 2]) dot(c, 90 - w / 2, yy, w, 3);
    ctx.globalAlpha = 1;
    for (const yy of [y, y + h - 1]) {
      dot(c, 90 - w / 2, yy, w, 1);
      dot("#ffffff", 90 - w / 6, yy, w / 3, 1);
    }
  }

  // Alternates true/false about twice a second, for flashing text.
  const blink = () => Math.floor(now / 450) % 2 === 0;

  // Colours of the tape-loading stripes.
  const TAPE = ["#02140d", "#0b5a36", "#1fa060", "#5ee6a0", "#c8ffe0", "#08502e"];

  // Draw the AA Software emerald with its glow and sparkles.
  function gem(t) {
    const P = (c, pts) => {
      ctx.fillStyle = c;
      poly(pts);
    };
    ctx.globalAlpha = 0.25 + 0.1 * Math.sin(t * 4);
    ctx.fillStyle = "#1fa060";
    for (let r = 34; r > 24; r -= 4) {
      ctx.fillRect(90 - r, 92 - r * 0.75, r * 2, r * 1.5);
    }
    ctx.globalAlpha = 1;
    P("#03261a", [
      [74, 74],
      [106, 74],
      [114, 82],
      [114, 102],
      [106, 110],
      [74, 110],
      [66, 102],
      [66, 82],
    ]);
    P("#14a05a", [
      [75, 76],
      [105, 76],
      [112, 83],
      [112, 101],
      [105, 108],
      [75, 108],
      [68, 101],
      [68, 83],
    ]);
    P("#5ee6a0", [
      [75, 76],
      [105, 76],
      [99, 85],
      [81, 85],
    ]);
    P("#22b86a", [
      [68, 83],
      [68, 101],
      [78, 96],
      [78, 88],
    ]);
    P("#0c7a44", [
      [112, 83],
      [112, 101],
      [102, 96],
      [102, 88],
    ]);
    P("#08502e", [
      [75, 108],
      [105, 108],
      [99, 99],
      [81, 99],
    ]);
    P("#9cf6c8", [
      [81, 85],
      [99, 85],
      [102, 88],
      [102, 96],
      [99, 99],
      [81, 99],
      [78, 96],
      [78, 88],
    ]);
    ctx.fillStyle = "#e8fff2";
    ctx.fillRect(83, 87, 6, 1);
    ctx.fillRect(83, 88, 1, 4);
    const sp = (t * 1.3) % 2;
    if (sp < 0.5) {
      const s = Math.round(3 + sp * 6),
        x = 84,
        y = 86;
      ctx.fillStyle = "#fff";
      ctx.fillRect(x - s, y, s * 2 + 1, 1);
      ctx.fillRect(x, y - s, 1, s * 2 + 1);
    }
    const s2 = (t * 1.3 + 1) % 2;
    if (s2 < 0.4) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(106, 104, 5, 1);
      ctx.fillRect(108, 102, 1, 5);
    }
  }

  // Start-up sequence: TAP TO LOAD, tape-loading stripes, then the
  // AA Software Ltd logo reveal.
  function drawBoot() {
    const t = S.stateT;
    if (!S.booted) {
      ctx.fillStyle = "#02140d";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#04201a";
      for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1);
      txt("READY.", 8, 12, "#5ee6a0", "left");
      if (blink()) ctx.fillRect(8, 24, 8, 8);
      ctx.fillStyle = "#0b5a36";
      ctx.fillRect(40, 120, 100, 60);
      ctx.fillStyle = "#02140d";
      ctx.fillRect(46, 126, 88, 30);
      ctx.fillStyle = "#1fa060";
      ctx.fillRect(60, 136, 14, 12);
      ctx.fillRect(106, 136, 14, 12);
      ctx.fillStyle = "#5ee6a0";
      ctx.fillRect(66, 140, 2, 4);
      ctx.fillRect(112, 140, 2, 4);
      txt("TAP TO LOAD", 90, 206, blink() ? "#c8ffe0" : "#5ee6a0");
      txt("SOUND ON", 90, 226, "#2e7a56");
      return;
    }
    if (t < 1.6) {
      for (let y = 0; y < H;) {
        const h = (2 + Math.random() * 7) | 0;
        ctx.fillStyle = TAPE[(Math.random() * TAPE.length) | 0];
        ctx.fillRect(0, y, W, h);
        y += h;
      }
      ctx.fillStyle = "#02140d";
      ctx.fillRect(18, 120, 144, 64);
      ctx.fillStyle = "#1fa060";
      ctx.fillRect(18, 120, 144, 2);
      ctx.fillRect(18, 182, 144, 2);
      txt(t < 0.6 ? "SEARCHING" : "LOADING" + ".".repeat(1 + (Math.floor(t * 4) % 3)), 90, 136, "#5ee6a0");
      txt("TILEFALL 64", 90, 156, "#c8ffe0");
      return;
    }
    ctx.fillStyle = "#02140d";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#04201a";
    for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1);
    const rev = Math.min(H, ((t - 1.6) / 1.1) * H);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, rev);
    ctx.clip();
    gem(t);
    ctx.font = '24px "Press Start 2P", monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#03261a";
    ctx.fillText("AA", 93, 123);
    ctx.fillStyle = "#0b5a36";
    ctx.fillText("AA", 92, 122);
    ctx.fillStyle = "#5ee6a0";
    ctx.fillText("AA", 90, 120);
    ctx.fillStyle = "#c8ffe0";
    ctx.fillRect(66, 121, 48, 1);
    txt("SOFTWARE LTD", 90, 154, "#c8ffe0");
    ctx.fillStyle = "#1fa060";
    ctx.fillRect(14, 157, 24, 2);
    ctx.fillRect(142, 157, 24, 2);
    ctx.restore();
    if (rev < H) {
      ctx.fillStyle = "#9cf6c8";
      ctx.fillRect(0, Math.round(rev), W, 2);
    }
    if (t > 3) {
      ctx.globalAlpha = Math.min(1, (t - 3) / 0.5);
      txt("PRESENTS", 90, 186, "#7cf0b0");
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = "#0b3d2e";
    ctx.fillRect(30, 276, 120, 6);
    ctx.fillStyle = "#5ee6a0";
    ctx.fillRect(30, 276, Math.round(120 * Math.min(1, t / 5)), 6);
    if (t > 1) txt("TAP TO SKIP", 90, 296, "#2e7a56");
  }

  // 3x5 block letters for the Tilefall 64 logo (each row is 3 bits).
  const GL = {
    T: [7, 2, 2, 2, 2],
    I: [7, 2, 2, 2, 7],
    L: [4, 4, 4, 4, 7],
    E: [7, 4, 6, 4, 7],
    F: [7, 4, 6, 4, 4],
    A: [2, 5, 7, 5, 5],
    6: [7, 4, 7, 5, 7],
    4: [5, 5, 7, 1, 1],
  };

  // Draw a word in tile blocks that tumble in from above and stack up.
  function logo(word, x0, y0, bs, gap, cols, d0) {
    const t = S.stateT;
    [...word].forEach((ch, i) => {
      const g = GL[ch];
      for (let r = 0; r < 5; r++)
        for (let c = 0; c < 3; c++) {
          if (!((g[r] >> (2 - c)) & 1)) continue;
          const x = x0 + i * (bs * 3 + gap) + c * bs,
            ty = y0 + r * bs,
            p = Math.min(1, Math.max(0, (t - d0 - i * 0.08 - (4 - r) * 0.04) / 0.35));
          if (p <= 0) continue;
          const y = ty - (1 - p) * (1 - p) * 140;
          ctx.fillStyle = "rgba(0,0,0,.5)";
          ctx.fillRect(x + 2, Math.round(y) + 2, bs, bs);
          tile(x, y, bs, bs, cols[i % cols.length], p < 1 && p > 0.5);
          // A diagonal glint sweeps across the finished logo.
          if (p === 1 && Math.abs(x + y * 0.5 - (((t * 110) % 420) - 60)) < 7) {
            ctx.globalAlpha = 0.6;
            dot("#ffffff", x, y, bs, bs);
            ctx.globalAlpha = 1;
          }
        }
    });
  }

  // The title screen: logo, then instructions or the high score table.
  function drawTitle() {
    // Darker behind the logo, clearing towards the foot so the scene shows.
    const gr = ctx.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, "rgba(4,2,14,.6)");
    gr.addColorStop(0.7, "rgba(4,2,14,.35)");
    gr.addColorStop(1, "rgba(4,2,14,.1)");
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, W, H);
    logo("TILEFALL", 20, 24, 5, 3, [0, 3, 2, 1, 4, 5, 0, 3], 0.1);
    logo("64", 63, 54, 8, 6, [1, 2], 0.7);
    for (let i = 0; i < 5; i++) {
      const p = (now / 420 + i * 0.25) % 1,
        c = Math.cos(p * Math.PI),
        h = Math.max(1, 8 * Math.abs(c));
      tile(28 + i * 26, 106 - h / 2, 22, h, i, c < 0);
    }
    const ph = S.stateT % 15,
      acc = TH[S.theme].acc;
    // Panel behind the instructions or the high score table.
    dot("rgba(6,4,16,.72)", 6, 115, 168, 126);
    ctx.globalAlpha = 0.7;
    dot(acc, 7, 114, 166, 1);
    dot(acc, 7, 241, 166, 1);
    dot(acc, 5, 116, 1, 124);
    dot(acc, 174, 116, 1, 124);
    ctx.globalAlpha = 1;
    if (table.length && ph >= 9) {
      txt("HIGH SCORES", 90, 120, "#ffd23a");
      table
        .slice(0, 8)
        .forEach((e, i) =>
          txt(
            String(i + 1).padStart(2, " ") + " " + e.n + " " + pad6(e.s),
            90,
            136 + i * 12,
            i === S.rank && blink() ? "#ffd23a" : i === 0 ? "#fff" : "#c8c0e0",
          ),
        );
    } else {
      [
        "CATCH THE TILES,",
        "DROP THEM IN THE BIN.",
        "LINE UP 3 COLOURS",
        "ACROSS, DOWN OR",
        "DIAGONAL TO SCORE.",
      ].forEach((s, i) => txt(s, 90, 120 + i * 11, "#fff"));
      txt("FLASHING TILE: WILD!", 90, 178, ((now / 150) | 0) % 2 ? "#ffd23a" : "#fff");
      txt("OR CLEARS A COLUMN", 90, 189, "#ffd23a");
      ["TAP LANE: MOVE", "TAP AGAIN: DROP", "SWIPE UP: TOSS"].forEach((s, i) =>
        txt(s, 90, 204 + i * 11, "#9eefff"),
      );
    }
    // Start button with a gentle pulse.
    const lit = blink();
    dot("#5a3a00", 34, 249, 112, 19);
    dot(lit ? "#ffe070" : "#ffd23a", 34, 247, 112, 18);
    dot("#fff4c0", 35, 247, 110, 1);
    dot("#c8901a", 35, 264, 110, 1);
    ctx.font = '8px "Press Start 2P", monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#2a1a00";
    ctx.fillText(S.armed ? "TAP TO PLAY" : "TAP TO START", 91, 252);
    txt("HI " + pad6(hi), 90, 277, "#d8d0f0");
    txt("(C) 2026 AA SOFTWARE", 90, 300, "#5ee6a0");
  }

  // Draw one complete frame, including any message on top.
  function render(dt) {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
    if (S.state === "boot") {
      drawBoot();
      return;
    }
    ctx.save();
    if (S.shake > 0)
      ctx.translate(
        Math.round((Math.random() - 0.5) * S.shake * 12),
        Math.round((Math.random() - 0.5) * S.shake * 12),
      );
    ctx.drawImage(bgc, 0, 0);
    drawParts(dt);
    {
      const T = TH[S.theme];
      if (T.live) T.live(pfrac(), now / 1000);
    }
    if (S.state === "title") drawTitle();
    else {
      drawPlay();
      if (S.flash > 0) {
        ctx.fillStyle = "rgba(255,40,40," + S.flash.toFixed(2) + ")";
        ctx.fillRect(0, 0, W, H);
      }
      if (S.wflash > 0) {
        ctx.fillStyle = "rgba(255,255,255," + S.wflash.toFixed(2) + ")";
        ctx.fillRect(0, 0, W, H);
      }
      const T = TH[S.theme];
      if (S.state === "intro") {
        banner(72, 112, S.stateT);
        txt(S.wtype === "bonus" ? "BONUS!" : "WAVE " + S.level, 90, 80, "#ffd23a", "center", 16);
        txt(T.name, 90, 102, T.acc);
        txt(goalText(), 90, 118, "#fff");
        if (S.gold >= 0) {
          tile(50, 130, 14, 9, S.gold);
          txt("SCORES X3", 70, 131, "#ffd23a", "left");
        }
        if (S.stateT > 0.6) {
          ctx.globalAlpha = Math.min(1, (S.stateT - 0.6) * 2);
          txt(T.th[0], 90, 144, "#c8c0e0");
          txt(T.th[1], 90, 156, "#c8c0e0");
          ctx.globalAlpha = 1;
        }
      }
      if (S.state === "clear") {
        banner(80, 78, S.stateT);
        txt("WAVE " + S.level, 90, 88, "#fff");
        txt("CLEAR!", 90, 102, "#3ad35a", "center", 16);
        txt("BONUS " + S.bonus, 90, 128, "#ffd23a");
      }
      if (S.state === "over") {
        banner(70, 110, S.stateT);
        txt("GAME", 90, 80, "#e8403c", "center", 16);
        txt("OVER", 90, 100, "#e8403c", "center", 16);
        txt("SCORE " + pad6(S.score), 90, 126, "#fff");
        if (S.newHi) txt("NEW HIGH SCORE!", 90, 142, "#ffd23a");
        if (S.stateT > 1 && blink())
          txt(S.qual ? "TAP TO SAVE SCORE" : "TAP TO CONTINUE", 90, 160, "#9eefff");
      }
      if (S.state === "entry") {
        banner(60, 170, S.stateT);
        txt("NEW HIGH SCORE!", 90, 70, "#ffd23a");
        txt(pad6(S.score), 90, 86, "#fff");
        txt("ENTER YOUR NAME", 90, 106, "#9eefff");
        for (let i = 0; i < 3; i++) {
          const x = 58 + i * 32;
          txt(S.ini[i], x, 130, i === S.pos ? "#fff" : "#5ee6a0", "center", 16);
          if (i === S.pos && blink()) {
            ctx.fillStyle = "#ffd23a";
            ctx.fillRect(x - 9, 150, 18, 3);
          }
        }
        txt("< > CHANGE", 90, 170, "#b8b0d0");
        txt("DROP = NEXT", 90, 184, "#b8b0d0");
        txt("TOSS = BACK", 90, 198, "#b8b0d0");
        txt("TAP TO CONFIRM", 90, 214, "#ffd23a");
      }
      if (S.state === "pause") {
        banner(100, 56, 1);
        txt("PAUSED", 90, 110, "#ffffff", "center", 16);
        txt("TAP TO RESUME", 90, 134, "#9eefff");
      }
    }
    if (S.toast) txt(S.toast.s, 90, S.state === "title" ? 8 : 40, "#fff");
    ctx.restore();
  }

  // The main loop: update, then draw, about 60 times a second.
  let last = performance.now();
  function loop(t) {
    now = t;
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    if (S.state !== "pause") update(dt);
    render(S.state === "pause" ? 0 : dt);
    requestAnimationFrame(loop);
  }

  // ======================================================================
  // 8. CONTROLS, SHARING AND SCREEN LAYOUT
  // ======================================================================
  // Handle a game action for whatever screen is showing.
  //   L / R move, D drop, T toss, tap = start or continue.
  function act(a) {
    if (S.state === "boot") {
      if (!S.booted) {
        S.booted = true;
        S.stateT = 0;
        identAudio();
        return;
      }
      if (S.stateT > 1) {
        S.state = "title";
        S.stateT = 0;
        S.armed = true;
      }
      return;
    }
    if (S.state === "title") {
      if (!S.armed) {
        S.armed = true;
        return;
      }
      newGame();
      return;
    }
    if (S.state === "over") {
      if (S.stateT < 1) return;
      if (S.qual) {
        startEntry();
        return;
      }
      S.state = "title";
      S.stateT = 0;
      S.level = 1;
      buildBg();
      return;
    }
    if (S.state === "entry") {
      entryAct(a);
      return;
    }
    if (S.state === "pause") {
      resume();
      return;
    }
    if (S.state === "clear") return;
    if (a === "L") move(-1);
    else if (a === "R") move(1);
    else if (a === "D") drop();
    else if (a === "T") toss();
  }

  // Button handler that fires on touch-down for an instant response.
  const on = (id, f) =>
    document.getElementById(id).addEventListener("pointerdown", (e) => {
      e.preventDefault();
      unlock();
      f();
    });
  on("bL", () => act("L"));
  on("bR", () => act("R"));
  on("bDrop", () => act("D"));
  on("bToss", () => act("T"));

  // Header buttons: music on/off, change scene, pause.
  const bMus = document.getElementById("bMus"),
    bPause = document.getElementById("bPause");
  const musLabel = () => {
    bMus.textContent = musicOn ? "MUSIC ON" : "MUSIC OFF";
  };
  musLabel();
  on("bMus", () => {
    musicOn = !musicOn;
    musLabel();
    try {
      localStorage.setItem("tt_mus", musicOn ? "1" : "0");
    } catch (e) {}
    if (mGain) mGain.gain.setTargetAtTime(musicOn ? 0.3 : 0, ac.currentTime, 0.02);
  });
  on("bBg", () => {
    S.bgOff++;
    buildBg();
    S.toast = { s: TH[S.theme].name, t: 1.5 };
  });
  on("bPause", () => {
    if (S.state === "pause") resume();
    else pause();
    bPause.textContent = S.state === "pause" ? "PLAY" : "PAUSE";
  });

  // SHARING
  // The link to share: the page's own address when it's hosted (GitHub,
  // your website), or the claude.ai link when it's running inside Claude.
  const ART_URL = "https://claude.ai/artifact/APjsP2pG7mSFFf8iwyZbGp";
  const inFrame = (() => {
    try {
      return window.top !== window;
    } catch (e) {
      return true;
    }
  })();
  // Inside the Android app (Capacitor) the page address is a private
  // https://localhost one, so the app shares its Google Play page instead.
  const PLAY_URL = "https://play.google.com/store/apps/details?id=uk.aasoftware.tilefall64";
  const NATIVE = (() => {
    try {
      return !!(window.Capacitor && window.Capacitor.isNativePlatform());
    } catch (e) {
      return false;
    }
  })();
  const nativeShare = () => (NATIVE && window.Capacitor.Plugins && window.Capacitor.Plugins.Share) || null;
  const shareUrl = () =>
    NATIVE
      ? PLAY_URL
      : inFrame || !/^https?:$/.test(location.protocol)
      ? ART_URL
      : location.href.split("#")[0];

  // The share panel: QR code, copy link, send, install.
  const $ = (id) => document.getElementById(id),
    shareEl = $("share"),
    bSend = $("bSend"),
    bCopy = $("bCopy");
  $("bShare").addEventListener("click", () => {
    pause();
    bPause.textContent = S.state === "pause" ? "PLAY" : "PAUSE";
    const u = shareUrl();
    $("surl").textContent = u;
    try {
      const q = qrcode(0, "M");
      q.addData(u);
      q.make();
      $("qr").innerHTML = q.createSvgTag(4, 2);
      $("qr").hidden = false;
    } catch (e) {
      $("qr").hidden = true;
    }
    bSend.hidden = !(nativeShare() || (navigator.share && !inFrame));
    bCopy.textContent = "COPY LINK";
    bInstall.hidden = NATIVE || standalone();
    itext.hidden = true;
    shareEl.hidden = false;
    bCopy.focus();
  });

  // Copy the link; if the clipboard is blocked, select the text instead.
  bCopy.addEventListener("click", () => {
    const u = shareUrl();
    const sel = () => {
      const r = document.createRange();
      r.selectNodeContents($("surl"));
      const w = getSelection();
      w.removeAllRanges();
      w.addRange(r);
      bCopy.textContent = "SELECTED";
    };
    try {
      navigator.clipboard.writeText(u).then(() => {
        bCopy.textContent = "COPIED!";
      }, sel);
    } catch (e) {
      sel();
    }
  });

  // Open the phone's own share sheet (WhatsApp, Messages, email...).
  bSend.addEventListener("click", () => {
    const ns = nativeShare();
    if (ns) {
      ns.share({ title: "Tilefall 64", text: "Play Tilefall 64 by AA Software Ltd!", url: shareUrl() }).catch(() => {});
      return;
    }
    try {
      navigator
        .share({ title: "Tilefall 64", text: "Play Tilefall 64 by AA Software Ltd!", url: shareUrl() })
        .catch(() => {});
    } catch (e) {}
  });

  // INSTALLING
  // Android/Chrome lets us show its install prompt from our own button.
  // iPhone needs Share > Add to Home Screen, so we explain that instead.
  let dip = null;
  addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    dip = e;
  });

  // Is the game already running as an installed app?
  const standalone = () => {
    try {
      return (
        matchMedia("(display-mode: standalone)").matches ||
        matchMedia("(display-mode: fullscreen)").matches ||
        navigator.standalone === true
      );
    } catch (e) {
      return false;
    }
  };
  const bInstall = $("bInstall"),
    itext = $("itext");
  bInstall.addEventListener("click", () => {
    if (dip) {
      dip.prompt();
      dip.userChoice &&
        dip.userChoice.then(() => {
          dip = null;
        });
      return;
    }
    const ios =
      /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    itext.textContent =
      (inFrame ? "OPEN THE LINK IN " + (ios ? "SAFARI" : "CHROME") + " FIRST. THEN " : "") +
      (ios
        ? "TAP THE SHARE ICON, THEN ADD TO HOME SCREEN."
        : "TAP THE BROWSER MENU, THEN INSTALL APP OR ADD TO HOME SCREEN.");
    itext.hidden = false;
  });
  $("bClose").addEventListener("click", () => {
    shareEl.hidden = true;
  });

  // Escape closes the share panel.
  addEventListener("keydown", (e) => {
    if (e.key === "Escape") shareEl.hidden = true;
  });

  // TOUCH CONTROLS ON THE GAME SCREEN
  // Tap a lane to move there, tap the same lane again to drop,
  // swipe up to toss, swipe left/right to move one lane.
  let ps = null;
  cv.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    unlock();
    ps = { x: e.clientX, y: e.clientY };
  });
  cv.addEventListener("pointerup", (e) => {
    if (!ps) return;
    const dx = e.clientX - ps.x,
      dy = e.clientY - ps.y;
    ps = null;
    if (S.state === "entry") {
      if (Math.abs(dx) > 25 && Math.abs(dx) > Math.abs(dy)) act(dx < 0 ? "L" : "R");
      else if (dy < -30) act("R");
      else if (dy > 30) act("L");
      else act("D");
      return;
    }
    if (S.state !== "play" && S.state !== "intro") {
      act("tap");
      bPause.textContent = "PAUSE";
      return;
    }
    if (dy < -30 && Math.abs(dy) > Math.abs(dx)) {
      act("T");
      return;
    }
    if (Math.abs(dx) > 25 && Math.abs(dx) > Math.abs(dy)) {
      act(dx < 0 ? "L" : "R");
      return;
    }
    const r = cv.getBoundingClientRect(),
      ix = ((e.clientX - r.left) / r.width) * W,
      l = Math.max(0, Math.min(4, Math.floor((ix - 15) / 30)));
    if (l === S.lane) act("D");
    else setLane(l);
  });

  // Keyboard controls: arrows move, Space/Down drop, Up toss, P pause,
  // letters type initials.
  addEventListener("keydown", (e) => {
    const k = { ArrowLeft: "L", ArrowRight: "R", ArrowDown: "D", " ": "D", ArrowUp: "T", Enter: "tap" }[
      e.key
    ];
    if (S.state === "entry" && /^[a-z]$/i.test(e.key)) {
      S.ini[S.pos] = e.key.toUpperCase();
      act("D");
      return;
    }
    if (S.state === "entry" && e.key === "Backspace") {
      act("T");
      return;
    }
    if (e.key === "p" || e.key === "P") {
      if (S.state === "pause") resume();
      else pause();
      return;
    }
    if (k) {
      e.preventDefault();
      unlock();
      act(k);
    }
  });

  // Pause automatically if the player switches to another app.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      pause();
      bPause.textContent = "PLAY";
    }
  });

  // Scale the 180x320 canvas to fit the screen, in whole or half steps
  // where possible so the pixels stay crisp.
  const scr = document.getElementById("screen"),
    wrap = document.getElementById("wrap");
  function fit() {
    const r = scr.getBoundingClientRect();
    let s = Math.min(r.width / W, r.height / H);
    if (s >= 2) s = Math.floor(s * 4) / 4;
    s = Math.max(0.5, s);
    wrap.style.width = Math.floor(W * s) + "px";
    wrap.style.height = Math.floor(H * s) + "px";
  }
  const ro = new ResizeObserver(fit);
  ro.observe(scr);
  fit();
  ctx.imageSmoothingEnabled = false;
  buildBg();
  if (document.fonts && document.fonts.load) document.fonts.load('8px "Press Start 2P"').catch(() => {});
  // Start the game loop.
  requestAnimationFrame(loop);
}
