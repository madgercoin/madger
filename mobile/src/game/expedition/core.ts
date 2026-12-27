/** MADGER Expedition: deterministic, renderer-independent 3D gameplay rules.
 * Distances are metres; times are seconds. No display or sound RNG enters physics.
 */
import { COMPANION_IDS, COMPANIONS, companionId, freshCompanions, clearCompanionAction, type CompanionId, type CompanionTeam } from './companions';
import type { TransitBoard } from './transit-boards';
export const STEP = 1 / 120;
export const TRACK_LENGTH = 1080;
export const LANE_WIDTH = 2.15;
/** Raised terraces retain the parent route and have a safe adjacent lower lane. */
export const BONUS_LEDGE_HEIGHT = .9;
export const BONUS_LEDGE_LENGTH = 14;
export const MAX_HP = 3;
export const ENGINE_VERSION = 1;
export type Lane = -1 | 0 | 1;
export type Mode = 'ready' | 'countdown' | 'running' | 'paused' | 'fork' | 'chamber' | 'upgrade' | 'won' | 'lost';
export type Kind = 'coin' | 'gem' | 'heart' | 'shield' | 'magnet' | 'life' | 'key' | 'vault' | 'workshop' | 'burrow' | 'boulder' | 'saw' | 'roots' | 'steam' | 'gap' | 'mud' | 'drone' | 'crate' | 'snow-white' | 'gorilla-white' | 'madger-bot' | 'snow-sigil' | 'guardian-totem' | 'tech-cell' | 'treasure-cache' | 'chamber-door' | 'bonus-ledge';
export type Upgrade = 'magnet' | 'armor' | 'fortune';
export type Route = 'main' | 'hollow' | 'grotto' | 'rootway' | 'ridge' | 'deep' | 'mosswalk' | 'root-arch' | 'log-crossing' | 'causeway' | 'watchtower' | 'gearworks' | 'mudslide' | 'crystal-vein' | 'ancient-vault';
export type CourseAction = 'jump' | 'burrow' | 'burst';
export type CourseItem = { id: number; d: number; lane: Lane; kind: Kind; phase: number; route: Route; elevation?: number; requiredAction?: CourseAction; secret?: boolean };
export type EventKind = 'coin' | 'gem' | 'hit' | 'block' | 'jump' | 'land' | 'slide' | 'burst' | 'power' | 'secret' | 'revive' | 'upgrade' | 'near' | 'zone' | 'win' | 'lose' | 'step' | 'splash' | 'hint' | 'companion-join' | 'companion-attack' | 'companion-guard' | 'companion-boost' | 'companion-leave' | 'hero-shard' | 'fork';
export type GameEvent = { id: number; kind: EventKind; at: number; x: number; text: string; value: number; companion?: CompanionId; targetD?: number; targetX?: number };
export type Expedition = {
  version: 1; seed: number; id: string; mode: Mode; resumeMode: 'countdown' | 'running';
  tick: number; time: number; distance: number; countdown: number; lane: Lane; x: number; vx: number;
  // Legacy field names keep version-1 checkpoints compatible with the Down burrow action.
  y: number; vy: number; slide: number; slideAge: number; slideCooldown: number; jumpBuffer: number; speed: number;
  hp: number; lives: number; shields: number; shieldTime: number; magnet: number; burst: number;
  energy: number; immune: number; mud: number; score: number; coins: number; gems: number;
  combo: number; bestCombo: number; hits: number; nearMisses: number; keys: number;
  route: Route; routeStart: number; routeEnd: number; routeSide: Lane; secrets: string[];
  upgrade: Upgrade | null; used: number[]; eventId: number; lastHurt: number; lastGood: number;
  lastFoot: number; zone: number; finished: boolean; companions: CompanionTeam;
  board?: 'overgrown'; forkStage?: number; majorPath?: Route; subPath?: Route;
  heroShards?: Record<CompanionId,number>; baseShards?: Record<CompanionId,number>;
  heroUnlocked?: Record<CompanionId,boolean>; heroCharge?: number; metaFortune?: number;
  chamber?: ChamberId; groundHeight?: number;
  /** Absent in build-33 checkpoints: keep their original seeded course. */
  courseRevision?: 1 | 2; metaArmor?: number; metaMagnet?: number; lastJumpAt?: number;
  /** Independently versioned regional transit; absent in historical saves. */
  transitBoard?: TransitBoard;
};
export const KINDS: Kind[] = ['coin','gem','heart','shield','magnet','life','key','vault','workshop','burrow','boulder','saw','roots','steam','gap','mud','drone','crate','snow-white','gorilla-white','madger-bot','snow-sigil','guardian-totem','tech-cell','treasure-cache','chamber-door','bonus-ledge'];
export const HAZARDS = new Set<Kind>(['boulder','saw','roots','steam','gap','mud','drone','crate']);
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const smooth = (v: number) => { const x = clamp(v, 0, 1); return x*x*(3-2*x); };
export function randomGenerator(initial: number) {
  let state = initial >>> 0;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}
export function daySeed(day: string) {
  let value = 2166136261;
  for (const char of day) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  return value >>> 0;
}
export function freshExpedition(seed = 1, id = `expedition-${seed}`): Expedition {
  return { version: 1, seed: seed >>> 0, id, mode: 'ready', resumeMode: 'running', tick: 0, time: 0,
    distance: 0, countdown: 2.4, lane: 0, x: 0, vx: 0, y: 0, vy: 0, slide: 0, slideAge: 0, slideCooldown: 0,
    jumpBuffer: 0, speed: 9.8, hp: 3, lives: 0, shields: 0, shieldTime: 0, magnet: 0, burst: 0,
    energy: 0, immune: 0, mud: 0, score: 0, coins: 0, gems: 0, combo: 0, bestCombo: 0,
    hits: 0, nearMisses: 0, keys: 0, route: 'main', routeStart: 0, routeEnd: 0,
    routeSide: 0, secrets: [], upgrade: null, used: [], eventId: 0, lastHurt: -10,
    lastGood: -10, lastFoot: -1, zone: 0, finished: false, companions: freshCompanions() };
}
export function buildCourse(seed: number): CourseItem[] {
  const random = randomGenerator(seed), items: CourseItem[] = [];
  const side = (random() < .5 ? -1 : 1) as Lane;
  const add = (d: number, lane: Lane, kind: Kind, route: Route = 'main') => {
    items.push({ id: items.length, d, lane, kind, phase: random() * Math.PI * 2, route });
  };
  // Teach collection and movement before asking for a timed avoidance action.
  for (const d of [18,24,30,36,42,48]) add(d, 0, 'coin');
  add(64,-1,'boulder'); for(const d of [62,68,74]) add(d,0,'coin');
  add(91,0,'saw'); add(90,1,'gem'); add(113,1,'roots'); add(116,-1,'shield');
  let safe: Lane = 0;
  const families: Kind[][] = [ ['boulder','saw','roots','crate'], ['steam','mud','drone','saw'], ['gap','boulder','roots','steam','drone'] ];
  const reserved = [180,405,465,660,780,1010];
  for (let d = 142; d < 1020; d += 25) {
    if (reserved.some(spot => Math.abs(d - spot) < 22)) continue;
    safe = clamp(safe + (random() < .5 ? -1 : 1), -1, 1) as Lane;
    const zone = Math.min(2, Math.floor(d / 360)), types = families[zone];
    for (const lane of [-1,0,1] as Lane[]) {
      if (lane === safe) continue;
      if (d < 320 && random() < .35) continue;
      add(d,lane,types[Math.floor(random()*types.length)]);
    }
    for (const offset of [-5,0,5]) add(d+offset,safe,'coin');
    if (Math.floor(d/25)%6===0) add(d+10,safe,random()<.5?'heart':'magnet');
  }
  add(180, side, 'burrow');
  for(let d=198;d<=252;d+=6) add(d, (Math.floor((d-198)/18)%3-1) as Lane, 'gem','hollow');
  add(235,0,'life','hollow'); add(251,0,'magnet','hollow');
  add(405,-side as Lane,'workshop'); add(465,0,'key'); add(660,side,'vault');
  add(780,-side as Lane,'burrow');
  for(let d=798;d<=852;d+=6) add(d, (Math.floor((d-798)/18)%3-1) as Lane,'gem','grotto');
  add(826,0,'life','grotto'); add(846,0,'shield','grotto');
  add(1010,0,'vault');
  // Append IDs after the existing course so legacy recovery points retain item identity.
  add(50,0,'snow-white'); add(78,0,'crate');
  add(126,0,'gorilla-white'); add(156,0,'madger-bot');
  add(225,0,'madger-bot','hollow');
  add(390,0,'snow-white'); add(646,0,'gorilla-white'); add(930,0,'madger-bot');
  return items.sort((a,b)=>a.d-b.d || a.id-b.id);
}
export function zoneAt(distance: number) { return Math.min(2, Math.floor(distance / 360)); }
/** Presentation biome follows the selected route, not the legacy distance zone. */
export function environmentZone(s:Pick<Expedition,'board'|'route'|'zone'>){
 if(s.board!=='overgrown')return s.zone;
 return ['deep','mudslide','crystal-vein','ancient-vault'].includes(s.route)?2:
  ['ridge','causeway','watchtower','gearworks'].includes(s.route)?1:0;
}
export const ZONES = [
  { name: 'THE OVERGROWN BURROW', subtitle: 'Lanterns, roots and hidden hollows', color: '#ffc766' },
  { name: 'THE FORGOTTEN WORKS', subtitle: 'Pressure, machinery and buried treasure', color: '#74e5df' },
  { name: 'THE CRYSTAL GROTTO', subtitle: 'Broken bridges and valuable discoveries', color: '#c6a5ff' },
] as const;
// Keep warning distance and the physical rockfall centre on the same formula.
function hazardWorldDistance(item: CourseItem, distance: number) {
  return item.kind==='boulder'?item.d+.18*clamp(item.d-distance,-8,32):item.d;
}
/** The same motion is used for visible moving traps and their collision centres. */
export function hazardPose(item: CourseItem, time: number, distance: number) {
  let x = item.lane * LANE_WIDTH, y = 0, active = true;
  if (item.kind === 'drone') { x += Math.sin(time * 2.2 + item.phase) * .36; y = .72 + Math.sin(time*3+item.phase)*.15; }
  if (item.kind === 'saw') x += Math.sin(time * 1.8 + item.phase) * .28;
  if (item.kind === 'steam') active = ((time + item.phase) % 3.2) > 1.05;
  const ahead=item.d-distance;
  const worldD=hazardWorldDistance(item,distance);
  let roll=0;
  if(item.kind==='boulder'){
    // A distance-keyed rockfall starts on a visible bank 32m ahead. Its
    // lateral descent finishes before the collision corridor; the same pose
    // drives drawing, swept collision and recovery, independent of frame rate.
    const side=item.lane|| (Math.sin(item.phase)>=0?1:-1);
    const fall=smooth((32-ahead)/22),travel=clamp(32-ahead,0,40);
    x=side*6.6+(item.lane*LANE_WIDTH-side*6.6)*fall;
    y=2.6*(1-fall)+.045*Math.abs(Math.sin(travel*3.1))*fall;
    roll=travel*.62;
  }
  return { x, y, active, ahead: worldD - distance, d:worldD, roll };
}
/** Branch paths visibly diverge and rejoin. Coordinates are continuous at both ends. */
export function branchOffset(distance: number, start: number, end: number, side: number) {
  const entry = smooth((distance-start)/18), exit = smooth((end-distance)/20);
  return side * (LANE_WIDTH + (8.5-LANE_WIDTH)*entry) * exit;
}
export function routeOffset(s: Expedition, distance = s.distance) {
  if(s.board==='overgrown')return overgrownPathOffset(s.route,distance);
  return s.route === 'main' ? 0 : branchOffset(distance,s.routeStart,s.routeEnd,s.routeSide);
}
function event(s: Expedition, events: GameEvent[], kind: EventKind, text = '', value = 0) {
  events.push({ id: s.eventId++, kind, at: s.time, x: s.x + routeOffset(s), text, value });
}
export function begin(s: Expedition) { if (s.mode==='ready') s.mode='countdown'; }
export function pause(s: Expedition) {
  if(s.mode==='countdown'||s.mode==='running') { s.resumeMode=s.mode; s.mode='paused'; }
}
export function resume(s: Expedition) { if(s.mode==='paused') s.mode=s.resumeMode; }
export function steer(s: Expedition, direction: -1|1) {
  if(s.mode==='running'||s.mode==='countdown') s.lane=clamp(s.lane+direction,-1,1) as Lane;
}
export function jump(s: Expedition, events: GameEvent[]) {
  if(s.mode!=='running') return;
  if(s.vy===0 && s.y-(s.groundHeight??0) <= .025 && s.slide <= .01) { s.vy=8.7; s.y=(s.groundHeight??0)+.025; s.groundHeight=0; s.jumpBuffer=0; s.lastJumpAt=s.time; event(s,events,'jump'); }
  // Buffer only on descent; repeated takeoff input cannot queue a second jump.
  else if(s.vy<0 || (s.vy===0 && s.y-(s.groundHeight??0) > .025)) s.jumpBuffer=.12;
}
/** Down digs beneath overhead obstacles; airborne Down makes a controlled descent.
 * Keep the serialized timers and audio event stable so interrupted older runs resume safely.
 */
