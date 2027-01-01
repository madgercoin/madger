import { Buffer } from 'node:buffer';
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(
  new URL("../src/lib/burrowRun.ts", import.meta.url),
  "utf8",
);
const javascript = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const rules = await import(
  `data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`
);

test("ordinary slow frames consume their full time; stalls pause without unseen damage", () => {
  let state = { ...rules.freshSimulation(), spawnIn: 1.4, run: { ...rules.freshRun(), shield: 4, magnet: 3, burst: 2 } };
  let split = state;
  for (let i = 0; i < 3; i++) split = rules.stepSimulation(split, 0.1, () => 0.5).state;
  const slow = rules.advanceSimulation(state, 0.3, () => 0.5);
  assert.ok(Math.abs(slow.state.elapsed - 0.3) < 1e-9);
  assert.ok(Math.abs(slow.state.elapsed - split.elapsed) < 1e-9);
  assert.deepEqual({ ...slow.state, elapsed: split.elapsed }, split);
  for (const seconds of [1, Infinity, NaN, -1]) {
    const interrupted = rules.advanceSimulation(state, seconds);
    assert.equal(interrupted.interrupted, true); assert.equal(interrupted.state, state);
    assert.deepEqual(interrupted.events, []);
  }
  state = { ...state, elapsed: 59.9 };
  const ending = rules.advanceSimulation(state, 0.3);
  assert.equal(ending.ended, "time"); assert.equal(ending.state.elapsed, 60);
  assert.equal(rules.advanceSimulation(ending.state, 0.3).state, ending.state);
});
test("native rules preserve scoring, grit, and phase boundaries", () => {
  let run = rules.freshRun();
  for (let index = 0; index < 5; index += 1)
    run = rules.applyPickup(run, "signal");
  assert.equal(run.score, 600);
  assert.equal(rules.multiplierFor(run.streak), 2);
  assert.equal(rules.applyPickup(run, "noise").grit, 2);
  assert.equal(rules.phaseFor(20).id, "deep");
  assert.equal(rules.phaseFor(40).id, "bedrock");
});

test("native record normalization rejects corrupt values and bounds mark history", () => {
  const marks = Array.from(
    { length: 35 },
    (_, index) => `2026-09-${String(index + 1).padStart(2, "0")}`,
  );
  const record = rules.sanitizeRecord({
    runs: -1,
    signals: "bad",
    bestScore: 900,
    bestStreak: 5,
    marks: [...marks, "nope", marks[34]],
  });
  assert.equal(record.runs, 0);
  assert.equal(record.signals, 0);
  assert.equal(record.bestScore, 900);
  assert.equal(record.marks.length, 30);
});

test("shield covers one hit without breaking the combo; recovery prevents stacked damage", () => {
  let run = { ...rules.freshRun(), streak: 12 };
  run = rules.applyPickup(run, "shield");
  run = rules.applyPickup(run, "noise");
  assert.equal(run.grit, 3);
  assert.equal(run.shield, 0);
  assert.equal(run.streak, 12);
  assert.equal(rules.applyPickup(run, "noise"), run);
  const exposed = rules.applyPickup({ ...run, invulnerable: 0 }, "noise");
  assert.equal(exposed.grit, 2);
  assert.equal(exposed.streak, 0);
});

test("burst requires a charge, doubles signal points, and expires on game time", () => {
  const empty = rules.freshRun();
  assert.equal(rules.activateBurst(empty), empty);
  let run = empty;
  for (let i = 0; i < 13; i++) run = rules.applyPickup(run, "signal");
  assert.equal(run.energy, rules.BURST_COST);
  run = rules.activateBurst(run);
  assert.equal(run.energy, 0);
  assert.equal(run.burst, 3);
  assert.equal(rules.activateBurst(run), run);
  const signal = rules.applyPickup(run, "signal");
  assert.equal(signal.score - run.score, 600);
  const smashed = rules.applyPickup(run, "noise");
  assert.equal(smashed.score - run.score, 100);
  assert.equal(smashed.grit, 3);
  let state = { ...rules.freshSimulation(), run, spawnIn: 100 };
  for (let i = 0; i < 31; i++) state = rules.stepSimulation(state, 0.1).state;
  assert.equal(state.run.burst, 0);
});

