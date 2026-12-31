const test = require('node:test');
const assert = require('node:assert/strict');
const {presets, sampler, css} = require('./mesh.js');

const red = {x: 0, y: .5, color: '#FF0000'};
const blue = {x: 1, y: .5, color: '#0000FF'};
const mesh = {points: [red, blue], blend: 50, flow: 0, grain: 0};

test('symmetric pins meet at the sRGB midpoint', () => {
  const sample = sampler(mesh);
  const mid = sample(.5, .5);
  assert.ok(Math.abs(mid[0] - 127.5) < 1e-8);
  assert.ok(Math.abs(mid[2] - 127.5) < 1e-8);
  assert.equal(mid[1], 0);
  assert.ok(sample(0, .5)[0] > sample(.25, .5)[0]);
});

test('increasing blend widens the transition', () => {
  const blueAtRed = blend => sampler({...mesh, blend})(0, .5)[2];
  assert.ok(blueAtRed(100) > blueAtRed(50));
  assert.ok(blueAtRed(50) > blueAtRed(0));
});

test('coincident pins have equal weight, even far from the sample', () => {
  const point = color => ({x: .98, y: .98, color});
  const sample = sampler({
    points: [point(red.color), point(blue.color)], blend: 0, flow: 100
  });
  assert.ok(Math.abs(sample(0, 0)[0] - 127.5) < 1e-8);
});

test('all presets remain in gamut at extreme settings, with reusable output', () => {
  const out = new Float64Array(3);
  for (const preset of presets) {
    for (const blend of [0, 100]) {
      for (const flow of [0, 100]) {
        const sample = sampler({...preset, blend, flow});
        for (let x = 0; x <= 1; x += .125) {
          for (let y = 0; y <= 1; y += .125) {
            assert.equal(sample(x, y, out), out);
            assert.ok(out.every(v => v >= 0 && v <= 255 + 1e-8));
          }
        }
      }
    }
  }
});

test('CSS contains one editable gradient per pin and a background layer', () => {
  for (const preset of presets) {
    const rule = css(preset);
    assert.equal(rule.match(/radial-gradient/g).length, preset.points.length);
    assert.match(rule, /^background:/);
    assert.match(rule, /linear-gradient\(90deg, .+\);$/);
    for (const pin of preset.points) assert.ok(rule.includes(pin.color));
    assert.doesNotMatch(rule, /undefined|NaN|Infinity/);
  }
});

const {encodeRecipe, decodeRecipe, trace, pull} = require('./mesh.js');

test('recipes round-trip every preset, with no image, name or incidental metadata', () => {
  for (const original of presets) {
    const {name, ...design} = original;
    const serialized = encodeRecipe({...original, author: 'anonymous', image: 'unneeded'});
    assert.ok(serialized.length < 1024);
    assert.deepEqual(decodeRecipe(serialized), design);
    assert.equal(encodeRecipe(decodeRecipe(serialized)), serialized);
  }
});

test('unsupported recipes and non-design values are rejected', () => {
  const valid = JSON.parse(encodeRecipe(mesh));
  const edits = [
    {version: 2}, {blend: 101}, {flow: '23'}, {grain: -1}, {grain: 4.5},
    {points: [blue]}, {points: Array(10).fill(red)}, {points: [red, null]},
    {points: [{...red, x: 1.01}, blue]}, {points: [{...blue, y: null}, red]},
    {points: [{...red, color: 'var(--color)'}, blue]}, {name: 'extra'}
  ];
  for (const edit of edits) {
    assert.throws(() => decodeRecipe(JSON.stringify({...valid, ...edit})), /Invalid Meshloom/);
  }
  for (const bad of [null, '{}', '{', ' '.repeat(8200) + JSON.stringify(valid)]) {
    assert.throws(() => decodeRecipe(bad), /Invalid Meshloom/);
  }
});

test('tracing respects both position and opacity', () => {
  const data = new Uint8ClampedArray([
    255, 0, 0, 255,   0, 255, 0, 0,    0, 0, 255, 255,
    255, 0, 0, 255,   0, 255, 0, 0,    0, 0, 255, 255
  ]);
  const image = {data, width: 3, height: 2};
  const points = trace(image, 2);
  assert.deepEqual(points, [
    {x: .16667, y: .5, color: '#FF0000'},
    {x: .83333, y: .5, color: '#0000FF'}
  ]);
  assert.deepEqual(trace(image, 2), points);
  assert.throws(() => trace({...image, width: 4}));
  assert.throws(() => trace({...image, data: new Uint8ClampedArray(24)}), /visible/);
});