export function burrow(s: Expedition, events: GameEvent[]) {
  if(s.mode!=='running' || s.slideCooldown>0) return;
  if((s.groundHeight??0)>.1){steer(s,s.x>0?-1:1);return;}
  // A Down input during takeoff or descent must not enter the ground-only
  // burrow state. Cancel any buffered jump so the deliberate dive can land.
  if(s.y>0 || s.vy!==0) { s.vy=Math.min(s.vy,-11); s.jumpBuffer=0; return; }
  s.slide=.83; s.slideAge=0; s.slideCooldown=1.02; event(s,events,'slide');
}
/** Compatibility for older callers; the action now visibly burrows. */
export const slide = burrow;
export function burst(s: Expedition, events: GameEvent[]) {
  if(s.mode!=='running' || s.energy<100 || s.burst>0) return;
  s.energy=0; s.burst=s.companions.bot.timeLeft>0?3.6:2.4; s.lastGood=s.time; event(s,events,'burst','MADGER BURST');
}
export function chooseUpgrade(s: Expedition, choice: Upgrade, events: GameEvent[]) {
  if(s.mode!=='upgrade' || !['magnet','armor','fortune'].includes(choice)) return;
  s.upgrade=choice; s.mode='running'; s.immune=Math.max(s.immune,2);
  if(choice==='magnet') s.magnet=18;
  if(choice==='armor') { s.shields=2; s.shieldTime=22; }
  s.lastGood=s.time; event(s,events,'upgrade',choice==='armor'?'REINFORCED SHIELD':choice==='magnet'?'LONG-RANGE MAGNET':'TREASURE FINDER');
}
function allyEvent(s: Expedition, events: GameEvent[], kind: EventKind, id: CompanionId, text: string, value=0, target?: CourseItem) {
  event(s,events,kind,text,value);
  const e=events[events.length-1];e.companion=id;
  if(target){e.targetD=target.d;e.targetX=hazardPose(target,s.time,s.distance).x+routeOffset(s,target.d);}
}
export function recruitCompanion(s: Expedition, id: CompanionId, events: GameEvent[]) {
  if(s.mode!=='running')return;
  const c=s.companions[id],meta=COMPANIONS[id],refresh=c.timeLeft>0;
  if(!refresh){clearCompanionAction(c);c.followX=clamp(s.x+meta.offset,-2.8,2.8);c.followVx=0;c.joinedAt=s.time;c.cooldown=id==='gorilla'?0:.55;}
  c.timeLeft=meta.duration;c.arrivals++;
  if(id==='gorilla')c.charges=3;
  if(id==='bot')s.energy=clamp(s.energy+45,0,100);
  s.lastGood=s.time;
  allyEvent(s,events,'companion-join',id,meta.name.toUpperCase()+(refresh?' · SUPPORT REFRESHED':id==='snow'?' · ATTACK SUPPORT':id==='gorilla'?' · 3 GUARD SAVES':' · +45 ENERGY / TECH BOOST'));
}
function stepCompanions(s: Expedition, course: CourseItem[], used: Set<number>, events: GameEvent[], terraces: CourseItem[]) {
  let terrace: CourseItem|undefined;
  let terraceChecked=false;
  for(const id of COMPANION_IDS){
    const c=s.companions[id],meta=COMPANIONS[id];if(c.timeLeft<=0)continue;
    c.timeLeft=Math.max(0,c.timeLeft-STEP);c.cooldown=Math.max(0,c.cooldown-STEP);
    // Grounded allies flank the terrace on its clear lower road instead of
    // clipping through its solid bank. Electronic support remains airborne.
    if(id!=='bot'&&!terraceChecked){
      terrace=terraces.find(i=>i.kind==='bonus-ledge'&&i.route===s.route&&s.distance>i.d-10&&s.distance<i.d+18);
      terraceChecked=true;
    }
    const followTarget=terrace&&id!=='bot'?-.35*terrace.lane:clamp(s.x+meta.offset,-2.8,2.8);
    c.followVx+=(64*(followTarget-c.followX)-16*c.followVx)*STEP;c.followX+=c.followVx*STEP;
    if(c.timeLeft===0){clearCompanionAction(c);c.charges=0;allyEvent(s,events,'companion-leave',id,meta.name.toUpperCase()+' · SEE YOU AHEAD');continue;}
    if(id==='bot')s.energy=clamp(s.energy+2.5*STEP,0,100);
    if(c.actionRemaining>0){
      c.actionRemaining=Math.max(0,c.actionRemaining-STEP);
      if(id!=='gorilla'){
        const target=course.find(i=>i.id===c.targetId);
        const permitted=id==='snow'?['drone','crate']:['drone','saw','steam'];
        if(!target||target.route!==s.route||target.d!==c.targetD||!permitted.includes(target.kind)){clearCompanionAction(c);continue;}
        if(!c.resolved)c.targetX=hazardPose(target,s.time,s.distance).x;
        // Resolve once at visible contact, then animate a return; never award on animation alone.
        if(!c.resolved&&meta.actionDuration-c.actionRemaining>=meta.impactAt){
          c.resolved=true;
          if(!used.has(target.id)&&target.d>=s.distance-.6){
            used.add(target.id);c.actions++;s.lastGood=s.time;
            if(id==='snow'){s.score+=125;if(s.courseRevision===2)s.energy=clamp(s.energy+18,0,100);allyEvent(s,events,'companion-attack',id,'SNOW WHITE · THREAT CLEARED +125',125,target);}
            else{
              s.score+=80;allyEvent(s,events,'companion-boost',id,'MADGER BOT · TRAP DISABLED +80',80,target);
              // A bounded EMP link is electronics-only. Do not steal a Snow
              // target or let the pulse cross onto another road.
              if(s.courseRevision===2){
                const snow=s.companions.snow,reserved=snow.actionRemaining>0&&!snow.resolved?snow.targetId:null;
                const linked=course.find(i=>i.route===s.route&&!used.has(i.id)&&i.id!==reserved&&['drone','saw','steam'].includes(i.kind)&&Math.abs(i.d-target.d)<=3);
                if(linked){used.add(linked.id);c.actions++;s.score+=80;allyEvent(s,events,'companion-boost',id,'MADGER BOT · CHAIN HACK +80',80,linked);}
              }
            }
          }
        }
      }
      if(c.actionRemaining===0)clearCompanionAction(c);
      continue;
    }
    if(id==='gorilla'||c.cooldown>0||s.time-c.joinedAt<.55)continue;
    const targets=id==='snow'?['drone','crate']:['drone','saw','steam'];
    const teammate=s.companions[id==='snow'?'bot':'snow'];
    const reserved=teammate.actionRemaining>0&&!teammate.resolved?teammate.targetId:null;
    const target=course.find(i=>i.route===s.route&&!used.has(i.id)&&i.id!==reserved&&targets.includes(i.kind)&&i.d-s.distance>=9&&i.d-s.distance<=21&&Math.abs(hazardPose(i,s.time,s.distance).x-s.x)<1.35);
    if(target){c.targetId=target.id;c.targetD=target.d;c.targetX=hazardPose(target,s.time,s.distance).x;c.targetRoute=target.route;c.actionRemaining=meta.actionDuration;c.lastActionAt=s.time;c.resolved=false;c.cooldown=meta.cooldown;}
  }
}
function reward(s: Expedition, item: CourseItem, events: GameEvent[]) {
  const ally=companionId(item.kind);if(ally){recruitCompanion(s,ally,events);return;}
  const base = item.kind === 'coin' ? 50 : item.kind === 'gem' ? 175 : 150;
  const multiplier = 1+Math.min(4,Math.floor(s.combo/8));
  const points = Math.round(base * multiplier * (s.burst>0?2:1) * (item.kind==='gem' && s.upgrade==='fortune'?2:1) * (s.board==='overgrown'?1+Math.min(3,s.metaFortune??0)*.15:1));
  if(s.board==='overgrown' && ['snow-sigil','guardian-totem','tech-cell'].includes(item.kind)){
    const id:CompanionId=item.kind==='snow-sigil'?'snow':item.kind==='guardian-totem'?'gorilla':'bot';
    if(!s.heroShards||!s.baseShards||!s.heroUnlocked)return;
    s.heroShards[id]++;s.heroCharge=clamp((s.heroCharge??0)+24,0,100);s.score+=300;
    const count=s.heroShards[id]+s.baseShards[id],target=s.courseRevision===1?LEGACY_HERO_SHARD_TARGET:HERO_SHARD_TARGET;
    if(!s.heroUnlocked[id]&&count>=target){s.heroUnlocked[id]=true;event(s,events,'hero-shard',COMPANIONS[id].name.toUpperCase()+' UNLOCKED! · CHARGE TO SUMMON',300);}
    else event(s,events,'hero-shard',COMPANIONS[id].name.toUpperCase()+' FRAGMENT · '+Math.min(count,target)+'/'+target,300);
    s.lastGood=s.time;return;
  }
  if(s.board==='overgrown'&&item.kind==='treasure-cache'){
    const fortune=clamp(s.metaFortune??0,0,3),coins=5+fortune*2,gems=3+Math.floor(fortune/2),points=650+fortune*150;
    s.gems+=gems;s.coins+=coins;s.score+=points;s.heroCharge=clamp((s.heroCharge??0)+30,0,100);
    s.lastGood=s.time;event(s,events,'secret',`HIDDEN TREASURE CACHE · +${coins} COINS / +${gems} RELICS`,points);return;
  }
  if(item.kind==='coin'||item.kind==='gem') {
    s.combo++; s.bestCombo=Math.max(s.bestCombo,s.combo); s.score+=points; s.energy=clamp(s.energy+7+(s.metaMagnet??0)*2,0,100);
    if(s.board==='overgrown')s.heroCharge=clamp((s.heroCharge??0)+(item.kind==='gem'?12:5),0,100);
    if(item.kind==='coin') s.coins++; else s.gems++;
    s.lastGood=s.time; event(s,events,item.kind,item.kind==='gem'?`RELIC +${points}`:'',points); return;
  }
  if(item.kind==='heart') { s.hp=clamp(s.hp+1,0,3); s.score+=150; event(s,events,'power','GRIT RESTORED',150); }
  if(item.kind==='shield') { s.shields=shieldCapacity(s); s.shieldTime=shieldDuration(s); event(s,events,'power','SHIELD UP'); }
  if(item.kind==='magnet') { s.magnet=s.upgrade==='magnet'?18:10+(s.metaMagnet??0)*2; event(s,events,'power','MAGNET ACTIVE'); }
  if(item.kind==='life') { if(s.lives<2) {s.lives++;event(s,events,'power','EXTRA LIFE');} else {s.score+=750;event(s,events,'power','LIFE RESERVE FULL +750',750);} }
  if(item.kind==='key') { s.keys++;event(s,events,'secret','VAULT KEY FOUND'); }
  if(item.kind==='vault') {
    if(s.keys>0 || item.d>1000) {
      if(s.keys>0) s.keys--; s.score+=1800; s.gems+=3; s.hp=clamp(s.hp+1,0,3);
      if(item.d<1000) s.lives=clamp(s.lives+1,0,2);
      const key=item.d>1000?'finish-vault':'sealed-vault'; if(!s.secrets.includes(key))s.secrets.push(key);
      event(s,events,'secret',item.d>1000?'TREASURE SECURED +1800':'VAULT OPEN! +1800 · EXTRA LIFE',1800);
    } else event(s,events,'hint','A KEY OPENS THIS VAULT');
  }
  s.lastGood=s.time;
}
/** Forced recovery is not a deliberate traversal action. Leave the
 * burrow cooldown intact, but retire conflicting active/buffered actions. */
