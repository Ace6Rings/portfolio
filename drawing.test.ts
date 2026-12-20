import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function loadDrawing() {
  const source = fs.readFileSync('drawing.js', 'utf8');
  const context = {
    escapeText: (s: string) =>
      String(s).replace(/[&<>"']/g, (c) =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!)
      ),
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  return vm.runInContext('schematic',context) as (
    current: { id: string; title: string },
    sheets: Array<{ id: string; title: string; file: string; parent?: string }>
  ) => {
    width: number;
    height: number;
    svg: string;
    parts: Array<{ x: number; y: number; pins: Array<{ x: number; y: number }>; svg: string }>;
    wires: Array<Array<{ x: number; y: number }>>;
  };
}

for (const project of ['Aceputer', 'AceputerV2']) {
  const slug = project.toLowerCase();
  const sheets = [
    { id: `schematic/${slug}`, title: project, file: `${project}.kicad_sch` },
    { id: `about/${slug}`, title: 'About Me', file: 'about_me.kicad_sch', parent: `schematic/${slug}` },
    { id: `report/${slug}`, title: `${project} report`, file: `${slug}.md`, parent: `schematic/${slug}` },
    { id: `resume/${slug}`, title: 'Resume', file: 'resume.kicad_sch', parent: `schematic/${slug}` },
  ];

  test(`${project}: dragging About Me keeps supply nets separate and supports undo`, () => {
    const d = loadDrawing()(sheets[0], sheets);
    const index = d.parts.findIndex(p => p.svg.includes('#about/'));
    const part = d.parts[index];
    const { x, y } = part;
    const nets = { innerHTML: '' };
    const paper = {
      querySelectorAll: () => [],
      querySelector: (selector: string) => selector === '#nets' ? nets : { replaceChildren() {} },
    };
    const wireEditor = vm.runInNewContext(fs.readFileSync('wiring.js', 'utf8') + '\nwireEditor');
    const editor = wireEditor(d, paper);
    const initial = nets.innerHTML;

    editor.begin(index);
    editor.move(0, 120);
    assert.equal(editor.drop(), true);
    assert.equal(part.y, y + 120);
    const moved = nets.innerHTML;
    assert.equal(moved.match(/class="junction"/g)?.length, 3);

    // Traverse the rendered wire endpoints, allowing unconnected crossings.
    const reachable = new Set([`${x},${part.y + part.pins[0].y}`]);
    const edges = [...moved.matchAll(/class="wire" d="M([\d,]+)L([\d,]+)"/g)];
    let previous;
    do {
      previous = reachable.size;
      for (const [, a, b] of edges) {
        if (reachable.has(a)) reachable.add(b);
        if (reachable.has(b)) reachable.add(a);
      }
    } while (reachable.size !== previous);
    assert.ok(reachable.has('210,350'), 'VCC still reaches the supply');
    assert.ok(!reachable.has('210,520'), 'VCC must never reach ground');
    editor.edit('undo');
    assert.equal(nets.innerHTML, initial);
    editor.edit('redo');
    assert.equal(nets.innerHTML, moved);
    editor.edit('undo');
    editor.begin(index);
    editor.move(80, 0);
    assert.equal(editor.drop(), false);
    assert.equal(part.x, x);
    assert.equal(nets.innerHTML, initial);
  });

  test(`${project}: A4 worksheet resized to 1500 width preserving ratio`, () => {
    const schematic = loadDrawing();
    const d = schematic(sheets[0], sheets);
    assert.equal(d.width, 1500);
    assert.ok(Math.abs(d.height - (1500 * 210.0072) / 297.0022) < 1e-6);
    assert.ok(d.svg.includes(`width="1500" height="${d.height}" href="pc/${project}.svg"`));
  });

  test(`${project}: all parts, pins, and wires shifted cleanly on integer 10-unit grid`, () => {
    const schematic = loadDrawing();
    const d = schematic(sheets[0], sheets);
    for (const p of d.parts) {
      assert.equal(p.x % 10, 0, `part x=${p.x} not on 10-unit grid`);
      assert.equal(p.y % 10, 0, `part y=${p.y} not on 10-unit grid`);
      for (const pin of p.pins) {
        assert.equal((p.x + pin.x) % 10, 0, `pin world x not on 10-unit grid`);
        assert.equal((p.y + pin.y) % 10, 0, `pin world y not on 10-unit grid`);
      }
    }
    for (const [a, b] of d.wires) {
      assert.equal(a.x % 10, 0);
      assert.equal(a.y % 10, 0);
      assert.equal(b.x % 10, 0);
      assert.equal(b.y % 10, 0);
      assert.ok(a.x === b.x || a.y === b.y, 'wire segment should remain orthogonal');
    }
  });

  test(`${project}: schematic clears KiCad inner border and bottom-right title block`, () => {
    const schematic = loadDrawing();
    const d = schematic(sheets[0], sheets);
    const scale = d.width / 297.0022;
    const border = {
      left: 12 * scale,
      right: 285.0022 * scale,
      top: 12 * scale,
      bottom: 198.0072 * scale,
    };
    const titleBlock = { left: 177.0022 * scale, top: 166.0072 * scale };

    // Verify every wire endpoint and part pin clears borders and title block with generous margin.
    const points = [
      ...d.wires.flat(),
      ...d.parts.flatMap((p) => p.pins.map((pin) => ({ x: p.x + pin.x, y: p.y + pin.y }))),
    ];
    const minX = Math.min(...points.map((p) => p.x));
    const maxX = Math.max(...points.map((p) => p.x));
    const minY = Math.min(...points.map((p) => p.y));
    const maxY = Math.max(...points.map((p) => p.y));

    assert.ok(minX - border.left > 100, `left margin too small: ${minX - border.left}`);
    assert.ok(border.right - maxX > 150, `right margin too small: ${border.right - maxX}`);
    assert.ok(minY - border.top > 100, `top margin too small: ${minY - border.top}`);
    assert.ok(titleBlock.top - maxY > 150, `title block clearance too small: ${titleBlock.top - maxY}`);
    assert.ok(border.bottom - maxY > 250, `bottom margin too small: ${border.bottom - maxY}`);
  });

  test(`${project}: every component pin lands on at least one wire or aligned trunk`, () => {
    const schematic = loadDrawing();
    const d = schematic(sheets[0], sheets);
    const onSegment = (pt: { x: number; y: number }, [a, b]: Array<{ x: number; y: number }>) =>
      pt.x >= Math.min(a.x, b.x) &&
      pt.x <= Math.max(a.x, b.x) &&
      pt.y >= Math.min(a.y, b.y) &&
      pt.y <= Math.max(a.y, b.y) &&
      (a.x === b.x ? pt.x === a.x : pt.y === a.y);

    for (const p of d.parts) {
      for (const pin of p.pins) {
        const wp = { x: p.x + pin.x, y: p.y + pin.y };
        assert.ok(
          d.wires.some((w) => onSegment(wp, w)),
          `unconnected pin at (${wp.x}, ${wp.y})`
        );
      }
    }
  });
}
