/** Deterministic, bundled game-art materials for the Records House.
 * Surface finish is authored decoration, not additional canonical geometry. */
import * as T from './vendor/build/three.module.js';

const SIZE = 512;
function random(seed) {
  let value = seed >>> 0;
  return () => {
    value ^= value << 13; value ^= value >>> 17; value ^= value << 5;
    return (value >>> 0) / 4294967296;
  };
}
function canvasPair() {
  const color = document.createElement('canvas');
  const height = document.createElement('canvas');
  color.width = height.width = SIZE;
  color.height = height.height = SIZE;
  const c = color.getContext('2d'), h = height.getContext('2d');
  if (!c || !h) throw Error('Records House materials could not be prepared.');
  return { color, height, c, h };
}
function grain(context, rng, strength) {
  const pixels = context.getImageData(0, 0, SIZE, SIZE);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const delta = (rng() - .5) * strength;
    for (let k = 0; k < 3; k++) pixels.data[i + k] += delta;
  }
  context.putImageData(pixels, 0, 0);
}
function stoneFloor() {
  const p = canvasPair(), rng = random(0x4d494c4c);
  p.c.fillStyle = '#726a59'; p.c.fillRect(0, 0, SIZE, SIZE);
  p.h.fillStyle = '#686868'; p.h.fillRect(0, 0, SIZE, SIZE);
  const colors = ['#c8b99c', '#c0b297', '#cbbc9f', '#b9ae96', '#d0c2a5'];
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const px = x * 128, py = y * 128;
    const fill = p.c.createLinearGradient(px, py, px + 128, py + 128);
    fill.addColorStop(0, colors[Math.floor(rng() * colors.length)]);
    fill.addColorStop(1, '#b3a58b');
    p.c.fillStyle = fill; p.c.fillRect(px + 3, py + 3, 122, 122);
    p.c.strokeStyle = '#e1d3b7'; p.c.lineWidth = 1.5;
    p.c.strokeRect(px + 4, py + 4, 120, 120);
    p.h.fillStyle = '#cccccc'; p.h.fillRect(px + 4, py + 4, 120, 120);
    for (let n = 0; n < 48; n++) {
      const qx = px + 8 + rng() * 112, qy = py + 8 + rng() * 112;
      p.c.fillStyle = rng() > .5 ? '#75674b12' : '#fff2d114';
      p.c.fillRect(qx, qy, 1 + rng() * 5, .5 + rng() * 2);
    }
  }
  grain(p.c, rng, 7); grain(p.h, rng, 4);
  return p;
}
function masonry() {
  const p = canvasPair(), rng = random(0x42524943);
  p.c.fillStyle = '#746453'; p.c.fillRect(0, 0, SIZE, SIZE);
  p.h.fillStyle = '#555'; p.h.fillRect(0, 0, SIZE, SIZE);
  const colors = ['#9c7059', '#a77b60', '#98705a', '#ad8064', '#926a53'];
  for (let y = 0; y < 8; y++) for (let x = -1; x < 5; x++) {
    const px = x * 128 + (y % 2) * 64, py = y * 64;
    p.c.fillStyle = colors[Math.floor(rng() * colors.length)];
    p.c.fillRect(px + 3, py + 3, 122, 58);
    p.c.strokeStyle = '#c1937080'; p.c.lineWidth = 2;
    p.c.strokeRect(px + 5, py + 5, 118, 54);
    p.h.fillStyle = '#bbb'; p.h.fillRect(px + 4, py + 4, 120, 56);
  }
  grain(p.c, rng, 16); grain(p.h, rng, 12);
  return p;
}
function plaster() {
  const p = canvasPair(), rng = random(0x4c494d45);
  p.c.fillStyle = '#d1c5aa'; p.c.fillRect(0, 0, SIZE, SIZE);
  p.h.fillStyle = '#aaa'; p.h.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 1200; i++) {
    p.c.fillStyle = i % 2 ? '#f5ebcd09' : '#81725808';
    p.c.beginPath(); p.c.ellipse(rng() * SIZE, rng() * SIZE, 2 + rng() * 22, 1 + rng() * 12, 0, 0, Math.PI * 2); p.c.fill();
  }
  grain(p.c, rng, 5); grain(p.h, rng, 9);
  return p;
}
function paintedWood() {
  const p = canvasPair(), rng = random(0x5445414c);
  p.c.fillStyle = '#426771'; p.c.fillRect(0, 0, SIZE, SIZE);
  p.h.fillStyle = '#aaa'; p.h.fillRect(0, 0, SIZE, SIZE);
  for (let x = 0; x < 8; x++) {
    const px = x * 64;
    const fill = p.c.createLinearGradient(px, 0, px + 64, 0);
    fill.addColorStop(0, '#29474e'); fill.addColorStop(.12, '#537983');
    fill.addColorStop(.8, '#3d606b'); fill.addColorStop(1, '#203c44');
    p.c.fillStyle = fill; p.c.fillRect(px, 0, 64, SIZE);
    p.h.fillStyle = '#777'; p.h.fillRect(px, 0, 2, SIZE);
    for (let i = 0; i < 35; i++) {
      p.c.strokeStyle = rng() > .5 ? '#c4d6c413' : '#122f391a';
      p.c.lineWidth = .5 + rng();
      const gx = px + 4 + rng() * 56;
      p.c.beginPath(); p.c.moveTo(gx, 0);
      p.c.bezierCurveTo(gx - 3, 140, gx + 3, 360, gx, SIZE); p.c.stroke();
    }
  }
  grain(p.c, rng, 4); grain(p.h, rng, 4);
  return p;
}