function recoverGap(s: Expedition) {
  s.y=Math.max(s.y,.35);s.vy=6;s.groundHeight=0;
  s.slide=0;s.slideAge=0;s.jumpBuffer=0;s.lastJumpAt=-100;
}
function hurt(s: Expedition, item: CourseItem, events: GameEvent[]) {
  if(s.immune>0) {
    // Immunity protects grit, not physical support across a broken ledge.
    if(item.kind==='gap')recoverGap(s);
    event(s,events,'block','RECOVERING');return;
  }
  if(s.burst>0 && item.kind!=='gap') { s.score+=125; event(s,events,'block','SMASH +125',125);return; }
  const guard=s.companions.gorilla;
  if(guard.timeLeft>0&&guard.charges>0&&guard.cooldown===0){
    guard.charges--;guard.actions++;guard.cooldown=COMPANIONS.gorilla.cooldown;guard.lastActionAt=s.time;guard.actionRemaining=COMPANIONS.gorilla.actionDuration;
    guard.targetId=item.id;guard.targetD=item.d;guard.targetX=item.lane*LANE_WIDTH;guard.targetRoute=s.route;guard.resolved=true;
    // Finish the final brace, then allow the normal .65s departure before freeing the summon slot.
    if(guard.charges===0)guard.timeLeft=Math.min(guard.timeLeft,COMPANIONS.gorilla.actionDuration+.65);
    s.immune=Math.max(s.immune,s.courseRevision===2?1.1:.8);s.mud=0;if(s.courseRevision===2)s.slideCooldown=0;s.lastGood=s.time;
    if(item.kind==='gap')recoverGap(s);
    allyEvent(s,events,'companion-guard','gorilla',item.kind==='gap'?'GORILLA WHITE · LEDGE RESCUE':'GORILLA WHITE · BODYGUARD SAVE',0,item);return;
  }
  if(s.shields>0 && item.kind!=='gap') {s.shields--;s.immune=.9+(s.metaArmor??0)*.15;event(s,events,'block','SHIELD BLOCK');return;}
  if(item.kind==='mud') {s.mud=2.5;s.combo=0;event(s,events,'splash','MUD! JUMP TO AVOID');return;}
  s.hp--;s.hits++;s.combo=0;s.immune=1.7+(s.metaArmor??0)*.15;s.lastHurt=s.time;s.lastJumpAt=-100;event(s,events,'hit',item.kind==='gap'?'LEDGE RECOVERY · −1 GRIT':'OUCH! −1 GRIT',-1);
  if(item.kind==='gap')recoverGap(s);
  if(s.hp<=0) {
    if(s.lives>0) {s.lives--;s.hp=3;s.immune=3;s.shields=Math.max(1,s.shields);s.shieldTime=3;s.lastGood=s.time;event(s,events,'revive','EXTRA LIFE! BACK IN THE RUN');}
    else {s.mode='lost';s.finished=true;event(s,events,'lose','DUST OFF. DIG AGAIN.');}
  }
}
/** Shared solid terrace support, also used by checkpoint recovery and animation. */
export function bonusDeckAt(s:Pick<Expedition,'route'|'distance'|'x'>, course:CourseItem[]){
 return course.find(i=>i.kind==='bonus-ledge'&&i.route===s.route
  &&s.distance>=i.d+1.05&&s.distance<=i.d+13.7&&Math.abs(s.x-i.lane*LANE_WIDTH)<.90);
}
// Resolve the longitudinal sweep before evaluating moving lateral/vertical poses.
// Both endpoints use the exact same centre as the rendered hazard.
function collisionWindow(item: CourseItem, distance: number, oldDistance: number) {
  const halfLength=item.kind==='gap'?1.55:item.kind==='chamber-door'?1.35:item.kind==='mud'?1.25:.62;
  const ahead=hazardWorldDistance(item,distance)-distance;
  const previousAhead=hazardWorldDistance(item,oldDistance)-oldDistance;
  if(previousAhead>=-halfLength){
    if(ahead < -halfLength)return 'passed';
    if(ahead<=halfLength)return 'within';
  }
  return null;
}
// Never retained across advance calls or stored in the player's checkpoint.
type CollisionCursor = {index:number; lower:number; upper:number};
/** Mutates only this run. fixedStep is called at 120 Hz; rendering is independent. */
export function fixedStep(s: Expedition, course: CourseItem[], events: GameEvent[], terraces: CourseItem[]=course, collisionCursor?: CollisionCursor) {
  if(s.mode!=='countdown' && s.mode!=='running') return;
  s.tick++;
  // Collision uses the damped physical x, never an instantly changed lane index.
  const pathWidth=s.board==='overgrown'?overgrownPathWidth(s.route,s.distance):1;
  const limit=LANE_WIDTH+.04+Math.max(0,pathWidth-1)*LANE_WIDTH*2;
  // The rounded bank guides a missed jump beside the solid terrace. It does
  // not teleport the player, remove grit, or change route identity. Both lanes
  // are reserved free of hazards across the entrance and rejoin.
  const bank=terraces.find(i=>i.kind==='bonus-ledge'&&i.route===s.route
    &&s.distance>=i.d-1.8&&s.distance<i.d+13.8&&s.y<BONUS_LEDGE_HEIGHT-.12
    &&Math.sign(s.x)===i.lane&&Math.abs(s.x)>.32);
  if(bank)s.lane=0;
  const target=s.lane*LANE_WIDTH*Math.min(1,pathWidth), acceleration=bank?240*(target-s.x)-30*s.vx:95*(target-s.x)-19*s.vx;
  s.vx+=acceleration*STEP; s.x=clamp(s.x+s.vx*STEP,-limit,limit);
  if(s.mode==='countdown') {s.countdown=Math.max(0,s.countdown-STEP);if(s.countdown<=1e-6){s.mode='running';event(s,events,'hint','GO! FOLLOW THE GOLD');}return;}
  s.time+=STEP;
  if(s.slide>0)s.slideAge+=STEP;
  const oldDistance=s.distance, oldY=s.y;
  for(const key of ['slide','slideCooldown','magnet','burst','immune','mud','shieldTime','jumpBuffer'] as const)s[key]=Math.max(0,s[key]-STEP);
  if(s.shieldTime===0)s.shields=0;
  const deck=bonusDeckAt(s,terraces);
  s.groundHeight=deck&&s.y>=BONUS_LEDGE_HEIGHT-.001?BONUS_LEDGE_HEIGHT:0;
  // A route-height clamp or recovered checkpoint can leave y=0 with
  // downward velocity. Resolve ground contact instead of trapping input.
  if(s.y>0||s.vy!==0){
    s.vy-=24*STEP;const nextY=s.y+s.vy*STEP;
    if(deck&&s.vy<=0&&s.y>=BONUS_LEDGE_HEIGHT-.001&&nextY<=BONUS_LEDGE_HEIGHT){
      s.y=BONUS_LEDGE_HEIGHT;s.vy=0;s.groundHeight=BONUS_LEDGE_HEIGHT;
      // Contact ends the old takeoff; a buffered new jump earns its own timestamp.
      if(s.lastJumpAt!==undefined)s.lastJumpAt=-100;
      if(oldY>BONUS_LEDGE_HEIGHT+.01)event(s,events,'land');
      if(s.jumpBuffer>0)jump(s,events);
    }else{
      s.groundHeight=0;s.y=Math.max(0,nextY);
      if(s.y===0){s.vy=0;if(s.lastJumpAt!==undefined)s.lastJumpAt=-100;if(oldY>0)event(s,events,'land');if(s.jumpBuffer>0)jump(s,events);}
    }
  }else if(s.lastJumpAt!==undefined)s.lastJumpAt=-100;
  const base=9.8+Math.min(3.5,s.distance/300);
  const targetSpeed=base*(s.mud>0?.65:1)*(s.burst>0?(s.courseRevision===2?1.22:1.10):1);
  s.speed+=(targetSpeed-s.speed)*Math.min(1,STEP*5);
  s.distance=Math.min(TRACK_LENGTH,s.distance+s.speed*STEP);
  const zone=s.board==='overgrown'?0:zoneAt(s.distance);if(zone!==s.zone){s.zone=zone;event(s,events,'zone',ZONES[zone].name);}
  if(s.route!=='main' && s.distance>=s.routeEnd){s.route='main';s.immune=Math.max(s.immune,2);event(s,events,'hint',s.board==='overgrown'?'PATHS REJOIN · PICK YOUR NEXT CHALLENGE':'SHORTCUT COMPLETE · SAFE REJOIN');}
  // Discover branches by physically reaching them. Merely steering toward a
  // raised road or low opening cannot select it; the broad lower trail catches
  // missed actions without damage or teleporting. Historical modal saves still
  // recover through chooseFork, but new runs never stop for a route menu.
  const physicalLane:Lane=s.x<-LANE_WIDTH*.56?-1:s.x>LANE_WIDTH*.56?1:0;
  const firstEntrance=s.board==='overgrown'&&!s.transitBoard&&s.forkStage===0&&s.distance>=140;
  const secondEntrance=s.board==='overgrown'&&!s.transitBoard&&s.forkStage===1&&s.distance>=455;
  if(firstEntrance||secondEntrance){
    const family=(s.majorPath==='ridge'||s.majorPath==='deep')?s.majorPath:'rootway';
    const options=firstEntrance?MAJOR_FORKS:SUB_FORKS[family];
    const desired=options[physicalLane+1];
    const clearedLedge=physicalLane===0&&actionSatisfied(s,'jump');
    const foundTunnel=physicalLane===1&&actionSatisfied(s,'burrow');
    const accessible=(physicalLane===-1||clearedLedge||foundTunnel)&&
      (desired.id!=='ancient-vault'||s.keys>0);
    const chosen=accessible?desired:options[0];
    if(!accessible)event(s,events,'hint',desired.id==='ancient-vault'&&s.keys<1&&foundTunnel
      ?'A LOCKED HATCH · THE LOWER TRAIL CATCHES YOU'
      :'THE LOWER TRAIL CATCHES YOU · LOOK ABOVE AND BELOW');
    s.forkStage=firstEntrance?1:2;
    commitFork(s,chosen,events);
  }
  const used=new Set(s.used);
  stepCompanions(s,course,used,events,terraces);
  // Retire only the contiguous prefix already proved too far behind. The
  // frame-local cursor preserves the original early break and item ordering
  // even for an irregular course. Reset on a backwards or invalid interval.
  const lower=oldDistance-4, upper=s.distance+5;
  if(collisionCursor){
    if(!(lower>=collisionCursor.lower&&upper>=collisionCursor.upper))collisionCursor.index=0;
    collisionCursor.lower=lower;collisionCursor.upper=upper;
  }
  for(let index=collisionCursor?.index??0;index<course.length;index++) {
    const item=course[index];
    if(item.d > s.distance+5)break;
    if(item.d < oldDistance-4){
      if(collisionCursor&&index===collisionCursor.index&&item.d<=upper)collisionCursor.index++;
      continue;
    }
    if(item.kind==='bonus-ledge')continue;
    if(used.has(item.id) || item.route!==s.route)continue;
    const contact=collisionWindow(item,s.distance,oldDistance);
    if(!contact)continue;
    const pose=hazardPose(item,s.time,s.distance);
    if(contact==='passed') {
      if(HAZARDS.has(item.kind) && item.kind!=='mud' && Math.abs(pose.x-s.x)>1.05 && Math.abs(pose.x-s.x)<1.65){s.score+=75;s.nearMisses++;event(s,events,'near','CLOSE CALL +75',75);}
      used.add(item.id);continue;
    }
    const dx=Math.abs(pose.x-s.x), isHazard=HAZARDS.has(item.kind);
    const radius=isHazard?(item.kind==='drone'?.72:.82):.83;
    const attracted=(item.kind==='coin'||item.kind==='gem')&&(s.magnet>0||s.companions.bot.timeLeft>0||((s.metaMagnet??0)>0&&dx<=.83+(s.metaMagnet??0)*.5));
    if(dx>radius&&!attracted)continue;
    if(item.elevation!==undefined&&Math.abs(s.y-item.elevation)>.26)continue;
    if(item.requiredAction&&!actionSatisfied(s,item.requiredAction))continue;
    if(item.kind==='chamber-door') {
      const chamber=CHAMBERS.find(c=>c.route===item.route&&c.d===item.d);
      if(!chamber||s.secrets.includes(chamber.id))continue;
      const entered=actionSatisfied(s,chamber.action);
      if(entered){
        s.chamber=chamber.id;s.mode='chamber';s.y=0;s.vy=0;s.groundHeight=0;s.slide=0;s.slideAge=0;s.jumpBuffer=0;if(s.lastJumpAt!==undefined)s.lastJumpAt=-100;
        used.add(item.id);event(s,events,'secret',chamber.name.toUpperCase()+' DISCOVERED');break;
      }
      continue;
    }
    if(item.kind==='burrow') {
      if(s.slide>0 && s.y<.25 && s.route==='main') {
        s.route=item.d<500?'hollow':'grotto';s.routeStart=item.d;s.routeEnd=item.d+90;s.routeSide=item.lane;
        s.x-=item.lane*LANE_WIDTH;for(const id of COMPANION_IDS){s.companions[id].followX-=item.lane*LANE_WIDTH;clearCompanionAction(s.companions[id]);}s.lane=0;s.vx=0;s.immune=Math.max(s.immune,1.4);s.score+=500;
        s.slide=Math.max(s.slide,1.10);s.slideCooldown=Math.max(s.slideCooldown,1.2);
        if(!s.secrets.includes(s.route))s.secrets.push(s.route);
        s.lastGood=s.time;event(s,events,'secret','HIDDEN ROUTE! +500',500);used.add(item.id);
      }
      continue;
    }
    if(item.kind==='workshop') {
      if(deliberateJumpAbove(s,.55)){s.mode='upgrade';s.secrets.push('workshop');s.score+=500;used.add(item.id);event(s,events,'secret','HIDDEN WORKSHOP · CHOOSE AN UPGRADE',500);break;}
      used.add(item.id);hurt(s,{...item,kind:'crate'},events);if(s.finished)break;continue;
    }
    if(isHazard) {
      const avoided=(item.kind==='roots'?s.slide>0&&s.y<.2:item.kind==='steam'?!pose.active||s.y>1.05:item.kind==='drone'?s.slide>0||s.y>1.20:s.y>(item.kind==='boulder'?1.08:.66));
      if(!avoided){used.add(item.id);hurt(s,item,events);if(s.finished)break;}
    }else {used.add(item.id);reward(s,item,events);}
  }
  s.used=[...used];
  const foot=Math.floor(s.distance/1.9);
  if(foot!==s.lastFoot && s.y-(s.groundHeight??0)<.02 && s.slide<=0){s.lastFoot=foot;event(s,events,'step');}
  if(s.mode==='running' && s.distance>=TRACK_LENGTH){s.mode='won';s.finished=true;s.score+=2500;event(s,events,'win','EXPEDITION COMPLETE +2500',2500);}
}
export function createClock() {return {accumulator:0};}
/** Long foreground stalls pause rather than inflict damage for unseen frames. */
export function advance(s: Expedition, course: CourseItem[], seconds: number, clock: {accumulator:number}, events: GameEvent[]) {
  if(!Number.isFinite(seconds)||seconds<0||seconds>.4){pause(s);clock.accumulator=0;return;}
  if(s.mode!=='running'&&s.mode!=='countdown'){clock.accumulator=0;return;}
  clock.accumulator+=seconds;
  if(!(clock.accumulator>=STEP-1e-9))return;
  // Keep the original full course for collision order and all reward/target
  // lookups. Only terrace queries share this short-lived subset; do not cache
  // it across calls, since a restored or replaced course may differ.
  const terraces=course.filter(i=>i.kind==='bonus-ledge');
  // Only multi-step frames can reuse a collision prefix. Companion and
  // reward lookups still receive the complete original course.
  const collisionCursor=clock.accumulator>=2*STEP-1e-9?{index:0,lower:-Infinity,upper:-Infinity}:undefined;
  while(clock.accumulator>=STEP-1e-9){fixedStep(s,course,events,terraces,collisionCursor);clock.accumulator=Math.max(0,clock.accumulator-STEP);if(s.mode!=='running'&&s.mode!=='countdown'){clock.accumulator=0;break;}}
}
/** Visible hazards in the runner's physical corridor, never secret coordinates.
 * Warn about the landing lane of an approaching rockfall, not its distant bank.
 */
