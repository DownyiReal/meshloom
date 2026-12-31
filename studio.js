(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const clone = obj => JSON.parse(JSON.stringify(obj));
  const {presets, formats, dimensions, render, sampler, css} = Meshloom;
  const sliders = ['blend', 'flow', 'grain'];
  const hex = rgb => '#' + rgb.map(c => Math.round(c).toString(16).padStart(2, '0')).join('').toUpperCase();
  const clamp = value => Math.max(.02, Math.min(.98, value));
  const limit = 9;
  const defaultOutput = {ratio: '8:5', edge: formats['8:5'].initial};
  let output = {...defaultOutput};
  let mesh = clone(presets[0]);
  let selected = 0;
  let drag = null;

  // Commit one snapshot per gesture, even if a slider emitted many input events.
  const snapshot = () => JSON.stringify({mesh, output});
  let history = [snapshot()], step = 0;
  function updateButtons() {
    $('undo').disabled = step === 0;
    $('redo').disabled = step === history.length - 1;
  }
  function commit() {
    const current = snapshot();
    if (history[step] === current) return;
    history = history.slice(0, step + 1);
    history.push(current);
    if (history.length > 100) history.shift();
    step = history.length - 1;
    updateButtons();
  }
  function travel(delta) {
    if (drag || !history[step + delta]) return;
    step += delta;
    ({mesh, output} = JSON.parse(history[step]));
    updateButtons();
    build();
  }
  $('undo').onclick = () => travel(-1);
  $('redo').onclick = () => travel(1);

  // Keep the entire field visible. Changing format never crops, rescales or
  // rounds the underlying pin coordinates.
  function aspect() {
    const {width, height} = dimensions(output.ratio, output.edge);
    return width / height;
  }

  function fitInside(length) {
    const [x, y] = output.ratio.split(':').map(Number);
    const scale = Math.round(length / Math.max(x, y));
    return {width: x * scale, height: y * scale};
  }

  function syncOutput() {
    const {ratio, edge} = output;
    const board = $('board');
    board.style.setProperty('--aspect', aspect());
    board.classList.toggle('tall', aspect() <= 1);
    board.style.setProperty('--brush', 23 / Math.min(1, aspect()) + '%');
    const select = $('resolution');
    if (board.dataset.ratio !== ratio) {
      board.dataset.ratio = ratio;
      for (const radio of $('formats').querySelectorAll('input')) radio.checked = radio.value === ratio;
      select.replaceChildren(...formats[ratio].edges.map(size => {
        const {width, height} = dimensions(ratio, size);
        return new Option(width + ' × ' + height, size);
      }));
    }
    select.value = String(edge);
    const {width, height} = dimensions(ratio, edge);
    $('art').setAttribute('aria-label', 'Mesh gradient preview, ' + ratio + ', ' + width + ' by ' + height);
    $('download').title = 'Export ' + width + ' × ' + height + ' PNG';
  }

  for (const [ratio, info] of Object.entries(formats)) {
    const label = document.createElement('label');
    label.title = info.label + ' · ' + ratio;
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'ratio';
    radio.value = ratio;
    radio.setAttribute('aria-label', ratio + ' ' + info.label);
    const icon = document.createElement('span');
    icon.className = 'shape';
    icon.setAttribute('aria-hidden', 'true');
    const {width, height} = dimensions(ratio);
    const scale = Math.min(23 / width, 18 / height);
    icon.style.setProperty('--w', Math.round(width * scale) + 'px');
    icon.style.setProperty('--h', Math.round(height * scale) + 'px');
    label.append(radio, icon, ratio);
    $('formats').append(label);
    radio.onchange = () => {
      if (!radio.checked) return;
      output = {ratio, edge: info.initial};
      syncOutput(); commit(); paint();
    };
  }
  $('resolution').onchange = e => {
    output.edge = +e.target.value;
    syncOutput(); commit();
  };

  let frame;
  function paint(fast = false) {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const canvas = $('art');
      const {width, height} = fitInside(fast ? 576 : 1280);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      render(canvas, mesh, fast ? 176 : 640);
      const state = JSON.stringify(mesh);
      [...$('gallery').children].forEach((el, i) => {
        const current = state === JSON.stringify(presets[i]);
        el.classList.toggle('current', current);
        el.setAttribute('aria-current', String(current));
      });
    });
  }

  let messageTimer;
  function notify(message) {
    clearTimeout(messageTimer);
    $('status').textContent = message;
    messageTimer = setTimeout(() => $('status').textContent = '', 2000);
  }
  function showPins(visible) {
    $('pins').hidden = !visible;
    $('preview').setAttribute('aria-pressed', String(!visible));
    $('preview').title = visible ? 'Hide points (H)' : 'Show points (H)';
    $('preview').setAttribute('aria-label', visible ? 'Hide points' : 'Show points');
  }
  $('preview').onclick = () => showPins($('pins').hidden);
  function choose(i) {
    selected = i;
    for (const id of ['pins', 'colors']) {
      [...$(id).children].forEach((el, j) => el.classList.toggle('pick', j === i));
    }
  }

  function pointer(e) {
    const rect = $('surface').getBoundingClientRect();
    return {x: clamp((e.clientX - rect.left) / rect.width),
      y: clamp((e.clientY - rect.top) / rect.height)};
  }
  function updatePin(i) {
    const pin = $('pins').children[i];
    const {x, y, color} = mesh.points[i];
    pin.dataset.color = color;
    pin.style.left = x * 100 + '%';
    pin.style.top = y * 100 + '%';
    pin.style.setProperty('--color', color);
    const label = 'Point ' + (i + 1) + ', ' + color + ', X ' +
      Math.round(x * 100) + '%, Y ' + Math.round(y * 100) + '%';
    pin.setAttribute('aria-label', label + '. Move with arrow keys. Press Enter to edit color.');
    pin.title = label + ' · Drag or use arrows to move';
  }
  function add(pos) {
    if (mesh.points.length >= limit) return;
    // Sample the field before insertion so the extra point fits its surroundings.
    const color = hex(sampler(mesh)(pos.x, pos.y));
    mesh.points.push({...pos, color});
    selected = mesh.points.length - 1;
    commit(); build();
    showPins(true);
    $('pins').children[selected].focus({preventScroll: true});
  }
  $('add').onclick = () => {
    // Place additions where they have room to move.
    let best, max = 0;
    for (let x = .15; x <= .91; x += .15) {
      for (let y = .2; y <= .81; y += .2) {
        const nearest = Math.min(...mesh.points.map(p => Math.hypot(p.x - x, p.y - y)));
        if (nearest > max) { best = {x, y}; max = nearest; }
      }
    }
    add(best);
  };
  $('pins').ondblclick = e => { if (e.target === $('pins')) add(pointer(e)); };
  function remove(i) {
    if (mesh.points.length <= 2) return;
    mesh.points.splice(i, 1);
    selected = Math.min(i, mesh.points.length - 1);
    commit(); build();
    $('colors').children[selected].querySelector('.hex').focus({preventScroll: true});
  }

  // Grabbing the space between pins pulls a neighborhood of the field.
  // Compute displacements from the pointer-down snapshot to avoid drift.
  const pins = $('pins');
  function bend(initial, origin, dx, dy) {
    Meshloom.pull(initial, origin, dx, dy, aspect()).forEach(({x, y}, i) => {
      Object.assign(mesh.points[i], {x, y});
      updatePin(i);
    });
  }
  pins.onpointerdown = e => {
    if (e.target !== pins || drag || e.button !== 0) return;
    pins.setPointerCapture(e.pointerId);
    drag = {id: e.pointerId, initial: clone(mesh.points), start: pointer(e)};
  };
  pins.onpointermove = e => {
    if (!drag?.initial || e.pointerId !== drag.id || e.target !== pins) return;
    const pos = pointer(e);
    const dx = pos.x - drag.start.x, dy = pos.y - drag.start.y;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < .005) return;
    drag.moved = true;
    $('grip').hidden = false;
    $('grip').style.left = pos.x * 100 + '%';
    $('grip').style.top = pos.y * 100 + '%';
    bend(drag.initial, drag.start, dx, dy);
    paint(true);
  };
  pins.onlostpointercapture = e => {
    if (!drag?.initial || e.pointerId !== drag.id || e.target !== pins) return;
    drag = null;
    $('grip').hidden = true;
    commit(); paint();
  };

  function mountPoint(p, i) {
    const pin = document.createElement('button');
    pin.className = 'pin';
    $('pins').append(pin);
    updatePin(i);
    pin.onfocus = () => choose(i);
    pin.onpointerdown = e => {
      if (drag || e.button !== 0) return;
      choose(i);
      pin.setPointerCapture(e.pointerId);
      drag = {id: e.pointerId, start: pointer(e), x: p.x, y: p.y};
    };
    pin.onpointermove = e => {
      if (drag?.id !== e.pointerId) return;
      const pos = pointer(e);
      p.x = clamp(pos.x - drag.start.x + drag.x);
      p.y = clamp(pos.y - drag.start.y + drag.y);
      updatePin(i); paint(true);
    };
    pin.onlostpointercapture = e => {
      if (drag?.id !== e.pointerId) return;
      drag = null;
      commit(); paint();
    };
    pin.onkeydown = e => {
      const diff = {ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowDown: [0,1], ArrowUp: [0,-1]}[e.key];
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(i); return; }
      if (!diff) return;
      e.preventDefault();
      const delta = e.shiftKey ? .05 : .005;
      if (e.altKey) {
        bend(mesh.points, p, diff[0] * delta, diff[1] * delta);
      } else {
        p.x = clamp(p.x + diff[0] * delta);
        p.y = clamp(p.y + diff[1] * delta);
        updatePin(i);
      }
      commit(); paint();
    };

    const row = document.createElement('div');
    row.className = 'stop';
    row.innerHTML = '<input type="color"><input class="hex" maxlength="7" spellcheck="false" pattern="#?[a-fA-F0-9]{6}" required>' +
      '<button><svg><use href="#i-remove"/></svg></button>';
    const [picker, text, del] = row.children;
    $('colors').append(row);
    picker.setAttribute('aria-label', 'Pick color ' + (i + 1));
    text.setAttribute('aria-label', 'Hex color ' + (i + 1));
    del.setAttribute('aria-label', 'Remove point ' + (i + 1));
    del.disabled = mesh.points.length <= 2;
    del.onclick = () => remove(i);
    picker.value = text.value = p.color;
    picker.style.setProperty('--color', p.color);
    row.onfocusin = () => choose(i);
    row.onclick = e => { if (e.target === row) { choose(i); text.select(); } };
    pin.onclick = e => { if (e.detail === 0) picker.click(); };
    function recolor(value) {
      p.color = value.toUpperCase();
      picker.style.setProperty('--color', p.color);
      updatePin(i); paint();
    }
    picker.oninput = () => { recolor(picker.value); text.value = p.color; };
    picker.onchange = () => { picker.oninput(); commit(); };
    text.oninput = () => {
      if (!text.validity.valid) return;
      recolor('#' + text.value.replace('#', ''));
      picker.value = p.color;
    };
    text.onkeydown = e => { if (e.key === 'Enter') text.blur(); };
    text.onblur = () => { text.value = p.color; commit(); };
  }

  function syncSlider(name) {
    const slider = $(name);
    slider.value = mesh[name];
    slider.style.setProperty('--value', mesh[name] + '%');
    slider.previousElementSibling.value = mesh[name] + '%';
  }
  sliders.forEach(name => {
    $(name).oninput = e => { mesh[name] = +e.target.value; syncSlider(name); paint(true); };
    $(name).onchange = () => { commit(); paint(); };
  });
  function build() {
    drag = null;
    syncOutput();
    $('grip').hidden = true;
    $('pins').replaceChildren();
    $('colors').replaceChildren();
    mesh.points.forEach(mountPoint);
    choose(Math.min(selected, mesh.points.length - 1));
    sliders.forEach(syncSlider);
    $('count').textContent = mesh.points.length;
    $('add').disabled = mesh.points.length >= limit;
    paint();
  }

  presets.forEach(preset => {
    const button = document.createElement('button');
    button.className = 'swatch';
    const sample = document.createElement('canvas');
    sample.width = 300; sample.height = 150;
    render(sample, preset);
    button.append(sample, preset.name);
    button.onclick = () => { mesh = clone(preset); selected = 0; commit(); build(); };
    $('gallery').append(button);
  });
  $('shuffle').onclick = () => {
    const list = mesh.points;
    // Sattolo shuffle ensures each point gets a different source index.
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * i);
      [list[i].color, list[j].color] = [list[j].color, list[i].color];
    }
    commit(); build();
  };

  const dialog = document.querySelector('dialog');
  $('css').onclick = () => {
    const rule = css(mesh);
    $('sample').style.cssText = rule;
    $('sample').style.aspectRatio = String(aspect());
    $('sample').style.width = 'min(100%, ' + (220 * aspect()) + 'px)';
    $('code').value = rule;
    $('copy').textContent = 'Copy CSS';
    dialog.showModal();
  };
  $('close').onclick = () => dialog.close();
  $('copy').onclick = async () => {
    $('code').select();
    try {
      await navigator.clipboard.writeText($('code').value);
      $('copy').textContent = 'Copied';
    } catch {
      $('copy').textContent = document.execCommand('copy') ? 'Copied' : 'Press Ctrl or Cmd + C';
    }
  };
  function download(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  $('save').onclick = () => {
    const original = output.ratio === defaultOutput.ratio && output.edge === defaultOutput.edge;
    const recipe = Meshloom.encodeRecipe(original ? mesh : {...mesh, output});
    download(new Blob([recipe], {type: 'application/json'}), 'meshloom.json');
    notify('Editable recipe saved');
  };

  async function traceImage(file, count) {
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/avif'].includes(file.type)) {
      throw new Error('Unsupported image');
    }
    if (file.size > 24 * 1024 * 1024) throw new Error('Image too large');
    // Downsample immediately. Neither the file nor the raster enters design history.
    const {width, height} = fitInside(96);
    const bitmap = await createImageBitmap(file, {resizeWidth: width, resizeHeight: height, resizeQuality: 'high'});
    const scratch = document.createElement('canvas');
    scratch.width = width; scratch.height = height;
    const ctx = scratch.getContext('2d');
    try {
      ctx.drawImage(bitmap, 0, 0, scratch.width, scratch.height);
      return Meshloom.trace(ctx.getImageData(0, 0, scratch.width, scratch.height), count);
    } finally {
      bitmap.close();
      scratch.width = 0;
    }
  }

  let loadId = 0;
  async function openDesign(file, kind) {
    if (!file || dialog.open || drag) return;
    const request = ++loadId;
    const before = snapshot();
    const recipe = kind === 'recipe';
    try {
      let next, nextOutput = output;
      if (recipe) {
        if (file.size > 8192) throw new Error('Recipe too large');
        const {output: savedOutput, ...restored} = Meshloom.decodeRecipe(await file.text());
        nextOutput = savedOutput || {...defaultOutput};
        const match = presets.find(preset =>
          Meshloom.encodeRecipe(preset) === Meshloom.encodeRecipe(restored));
        next = match ? clone(match) : {name: 'Recipe', ...restored};
      } else {
        notify('Sampling image…');
        const points = await traceImage(file, mesh.points.length);
        next = {name: 'Trace', blend: 32, flow: 12, grain: mesh.grain, points};
      }
      if (request !== loadId) return;
      if (drag || before !== snapshot()) return notify('Import paused. Reopen to replace recent edits.');
      output = nextOutput;
      mesh = next;
      selected = 0;
      commit(); build(); showPins(true);
      notify(recipe ? 'Recipe opened' : mesh.points.length + ' color points sampled');
    } catch (error) {
      if (request !== loadId) return;
      if (error.message === 'No visible pixels') return notify('This image is transparent. Try another image.');
      notify(recipe ? 'Choose a valid Meshloom JSON recipe (up to 8 KB).' :
        'Choose a PNG, JPEG, WebP or AVIF image up to 24 MB.');
    }
  }
  for (const [action, kind] of [['trace', 'image'], ['open', 'recipe']]) {
    const field = $(kind + 'File');
    $(action).onclick = () => field.click();
    field.onchange = () => {
      const file = field.files[0];
      field.value = '';
      openDesign(file, kind);
    };
  }
  const fileDrag = e => e.dataTransfer?.types.includes('Files');
  let depth = 0;
  document.addEventListener('dragenter', e => {
    if (!fileDrag(e)) return;
    e.preventDefault();
    depth++;
    if (!dialog.open) $('drop').hidden = false;
  });
  document.addEventListener('dragleave', e => {
    if (fileDrag(e) && --depth <= 0) { depth = 0; $('drop').hidden = true; }
  });
  document.addEventListener('dragover', e => {
    if (!fileDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = dialog.open ? 'none' : 'copy';
  });
  document.addEventListener('drop', e => {
    e.preventDefault();
    depth = 0; $('drop').hidden = true;
    const files = e.dataTransfer.files;
    if (files.length !== 1) return notify('Drop one image or recipe at a time.');
    const file = files[0];
    openDesign(file, /\.json$/i.test(file.name) || file.type === 'application/json' ? 'recipe' : 'image');
  });

  $('download').onclick = async () => {
    $('download').disabled = true;
    const image = document.createElement('canvas');
    const {width, height} = dimensions(output.ratio, output.edge);
    image.width = width;
    image.height = height;
    const state = clone(mesh);
    try {
      render(image, state, 960);
      const file = await new Promise(resolve => image.toBlob(resolve, 'image/png'));
      download(file, 'meshloom-' + state.name.toLowerCase() + '-' + image.width + 'x' + image.height + '.png');
      notify('PNG ready · ' + image.width + ' × ' + image.height);
    } catch {
      notify('Export failed. Try a smaller size.');
    } finally { $('download').disabled = false; }
  };

  document.addEventListener('keydown', e => {
    if (dialog.open || e.target.matches('input:not([type=range]):not([type=radio]), textarea')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault(); travel(e.shiftKey ? 1 : -1);
    } else if (e.key.toLowerCase() === 'h' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      $('preview').click();
    }
  });
  build();
})();