/** Map in world metres so merged and instanced walls keep the same texel scale. */
export function useMillmereWorldTiles(material, metres) {
  if (!(metres > 0) || !Number.isFinite(metres)) throw Error('Invalid material scale');
  material.onBeforeCompile = shader => {
    const marker = '#include <uv_vertex>';
    if (!shader.vertexShader.includes(marker)) throw Error('Unsupported material UV shader');
    shader.uniforms.millmereTileMetres = { value: metres };
    shader.vertexShader = 'uniform float millmereTileMetres;\n' + shader.vertexShader.replace(marker, marker + [
      '',
      'vec4 millmereWorld = vec4(position, 1.0);',
      '#ifdef USE_INSTANCING',
      '  millmereWorld = instanceMatrix * millmereWorld;',
      '#endif',
      'millmereWorld = modelMatrix * millmereWorld;',
      'vec3 millmereNormal = abs(normalize(mat3(modelMatrix) * normal));',
      'vec2 millmereUv = millmereNormal.y > .5 ? millmereWorld.xz : (millmereNormal.x > .5 ? millmereWorld.zy : millmereWorld.xy);',
      'millmereUv /= millmereTileMetres;',
      '#ifdef USE_MAP',
      '  vMapUv = (mapTransform * vec3(millmereUv, 1.0)).xy;',
      '#endif',
      '#ifdef USE_BUMPMAP',
      '  vBumpMapUv = (bumpMapTransform * vec3(millmereUv, 1.0)).xy;',
      '#endif',
    ].join('\n'));
  };
  material.customProgramCacheKey = () => 'millmere-world-tiles-v1';
  return material;
}
export function createMillmereMaterials(renderer, materials, textures) {
  const aniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const standard = props => {
    const material = new T.MeshStandardMaterial(props); materials.add(material); return material;
  };
  const surface = (pair, metres, roughness, bumpScale) => {
    const map = new T.CanvasTexture(pair.color), bumpMap = new T.CanvasTexture(pair.height);
    map.colorSpace = T.SRGBColorSpace;
    for (const texture of [map, bumpMap]) {
      texture.wrapS = texture.wrapT = T.RepeatWrapping;
      texture.anisotropy = aniso; textures.add(texture);
    }
    return useMillmereWorldTiles(standard({ map, bumpMap, color: '#ffffff', roughness, bumpScale }), metres);
  };
  return {
    floor: surface(stoneFloor(), 2, .9, .026),
    closedFloor: standard({ color: '#526066', roughness: 1 }),
    brick: surface(masonry(), 2, .94, .04),
    cutaway: surface(plaster(), 2, .96, .014),
    door: surface(paintedWood(), 1.5, .82, .018),
    marker: standard({ color: '#ffd37f', emissive: '#996d20', emissiveIntensity: .65 }),
  };
}
export function createMillmerePlaque(station, textures, materials) {
  const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 256;
  const g = canvas.getContext('2d');
  if (!g) throw Error('Records House sign could not be prepared.');
  const frame = g.createLinearGradient(0, 0, 0, 256);
  frame.addColorStop(0, '#ffe5a1'); frame.addColorStop(.2, '#aa7c35'); frame.addColorStop(.5, '#e6c675'); frame.addColorStop(1, '#695125');
  g.fillStyle = '#0b2028'; g.fillRect(0, 0, 1024, 256);
  g.fillStyle = frame; g.fillRect(5, 5, 1014, 246);
  g.fillStyle = '#183a45'; g.fillRect(14, 14, 996, 228);
  g.strokeStyle = '#9bbab080'; g.lineWidth = 2; g.strokeRect(22, 22, 980, 212);
  for (const x of [38, 986]) for (const y of [38, 218]) {
    g.fillStyle = '#efce86'; g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 6, y); g.lineTo(x, y + 6); g.lineTo(x - 6, y); g.closePath(); g.fill();
  }
  g.textAlign = 'center'; g.fillStyle = '#b7d0c4'; g.font = '700 35px Georgia, serif';
  g.fillText('MILLMERE  /  RECORDS HOUSE', 512, 78, 900);
  g.font = '800 58px Georgia, serif'; g.fillStyle = '#071c24'; g.fillText(station.name.toUpperCase(), 514, 165, 916);
  g.fillStyle = '#fff0cd'; g.fillText(station.name.toUpperCase(), 512, 162, 916);
  g.strokeStyle = '#d5b36a'; g.lineWidth = 2; g.beginPath(); g.moveTo(180, 198); g.lineTo(844, 198); g.stroke();
  const texture = new T.CanvasTexture(canvas); texture.colorSpace = T.SRGBColorSpace; textures.add(texture);
  const material = new T.SpriteMaterial({ map: texture, depthTest: true, depthWrite: false }); materials.add(material);
  return new T.Sprite(material);
}