export function upcomingChallenge(s:Pick<Expedition,'route'|'distance'|'used'|'x'|'time'>,course:CourseItem[]){
 let item:CourseItem|undefined,ahead=32;
 for(const candidate of course){
  if(candidate.route!==s.route||!HAZARDS.has(candidate.kind)||Math.abs(candidate.lane*LANE_WIDTH-s.x)>=1.25)continue;
  const distance=hazardWorldDistance(candidate,s.distance)-s.distance;
  if(distance>0&&distance<ahead&&!s.used.includes(candidate.id)){item=candidate;ahead=distance;}
 }
 if(!item)return null;
 return {distance:ahead,kind:item.kind,
  action:item.kind==='roots'||item.kind==='drone'?'burrow':item.kind==='gap'||item.kind==='mud'?'jump':'jump-or-burst'} as const;
}
/** Visible, static rows on the two independently authored road boards.
 * A consumed crate/root/mud no longer draws or collides. A consumed gap
 * still cuts the pavement, so it must never be advertised as an open lane.
 * This is advice only, never steering, reward or checkpoint state. */
function transitRoadLaneHint(s: Expedition, course: CourseItem[]) {
  if(s.transitBoard?.revision!==1||s.route!=='main'||
    (s.transitBoard.id!=='way04-canal-service-road'&&s.transitBoard.id!=='way02-raised-causeway'))return null;
  let distance=32,blocked=0;
  for(const item of course){
    if(item.route!==s.route||!['crate','roots','mud','gap'].includes(item.kind))continue;
    if(item.kind!=='gap'&&s.used.includes(item.id))continue;
    const ahead=item.d-s.distance;
    if(ahead<=0||ahead>distance||ahead>=32)continue;
    if(ahead<distance){distance=ahead;blocked=0;}
    blocked|=1<<(item.lane+1);
  }
  if(!blocked||blocked===7)return null;
  const open=['LEFT','CENTRE','RIGHT'].filter((_,index)=>!(blocked&(1<<index)));
  return {distance,blocked,label:open.join('/')+' OPEN'};
}
/** Advise only a verified adjacent bypass of three closely spaced visible
 * barricades. One jump need not clear the whole cluster. No course edits,
 * secret-cache lookup, automatic steering or progression change. */
