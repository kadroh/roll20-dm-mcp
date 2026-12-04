// Drawn fallback art for map objects, used wherever no prop pack covers a kind. Each function gets a
// piece (a rectangle of one or more same-tile cells, in pixels) and a context with the cell size,
// textures, the map's style and a seeded random stream, and returns SVG.
//   piece: { X, Y, W, H (pixels), cx, cy (centre), w, h (cells), along (long axis runs east-west) }
//   ctx:   { c, tex(key, rotate?) -> fill url, grad(colors) -> radial fill url, rand(), style, wallSide }
const f1 = n => Number(n.toFixed(1));
const circle = (x, y, r, attrs) => `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r)}" ${attrs}/>`;
const rect = (x, y, w, h, attrs) => `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}" ${attrs}/>`;
const line = (x1, y1, x2, y2, attrs) => `<path d="M${f1(x1)} ${f1(y1)}L${f1(x2)} ${f1(y2)}" ${attrs}/>`;
const tinted = (x, y, w, h, fill, tint, opacity, rx = 0) => rect(x, y, w, h, `rx="${rx}" fill="${fill}"`) + rect(x, y, w, h, `rx="${rx}" fill="${tint}" opacity="${opacity}"`);
const OUTLINE = 'stroke="#1c140c" stroke-width="3"';

// A canopy of overlapping lobes, shaded with the family's colours.
function canopy(cx, cy, r, colors, ctx, lobes = 7) {
  const fill = ctx.grad(colors);
  let out = circle(cx, cy, r, `fill="${colors[2]}"`);
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * Math.PI * 2 + ctx.rand() * 0.6, d = r * (0.42 + ctx.rand() * 0.15);
    out += circle(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * (0.5 + ctx.rand() * 0.15), `fill="${fill}" stroke="${colors[2]}" stroke-width="2"`);
  }
  out += circle(cx - r * 0.1, cy - r * 0.1, r * 0.55, `fill="${fill}"`);
  for (let i = 0; i < 5; i++) out += circle(cx + (ctx.rand() - 0.6) * r, cy + (ctx.rand() - 0.6) * r, r * 0.12, `fill="${colors[0]}" opacity="0.55"`);
  return out;
}