test('a single visible pixel still yields an editable two-point recipe', () => {
  const points = trace({width: 1, height: 1, data: [25, 100, 255, 230]});
  assert.equal(points.length, 2);
  assert.equal(points[0].color, '#1964FF');
  assert.equal(points[1].color, points[0].color);
  assert.notEqual(points[1].x, points[0].x);
  assert.deepEqual(decodeRecipe(encodeRecipe({...mesh, points})).points, points);
});

test('pull weights nearby pins more heavily, clamps the frame and leaves input intact', () => {
  const points = [{x: .2, y: .2, color: '#FFFFFF'}, {x: .8, y: .8, color: '#777777'}];
  const [near, far] = pull(points, points[0], .1, -.45);
  assert.ok(Math.abs(near.x - .3) < 1e-10);
  assert.equal(near.y, .02);
  assert.ok(far.x > .8 && far.x < .85);
  assert.equal(far.color, '#777777');
  assert.equal(points[0].x, .2);
});

const {formats, dimensions} = require('./mesh.js');

test('formats resolve to standard dimensions and contain no fractional pixels', () => {
  const starts = {
    '8:5': [2560, 1600], '16:9': [1920, 1080], '3:1': [1500, 500],
    '1:1': [1080, 1080], '4:5': [1080, 1350], '9:16': [1080, 1920]
  };
  assert.deepEqual(Object.keys(formats), Object.keys(starts));
  for (const [ratio, info] of Object.entries(formats)) {
    const [x, y] = ratio.split(':').map(Number);
    assert.deepEqual(Object.values(dimensions(ratio)), starts[ratio]);
    for (const edge of info.edges) {
      const {width, height} = dimensions(ratio, edge);
      assert.equal(Math.max(width, height), edge);
      assert.ok(Number.isInteger(width) && Number.isInteger(height));
      assert.equal(width * y, height * x);
      assert.ok(width * height < 1e7);
    }
  }
});

test('legacy recipes stay byte-compatible and restore without extra settings', () => {
  const saved = '{"version":1,"blend":50,"flow":0,"grain":0,"points":[{"x":0,"y":0.5,"color":"#FF0000"},{"x":1,"y":0.5,"color":"#0000FF"}]}';
  assert.deepEqual(decodeRecipe(saved), mesh);
  assert.equal(encodeRecipe(mesh), saved);
  assert.throws(() => decodeRecipe(JSON.stringify({...JSON.parse(saved), output: {ratio: '8:5', edge: 1280}})));
});

test('version 2 preserves the exact aspect ratio and export size for every choice', () => {
  for (const [ratio, {edges}] of Object.entries(formats)) {
    for (const edge of edges) {
      const design = {...mesh, output: {ratio, edge}};
      const encoded = encodeRecipe(design);
      assert.equal(JSON.parse(encoded).version, 2);
      assert.deepEqual(decodeRecipe(encoded), design);
      assert.equal(encodeRecipe(decodeRecipe(encoded)), encoded);
    }
  }
});

test('invalid output settings cannot become PNG dimensions', () => {
  const bad = [
    null, '9:16', {}, {ratio: '9:16'}, {ratio: '9:16', edge: '1920'},
    {ratio: '1:1', edge: 1e9}, {ratio: '8:5', edge: 0}, {ratio: '3:1', edge: -1200},
    {ratio: 'cinema', edge: 1080}, {ratio: '9:16', edge: 1920, unknown: true}
  ];
  for (const output of bad) {
    assert.throws(() => decodeRecipe(JSON.stringify({version: 2, ...mesh, output})));
    assert.throws(() => encodeRecipe({...mesh, output}));
  }
  assert.throws(() => dimensions('16:9', 1500));
  assert.throws(() => dimensions('11:7'));
});

test('field pulls have equal influence at the same physical distance in portrait and landscape', () => {
  const center = {x: .5, y: .5};
  const [a] = pull([{x: .61, y: .5, color: '#333333'}], center, .1, .1, 16 / 9);
  const [b] = pull([{x: .5, y: .61, color: '#333333'}], center, .1, .1, 9 / 16);
  assert.ok(Math.abs(a.x - b.y) < 1e-10);
  assert.ok(Math.abs(a.y - b.x) < 1e-10);
});