function barricadeClusterLaneHint(s: Expedition, course: CourseItem[], distance: number) {
  if(s.courseRevision!==2||s.transitBoard)return null;
  const path=PATH_GEOMETRY.get(s.route);
  if(!path||s.distance<path.start+24||Math.abs(s.x-s.lane*LANE_WIDTH)>.3)return null;
  const first=course.find(item=>item.route===s.route&&item.kind==='crate'&&item.lane===s.lane&&
    item.d-s.distance===distance&&!s.used.includes(item.id));
  if(!first||first.d+8>=path.end-24)return null;
  if(![3,6].every(offset=>course.some(item=>item.route===s.route&&item.kind==='crate'&&
    item.lane===first.lane&&item.d===first.d+offset&&!s.used.includes(item.id))))return null;
  let blocked=1<<(first.lane+1);
  for(const item of course){
    if(item.route!==s.route||item.d<s.distance-2||item.d>first.d+8)continue;
    // Moving rockfalls, chamber transitions and raised platforms can change
    // the safe corridor. Decline advice instead of guessing around them.
    if(item.kind==='boulder'||item.kind==='chamber-door'||item.kind==='bonus-ledge')return null;
    if(!HAZARDS.has(item.kind)||(item.kind!=='gap'&&s.used.includes(item.id)))continue;
    if(item.kind==='gap'&&item.lane===first.lane&&item.d<first.d)return null;
    blocked|=1<<(item.lane+1);
  }
  const open=['LEFT','CENTRE','RIGHT'].filter((_,index)=>Math.abs(index-1-first.lane)===1&&!(blocked&(1<<index)));
  return open.length?open.join('/')+' OPEN':null;
}
export function nearbyHint(s: Expedition, course: CourseItem[]) {
  if(s.board==='overgrown'){
    const gate=upcomingChallenge(s,course),roadLane=transitRoadLaneHint(s,course);
    if(gate){
      const name:Partial<Record<Kind,string>>={roots:'LOW ROOT CANOPY',drone:'LOW FLYING DRONE',gap:'BROKEN TRAIL',mud:'DEEP MUD',boulder:'ROLLING BOULDER',saw:'SPINNING SAW',steam:'STEAM VENT',crate:'BARRICADE'};
      const bypass=roadLane&&roadLane.distance===gate.distance?roadLane.label:
        gate.kind==='crate'?barricadeClusterLaneHint(s,course,gate.distance):null;
      return name[gate.kind]+' · '+(gate.action==='burrow'?'BURROW':gate.action==='jump'?'JUMP':'JUMP OR BURST')+' · '+Math.ceil(gate.distance)+'m'+(bypass?' · '+bypass:'');
    }
    const bonus=course.find(i=>i.kind==='bonus-ledge'&&i.route===s.route&&i.d-s.distance>0&&i.d-s.distance<22);
    if(bonus)return 'RAISED TREASURE '+Math.ceil(bonus.d-s.distance)+'m · '+(bonus.lane<0?'LEFT':'RIGHT')+' + JUMP · CENTRE ROAD IS SAFE';
    const hidden=course.find(i=>i.secret&&i.route===s.route&&!s.used.includes(i.id)&&i.d>s.distance&&i.d<s.distance+secretRevealDistance(s));
    if(hidden)return hidden.requiredAction==='burst'?'A SEALED CACHE HUMS WITH BURST ENERGY':hidden.requiredAction==='burrow'?'FRESH CLAW MARKS UNDER THE BANK':'A GOLD GLINT ABOVE THE TRAIL';
    // Both roads offer visible, optional companion fragments. Keep hidden
    // caches on the existing fortune-limited clue path (never disclose lane).
    if(s.transitBoard?.revision===1&&(s.transitBoard.id==='way04-canal-service-road'||s.transitBoard.id==='way02-raised-causeway')){
      const fragment=course.find(i=>i.route===s.route&&!i.secret&&!s.used.includes(i.id)&&
        i.d>s.distance&&i.d-s.distance<=24&&
        // Do not steer toward optional loot through an earlier blocked row.
        // A visible gap remains a physical hole even after being consumed.
        (!roadLane||i.d-s.distance<roadLane.distance||!(roadLane.blocked&(1<<(i.lane+1))))&&
        (['snow-sigil','guardian-totem','tech-cell'].includes(i.kind)&&
          (i.requiredAction==='jump'||i.requiredAction==='burrow')));
      if(fragment){
        const hero=fragment.kind==='snow-sigil'?'snow':fragment.kind==='guardian-totem'?'gorilla':'bot';
        return 'OPTIONAL '+COMPANIONS[hero].name.toUpperCase()+' FRAGMENT · '+['LEFT','CENTRE','RIGHT'][fragment.lane+1]+
          ' + '+(fragment.requiredAction==='jump'?'JUMP':'BURROW')+' · '+Math.ceil(fragment.d-s.distance)+'m';
      }
    }
    if(roadLane)return (s.transitBoard?.id==='way02-raised-causeway'?'HIGH ROUTE':'CANAL ROAD')+' · '+roadLane.label+' · '+Math.ceil(roadLane.distance)+'m';
    if(s.transitBoard?.id==='way02-raised-causeway')return s.distance<180?'WAY-02 · RAISED CAUSEWAY · THE LOWER RIVER BRANCH IS SEPARATE':s.distance<880?'HIGH ROUTE · FOLLOW THE OPEN LANE · GOLD GLINTS REWARD A JUMP':'REEDBANK HIGH-BANK APPROACH · 1080m CHALLENGE FINISH';
    if(s.transitBoard?.id==='way04-canal-service-road')return s.distance<180?'WAY-04 · CANAL SERVICE ROAD · FOLLOW THE GOLD PATH':s.distance<590?'CANAL ROAD · KEEP AN OPEN LANE · JUMP HIGH, BURROW LOW':s.distance<770?'STAGING STRETCH · COLLECT SUPPLIES BEFORE THE LAST APPROACH':'MILLMERE ROAD APPROACH · 1080m CHALLENGE FINISH';
    const chamber=CHAMBERS.find(c=>c.route===s.route&&c.d>s.distance-1&&c.d<s.distance+(s.courseRevision===2?28:65));
    if(chamber)return s.courseRevision===2?chamber.clue.toUpperCase():`${chamber.clue.toUpperCase()} · ${['LEFT','CENTRE','RIGHT'][chamber.lane+1]} · ${chamber.action==='burrow'?'BURROW':'JUMP'} AT ${chamber.d}m`;
    if(s.forkStage===0)return s.distance>=98
      ?'BROKEN STONE RISES AHEAD · CLAW MARKS BELOW THE ROOTS'
      :'JUMP ONTO HIGH GROUND · BURROW INTO LOW OPENINGS';
    if(s.forkStage===1&&s.distance<455)return s.distance>=411
      ?'A HIGH LEDGE · A LOW OPENING · FOLLOW THE CLUES'
      :'LOOK FOR GLEAMS ABOVE THE TRAIL AND CLAW MARKS BELOW';
    if(s.route!=='main')return (s.subPath??'FOREST').toUpperCase().replace(/-/g,' ')+' · RARE FRAGMENTS AHEAD';
    return 'THE BURROW TREASURY · 1080m FINISH';
  }
  if(s.route!=='main')return 'Hidden route · gems, upgrades and life reserves';
  const item=course.find(i=>i.route==='main'&&i.d>s.distance+6&&i.d<s.distance+45&&['burrow','workshop','vault','key'].includes(i.kind));
  if(!item){const ally=course.find(i=>i.route===s.route&&i.d>s.distance+3&&i.d<s.distance+40&&companionId(i.kind)&&!s.used.includes(i.id));if(!ally)return '';const id=companionId(ally.kind)!;return COMPANIONS[id].name.toUpperCase()+' · '+COMPANIONS[id].role+' · '+['LEFT','CENTRE','RIGHT'][ally.lane+1];}
  const lane=['LEFT','CENTRE','RIGHT'][item.lane+1];
  if(item.kind==='burrow')return `CLAW MARKS ${lane} · BURROW INTO THE HOLLOW`;
  if(item.kind==='workshop')return `WORKSHOP ${lane} · JUMP THROUGH THE ARCH`;
  if(item.kind==='key')return `VAULT KEY ${lane} · KEEP IT FOR THE GOLD DOOR`;
  return `${item.d>1000?'TREASURE':'SEALED VAULT'} ${lane}${s.keys>0?' · KEY READY':''}`;
}