export const DRAW = {
  T(p, ctx) {
    const { c, style } = ctx, r = c * (0.8 + ctx.rand() * 0.2), [light, mid, dark] = style.treeColors;
    const { cx, cy } = p;
    switch (style.treeShape) {
      case 'bare': {
        let out = circle(cx, cy, c * 0.16, `fill="${mid}" stroke="${dark}" stroke-width="2"`);
        for (let i = 0; i < 7; i++) {
          const a = ctx.rand() * Math.PI * 2, len = r * (0.6 + ctx.rand() * 0.4), mx = cx + Math.cos(a + 0.3) * len * 0.5, my = cy + Math.sin(a + 0.3) * len * 0.5;
          out += `<path d="M${f1(cx)} ${f1(cy)}Q${f1(mx)} ${f1(my)} ${f1(cx + Math.cos(a) * len)} ${f1(cy + Math.sin(a) * len)}" stroke="${dark}" stroke-width="${f1(3 + ctx.rand() * 3)}" fill="none" stroke-linecap="round"/>`;
        }
        if (style.biome === 'winter') for (let i = 0; i < 9; i++) out += circle(cx + (ctx.rand() - 0.5) * r * 1.4, cy + (ctx.rand() - 0.5) * r * 1.4, c * 0.07, 'fill="#f4f8fb" opacity="0.9"');
        return out;
      }
      case 'palm': {
        let out = '';
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * 360 + ctx.rand() * 20;
          out += `<ellipse cx="${f1(cx + r * 0.45)}" cy="${f1(cy)}" rx="${f1(r * 0.5)}" ry="${f1(r * 0.13)}" fill="${i % 2 ? mid : light}" stroke="${dark}" stroke-width="2" transform="rotate(${f1(a)} ${f1(cx)} ${f1(cy)})"/>`;
        }
        return out + circle(cx, cy, c * 0.12, `fill="#6b4a2a" stroke="${dark}" stroke-width="2"`);
      }
      case 'pine': {
        let out = '';
        for (let k = 0; k < 3; k++) {
          const rr = r * (1 - k * 0.28), n = 9;
          const pts = Array.from({ length: n * 2 }, (_, i) => {
            const a = (i / (n * 2)) * Math.PI * 2 + k * 0.3, d = i % 2 ? rr * 0.62 : rr;
            return `${f1(cx + Math.cos(a) * d)},${f1(cy + Math.sin(a) * d)}`;
          }).join(' ');
          out += `<polygon points="${pts}" fill="${[dark, mid, light][k]}" stroke="${dark}" stroke-width="2" stroke-linejoin="round"/>`;
        }
        return out;
      }
      case 'mushroom': {
        let out = circle(cx, cy, r * 0.75, `fill="${ctx.grad(style.treeColors)}" stroke="${dark}" stroke-width="3"`);
        for (let i = 0; i < 6; i++) out += circle(cx + (ctx.rand() - 0.5) * r, cy + (ctx.rand() - 0.5) * r, r * (0.06 + ctx.rand() * 0.06), `fill="${light}" opacity="0.8"`);
        return out + circle(cx, cy, r * 0.75, `fill="none" stroke="${light}" stroke-width="2" opacity="0.4"`);
      }
      case 'droop': {
        let out = canopy(cx, cy, r, style.treeColors, ctx, 8);
        for (let i = 0; i < 10; i++) {
          const a = ctx.rand() * Math.PI * 2, d = r * (0.3 + ctx.rand() * 0.6);
          out += line(cx + Math.cos(a) * d, cy + Math.sin(a) * d, cx + Math.cos(a) * d, cy + Math.sin(a) * d + r * 0.35, `stroke="${dark}" stroke-width="2" opacity="0.6"`);
        }
        return out;
      }
      default: return canopy(cx, cy, r, style.treeColors, ctx);
    }
  },
  b(p, ctx) {
    const [light, mid, dark] = ctx.style.treeShape === 'bare' || ctx.style.treeShape === 'mushroom' ? ['#8a9a5a', '#5c6b3a', '#343e20'] : ctx.style.treeColors;
    return canopy(p.cx, p.cy, ctx.c * 0.45, [light, mid, dark], ctx, 5);
  },
  R(p, ctx) {
    const pts = Array.from({ length: 10 }, (_, k) => {
      const a = (k / 10) * Math.PI * 2, r = ctx.c * (0.33 + ctx.rand() * 0.12);
      return `${f1(p.cx + Math.cos(a) * r)},${f1(p.cy + Math.sin(a) * r)}`;
    }).join(' ');
    return `<polygon points="${pts}" fill="${ctx.tex('boulder')}" stroke="#1d1f1a" stroke-width="3" stroke-linejoin="round"/><polygon points="${pts}" fill="#000" opacity="0.12"/>`;
  },
  k(p, ctx) {
    const r = ctx.c * 0.38;
    return circle(p.cx, p.cy, r, `fill="${ctx.tex('boards')}" ${OUTLINE}`) + circle(p.cx, p.cy, r, `fill="${ctx.style.woodHue}" opacity="0.45"`)
      + circle(p.cx, p.cy, r * 0.82, 'fill="none" stroke="#5a5a5a" stroke-width="3"') + circle(p.cx, p.cy, r * 0.45, 'fill="none" stroke="#3a2614" stroke-width="2" opacity="0.7"')
      + circle(p.cx - r * 0.3, p.cy - r * 0.3, r * 0.15, 'fill="#fff" opacity="0.15"');
  },
  x(p, ctx) {
    const i = ctx.c * 0.12, X = p.X + i, Y = p.Y + i, w = p.W - 2 * i, h = p.H - 2 * i;
    return tinted(X, Y, w, h, ctx.tex('floor'), '#8a5a2b', 0.35, 4) + rect(X, Y, w, h, `rx="4" fill="none" ${OUTLINE}`)
      + `<path d="M${f1(X + 4)} ${f1(Y + 4)}L${f1(X + w - 4)} ${f1(Y + h - 4)}M${f1(X + w - 4)} ${f1(Y + 4)}L${f1(X + 4)} ${f1(Y + h - 4)}" stroke="#3a2614" stroke-width="4" opacity="0.8"/>`
      + rect(X + 3, Y + 3, w - 6, h - 6, 'rx="3" fill="none" stroke="#3a2614" stroke-width="3" opacity="0.8"');
  },
  t(p, ctx) {
    const { c } = ctx, i = c * 0.12, X = p.X + i, Y = p.Y + i, w = p.W - 2 * i, h = p.H - 2 * i;
    let out = tinted(X, Y, w, h, ctx.tex(p.along ? 'boards' : 'boardsV'), ctx.style.woodHue, 0.4, 7) + rect(X, Y, w, h, `rx="7" fill="none" ${OUTLINE}`)
      + line(X + 6, Y + 4, X + w - 6, Y + 4, 'stroke="#fff" stroke-opacity="0.2" stroke-width="2"');
    // A few things on the table: mugs, a plate, a candle.
    const items = 1 + Math.floor(ctx.rand() * (p.w * p.h + 1));
    for (let n = 0; n < items; n++) {
      const x = X + w * (0.2 + ctx.rand() * 0.6), y = Y + h * (0.2 + ctx.rand() * 0.6), kind = ctx.rand();
      out += kind < 0.45 ? circle(x, y, c * 0.07, 'fill="#c9c2b0" stroke="#4a3a2a" stroke-width="2"') + circle(x, y, c * 0.04, 'fill="#6a3a1a"')
        : kind < 0.8 ? circle(x, y, c * 0.11, 'fill="#e8e2d2" stroke="#6a6052" stroke-width="2"') + circle(x, y, c * 0.05, 'fill="#9a6a3a" opacity="0.8"')
          : circle(x, y, c * 0.05, 'fill="#efe6c8" stroke="#6a5a3a" stroke-width="1.5"') + circle(x, y, c * 0.11, 'fill="#ffcf6a" opacity="0.25"');
    }
    return out;
  },
  B(p, ctx) {
    const { c } = ctx, i = c * 0.08, X = p.X + i, Y = p.Y + i, w = p.W - 2 * i, h = p.H - 2 * i;
    // The head goes against a wall when there is one at either end.
    const headFirst = p.along ? ctx.wallSide(p, 'w') || !ctx.wallSide(p, 'e') : ctx.wallSide(p, 'n') || !ctx.wallSide(p, 's');
    const [blanket, trim] = ctx.style.accent;
    let out = tinted(X, Y, w, h, ctx.tex('darkwood'), ctx.style.woodHue, 0.3, 4) + rect(X, Y, w, h, `rx="4" fill="none" ${OUTLINE}`);
    const m = c * 0.07, MX = X + m, MY = Y + m, mw = w - 2 * m, mh = h - 2 * m;
    out += rect(MX, MY, mw, mh, 'rx="5" fill="#e9e2d0"');
    const pillow = p.along ? [headFirst ? MX + 3 : MX + mw - c * 0.33 - 3, MY + mh * 0.15, c * 0.3, mh * 0.7] : [MX + mw * 0.15, headFirst ? MY + 3 : MY + mh - c * 0.33 - 3, mw * 0.7, c * 0.3];
    out += rect(...pillow, 'rx="6" fill="#fbf8f0" stroke="#bdb5a2" stroke-width="2"');
    const cover = p.along ? [headFirst ? MX + mw * 0.38 : MX, MY, mw * 0.62, mh] : [MX, headFirst ? MY + mh * 0.38 : MY, mw, mh * 0.62];
    out += rect(...cover, `rx="5" fill="${blanket}"`) + rect(...cover, `rx="5" fill="none" stroke="${trim}" stroke-width="3" opacity="0.8"`);
    return out;
  },
  C(p, ctx) {
    const { c } = ctx, i = c * 0.1, X = p.X + i, Y = p.Y + i, w = p.W - 2 * i, h = p.H - 2 * i;
    let out = tinted(X, Y, w, h, ctx.tex('darkwood', p.along ? 0 : 90), ctx.style.woodHue, 0.3, 3) + rect(X, Y, w, h, `rx="3" fill="none" ${OUTLINE}`);
    out += p.along ? rect(X, Y, w, h * 0.22, 'fill="#fff" opacity="0.1"') : rect(X, Y, w * 0.22, h, 'fill="#fff" opacity="0.1"');
    const n = Math.max(p.w, p.h) * 2;
    for (let k = 0; k < n; k++) {
      if (ctx.rand() < 0.4) continue;
      const t = (k + 0.5) / n, x = p.along ? X + w * t : X + w * (0.35 + ctx.rand() * 0.3), y = p.along ? Y + h * (0.35 + ctx.rand() * 0.3) : Y + h * t;
      const color = ['#2f6a3a', '#7a2a1a', '#3a4a7a', '#c9b06a'][Math.floor(ctx.rand() * 4)];
      out += circle(x, y, c * 0.06, `fill="${color}" stroke="#111" stroke-width="1.5"`);
    }
    return out;
  },
  L(p, ctx) {
    const { c } = ctx, i = c * 0.08, X = p.X + i, Y = p.Y + i, w = p.W - 2 * i, h = p.H - 2 * i;
    let out = tinted(X, Y, w, h, ctx.tex('darkwood'), '#2a1a10', 0.35, 2) + rect(X, Y, w, h, `rx="2" fill="none" ${OUTLINE}`);
    // Book spines along the long side.
    const len = p.along ? w : h, depth = p.along ? h : w, n = Math.floor(len / (c * 0.09));
    for (let k = 0; k < n; k++) {
      if (ctx.rand() < 0.12) continue;
      const t = 4 + k * (len - 8) / n, color = ['#7a2a22', '#2a4a6a', '#3a5a2a', '#6a5a2a', '#4a2a4a', '#8a6a3a'][Math.floor(ctx.rand() * 6)];
      const d = depth * (0.45 + ctx.rand() * 0.3);
      out += p.along ? rect(X + t, Y + depth * 0.15, (len - 8) / n - 1, d, `fill="${color}"`) : rect(X + depth * 0.15, Y + t, d, (len - 8) / n - 1, `fill="${color}"`);
    }
    return out;
  },
  F(p, ctx) {
    const { c } = ctx, r = Math.min(p.W, p.H) * 0.42, fire = ctx.grad(['#fff2a0', '#ff9a2a', '#a8320c']);
    const againstWall = ['n', 's', 'e', 'w'].some(side => ctx.wallSide(p, side));
    if (againstWall) {
      // A fireplace: a stone surround with the fire in its mouth.
      const i = c * 0.06;
      return rect(p.X + i, p.Y + i, p.W - 2 * i, p.H - 2 * i, `rx="4" fill="${ctx.tex('stone')}" ${OUTLINE}`)
        + rect(p.X + p.W * 0.22, p.Y + p.H * 0.22, p.W * 0.56, p.H * 0.56, 'rx="4" fill="#1a1210"')
        + circle(p.cx, p.cy, r * 0.55, `fill="${fire}"`) + line(p.cx - r * 0.4, p.cy, p.cx + r * 0.4, p.cy, 'stroke="#3a2010" stroke-width="5" stroke-linecap="round"');
    }
    // A fire pit: a ring of stones round the flames and logs.
    let out = circle(p.cx, p.cy, r, 'fill="#2a2420"');
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      out += circle(p.cx + Math.cos(a) * r, p.cy + Math.sin(a) * r, c * 0.09, 'fill="#8a8680" stroke="#2a2826" stroke-width="2"');
    }
    return out + line(p.cx - r * 0.5, p.cy - r * 0.3, p.cx + r * 0.5, p.cy + r * 0.3, 'stroke="#4a2c14" stroke-width="7" stroke-linecap="round"')
      + line(p.cx - r * 0.5, p.cy + r * 0.3, p.cx + r * 0.5, p.cy - r * 0.3, 'stroke="#4a2c14" stroke-width="7" stroke-linecap="round"')
      + circle(p.cx, p.cy, r * 0.55, `fill="${fire}" opacity="0.9"`);
  },
  A(p, ctx) {
    const { c } = ctx, i = c * 0.1, X = p.X + i, Y = p.Y + i, w = p.W - 2 * i, h = p.H - 2 * i, [cloth, trim] = ctx.style.accent;
    let out = rect(X, Y, w, h, `rx="3" fill="${ctx.tex('marble')}" ${OUTLINE}`);
    out += p.along ? rect(X + w * 0.1, Y + h * 0.3, w * 0.8, h * 0.4, `fill="${cloth}" stroke="${trim}" stroke-width="2"`) : rect(X + w * 0.3, Y + h * 0.1, w * 0.4, h * 0.8, `fill="${cloth}" stroke="${trim}" stroke-width="2"`);
    for (const t of [0.2, 0.8]) {
      const x = p.along ? X + w * t : p.cx, y = p.along ? p.cy : Y + h * t;
      out += circle(x, y, c * 0.14, 'fill="#ffd66a" opacity="0.25"') + circle(x, y, c * 0.05, 'fill="#f3ead2" stroke="#7a6a4a" stroke-width="1.5"');
    }
    return out;
  },
  W(p, ctx) {
    const r = Math.min(p.W, p.H) * 0.42;
    return circle(p.cx, p.cy, r, `fill="${ctx.tex('stone')}" ${OUTLINE}`) + circle(p.cx, p.cy, r * 0.62, `fill="${ctx.grad(['#4a7a8a', '#1f3a48', '#0a161c'])}" stroke="#2a2826" stroke-width="3"`)
      + circle(p.cx - r * 0.2, p.cy - r * 0.2, r * 0.12, 'fill="#fff" opacity="0.3"');
  },
  Y(p, ctx) {
    const { c } = ctx, i = c * 0.1;
    return rect(p.X + i, p.Y + i, p.W - 2 * i, p.H - 2 * i, `rx="2" fill="${ctx.tex('stone')}" ${OUTLINE}`)
      + `<ellipse cx="${f1(p.cx)}" cy="${f1(p.cy + c * 0.04)}" rx="${f1(c * 0.3)}" ry="${f1(c * 0.16)}" fill="${ctx.tex('marble')}" stroke="#3a3a3a" stroke-width="2"/>`
      + circle(p.cx, p.cy - c * 0.02, c * 0.13, `fill="${ctx.tex('marble')}" stroke="#3a3a3a" stroke-width="2"`);
  },
  P(p, ctx) {
    const r = ctx.c * 0.4;
    return rect(p.cx - r, p.cy - r, 2 * r, 2 * r, `rx="3" fill="${ctx.tex(ctx.style.wallTexture)}" stroke="#1c1d1f" stroke-width="3"`)
      + circle(p.cx, p.cy, r * 0.8, `fill="${ctx.tex(ctx.style.wallTexture)}" stroke="#1c1d1f" stroke-width="3"`)
      + circle(p.cx, p.cy, r * 0.8, `fill="${ctx.grad(['#ffffff', '#888888', '#000000'])}" opacity="0.25"`);
  },
  K(p, ctx) {
    const { c } = ctx, a = p.along, i = c * 0.12;
    const X = p.X + (a ? c * 0.05 : i), Y = p.Y + (a ? i : c * 0.05), w = p.W - (a ? c * 0.1 : 2 * i), h = p.H - (a ? 2 * i : c * 0.1);
    let out = '';
    for (const t of [0.25, 0.75]) {
      out += a ? rect(X + w * t - c * 0.12, Y - c * 0.08, c * 0.24, c * 0.1, 'fill="#2a1d12"') + rect(X + w * t - c * 0.12, Y + h - c * 0.02, c * 0.24, c * 0.1, 'fill="#2a1d12"')
        : rect(X - c * 0.08, Y + h * t - c * 0.12, c * 0.1, c * 0.24, 'fill="#2a1d12"') + rect(X + w - c * 0.02, Y + h * t - c * 0.12, c * 0.1, c * 0.24, 'fill="#2a1d12"');
    }
    out += tinted(X, Y, w, h, ctx.tex(a ? 'boards' : 'boardsV'), ctx.style.woodHue, 0.35, 3) + rect(X, Y, w, h, `rx="3" fill="none" ${OUTLINE}`)
      + rect(X + 5, Y + 5, w - 10, h - 10, 'fill="none" stroke="#2a1d12" stroke-width="2" opacity="0.6"');
    return out;
  },
  E(p, ctx) {
    const { c } = ctx, i = c * 0.06, X = p.X + i, Y = p.Y + i, w = p.W - 2 * i, h = p.H - 2 * i;
    const canvas = ctx.style.wealth === 'rich' ? ctx.style.accent[0] : '#b9a57c';
    let out = rect(X, Y, w, h, `rx="3" fill="${canvas}" ${OUTLINE}`);
    out += p.along ? rect(X, Y + h / 2, w, h / 2, 'fill="#000" opacity="0.18"') + line(X, Y + h / 2, X + w, Y + h / 2, 'stroke="#3a2a1a" stroke-width="3"')
      : rect(X + w / 2, Y, w / 2, h, 'fill="#000" opacity="0.18"') + line(X + w / 2, Y, X + w / 2, Y + h, 'stroke="#3a2a1a" stroke-width="3"');
    // The door flap at one end, and the poles at both.
    const flap = p.along ? `${f1(X + w)},${f1(Y + h * 0.3)} ${f1(X + w - c * 0.3)},${f1(Y + h / 2)} ${f1(X + w)},${f1(Y + h * 0.7)}` : `${f1(X + w * 0.3)},${f1(Y + h)} ${f1(X + w / 2)},${f1(Y + h - c * 0.3)} ${f1(X + w * 0.7)},${f1(Y + h)}`;
    out += `<polygon points="${flap}" fill="#2a1e12" opacity="0.75"/>`;
    for (const [x, y] of p.along ? [[X + 3, Y + h / 2], [X + w - 3, Y + h / 2]] : [[X + w / 2, Y + 3], [X + w / 2, Y + h - 3]]) out += circle(x, y, 4, 'fill="#3a2a1a"');
    for (const [x, y] of [[X, Y], [X + w, Y], [X, Y + h], [X + w, Y + h]]) out += circle(x, y, 3, 'fill="#3a2a1a"');
    return out;
  },
  V(p, ctx) {
    const { c } = ctx, i = c * 0.06, X = p.X + i, Y = p.Y + i, w = p.W - 2 * i, h = p.H - 2 * i, [a, b] = ctx.style.accent;
    let out = rect(X, Y, w, h, `fill="${ctx.tex('boards')}" ${OUTLINE}`);
    const n = Math.max(3, Math.round((p.along ? w : h) / (c * 0.25)));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out += p.along ? rect(X + w * t, Y, w / n, h * 0.7, `fill="${k % 2 ? b : a}"`) : rect(X, Y + h * t, w * 0.7, h / n, `fill="${k % 2 ? b : a}"`);
    }
    return out + rect(X, Y, w, h, `fill="none" ${OUTLINE}`);
  },
  G(p, ctx) {
    const { c } = ctx;
    return `<ellipse cx="${f1(p.cx)}" cy="${f1(p.cy + c * 0.12)}" rx="${f1(c * 0.3)}" ry="${f1(c * 0.36)}" fill="${ctx.tex('dirt')}" opacity="0.9"/>`
      + rect(p.cx - c * 0.24, p.cy - c * 0.36, c * 0.48, c * 0.24, `rx="${f1(c * 0.08)}" fill="${ctx.tex('stone')}" stroke="#2a2a2a" stroke-width="2.5"`)
      + line(p.cx - c * 0.1, p.cy - c * 0.24, p.cx + c * 0.1, p.cy - c * 0.24, 'stroke="#2a2a2a" stroke-width="2" opacity="0.6"');
  },
  // Machinery: drawn as the variant the map asks for (ctx.variant; see MACHINE_WORDS), a mill by default.
  M(p, ctx) { return (MACHINES[ctx.variant] ?? MACHINES.millstone)(p, ctx); },
  // A generic obstacle: furniture indoors, a boulder outdoors.
  O(p, ctx) { return ctx.indoor ? DRAW.x(p, ctx) : DRAW.R(p, ctx); },
};

