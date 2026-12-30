// Keep temporary transpiled profile fixtures tied to the actual pure modules.
// Node 22 can synchronously require these side-effect-free ESM files.
const fs=require('node:fs'),path=require('node:path');
const names=Object.freeze(['caravan-board.mjs','caravan-profile.mjs','caravan-transactions.mjs']);
function copyCaravanModules(dir){
 for(const name of names)fs.copyFileSync(path.join(__dirname,'../src/game/expedition',name),path.join(dir,name));
}
module.exports={copyCaravanModules};