/** Overgrown Burrow: a single authored board, three major paths and nine subpaths.
 * Route rewards are fixed per seed; no purchase, ad or RNG may unlock a hero.
 * Kept alongside the v1 course so historical saved games remain playable.
 */
export const HERO_SHARD_TARGET=8;
/** Build-33 unlocks are permanent; new expeditions earn the larger target. */
export const LEGACY_HERO_SHARD_TARGET=4;
export const secretRevealDistance=(s:Pick<Expedition,'metaFortune'>)=>18+clamp(s.metaFortune??0,0,3)*4;
// A raised terrace, a fall or a forced recovery bounce is not an earned jump.
function deliberateJumpAbove(s:Pick<Expedition,'y'|'groundHeight'|'time'|'lastJumpAt'|'lastHurt'>,height:number){
 return s.lastJumpAt!==undefined&&Number.isFinite(s.lastJumpAt)&&s.lastJumpAt>=0&&s.time-s.lastJumpAt>=0&&s.time-s.lastJumpAt<.85&&s.lastJumpAt>=s.lastHurt&&s.y-(s.groundHeight??0)>height;
}
export function actionSatisfied(s:Pick<Expedition,'y'|'groundHeight'|'slide'|'burst'|'time'|'lastJumpAt'|'lastHurt'>,action:CourseAction){
 return action==='burst'?s.burst>0:action==='burrow'?s.slide>0&&s.y<.25:deliberateJumpAbove(s,.65);
}
const shieldCapacity=(s:Expedition)=>s.upgrade==='armor'?2:1+Math.floor(clamp(s.metaArmor??0,0,3)/2);
const shieldDuration=(s:Expedition)=>18+clamp(s.metaArmor??0,0,3)*10;
export type ChamberId='guardian-nest'|'capacitor-sanctum'|'moonwell';
export const CHAMBERS:readonly {id:ChamberId;route:Route;d:number;lane:Lane;action:'burrow'|'jump';name:string;clue:string;story:string;hero:CompanionId;supplies:string;accent:string}[]=[
 {id:'guardian-nest',route:'root-arch',d:704,lane:-1,action:'burrow',name:'The Guardian Nest',clue:'Claw marks beneath the living roots',story:'Ancient roots cradle a guardian altar. Choose the carved totem, or leave it for a reserve of protective sap.',hero:'gorilla',supplies:'Restore 2 grit + one shield for 45 seconds',accent:'#A3DE85'},
 {id:'capacitor-sanctum',route:'gearworks',d:716,lane:1,action:'jump',name:'The Capacitor Sanctum',clue:'A raised copper hatch sparks above the gears',story:'A dormant machine still holds one charge. Salvage a Bot cell, or route its power into your treasure magnet.',hero:'bot',supplies:'Treasure magnet for 18 seconds + 40 burst energy',accent:'#79D9E6'},
 {id:'moonwell',route:'crystal-vein',d:704,lane:0,action:'burrow',name:'The Buried Moonwell',clue:'Silver roots conceal a low crystal doorway',story:'A moonlit spring hides beneath the crystal seam. Take a Snow Sigil, or carry its restorative water as an extra life.',hero:'snow',supplies:'One extra life + restore 1 grit',accent:'#C4B1FF'},
];
export function resolveChamber(s:Expedition,choice:'fragment'|'supplies',events:GameEvent[]) {
 if(s.board!=='overgrown'||s.mode!=='chamber'||!['fragment','supplies'].includes(choice))return false;
 const chamber=CHAMBERS.find(c=>c.id===s.chamber&&c.route===s.route);
 if(!chamber||s.secrets.includes(chamber.id))return false;
 s.secrets.push(chamber.id);s.coins+=8;s.gems+=2;s.score+=900;
 if(choice==='fragment'){
  const kind:Kind=chamber.hero==='snow'?'snow-sigil':chamber.hero==='gorilla'?'guardian-totem':'tech-cell';
  reward(s,{id:-1,route:s.route,d:s.distance,lane:s.lane,kind,phase:0},events);
 }else if(chamber.hero==='gorilla'){s.hp=clamp(s.hp+2,0,3);s.shields=Math.max(s.shields,1);s.shieldTime=Math.max(s.shieldTime,45);}
 else if(chamber.hero==='bot'){s.magnet=18;s.energy=clamp(s.energy+40,0,100);}
 else{s.lives=clamp(s.lives+1,0,2);s.hp=clamp(s.hp+1,0,3);}
 s.chamber=undefined;s.mode='running';s.immune=Math.max(s.immune,2);s.lastGood=s.time;
 event(s,events,'secret','CHAMBER TREASURE · +8 COINS / +2 RELICS');return true;
}
export type OvergrownRoute = Exclude<Route,'main'|'hollow'|'grotto'>;
export type ForkOption={id:OvergrownRoute;name:string;risk:'LOW'|'MEDIUM'|'HIGH';reward:string;description:string;side:Lane;accent:string};
export const MAJOR_FORKS:readonly ForkOption[]=[
 {id:'rootway',name:'Mossbound Rootway',risk:'LOW',reward:'Guardian Totems',description:'Stable paths, healing nests, and steady earnings',side:-1,accent:'#A3DE85'},
 {id:'ridge',name:'Ruined Watchridge',risk:'MEDIUM',reward:'Tech Cells',description:'Fallen causeways, machine traps, ancient mechanisms',side:0,accent:'#F5C680'},
 {id:'deep',name:'Deep Burrow',risk:'HIGH',reward:'Snow Sigils',description:'Mud chasms, crystal deposits, valuable hidden vaults',side:1,accent:'#BFA4F7'},
] as const;
export const SUB_FORKS:Record<'rootway'|'ridge'|'deep',readonly ForkOption[]>={
 rootway:[
  {id:'mosswalk',name:'Mossy Walk',risk:'LOW',reward:'Coins and healing',description:'Reliable treasure, forgiving hazards',side:-1,accent:'#A3DE85'},
  {id:'root-arch',name:'Root Arch Hollow',risk:'MEDIUM',reward:'Guardian Totems',description:'Burrow through roots for a guardian cache',side:0,accent:'#7CD7AE'},
  {id:'log-crossing',name:'Fallen Log Crossing',risk:'HIGH',reward:'Snow Sigils',description:'Leap precision gaps to reach rare sigils',side:1,accent:'#EAC58B'},
 ],
 ridge:[
  {id:'causeway',name:'Broken Causeway',risk:'MEDIUM',reward:'Snow Sigils',description:'Falling stones, high-value collections',side:-1,accent:'#EAC58B'},
  {id:'watchtower',name:'Watchtower Climb',risk:'HIGH',reward:'Tech Cells',description:'Unforgiving jumps and sealed caches',side:0,accent:'#D5AEEA'},
  {id:'gearworks',name:'Chamber of Gears',risk:'HIGH',reward:'Tech Cells',description:'Timed steam traps and electric relics',side:1,accent:'#79D9E6'},
 ],
 deep:[
  {id:'mudslide',name:'Mudslide Channel',risk:'HIGH',reward:'Guardian Totems',description:'Mud hazards, quick rewards and recovery caches',side:-1,accent:'#B28E76'},
  {id:'crystal-vein',name:'Crystal Vein',risk:'HIGH',reward:'Snow Sigils',description:'Rare stones beyond narrow burrow tunnels',side:0,accent:'#B8A7FF'},
  {id:'ancient-vault',name:'Ancient Vault',risk:'HIGH',reward:'Tech Cells and vault keys',description:'Deadly traps guard the richest final chamber',side:1,accent:'#FFD89D'},
 ],
};
export const OVERGROWN_ROUTES:readonly Route[]=[
 ...MAJOR_FORKS.map(f=>f.id),...Object.values(SUB_FORKS).flatMap(group=>group.map(f=>f.id)),
];
export function availableForks(s:Expedition):readonly ForkOption[]{
 if(s.forkStage===1)return MAJOR_FORKS;
 if(s.forkStage===2)return SUB_FORKS[(s.majorPath==='ridge'||s.majorPath==='deep')?s.majorPath:'rootway'];
 return [];
}
// Fork definitions are static canonical data. Share the same geometry lookup
// across physics, camera and terrain sampling rather than rebuilding route lists.
const PATH_GEOMETRY = new Map<Route,{option:ForkOption;start:number;end:number;grade:'upper'|'lower'|'tunnel'}>(
 [...MAJOR_FORKS,...Object.values(SUB_FORKS).flat()].map(option=>{
  const major=option.id==='rootway'||option.id==='ridge'||option.id==='deep';
  const grade=['ridge','root-arch','watchtower','crystal-vein'].includes(option.id)?'upper':
   ['rootway','mosswalk','causeway','mudslide'].includes(option.id)?'lower':'tunnel';
  return [option.id,{option,start:major?140:455,end:major?450:900,grade}];
 })
);
export function overgrownPathOffset(route:Route,d:number){
 const path=PATH_GEOMETRY.get(route);
 if(!path)return 0;
 const {option,start,end}=path;
 return option.side*(LANE_WIDTH+(8.5-LANE_WIDTH)*smooth((d-start)/24))*smooth((end-d)/24);
}
/** Each fork opens from one entrance lane into a three-lane road. */
export function overgrownPathWidth(route:Route,d:number){
 const path=PATH_GEOMETRY.get(route);
 if(!path)return 1;
 const entry=smooth((d-path.start)/24);
 // The lower road catches a missed jump or tunnel from either entrance.
 if(path.grade==='lower')return 1.5-.5*entry;
 return 1/3+2/3*entry;
}
/** Metres above the base trail. Upper roads have a real .65m entrance lip;
 * every road eases back to the same elevation before its safe rejoin. */
