# Meshloom

Turn a photo into a mesh gradient you can reshape by hand. Pull the colors apart, preview a vertical video cover or a wide banner and export a PNG at the dimensions you need. Everything runs locally in the browser.

[**Try Meshloom online**](https://downyireal.github.io/DownyiReal/tools/meshloom.html) · [Download ZIP](https://github.com/DownyiReal/meshloom/archive/refs/heads/main.zip) · [MIT license](LICENSE) · Works offline

<picture>
  <source media="(prefers-reduced-motion: no-preference)" srcset="demo.webp">
  <img src="preview.jpg" alt="Meshloom editing the Afterglow preset" width="100%">
</picture>

## Start

Download the repository, unzip it and open **index.html** in a modern browser. No build, network access or account required.

1. Pick a format under **Canvas**. Choose a preset or drop a photo onto the canvas. On a phone, tap **Trace image**.
2. Drag a point to move one color. Drag the space between points to pull a whole region. A single undo reverses the gesture.
3. Double-click empty space to add a sampled point. The **+** button finds an open spot for you. Click a swatch to change its color or type a six-digit hex value.
4. Set transition width with **Blend**, bend the field with **Flow** and add a monochrome texture with **Grain**.

## Make a cover or banner

Choose **9:16** for a vertical video cover. The canvas switches to portrait and the size menu selects **1080 × 1920**. Drag the colors away from the area where your title will go. Press **H** to check the background without the points, then choose **Export PNG**.

For a matching banner, choose **3:1** and export again. Every point keeps its relative position, so the whole gradient fits the new frame without cropping. A point one quarter of the way across the canvas stays one quarter of the way across. The dotted workspace and editing controls stay out of the PNG.

| Canvas | Use | Initial PNG, px | Largest PNG, px |
| --- | --- | ---: | ---: |
| 8:5 | Desktop background | 2560 × 1600 | 3840 × 2400 |
| 16:9 | Widescreen video | 1920 × 1080 | 3840 × 2160 |
| 3:1 | Banner | 1500 × 500 | 3840 × 1280 |
| 1:1 | Square artwork | 1080 × 1080 | 3072 × 3072 |
| 4:5 | Portrait post | 1080 × 1350 | 2560 × 3200 |
| 9:16 | Vertical video | 1080 × 1920 | 2160 × 3840 |

The menu beside **Canvas** offers four sizes per format. Choosing a different format selects its initial size. Changing a preset keeps your selected dimensions. Undo and redo cover both artwork and output settings.

## Trace a photo

Try a sunset reflected in water. Meshloom groups pixels by both color and position, so the sky and its reflection can become separate points. Move one side of the reflection, change its color, or push Flow up for a more abstract result.

Trace uses the current number of points (two to nine). Add or remove points before importing to control the level of detail. The image is sampled across the selected frame at 96 pixels on the long edge. Transparent pixels carry less weight. A flat color can produce multiple points of the same hue.

Use PNG, JPEG, WebP or browser-supported AVIF files up to 24 MiB. The editor discards the original image after tracing. History and saved recipes contain no source pixels, filenames or photo metadata.

## Keep editing or export

- **Save recipe** downloads a small JSON file. Drop it back onto the canvas or click **Open recipe** to restore the colors, positions, texture and output settings. The editor keeps up to 100 history states in this tab. Save a recipe before closing it.
- **Export PNG** renders the selected dimensions with full-resolution grain. The filename includes the pixel size.
- **CSS** previews editable gradients in the chosen format. The copied background adapts to its container. It uses different blending and omits flow and grain.

The original 8:5 size of 2560 × 1600 uses **version 1** recipes. Existing version 1 files open with these settings. Other sizes use **version 2**, which adds an output ratio and long edge. Earlier releases of Meshloom can open version 1 files only.

## Keyboard

- Tab to the format picker and use the arrow keys to switch ratios.
- Tab to a point and use the arrow keys to move it. Hold Shift for larger steps or Alt/Option to pull nearby colors along.
- Enter opens its color picker. Delete removes it.
- H hides or reveals the points.
- Ctrl/Cmd + Z undoes an edit. Add Shift to redo.

## Use the renderer on its own

Copy **mesh.js** into a project. It exposes a classic browser script and a CommonJS export. The editor and its CSS are optional.

```html
<canvas id="cover" width="1600" height="1000"></canvas>
<script src="mesh.js"></script>
<script>
  const mesh = {
    blend: 35, flow: 62, grain: 14,
    points: [
      {x: 0.17, y: 0.24, color: '#041635'},
      {x: 0.54, y: 0.85, color: '#475DFF'},
      {x: 0.80, y: 0.30, color: '#7DFFF4'}
    ]
  };
  Meshloom.render(document.querySelector('#cover'), mesh);
</script>
```

- `Meshloom.sampler(mesh)` returns a function `(x, y, out?) => [r, g, b]` for the continuous field, before grain. Coordinates range from 0 to 1, measured from the top left. Supply an array of three numbers to reuse its storage.
- `Meshloom.render(canvas, mesh, quality = 640)` paints at the canvas dimensions. Quality caps the longest edge of the intermediate field. Higher values trade speed for smoother detail at sharp transitions.
- `Meshloom.css(mesh)` returns a CSS background declaration for a trusted mesh. Use six-digit hex colors with the leading # and numeric controls from 0 to 100.
- `Meshloom.presets` contains the six starter meshes.
- `Meshloom.formats` lists the supported aspect ratios, initial long edge and available pixel sizes. `Meshloom.dimensions('9:16', 1920)` returns `{width: 1080, height: 1920}`. Omit the second argument to use the initial size.
- `Meshloom.trace(imageData, count = 6)` returns color points for a small RGBA raster of at most 65,536 pixels. It uses deterministic farthest-point seeding and nine rounds of alpha-weighted clustering in color and position space.
- `Meshloom.pull(points, origin, dx, dy, aspect = 8 / 5)` returns a new list of points. Set the aspect to canvas width divided by height for a circular brush. Pass an origin such as `{x: .5, y: .5}` and the displacement from the start of the drag in fractions of the frame.
- `Meshloom.encodeRecipe(mesh)` writes version 1 unless you include an `output` object. `Meshloom.decodeRecipe(text)` validates versions 1 and 2 and returns a fresh mesh. It rejects extra fields, invalid colors, nonnumeric coordinates, out-of-range controls and unsupported dimensions or versions. The editor limits recipe files to 8 KiB.

This example traces a small canvas and restores the recipe on a larger vertical canvas.

```js
const pixels = thumbnail.getContext('2d').getImageData(0, 0, 54, 96);
const points = Meshloom.trace(pixels, 7);
const recipe = Meshloom.encodeRecipe({
  points, blend: 29, flow: 15, grain: 12,
  output: {ratio: '9:16', edge: 1920}
});
const restored = Meshloom.decodeRecipe(recipe);
const {ratio, edge} = restored.output;
const cover = document.createElement('canvas');
Object.assign(cover, Meshloom.dimensions(ratio, edge));
Meshloom.render(cover, restored);
```

The sampler moves pins and pixels through the same sinusoidal field. It computes a Gaussian weight for each pin based on its distance from the pixel, then averages the sRGB channels using those weights. Pins influence the color nearby, so overlapping points can mix even at their centers. The renderer scales the sampled field to the canvas before adding seeded grain at full resolution.

## Test

Run `node --test` with Node.js 20 or newer. Tests cover blending, coincident points, extreme settings, buffer reuse, CSS output, spatial color tracing, field gestures, all 24 output sizes and both recipe versions. No packages to install.