test("swept collision collects once and the magnet reaches all lanes", () => {
  const items = [0, 1, 2].map((lane) => ({
    id: lane,
    lane,
    type: "signal",
    y: rules.RUNNER_Y - 0.02,
    passed: false,
  }));
  const state = {
    ...rules.freshSimulation(),
    run: { ...rules.freshRun(), magnet: 1 },
    spawnIn: 100,
    entities: items,
  };
  const first = rules.stepSimulation(state, 0.1);
  assert.equal(first.state.run.signals, 3);
  assert.equal(first.state.entities.length, 0);
  assert.equal(rules.stepSimulation(first.state, 0.1).state.run.signals, 3);
  assert.ok(first.state.run.magnet < 1);
  const withoutMagnet = rules.stepSimulation(
    { ...state, run: rules.freshRun() },
    0.1,
  );
  assert.equal(withoutMagnet.state.run.signals, 1);
});

test("nearby dodge is awarded only once, and distant lanes earn no close-call bonus", () => {
  const entity = {
    id: 0,
    lane: 0,
    type: "noise",
    y: rules.RUNNER_Y + 0.04,
    passed: false,
  };
  const base = { ...rules.freshSimulation(), spawnIn: 100, entities: [entity] };
  const first = rules.stepSimulation(base, 0.1);
  assert.equal(first.state.run.score, 50);
  assert.equal(first.state.run.dodges, 1);
  assert.equal(rules.stepSimulation(first.state, 0.1).state.run.score, 50);
  assert.equal(
    rules.stepSimulation({ ...base, lane: 2 }, 0.1).state.run.score,
    0,
  );
});

test("opening waves teach collecting and every hazard row leaves an escape lane", () => {
  for (let index = 0; index < 100; index++) {
    let seed = index + 1;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    assert.ok(
      rules.createWave(random, 3).every((item) => item.type === "signal"),
    );
    for (const elapsed of [8, 20, 40, 59]) {
      const wave = rules.createWave(random, elapsed);
      assert.ok(wave.every((item) => item.lane >= 0 && item.lane <= 2));
      const hazards = wave.filter((item) => item.type === "noise");
      assert.ok(new Set(hazards.map((item) => item.lane)).size < 3);
    }
  }
});

test("simulation ends exactly once, bounds objects, and handles phase changes", () => {
  const ending = rules.stepSimulation(
    { ...rules.freshSimulation(), elapsed: 59.98, spawnIn: 100 },
    0.1,
  );
  assert.equal(ending.ended, "time");
  assert.equal(ending.state.elapsed, 60);
  assert.equal(rules.stepSimulation(ending.state, 0.1).state, ending.state);
  assert.equal(
    rules.stepSimulation(
      { ...rules.freshSimulation(), run: { ...rules.freshRun(), grit: 0 } },
      0.1,
    ).ended,
    "grit",
  );
  assert.ok(
    rules
      .stepSimulation({ ...rules.freshSimulation(), elapsed: 19.99 }, 0.05)
      .events.some((event) => event.kind === "phase"),
  );
  let state = rules.freshSimulation();
  // A shielded soak verifies cleanup throughout all three phases.
  for (let i = 0; i < 1800; i++) {
    const result = rules.stepSimulation(
      { ...state, run: { ...state.run, invulnerable: 1 } },
      1 / 30,
      () => 0.85,
    );
    state = result.state;
    assert.ok(state.entities.length < 35);
    if (result.ended) break;
  }
  assert.equal(rules.phaseFor(state.elapsed).id, "bedrock");
});

const sceneSource = await readFile(new URL("../src/components/burrow-scene.tsx", import.meta.url), "utf8");