export function overgrownPathHeight(route:Route,d:number){
 const path=PATH_GEOMETRY.get(route);
 if(!path||d<path.start||d>=path.end)return 0;
 const entry=smooth((d-path.start)/24),exit=smooth((path.end-d)/28);
 return (path.grade==='upper'?.65+1.25*entry:path.grade==='lower'?-.30-.55*entry:-.45*entry)*exit;
}
export function freshOvergrownExpedition(seed:number,id:string,shards:Record<CompanionId,number>={snow:0,gorilla:0,bot:0},upgrades:{armor:number;magnet:number;fortune:number}={armor:0,magnet:0,fortune:0},earnedUnlocks:Partial<Record<CompanionId,boolean>>={}):Expedition{
 const s=freshExpedition(seed,id);
 s.board='overgrown';s.courseRevision=2;s.lastJumpAt=-100;s.forkStage=0;s.majorPath=undefined;s.subPath=undefined;
 s.heroShards={snow:0,gorilla:0,bot:0};
 s.baseShards={snow:shards.snow||0,gorilla:shards.gorilla||0,bot:shards.bot||0};
 s.heroUnlocked={snow:earnedUnlocks.snow===true||shards.snow>=HERO_SHARD_TARGET,gorilla:earnedUnlocks.gorilla===true||shards.gorilla>=HERO_SHARD_TARGET,bot:earnedUnlocks.bot===true||shards.bot>=HERO_SHARD_TARGET};
 s.heroCharge=0;s.metaFortune=clamp(Math.floor(upgrades.fortune||0),0,3);
 s.metaArmor=clamp(Math.floor(upgrades.armor||0),0,3);s.metaMagnet=clamp(Math.floor(upgrades.magnet||0),0,3);
 if(s.metaArmor>0){s.shields=shieldCapacity(s);s.shieldTime=45+s.metaArmor*15;}
 if(s.metaMagnet>0)s.magnet=4+s.metaMagnet*3;
 return s;
}
/** Commit a physically reached fork without pausing or skipping simulation.
 * Retain the old explicit chooser for recovery from historical mode=fork saves.
 */
