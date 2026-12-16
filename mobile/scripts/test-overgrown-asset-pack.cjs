/* Validate the committed Chrome PBR asset pack before an environment preview ships.
 * No network or paid asset-generation calls. The asset source tree remains canonical.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../public/blackroot');
const assets = path.join(root, 'assets');
const MAX_PACK_BYTES = 48 * 1024 * 1024;
const MAX_ASSET_BYTES = 16 * 1024 * 1024;

function contents() {
  const pack = fs.readFileSync(path.join(root, 'forest.pack'));
  assert(pack.byteLength >= 6, 'The asset pack is missing its index');
  assert(pack.byteLength <= MAX_PACK_BYTES, 'The browser pack exceeds its 48 MiB budget');
  const headerBytes = pack.readUInt32LE(0);
  assert(headerBytes > 1 && headerBytes <= 1024 * 1024, 'Invalid asset index size');
  assert(headerBytes + 4 <= pack.length, 'Asset index exceeds pack bounds');
  const entries = JSON.parse(pack.subarray(4, headerBytes + 4).toString('utf8'));
  assert(Array.isArray(entries) && entries.length >= 20 && entries.length < 500, 'Invalid asset inventory');
  return { pack, entries, bodyStart: 4 + headerBytes };
}

function validPath(name) {
  return typeof name === 'string'
    && name.length > 0
    && !name.includes('\\')
    && !name.startsWith('/')
    && name.split('/').every(part => part && part !== '.' && part !== '..');
}

test('forest pack has a complete, contiguous and byte-identical asset index', () => {
  const { pack, entries, bodyStart } = contents();
  const seen = new Set();
  let cursor = 0;
  for (const entry of entries) {
    assert(validPath(entry.path), 'Unsafe asset name: ' + entry.path);
    assert(!seen.has(entry.path), 'Duplicate asset name: ' + entry.path);
    seen.add(entry.path);
    assert(Number.isSafeInteger(entry.offset) && entry.offset === cursor, 'Noncontiguous offset: ' + entry.path);
    assert(Number.isSafeInteger(entry.length) && entry.length > 0 && entry.length <= MAX_ASSET_BYTES,
      'Invalid/mobile-hostile asset size: ' + entry.path);
    const file = path.join(assets, ...entry.path.split('/'));
    assert(fs.existsSync(file), 'Packed asset source is missing: ' + entry.path);
    const bytes = fs.readFileSync(file);
    assert.equal(bytes.length, entry.length, 'Packed length does not match source: ' + entry.path);
    assert(bytes.equals(pack.subarray(bodyStart + cursor, bodyStart + cursor + entry.length)),
      'Packed bytes differ from the source: ' + entry.path);
    cursor += entry.length;
  }
  assert.equal(bodyStart + cursor, pack.length, 'Pack contains truncated or trailing data');
  console.log('FOREST_PACK_AUDIT', JSON.stringify({ files: seen.size, bytes: pack.length }));
});

test('ground, bark and stone retain their required physically based texture channels', () => {
  const paths = new Set(contents().entries.map(entry => entry.path));
  for (const name of ['forest_ground_04', 'aerial_grass_rock', 'bark_brown_02']) {
    for (const channel of ['diff', 'nor_gl', 'rough']) {
      assert(paths.has(name + '/' + name + '_' + channel + '_1k.jpg'),
        'Missing ' + channel + ' PBR channel for ' + name);
    }
  }
  assert(paths.has('sunrise.hdr'), 'The physically lit environment map is missing');
  for (const name of ['fern_02', 'rock_face_02', 'dead_tree_trunk', 'rock_moss_set_01']) {
    assert(paths.has(name + '/' + name + '.gltf'), 'Missing imported glTF scan: ' + name);
  }
});

test('every glTF scan resolves its texture and geometry dependencies inside the pack', () => {
  const { pack, entries, bodyStart } = contents();
  const paths = new Set(entries.map(entry => entry.path));
  let models = 0;
  for (const entry of entries.filter(item => item.path.endsWith('.gltf'))) {
    models++;
    const bytes = pack.subarray(bodyStart + entry.offset, bodyStart + entry.offset + entry.length);
    const gltf = JSON.parse(bytes.toString('utf8'));
    assert(Array.isArray(gltf.meshes) && gltf.meshes.length > 0, 'glTF has no meshes: ' + entry.path);
    const directory = path.posix.dirname(entry.path);
    for (const resource of [...(gltf.buffers || []), ...(gltf.images || [])]) {
      if (!resource.uri || resource.uri.startsWith('data:')) continue;
      assert(!/^[a-z]+:\/\//i.test(resource.uri), 'Remote dependency: ' + entry.path);
      const resolved = path.posix.normalize(path.posix.join(directory, decodeURIComponent(resource.uri.split('?')[0])));
      assert(validPath(resolved) && paths.has(resolved),
        'Unpacked glTF dependency: ' + entry.path + ' -> ' + resource.uri);
    }
  }
  assert(models >= 4, 'Four physically scanned landmark/foliage meshes are expected');
});

/* Runtime loader regression: synthetic byte-exact pack, no network or GPU. */
async function verifyRuntimePack(loadForestPack) {
  const entries = Array.from({length:20}, (_,i) => ({
    path:'fixture/asset'+i+(i%2===0?'.jpg':'.bin'), offset:i*2, length:2
  }));
  const makePack = (index=entries, payloadBytes=40) => {
    const json=JSON.stringify(index), result=new ArrayBuffer(4+json.length+payloadBytes);
    new DataView(result).setUint32(0,json.length,true);
    const bytes=new Uint8Array(result);
    for(let i=0;i<json.length;i++)bytes[4+i]=json.charCodeAt(i);
    for(let i=0;i<payloadBytes;i++)bytes[4+json.length+i]=i;
    return result;
  };
  const load = (buffer,failAt=-1,failRevoke=false) => {
    const made=[],revoked=[],failure=Error('object URL allocation failed');
    let attempts=0,requests=0;
    const urlApi={
      createObjectURL(blob){
        if(attempts++===failAt)throw failure;
        const url='blob:fixture-'+made.length;
        made.push({url,blob});return url;
      },
      revokeObjectURL(url){revoked.push(url);if(failRevoke&&revoked.length===1)throw Error('revoke failed');}
    };
    const fetchPack=async url=>{
      requests++;assert.equal(url,'/blackroot/forest.pack?v=madger-hero-cavern-20261020-1');
      return {ok:true,arrayBuffer:async()=>buffer};
    };
    return {made,revoked,failure,requests:()=>requests,attempts:()=>attempts,
      result:loadForestPack(fetchPack,urlApi)};
  };
  const valid=load(makePack()),urls=await valid.result;
  assert.equal(valid.requests(),1);assert.equal(urls.size,20);assert.equal(valid.revoked.length,0);
  for(let i=0;i<entries.length;i++){
    assert.equal(urls.get('/blackroot/assets/'+entries[i].path),valid.made[i].url);
    assert.equal(valid.made[i].blob.type,i%2===0?'image/jpeg':'application/octet-stream');
    assert.deepEqual(Array.from(new Uint8Array(await valid.made[i].blob.arrayBuffer())),[i*2,i*2+1]);
  }
  // Each malformed late entry must fail BEFORE the first allocation.
  for(const patch of [
    {path:entries[0].path},{path:'fixture/../bad.bin'},{path:'/bad.bin'},
    {path:'fixture\\bad.bin'},{path:'fixture//bad.bin'},{path:'fixture/./bad.bin'},
    {offset:37},{offset:39},{offset:38.5},{offset:'38'},{length:0},{length:1.5},
    {length:17*1024*1024},{length:3},null
  ]){
    const invalid=load(makePack([...entries.slice(0,-1),patch===null?null:{...entries.at(-1),...patch}]));
    await assert.rejects(invalid.result);
    assert.equal(invalid.attempts(),0);assert.equal(invalid.revoked.length,0);
  }
  for(const buffer of [new ArrayBuffer(3),makePack({},40),makePack(entries.slice(0,19),38),
    makePack(entries,39),makePack(entries,41)]){
    const invalid=load(buffer);await assert.rejects(invalid.result);
    assert.equal(invalid.attempts(),0);assert.equal(invalid.revoked.length,0);
  }
  // Partial platform failure still releases every previously allocated URL.
  for(const failAt of [0,1,7,19])for(const failRevoke of [false,true]){
    const failed=load(makePack(),failAt,failRevoke);
    await assert.rejects(failed.result,error=>error===failed.failure);
    assert.equal(failed.attempts(),failAt+1);
    assert.deepEqual(failed.revoked,failed.made.map(entry=>entry.url));
  }
}

test('runtime forest pack validates the full index before allocation and rolls back a partial URL failure',async()=>{
  const previous=globalThis.window;globalThis.window={};
  try{
    const {loadForestPack}=await import('../public/blackroot/renderer.mjs');
    await verifyRuntimePack(loadForestPack);
  }finally{if(previous===undefined)delete globalThis.window;else globalThis.window=previous;}
});
