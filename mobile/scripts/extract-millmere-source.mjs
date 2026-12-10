import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const [input,output]=process.argv.slice(2);
if(!input||!output)throw Error('Usage: node extract-millmere-source.mjs Blueprint_Data.json output.json');
const bytes=readFileSync(input),sha256=createHash('sha256').update(bytes).digest('hex');
if(bytes.length!==969354||sha256!=='fba915b1c13a56caee9b065779ce8446797eb5b8648a18248e6895c08b4c6df8')throw Error('Unreviewed blueprint bytes');
const source=JSON.parse(bytes),settlement=source.settlements.find(s=>s.id==='EXT-04'),buildings=source.building_instances.filter(b=>b.settlement==='EXT-04'),ids=new Set(buildings.map(b=>b.id)),doors=source.door_instances.filter(d=>ids.has(d.building)),plans=source.signature_building_plans.filter(p=>p.settlement==='EXT-04');
if(!settlement||buildings.length!==59||doors.length!==118||plans.length!==3)throw Error('Incomplete Millmere source');
writeFileSync(output,JSON.stringify({schema:1,id:'millmere-records',canonicalId:'EXT-04-B02',source:{blueprint:{name:'Blueprint_Data.json',edition:'3.0.0',drive_file_id:'1f2Q6WXIjO61rf3t2T6MyDF0ovmvgtXiy',bytes:bytes.length,sha256}},settlement,buildings,doors,plans},null,2)+'\n',{flag:'wx'});