// A toothed gear.
function gear(gx, gy, gr, n = 10) {
  const teeth = Array.from({ length: n * 2 }, (_, k) => {
    const a = (k / (n * 2)) * Math.PI * 2, d = k % 2 ? gr : gr * 1.25;
    return `${f1(gx + Math.cos(a) * d)},${f1(gy + Math.sin(a) * d)}`;
  }).join(' ');
  return `<polygon points="${teeth}" fill="#6a5a48" stroke="#1c140c" stroke-width="2" stroke-linejoin="round"/>` + circle(gx, gy, gr * 0.35, 'fill="#2a2420"');
}
// Draw in a box whose long side runs east-west (X, Y, length L, width S), turned to fit the piece.
function oriented(p, ctx, draw) {
  const i = ctx.c * 0.08, L = Math.max(p.W, p.H) - 2 * i, S = Math.min(p.W, p.H) - 2 * i;
  const out = draw(p.cx - L / 2, p.cy - S / 2, L, S);
  return p.W >= p.H ? out : `<g transform="rotate(90 ${f1(p.cx)} ${f1(p.cy)})">${out}</g>`;
}
const IRON = '#3b3d40', BEAM = 'stroke="#2a1d12" stroke-width="5" opacity="0.7"';
const woodBox = (X, Y, w, h, ctx, opacity = 0.35) => tinted(X, Y, w, h, ctx.tex('boards'), '#3a2614', opacity, 3) + rect(X, Y, w, h, `rx="3" fill="none" ${OUTLINE}`);