function commitFork(s:Expedition,choice:ForkOption,events:GameEvent[]){
 const stage=s.forkStage;
 const previousHeight=overgrownPathHeight(s.route,s.distance),worldX=s.x+routeOffset(s);
 if(choice.id==='ancient-vault')s.keys--;
 if(stage===1)s.majorPath=choice.id;else s.subPath=choice.id;
 if(!s.secrets.includes(choice.id))s.secrets.push(choice.id);
 s.route=choice.id;s.routeStart=stage===1?140:455;s.routeEnd=stage===1?450:900;s.routeSide=choice.side;
 const localX=worldX-routeOffset(s),shift=localX-s.x;
 s.x=localX;s.lane=0;
 for(const id of COMPANION_IDS){s.companions[id].followX+=shift;clearCompanionAction(s.companions[id]);}
 // Preserve world-space jump height across the raised entrance.
 s.y=Math.max(0,s.y+previousHeight-overgrownPathHeight(choice.id,s.distance));
 s.mode='running';s.immune=Math.max(s.immune,1.2);s.lastGood=s.time;
 event(s,events,'fork',choice.name.toUpperCase()+' · '+choice.reward.toUpperCase());
}
export function chooseFork(s:Expedition,chosen:Route,events:GameEvent[]){
 if(s.board!=='overgrown'||s.transitBoard||s.mode!=='fork')return false;
 const choice=availableForks(s).find(o=>o.id===chosen);
 if(!choice)return false;
 if(chosen==='ancient-vault'&&s.keys<1){event(s,events,'hint','ANCIENT VAULT · FIND THE DEEP BURROW KEY');return false;}
 commitFork(s,choice,events);return true;
}
/** Keep the support dock and the actual activation on the same rule. */
export function canActivateHero(s:Expedition,id:CompanionId):boolean{
 return s.board==='overgrown'&&s.mode==='running'&&!s.finished&&COMPANION_IDS.includes(id)&&
   s.heroUnlocked?.[id]===true&&s.heroCharge===100&&COMPANION_IDS.every(hero=>s.companions[hero].timeLeft===0);
}
export function activateHero(s:Expedition,id:CompanionId,events:GameEvent[]){
 if(!canActivateHero(s,id))return false;
 s.heroCharge=0;recruitCompanion(s,id,events);return true;
}
export function buildOvergrownCourse(seed:number,revision:1|2=2):CourseItem[]{
 const random=randomGenerator(seed),items:CourseItem[]=[];
 const add=(d:number,lane:Lane,kind:Kind,route:Route='main')=>{
  items.push({id:items.length,d,lane,kind,route,phase:random()*Math.PI*2});
 };
 // Training area: player learns to steer and collect before the first decision.
 for(const d of [16,24,32,40,48,78,94,113])add(d,0,d===113?'gem':'coin');
 add(63,-1,'roots');add(86,1,'crate');add(106,-1,'heart');
 const laneChoices:readonly Lane[]=[-1,0,1];
 const shardKind:Record<'rootway'|'ridge'|'deep',Kind>={rootway:'guardian-totem',ridge:'tech-cell',deep:'snow-sigil'};
 const subShard:Record<OvergrownRoute,Kind>={
  rootway:'guardian-totem',ridge:'tech-cell',deep:'snow-sigil',
  mosswalk:'guardian-totem','root-arch':'guardian-totem','log-crossing':'snow-sigil',
  causeway:'snow-sigil',watchtower:'tech-cell',gearworks:'tech-cell',
  mudslide:'guardian-totem','crystal-vein':'snow-sigil','ancient-vault':'tech-cell',
 };
 // Each route has a mechanical identity, rather than sharing a difficulty palette.
 const hazards:Record<OvergrownRoute,Kind[]>={
  rootway:['roots','crate','mud'],ridge:['boulder','saw','crate'],deep:['gap','drone','boulder'],
  mosswalk:['mud','crate'],'root-arch':['roots','roots','crate'],'log-crossing':['gap','boulder'],
  causeway:['gap','boulder','crate'],watchtower:['gap','drone'],gearworks:['steam','saw','drone'],
  mudslide:['mud','mud','boulder'],'crystal-vein':['roots','gap','drone'],'ancient-vault':['steam','saw','gap'],
 };
 const section=(route:OvergrownRoute,start:number,end:number,risk:'LOW'|'MEDIUM'|'HIGH',shard:Kind)=>{
  const rows=risk==='LOW'?6:risk==='MEDIUM'?8:10;
  let safe:Lane=0;
  for(let i=0;i<rows;i++){
   const d=Math.round(start+(end-start)*(i+.55)/(rows+.2));
   safe=laneChoices[Math.floor(random()*3)];
   const obstacle=hazards[route];
   const occupied=laneChoices.filter(l=>l!==safe);
   add(d,occupied[0],obstacle[Math.floor(random()*obstacle.length)],route);
   if(risk!=='LOW'&&i%2===0)add(d,occupied[1],obstacle[Math.floor(random()*obstacle.length)],route);
   add(d-6,safe,i%3===0?'gem':'coin',route);
   add(d-3,safe,'coin',route);
   if(i%3===2)add(d+5,safe,risk==='LOW'?'heart':'gem',route);
  }
  for(let i=0;i<3;i++)add(start+45+i*Math.floor((end-start-105)/3),0,shard,route);
  if(risk==='LOW')add(end-37,0,'heart',route);
  if(risk==='MEDIUM')add(end-52,0,'magnet',route);
  if(risk==='HIGH'){add(end-90,0,'treasure-cache',route);add(end-42,0,'key',route);}
 };
 for(const choice of MAJOR_FORKS)section(choice.id,155,425,choice.risk,shardKind[choice.id as 'rootway'|'ridge'|'deep']);
 for(const group of Object.values(SUB_FORKS))for(const choice of group){
  section(choice.id,470,865,choice.risk,subShard[choice.id]);
  if(choice.id==='ancient-vault')add(884,0,'vault',choice.id);
  if(choice.id==='root-arch'||choice.id==='crystal-vein')add(874,0,'life',choice.id);
 }
 for(const d of [918,928,938,954,965,974,988,1004,1023,1040])add(d,0,d%3===0?'gem':'coin');
 add(991,-1,'boulder');add(1008,1,'roots');add(1053,0,'vault');
 // Append new IDs after the existing course: earlier recovery points keep item identity.
 for(const chamber of CHAMBERS)add(chamber.d,chamber.lane,'chamber-door',chamber.route);
 // Append after all historical IDs. Find a real clear corridor for both the
 // terrace and adjacent lower lane; no existing hazard/reward is rewritten.
 for(const choice of [...MAJOR_FORKS,...Object.values(SUB_FORKS).flat()]){
  const major=MAJOR_FORKS.some(m=>m.id===choice.id),ideal=major?282:604;
  let placed=false;
  const shifts=Array.from({length:401},(_,i)=>i===0?0:Math.ceil(i/2)*(i%2?.5:-.5));
  for(const shift of shifts){
   const d=ideal+shift;if(d<(major?180:500)||d>(major?389:813))continue;
   const lane=([-1,1] as Lane[]).find(candidate=>!items.some(item=>item.route===choice.id
    &&(HAZARDS.has(item.kind)||item.kind==='chamber-door')&&(item.lane===candidate||item.lane===0)
    &&item.d>d-5&&item.d<d+BONUS_LEDGE_LENGTH+4));
   if(lane===undefined)continue;
   add(d,lane,'bonus-ledge',choice.id);
   for(const at of [3,5.5,8,11]){add(d+at,lane,at===8?'gem':'coin',choice.id);items[items.length-1].elevation=BONUS_LEDGE_HEIGHT;}
   placed=true;break;
  }
  if(!placed)throw Error('No safe terrace corridor: '+choice.id);
 }
 if(revision===2)enrichOvergrownCourse(seed,items);
 return items.sort((a,b)=>a.d-b.d||a.id-b.id);
}

/** Revision 2 keeps the old generator untouched for resumed build-33 runs.
 * Each road has readable, spaced action gates plus an optional secret challenge.
 * The salt isolates discovery placement from rendering and from legacy RNG use.
 */
function enrichOvergrownCourse(seed:number,items:CourseItem[]){
 const random=randomGenerator((seed^0x6d2b79f5)>>>0),lanes:Lane[]=[-1,0,1];
 const choices=[...MAJOR_FORKS,...Object.values(SUB_FORKS).flat()];
 const append=(d:number,lane:Lane,kind:Kind,route:Route,extra:Partial<CourseItem>={})=>{
  const item:CourseItem={id:items.length,d,lane,kind,route,phase:random()*Math.PI*2,...extra};items.push(item);return item;
 };
 for(const choice of choices){
  const route=choice.id,major=MAJOR_FORKS.some(o=>o.id===route);
  const deck=items.find(i=>i.route===route&&i.kind==='bonus-ledge')!;
  const chamber=CHAMBERS.find(c=>c.route===route);
  const rows=[...new Set(items.filter(i=>i.route===route&&HAZARDS.has(i.kind)).map(i=>i.d))]
   .filter(d=>d>(major?184:502)&&d<(major?403:840)
    &&(d<deck.d-9||d>deck.d+BONUS_LEDGE_LENGTH+10)
    &&(!chamber||Math.abs(d-chamber.d)>24)).sort((a,b)=>a-b);
  const count=Math.min(rows.length,choice.risk==='LOW'?2:choice.risk==='MEDIUM'?3:4);
  const selected=Array.from({length:count},(_,i)=>rows[Math.round(i*(rows.length-1)/Math.max(1,count-1))]);
  for(const [index,d] of selected.entries()){
   // No steering-only escape: jump broken ground, burrow low roots, or
   // choose jump/burst for a barricade. Every gate is at least 22m apart.
   const kind:Kind=index%3===0?'gap':index%3===1?'roots':'crate';
   const row=items.filter(i=>i.route===route&&i.d===d&&HAZARDS.has(i.kind));
   for(const item of row)item.kind=kind;
   for(const lane of lanes)if(!row.some(i=>i.lane===lane))append(d,lane,kind,route);
  }
  // Healing is a deliberate detour, not an automatic centre-lane refill. Keep
  // item identities and clear, hazard-free positions while rewarding steering.
  for(const heart of items.filter(i=>i.route===route&&i.kind==='heart'&&i.lane===0)){
   const clear=lanes.filter(l=>l!==0&&!items.some(i=>i.route===route&&HAZARDS.has(i.kind)&&i.lane===l&&Math.abs(i.d-heart.d)<7));
   if(clear.length)heart.lane=clear[heart.id%clear.length];
  }
  const fragments=items.filter(i=>i.route===route&&['snow-sigil','guardian-totem','tech-cell'].includes(i.kind));
  for(const [index,item] of fragments.entries()){
   if(index>0){item.kind='gem';continue;}
   const gate=selected[Math.floor(random()*selected.length)];
   const hazard=items.find(i=>i.route===route&&i.d===gate&&HAZARDS.has(i.kind));
   item.d=gate+2;item.lane=lanes[Math.floor(random()*3)];
   item.requiredAction=hazard?.kind==='roots'?'burrow':'jump';
  }
  // Search a genuinely free optional corridor; no mandatory trap is hidden.
  // Secret action, lateral position and distance all vary with the run seed.
  const first=major?208:526,last=major?390:826,candidates:number[]=[];
  for(let d=first;d<=last;d+=2){
   if(d>deck.d-18&&d<deck.d+BONUS_LEDGE_LENGTH+18)continue;
   if(chamber&&Math.abs(d-chamber.d)<28)continue;
   if(items.some(i=>i.route===route&&HAZARDS.has(i.kind)&&Math.abs(i.d-d)<10))continue;
   candidates.push(d);
  }
  // A cache is always present on every playable route. Existing authored
  // spaces guarantee at least one candidate; fail loudly in development if
  // future layout edits break that contract rather than placing an unfair trap.
  if(!candidates.length)throw Error('No safe secret corridor: '+route);
  const d=candidates[Math.floor(random()*candidates.length)],lane=lanes[Math.floor(random()*3)];
  const action:CourseAction=(['jump','burrow','burst'] as const)[Math.floor(random()*3)];
  const cache=items.find(i=>i.route===route&&i.kind==='treasure-cache')??append(d,lane,'treasure-cache',route);
  Object.assign(cache,{d,lane,requiredAction:action,secret:true});
  if(action==='burst')for(const offset of [-3,0,3])append(d+offset,lane,'crate',route);
 }
}
