# Sunwell Market paired camera replay

This isolated experiment uses the current Three.js modules and a Unity 6 Universal Render Pipeline component. It has no input, save data, production app hooks or third-party downloads. It runs a controlled static scene to help decide whether a full game comparison merits further work.

## Prepare a shared fixture

From the repository root with Node 22.12+ or 24, run

```sh
node --test experiments/sunwell-benchmark/test.mjs
node experiments/sunwell-benchmark/export.mjs
```

The generator reads the measured public court, eight counter footprints, shaped canopies, produce displays, water discs, lathed fountain profiles and Sunwell cinematic. It writes the same meshes, normals, transforms and camera samples to a local ignored `sunwell.json`. The default framebuffer is 540×1080. For a handset, pass the actual Unity camera width and height after the script name, for example `1080 2340`. Regenerate once and use those exact bytes on both sides. Record the file SHA-256 alongside the embedded fixture fingerprint.

## Three.js

Serve the repository root through a **local-only** static server, for example `python3 -m http.server 8080 --bind 127.0.0.1` in a clean checkout. Open `http://127.0.0.1:8080/experiments/sunwell-benchmark/` with WebGL 2 enabled. For Android use USB port forwarding on a test device. Run the camera replay with the page visible, then copy the console line starting with `SUNWELL_RESULT`. Record the physical device, browser and graphics renderer.

## Unity 6 URP

1. Use a separate Universal 3D test project with linear colour, render scale 1, no postprocessing and a single camera. Remove default lights, environment volumes and reflection probes. Disable dynamic resolution and use a full-screen camera without extra render features.
2. Copy `SunwellReplay.cs` and the generated `sunwell.json` to its Assets folder. Attach the component to the camera. Assign the imported TextAsset and a plain opaque Universal Render Pipeline/Lit material without textures. Keep the material referenced by the scene when building.
3. Set Game view to the fixture resolution for inspection. On device, choose a matching resolution or regenerate both fixtures for the dimensions printed on mismatch. The component rejects a mismatched framebuffer. Enter Play or launch the isolated scene on device and read `SUNWELL_RESULT` in the log. Restart the scene between trials.

## Interpretation

Each client draws 60 warm-up frames and the same 390 sampled camera poses, one per frame. Camera cuts are retained and cinematic fades omitted. Both report nearest-rank median, 95th and 99th percentile frame intervals and average FPS. This measures callback spacing, which includes scheduling, refresh rate and presentation pacing. It does not time GPU work directly. Three uses east/up/negative north. Unity reflects positions, normals and camera targets across Z, preserving each triangle's index order under its clockwise front-face convention.

Pair only runs with matching fingerprints, dimensions, frame counts and refresh settings on the same device. Alternate the order of trials, let the device cool, and record interruptions. Inspect the fountain, canopy undersides and east/west orientation in both views. Compare release players on hardware before drawing any conclusion. Browser compositing, shading, batching and engine defaults can still differ.

Scope is 405 static objects with shared geometries and plain materials. Production instancing, cloth and stone textures, reflections, shadows, residents, character animation, camera obstruction, interaction and save recovery are outside this test. The next comparison should include those on the full route and measure memory, thermal behaviour and input latency. This component is source for an isolated Unity scene, not a compiled Unity player or an engine migration.