// Which machine a name or label means, first match winning ("Bellows works" is bellows, not a forge).
export const MACHINE_WORDS = [
  ['bellows', /bellow/i],
  ['anvil', /anvil|hammer|smith|forge|foundry|armou?r/i],
  ['loom', /loom|weav|textile|spinn/i],
  ['press', /press|wine|olive|cider|printing/i],
  ['winch', /winch|crane|gear|pulley|hoist|windlass|capstan|clockwork/i],
  ['millstone', /mill|grind|grain|flour|quern/i],
];
export const MACHINE_VARIANTS = MACHINE_WORDS.map(([variant]) => variant);
export const machineVariant = text => MACHINE_WORDS.find(([, words]) => words.test(text ?? ''))?.[0] ?? null;

export const MACHINES = {
  // A wooden frame holding a grooved millstone, with a gear on the frame.
  millstone(p, ctx) {
    return oriented(p, ctx, (X, Y, L, S) => {
      let out = woodBox(X, Y, L, S, ctx) + line(X, Y, X + L, Y + S, BEAM) + line(X + L, Y, X, Y + S, BEAM);
      const r = S * 0.4, sx = X + S / 2, sy = Y + S / 2;
      out += circle(sx, sy, r, `fill="${ctx.tex('stone')}" ${OUTLINE}`) + circle(sx, sy, r, `fill="${ctx.grad(['#ffffff', '#888888', '#000000'])}" opacity="0.2"`);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        out += line(sx + Math.cos(a) * r * 0.25, sy + Math.sin(a) * r * 0.25, sx + Math.cos(a + 0.35) * r * 0.92, sy + Math.sin(a + 0.35) * r * 0.92, 'stroke="#2a2a2a" stroke-width="2" opacity="0.55"');
      }
      out += circle(sx, sy, r * 0.18, 'fill="#3a2614" stroke="#1c140c" stroke-width="2"');
      return out + gear(X + L - S * 0.28, Y + S * 0.72, S * 0.2);
    });
  },
  // A smith's station: an anvil on a stump, a quench trough and a hammer.
  anvil(p, ctx) {
    return oriented(p, ctx, (X, Y, L, S) => {
      const ax = X + L * 0.32, ay = Y + S / 2, r = Math.min(S * 0.34, L * 0.25);
      let out = circle(ax, ay, r, `fill="${ctx.tex('boards')}" ${OUTLINE}`) + circle(ax, ay, r * 0.7, 'fill="none" stroke="#2a1d12" stroke-width="1.5" opacity="0.6"');
      const bw = r * 1.3, bh = r * 0.62;
      out += `<polygon points="${f1(ax - bw / 2)},${f1(ay - bh / 2)} ${f1(ax + bw / 2)},${f1(ay - bh / 2)} ${f1(ax + bw / 2)},${f1(ay + bh / 2)} ${f1(ax - bw / 2)},${f1(ay + bh / 2)} ${f1(ax - bw / 2 - r * 0.7)},${f1(ay + bh * 0.1)}" fill="${IRON}" stroke="#121314" stroke-width="2.5" stroke-linejoin="round"/>`
        + rect(ax - bw / 2 + 3, ay - bh / 2 + 3, bw - 6, bh * 0.3, 'fill="#8a8e93" opacity="0.6"');
      const tx = X + L * 0.6, tw = L * 0.34, th = S * 0.62, ty = Y + (S - th) / 2;
      out += rect(tx, ty, tw, th, `rx="3" fill="${IRON}" stroke="#121314" stroke-width="2.5"`) + rect(tx + 4, ty + 4, tw - 8, th - 8, 'rx="2" fill="#35596b"') + rect(tx + 4, ty + 4, tw - 8, (th - 8) * 0.3, 'fill="#ffffff" opacity="0.15"');
      return out + line(ax + r * 0.2, ay + r * 0.9, ax + r * 1.1, ay + r * 0.4, 'stroke="#6b4a2a" stroke-width="4" stroke-linecap="round"')
        + rect(ax + r * 0.95, ay + r * 0.2, r * 0.35, r * 0.3, `fill="${IRON}" stroke="#121314" stroke-width="1.5" transform="rotate(-30 ${f1(ax + r * 1.1)} ${f1(ay + r * 0.35)})"`);
    });
  },
  // Big leather bellows: a pleated wedge between boards, a nozzle at the narrow end, handles at the wide end.
  bellows(p, ctx) {
    return oriented(p, ctx, (X, Y, L, S) => {
      const x0 = X + L * 0.16, x1 = X + L * 0.8, cy = Y + S / 2;
      let out = line(X + L * 0.02, cy - S * 0.22, x0, cy - S * 0.22, 'stroke="#6b4a2a" stroke-width="5" stroke-linecap="round"') + line(X + L * 0.02, cy + S * 0.22, x0, cy + S * 0.22, 'stroke="#6b4a2a" stroke-width="5" stroke-linecap="round"');
      const wedge = `${f1(x0)},${f1(Y + S * 0.08)} ${f1(x1)},${f1(cy - S * 0.13)} ${f1(x1)},${f1(cy + S * 0.13)} ${f1(x0)},${f1(Y + S * 0.92)}`;
      out += `<polygon points="${wedge}" fill="#6b4a2e" stroke="#1c140c" stroke-width="3" stroke-linejoin="round"/>`;
      for (let k = 1; k < 6; k++) {
        const x = x0 + (x1 - x0) * k / 6, half = S * (0.42 - 0.29 * k / 6);
        out += line(x, cy - half, x, cy + half, 'stroke="#2e1d10" stroke-width="2" opacity="0.7"');
      }
      out += `<polygon points="${wedge}" fill="${ctx.tex('boards')}" opacity="0.45"/>`;
      return out + rect(x1, cy - S * 0.07, X + L - x1, S * 0.14, `fill="#7a7d80" stroke="#121314" stroke-width="2"`);
    });
  },
  // A loom: end beams, warp threads along its length, the woven cloth (in the adventure's colours) and a shuttle.
  loom(p, ctx) {
    return oriented(p, ctx, (X, Y, L, S) => {
      const [cloth, trim] = ctx.style.accent, b = L * 0.1;
      let out = rect(X, Y + S * 0.06, L, S * 0.08, `fill="${ctx.tex('boards')}" ${OUTLINE}`) + rect(X, Y + S * 0.86, L, S * 0.08, `fill="${ctx.tex('boards')}" ${OUTLINE}`);
      for (let y = Y + S * 0.18; y <= Y + S * 0.82; y += 4) out += line(X + b, y, X + L - b, y, 'stroke="#ddd3bb" stroke-width="1" opacity="0.85"');
      out += rect(X + b, Y + S * 0.16, L * 0.38, S * 0.68, `fill="${cloth}"`);
      for (let k = 1; k < 4; k++) out += line(X + b + L * 0.38 * k / 4, Y + S * 0.16, X + b + L * 0.38 * k / 4, Y + S * 0.84, `stroke="${trim}" stroke-width="3" opacity="0.8"`);
      out += `<ellipse cx="${f1(X + b + L * 0.46)}" cy="${f1(Y + S * 0.5)}" rx="${f1(L * 0.03)}" ry="${f1(S * 0.14)}" fill="#a07a4a" stroke="#1c140c" stroke-width="2"/>`;
      return out + rect(X, Y, b, S, `rx="2" fill="${ctx.tex('boardsV')}" ${OUTLINE}`) + rect(X + L - b, Y, b, S, `rx="2" fill="${ctx.tex('boardsV')}" ${OUTLINE}`);
    });
  },
  // A screw press: four posts and beams over a round tub, the screw and its bar in the middle.
  press(p, ctx) {
    return oriented(p, ctx, (X, Y, L, S) => {
      const cx = X + L / 2, cy = Y + S / 2, r = S * 0.36, post = S * 0.16;
      let out = circle(cx, cy, r, `fill="${ctx.tex('boards')}" ${OUTLINE}`) + circle(cx, cy, r * 0.78, 'fill="#4a2a3a" opacity="0.55"');
      out += line(cx - r * 1.25, Y + post / 2, cx + r * 1.25, Y + post / 2, 'stroke="#4a3220" stroke-width="7"') + line(cx - r * 1.25, Y + S - post / 2, cx + r * 1.25, Y + S - post / 2, 'stroke="#4a3220" stroke-width="7"');
      out += line(cx, Y + post / 2, cx, Y + S - post / 2, 'stroke="#4a3220" stroke-width="9"');
      for (const [px, py] of [[cx - r * 1.25, Y], [cx + r * 1.25 - post, Y], [cx - r * 1.25, Y + S - post], [cx + r * 1.25 - post, Y + S - post]]) out += rect(px, py, post, post, `fill="${ctx.tex('boards')}" stroke="#1c140c" stroke-width="2"`);
      return out + line(cx - r * 0.75, cy - r * 0.45, cx + r * 0.75, cy + r * 0.45, `stroke="${IRON}" stroke-width="4" stroke-linecap="round"`) + circle(cx, cy, S * 0.1, `fill="#7a7d80" stroke="#121314" stroke-width="2"`);
    });
  },
  // A winch: a rope drum between posts, driven by a gear train with a crank.
  winch(p, ctx) {
    return oriented(p, ctx, (X, Y, L, S) => {
      const dx = X + L * 0.3, dw = L * 0.6, dy = Y + S * 0.28, dh = S * 0.44;
      let out = rect(dx - 6, Y + S * 0.12, 8, S * 0.76, `fill="${ctx.tex('boards')}" stroke="#1c140c" stroke-width="2"`) + rect(dx + dw - 2, Y + S * 0.12, 8, S * 0.76, `fill="${ctx.tex('boards')}" stroke="#1c140c" stroke-width="2"`);
      out += rect(dx, dy, dw, dh, `rx="${f1(dh * 0.3)}" fill="${ctx.tex('boardsV')}" ${OUTLINE}`);
      for (let x = dx + 5; x < dx + dw - 4; x += 6) out += line(x, dy + 2, x + 4, dy + dh - 2, 'stroke="#b49a6a" stroke-width="3"');
      out += gear(X + L * 0.15, Y + S * 0.5, S * 0.22, 12) + gear(X + L * 0.15, Y + S * 0.16, S * 0.1, 7);
      return out + line(X + L * 0.15, Y + S * 0.5, X + L * 0.04, Y + S * 0.88, 'stroke="#7a7d80" stroke-width="4" stroke-linecap="round"');
    });
  },
};

