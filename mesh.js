/*
 * Meshloom's renderer. No DOM access until render() is called.
 * All coordinates are fractions of the frame. Color strings use #RRGGBB.
 */
const Meshloom = (() => {
  const tau = 2 * Math.PI;
  const presets = [
    ["Afterglow", 18, 88, 14, [
      [0.14, 0.21, "#170250"], [0.58, 0.13, "#643CFF"],
      [0.35, 0.55, "#FF8EB9"], [0.82, 0.41, "#FF4717"],
      [0.64, 0.79, "#FFDA92"], [0.19, 0.84, "#4925FD"]
    ]],
    ["Glacier", 54, 51, 11, [
      [0.17, 0.21, "#001956"], [0.66, 0.18, "#75EDF5"],
      [0.31, 0.56, "#80ADFF"], [0.79, 0.71, "#FAFFDF"],
      [0.53, 0.83, "#295EFF"]
    ]],
    ["Orchard", 39, 68, 23, [
      [0.17, 0.24, "#052E22"], [0.57, 0.22, "#AADC15"],
      [0.85, 0.74, "#FFEAA6"], [0.29, 0.61, "#159669"],
      [0.5, 0.89, "#022D2D"]
    ]],
    ["Saffron", 40, 47, 21, [
      [0.15, 0.15, "#4C031C"], [0.23, 0.72, "#FF350C"],
      [0.47, 0.48, "#FF8D18"], [0.68, 0.18, "#EC1B05"],
      [0.83, 0.69, "#FFF2A6"]
    ]],
    ["Iris", 53, 75, 12, [
      [0.25, 0.84, "#13012C"], [0.75, 0.26, "#E4D9FF"],
      [0.17, 0.3, "#742DD3"], [0.52, 0.63, "#DA75ED"],
      [0.8, 0.85, "#250393"]
    ]],
    ["Silver", 30, 78, 20, [
      [0.24, 0.17, "#EAE9E4"], [0.16, 0.77, "#171719"],
      [0.52, 0.4, "#2A2A30"], [0.78, 0.1, "#929398"],
      [0.67, 0.75, "#E0E2E2"], [0.92, 0.77, "#08080D"]
    ]]
  ].map(([name, blend, flow, grain, points]) => ({
    name, blend, flow, grain,
    points: points.map(([x, y, color]) => ({x, y, color}))
  }));

  // The longest edge is the resolution key. Each choice gives whole pixels on
  // both axes. The largest frame stays below ten megapixels on mobile.
  const formats = Object.freeze({
    '8:5':   {label: 'Desktop', edges: [1280, 1920, 2560, 3840], initial: 2560},
    '16:9':  {label: 'Widescreen', edges: [1280, 1920, 2560, 3840], initial: 1920},
    '3:1':   {label: 'Banner', edges: [1200, 1500, 2400, 3840], initial: 1500},
    '1:1':   {label: 'Square', edges: [1080, 1440, 2048, 3072], initial: 1080},
    '4:5':   {label: 'Portrait', edges: [1350, 1800, 2400, 3200], initial: 1350},
    '9:16':  {label: 'Vertical video', edges: [1280, 1920, 2560, 3840], initial: 1920}
  });
  for (const info of Object.values(formats)) {
    Object.freeze(info.edges);
    Object.freeze(info);
  }

  /** Resolve one of the supported output sizes, including portrait formats. */
  function dimensions(ratio, edge) {
    if (typeof ratio !== 'string' || !Object.hasOwn(formats, ratio)) throw new RangeError('Unknown format');
    const info = formats[ratio];
    if (edge === undefined) edge = info.initial;
    if (!info.edges.includes(edge)) throw new RangeError('Unsupported resolution');
    const [x, y] = ratio.split(':').map(Number);
    const unit = edge / Math.max(x, y);
    return {width: x * unit, height: y * unit};
  }

  const rgb = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));

  /** Compile a mesh to a sampler. Reuse an optional output buffer for hot loops. */
  function sampler({points, blend, flow}) {
    // Deform both sample positions and pin positions in the same smooth field.
    function warpX(x, y) {
      return x + flow * (.0013 * Math.sin(tau * (y * .83 + x * .26))
        + .00034 * Math.cos(tau * (x * .79 - y * .43)));
    }

    function warpY(x, y) {
      return y + flow * (.004 * Math.cos(tau * (x * .79 - y * .41))
        + .00094 * Math.sin(tau * (x * 1.77 + y * .51)));
    }

    const pins = points.map(({x, y, color}) =>
      [warpX(x, y), warpY(x, y), ...rgb(color)]);
    const falloff = 1 / Math.pow(.093 + blend * .004, 2);

    return function sample(x, y, out = [0, 0, 0]) {
      const u = warpX(x, y), v = warpY(x, y);
      let r = 0, g = 0, b = 0, sum = 0;
      for (const pin of pins) {
        const dx = (u - pin[0]) * 1.12, dy = v - pin[1];
        const weight = Math.exp(-falloff * (dx * dx + dy * dy));
        r += pin[2] * weight;
        g += pin[3] * weight;
        b += pin[4] * weight;
        sum += weight;
      }
      out[0] = r / sum; out[1] = g / sum; out[2] = b / sum;
      return out;
    };
  }

  /** Render into an existing canvas, using a coarse field and full-res grain. */
  function render(canvas, mesh, quality = 640) {
    const {width, height} = canvas;
    const field = document.createElement('canvas');
    const scale = Math.min(1, quality / Math.max(width, height));
    field.width = Math.max(1, Math.round(width * scale));
    field.height = Math.max(1, Math.round(height * scale));
    const grid = field.getContext('2d');
    const base = grid.createImageData(field.width, field.height);
    const sample = sampler(mesh);
    const pixel = [0, 0, 0];
    let index = 0;
    for (let y = 0; y < field.height; y++) {
      for (let x = 0; x < field.width; x++) {
        sample((x + .5) / field.width, (y + .5) / field.height, pixel);
        base.data[index++] = pixel[0];
        base.data[index++] = pixel[1];
        base.data[index++] = pixel[2];
        base.data[index++] = 255;
      }
    }
    grid.putImageData(base, 0, 0);
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    ctx.drawImage(field, 0, 0, width, height);

    if (mesh.grain === 0) return;
    const frame = ctx.getImageData(0, 0, width, height);
    const data = frame.data;
    let seed = 724123; // Fixed seed prevents grain from flickering during a drag.
    for (let i = 0; i < data.length; i += 4) {
      seed = Math.imul(1664525, seed) + 1013904223 | 0;
      const noise = seed / 4294967296 * mesh.grain * 1.85;
      data[i] += noise;
      data[i + 1] += noise;
      data[i + 2] += noise;
    }
    ctx.putImageData(frame, 0, 0);
  }

  /** Compact, editable CSS approximation. Browser gradients cannot model flow or grain. */
  function css(mesh) {
    const field = sampler(mesh);
    const width = Math.round(30 + mesh.blend * .45);
    const percent = n => +(n * 100).toFixed(2) + '%';
    const layers = mesh.points.map(({x, y, color}) =>
      'radial-gradient(ellipse ' + width + '% ' + width + '% at ' +
      percent(x) + ' ' + percent(y) + ', ' + color + ', ' + color + '00)');
    const line = [0, .5, 1].map(x =>
      'rgb(' + field(x, .5).map(Math.round).join(' ') + ')');
    layers.push('linear-gradient(90deg, ' + line.join(', ') + ')');
    return 'background:\n  ' + layers.join(',\n  ') + ';';
  }

  // Recipes carry numbers and hex colors only. Reconstruct the shape explicitly
  // so an imported document cannot introduce URLs, filenames or extra fields.
  function decodeRecipe(source) {
    const fail = () => { throw new Error('Invalid Meshloom recipe'); };
    const exact = (obj, keys) => obj && typeof obj === 'object' &&
      Object.keys(obj).length === keys.length && keys.every(key => Object.hasOwn(obj, key));
    const coord = n => Number.isFinite(n) && n >= 0 && n <= 1;
    if (typeof source !== 'string' || source.length > 8192) fail();
    let data;
    try { data = JSON.parse(source); } catch { fail(); }
    const keys = ['version', 'blend', 'flow', 'grain', 'points'];
    if (data?.version === 2) keys.push('output');
    if (!exact(data, keys) || ![1, 2].includes(data.version)) fail();
    const {blend, flow, grain, points} = data;
    if (![blend, flow, grain].every(n => Number.isInteger(n) && n >= 0 && n <= 100)) fail();
    if (!Array.isArray(points) || points.length < 2 || points.length > 9) fail();
    const design = {blend, flow, grain, points: points.map(point => {
      if (!exact(point, ['x', 'y', 'color'])) fail();
      const {x, y, color} = point;
      if (!coord(x) || !coord(y) || typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) fail();
      return {x, y, color: color.toUpperCase()};
    })};
    if (data.version === 2) {
      if (!exact(data.output, ['ratio', 'edge'])) fail();
      const {ratio, edge} = data.output;
      try { dimensions(ratio, edge); } catch { fail(); }
      design.output = {ratio, edge};
    }
    return design;
  }

  /** Omitting output keeps the original v1 recipe format byte-for-byte. */
  function encodeRecipe({blend, flow, grain, points, output}) {
    const version = output === undefined ? 1 : 2;
    const recipe = {version, blend, flow, grain,
      points: points.map(({x, y, color}) => ({x, y, color})), output};
    const parsed = decodeRecipe(JSON.stringify(recipe));
    return JSON.stringify({version, ...parsed});
  }

  /**
   * Trace a small RGBA raster into editable pins. Position contributes to the
   * distance metric, so the sky and its reflection can become separate points.
   */
  function trace({data, width, height}, count = 6) {
    if (!Number.isInteger(count) || count < 2 || count > 9 ||
        !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
        width * height > 65536 || data.length !== width * height * 4) {
      throw new Error('Use 2 to 9 pins and at most 65,536 pixels');
    }
    const pixels = [];
    for (let i = 0; i < width * height; i++) {
      const offset = i * 4;
      const opacity = data[offset + 3] / 255;
      if (opacity < .04) continue;
      pixels.push([(i % width + .5) / width, (Math.floor(i / width) + .5) / height,
        data[offset], data[offset + 1], data[offset + 2], opacity]);
    }
    if (!pixels.length) throw new Error('No visible pixels');
    const distance = (a, b) => 50000 * (a[0] - b[0]) ** 2 + 30000 * (a[1] - b[1]) ** 2
      + .8 * (a[2] - b[2]) ** 2 + 1.3 * (a[3] - b[3]) ** 2 + .9 * (a[4] - b[4]) ** 2;

    // Deterministic farthest-point seeding, followed by alpha-weighted Lloyd iterations.
    let centers = [pixels[Math.floor(pixels.length / 2)]];
    const nearest = new Float64Array(pixels.length).fill(Infinity);
    while (centers.length < Math.min(pixels.length, count)) {
      let best = -1, index;
      const latest = centers[centers.length - 1];
      for (let i = 0; i < pixels.length; i++) {
        nearest[i] = Math.min(nearest[i], distance(pixels[i], latest) * pixels[i][5]);
        if (nearest[i] > best) { best = nearest[i]; index = i; }
      }
      centers.push(pixels[index]);
    }
    for (let pass = 0; pass < 9; pass++) {
      const sums = centers.map(() => [0, 0, 0, 0, 0, 0]);
      for (const p of pixels) {
        let winner = 0, best = Infinity;
        for (let i = 0; i < centers.length; i++) {
          const d = distance(p, centers[i]);
          if (d < best) { best = d; winner = i; }
        }
        const sum = sums[winner];
        for (let j = 0; j < 5; j++) sum[j] += p[j] * p[5];
        sum[5] += p[5];
      }
      centers = sums.map((sum, i) => sum[5]
        ? sum.slice(0, 5).map(value => value / sum[5]) : centers[i]);
    }
    const interior = n => Math.max(.05, Math.min(.95, +n.toFixed(5)));
    const pins = centers.map(([x, y, ...channels]) => ({
      x: interior(x), y: interior(y),
      color: '#' + channels.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase()
    }));
    if (pins.length === 1) {
      pins.push({...pins[0], x: pins[0].x < .5 ? .75 : .25});
    }
    return pins.sort((a, b) => a.y - b.y || a.x - b.x);
  }

  /** Move a neighborhood from its initial positions, independent of event frequency. */
  function pull(points, origin, dx, dy, aspect = 8 / 5) {
    const clamp = n => Math.max(.02, Math.min(.98, n));
    // Measure displacement in fractions of the long edge for a circular brush.
    const sx = Math.min(1, aspect), sy = Math.min(1, 1 / aspect);
    return points.map(({x, y, color}) => {
      const weight = Math.exp(-7 * (((x - origin.x) * sx) ** 2 + ((y - origin.y) * sy) ** 2));
      return {x: clamp(x + dx * weight), y: clamp(y + dy * weight), color};
    });
  }

  return {presets, formats, dimensions, sampler, render, css, encodeRecipe, decodeRecipe, trace, pull};

})();

if (typeof module !== 'undefined') module.exports = Meshloom;