test("Classic animated nodes retain identity on unrelated ticks and update on layout or motion preference changes", () => {
  // This source-level hook contract executes the actual initializer bodies.
  // It is not React Native rendering, native-driver performance or input proof.
  function initializer(start, finish) {
    const from = sceneSource.indexOf(start);
    assert.ok(from >= 0, "Missing " + start);
    const to = sceneSource.indexOf(finish, from);
    assert.ok(to > from, "Missing initializer boundary");
    return sceneSource.slice(from, to);
  }
  assert.match(sceneSource, /translateX:\s*runnerTranslateX,/);
  assert.match(sceneSource, /opacity,\s*transform:\s*\[\{\s*translateY\s*\}\]/);
  const runner = new Function("useMemo", "laneMotion", "lanePosition", "RUNNER_Y", "size",
    initializer("  const runnerSize =", "  useEffect") + "return runnerTranslateX;");
  const feedback = new Function("useMemo", "motion", "reducedMotion",
    initializer("  const opacity = useMemo", "  useEffect") + "return {opacity, translateY};");
  const layout = sceneSource.match(/onLayout=\{(\(event\) => \{[\s\S]*?\n      \})\}/);
  assert.ok(layout);
  const layoutHandler = new Function("setSize", "return " + layout[1]);
  const cache = () => {
    let cursor = 0;
    const slots = [];
    return {
      begin() { cursor = 0; },
      memo(fn, deps) {
        const i = cursor++, old = slots[i];
        if (old && old.deps.length === deps.length && old.deps.every((v, j) => Object.is(v, deps[j]))) return old.value;
        const value = fn();
        slots[i] = { deps, value };
        return value;
      },
    };
  };
  const driver = { interpolate(config) { return { config }; } };
  const anotherDriver = { interpolate: driver.interpolate };
  const rc = cache();
  let previous = null, previousWidth = null, previousDriver = null;
  for (const motion of [driver, anotherDriver]) {
    for (const width of [240, 320, 390, 390, 768, 1024, 320]) {
      for (let frame = 0; frame < 30; frame++) {
        rc.begin();
        const current = runner(rc.memo.bind(rc), motion, rules.lanePosition, rules.RUNNER_Y, { width, height: 440 + frame % 2 });
        assert.deepEqual(current.config, {
          inputRange: [0, 1, 2],
          outputRange: [0, 1, 2].map(lane => rules.lanePosition(lane, rules.RUNNER_Y) * width - Math.min(100, width * .27) / 2),
        });
        assert.equal(current === previous, motion === previousDriver && width === previousWidth);
        previous = current; previousWidth = width; previousDriver = motion;
      }
    }
  }
  const fc = cache();
  let last = null, lastCalm = null, lastMotion = null;
  for (const motion of [driver, anotherDriver]) {
    for (const calm of [false, false, true, true, false]) {
      for (let frame = 0; frame < 30; frame++) {
        fc.begin();
        const current = feedback(fc.memo.bind(fc), motion, calm);
        assert.deepEqual(current.opacity.config, { inputRange: [0, .6, 1], outputRange: [1, 1, 0] });
        if (calm) assert.equal(current.translateY, 0);
        else assert.deepEqual(current.translateY.config, { inputRange: [0, 1], outputRange: [0, -36] });
        if (last) {
          assert.equal(current.opacity === last.opacity, motion === lastMotion);
          if (!calm && !lastCalm) assert.equal(current.translateY === last.translateY, motion === lastMotion);
        }
        last = current; lastCalm = calm; lastMotion = motion;
      }
    }
  }
  let size = { width: 320, height: 440 };
  const onLayout = layoutHandler(update => { size = update(size); });
  for (const [width, height] of [[320, 440], [320, 480], [320, 480], [390, 480], [390, 480]]) {
    const prior = size;
    onLayout({ nativeEvent: { layout: { width, height } } });
    assert.deepEqual(size, { width, height });
    assert.equal(size === prior, width === prior.width && height === prior.height);
  }
});