// Built surfaces drawn per piece (not obstacles).
export const DRAW_SURFACE = {
  u(p, ctx) {
    const { c } = ctx, i = c * 0.08, X = p.X + i, Y = p.Y + i, w = p.W - 2 * i, h = p.H - 2 * i, [main, trim] = ctx.style.accent;
    let out = rect(X, Y, w, h, `rx="2" fill="${main}"`) + rect(X + c * 0.1, Y + c * 0.1, w - c * 0.2, h - c * 0.2, `fill="none" stroke="${trim}" stroke-width="4"`)
      + rect(X + c * 0.18, Y + c * 0.18, w - c * 0.36, h - c * 0.36, `fill="none" stroke="${trim}" stroke-width="1.5" opacity="0.7"`);
    // A diamond medallion and fringe on the short ends.
    out += `<polygon points="${f1(p.cx)},${f1(Y + h * 0.28)} ${f1(X + w * 0.72)},${f1(p.cy)} ${f1(p.cx)},${f1(Y + h * 0.72)} ${f1(X + w * 0.28)},${f1(p.cy)}" fill="none" stroke="${trim}" stroke-width="3" opacity="0.85"/>`;
    const n = Math.round((p.along ? h : w) / 6);
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      out += p.along ? line(X - 5, Y + h * t, X, Y + h * t, `stroke="${trim}" stroke-width="1.5"`) + line(X + w, Y + h * t, X + w + 5, Y + h * t, `stroke="${trim}" stroke-width="1.5"`)
        : line(X + w * t, Y - 5, X + w * t, Y, `stroke="${trim}" stroke-width="1.5"`) + line(X + w * t, Y + h, X + w * t, Y + h + 5, `stroke="${trim}" stroke-width="1.5"`);
    }
    return out + rect(X, Y, w, h, `rx="2" fill="url(#rug-sheen)" opacity="0.25"`);
  },
  S(p, ctx) {
    // Steps across the short way, darkening toward the low end.
    const n = Math.max(3, Math.round(Math.max(p.w, p.h) * 3));
    let out = rect(p.X, p.Y, p.W, p.H, `fill="${ctx.tex(ctx.style.floorTexture === 'floor' ? 'flagstone' : ctx.style.floorTexture)}"`);
    for (let k = 1; k < n; k++) {
      const t = k / n;
      out += p.along ? line(p.X + p.W * t, p.Y, p.X + p.W * t, p.Y + p.H, 'stroke="#1c140c" stroke-width="3" opacity="0.7"') : line(p.X, p.Y + p.H * t, p.X + p.W, p.Y + p.H * t, 'stroke="#1c140c" stroke-width="3" opacity="0.7"');
    }
    const id = p.along ? 'stairs-shade-h' : 'stairs-shade-v';
    return out + rect(p.X, p.Y, p.W, p.H, `fill="url(#${id})"`) + rect(p.X, p.Y, p.W, p.H, `fill="none" stroke="#1c140c" stroke-width="2" opacity="0.6"`);
  },
};

// Which kinds join same-tile neighbours into one piece (a long table, a bed, a rug); the rest are drawn per cell.
// (O is special: an indoor rectangular run is a table, anything else single crates or boulders.)
export const JOINED = new Set(['t', 'B', 'C', 'L', 'K', 'E', 'V', 'A', 'u', 'S', 'F', 'W', 'M']);
// Round things cast round shadows; the rest cast boxes.
export const ROUND = new Set(['T', 'b', 'k', 'R', 'P', 'W', 'G', 'Y', 'F']);

// A drawn chair at (cx, cy), facing south when angle is 0 (backrest to the north), like pack chairs.
export function drawChair(cx, cy, angle, c, style) {
  const s = c * 0.3;
  return `<g transform="rotate(${angle} ${f1(cx)} ${f1(cy)})">`
    + rect(cx - s, cy - s * 0.7, 2 * s, s * 1.7, `rx="3" fill="${style.woodHue}" ${OUTLINE.replace('3', '2')}`)
    + rect(cx - s, cy - s * 1.05, 2 * s, s * 0.45, `rx="2" fill="#2a1d12" stroke="#1c140c" stroke-width="2"`)
    + '</g>';
}
