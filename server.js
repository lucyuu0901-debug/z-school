/* Z-스쿨: 영어로 살아남기 — 6학년 영어 1~12단원 복습 · 반 전체 실시간 감염 서바이벌 서버
   - 교사가 반(기본 6학년 1~10반, 환경 변수 CLASSES로 바꿀 수 있어요)을 고르면 반 코드(4자리)가 생겨요. 학생은 반 코드 + 이름으로 입장해요.
   - 하루 = ☀️ 낮(문제 풀기) → 🌙 밤(숨기·공격) → 🌅 아침(발표) × 5일, 마지막엔 🚁 구조 요청.
   - 좀비 배정·감염 대상·치료 대상은 모두 서버에서 무작위로 정해요. (교사·학생 모두 조작 불가)
   - 교사: 비밀번호, 단원 선택, 시작 좀비 수, 배신자 ON/OFF, 일시정지·다음 단계·다시 하기, 문제 올리기(엑셀/붙여넣기), 결과·랭킹
   - 매일 13:00(한국 시간)에 모든 게임을 자동으로 멈춰요. (교사 화면 설정 또는 AUTO_STOP 환경 변수)
   Node.js 내장 모듈만 사용 (npm 설치 불필요). 실시간 전송은 SSE. */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const BANK = JSON.parse(fs.readFileSync(path.join(__dirname, 'questions.json'), 'utf8'));

// 반 목록: 기본 6-1 ~ 6-10. 바꾸려면 환경 변수 CLASSES="5-1,5-2,5-3" 처럼 '학년-반'을 쉼표로 이어 써요.
const CLASSES = (process.env.CLASSES || '').split(',').map(s => s.trim()).filter(s => /^\d{1,2}-\d{1,2}$/.test(s)).slice(0, 20);
if (!CLASSES.length) for (let i = 1; i <= 10; i++) CLASSES.push('6-' + i);
/* ───────── 게임 밸런스 (플레이해 보고 여기 숫자만 바꾸면 돼요) ───────── */
const ZONES = [
  { id: 'lib', name: '도서관', icon: '📚' }, { id: 'caf', name: '급식실', icon: '🍱' }, { id: 'sci', name: '과학실', icon: '🔬' },
  { id: 'cls', name: '6학년 교실', icon: '🏫' }, { id: 'gym', name: '체육관', icon: '🏃' }, { id: 'mus', name: '음악실', icon: '🎵' },
  { id: 'nur', name: '보건실', icon: '🏥' }, { id: 'com', name: '컴퓨터실', icon: '🖥️' }, { id: 'roof', name: '옥상', icon: '🚪', locked: true },
];
const HIDE = ZONES.filter(z => !z.locked).map(z => z.id);
const ROLE_SEC = 7;              // 역할 공개 시간
const MORNING_SEC = 10;          // 아침 발표 시간
const RESCUE_SEC = 50;           // 구조 요청 시간
const P_FLASH = 0.07;            // 정답 보상: 손전등 확률
const VAC_PACE = 18;             // 백신 속도: 클수록 느리게 완성돼요 (사람 1명이 하루에 맞히는 문제 수 어림)
const VAC_WORDS = 3;             // 백신 레시피 단어 수
/* 좀비 세기 (교사 화면 '좀비 세기'에서 골라요)
   pb: 사람 정답 → 바리케이드 확률 · ze: 좀비 정답 1개당 최대 에너지 · div: 클수록 좀비 에너지가 적게 늘어요
   step: 공격이 바리케이드보다 이만큼 더 셀 때마다 1명 더 감염 · max: 한 구역 한 밤 최대 감염 */
const BAL = {
  easy: { pb: 0.50, ze: 3, div: 4, step: 5, max: 2 },
  mid:  { pb: 0.45, ze: 4, div: 3, step: 4, max: 3 },
  hard: { pb: 0.40, ze: 5, div: 2, step: 3, max: 4 },
};
const balOf = g => BAL[(cfg[g.cls] || {}).zpow] || BAL.mid;   // 게임 중에 바꿔도 바로 적용
const SUPPLY_SEC = 15;           // 보급 상자 문제 시간
const SUPPLY_WIN = 3;            // 보급 상자: 먼저 맞힌 사람 수
let AUTO_STOP = /^\d{1,2}:\d{2}$/.test(process.env.AUTO_STOP || '') ? process.env.AUTO_STOP : '13:00';
const TZ_OFFSET = 9;
const SPEED = Number(process.env.SPEED) || 1;   // 시험용: 시간을 빠르게 (보통 1)

/* ───────── 교사 비밀번호 (Render 환경 변수 TEACHER_PASSWORD 추천) ───────── */
const PASS_FILE = path.join(__dirname, 'teacher_password.json');
const ENV_PASS = process.env.TEACHER_PASSWORD ? String(process.env.TEACHER_PASSWORD) : '';
let passRec = null;
try { passRec = JSON.parse(fs.readFileSync(PASS_FILE, 'utf8')); } catch (e) {}
const rid = n => crypto.randomBytes(n).toString('hex');
const hashPass = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
const sameStr = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const passIsSet = () => !!ENV_PASS || !!passRec;
function checkPass(pw) { if (!pw) return false; if (ENV_PASS) return sameStr(pw, ENV_PASS); return !!passRec && sameStr(hashPass(pw, passRec.salt), passRec.hash); }
function savePass(pw) { const salt = rid(16); passRec = { salt, hash: hashPass(pw, salt) }; try { fs.writeFileSync(PASS_FILE, JSON.stringify(passRec)); } catch (e) {} }
const failed = new Map();
const ipOf = req => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
const tokens = new Map();        // TV 화면용 교사 표 → 만료 시각

const now = () => Date.now();
const clean = (s, n) => String(s == null ? '' : s).replace(/[<>&"`\u0000-\u001f]/g, '').trim().slice(0, n);
const num = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const pick = a => a[Math.floor(Math.random() * a.length)];
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const norm = s => String(s || '').toLowerCase().replace(/[’‘`]/g, "'").replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();
function write(res, ev, data) { try { res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`); } catch (e) {} }

/* ───────── 문제 ───────── */
let customQ = [], onlyUnits = [], qv = 1;
const qstats = new Map();          // 문제 id → { id, u, q, n, ok }
const unitList = m => { const u = []; for (let i = 0; i < 12; i++) if (!m || (m & (1 << i))) u.push(i + 1); return u; };
function poolFor(g) {
  const us = unitList(g.units);
  const custom = customQ.filter(q => us.includes(q.unit));
  const base = BANK.questions.filter(q => us.includes(q.unit) && !onlyUnits.includes(q.unit));
  return base.concat(custom);
}
function wordsFor(g) { const out = []; for (const u of unitList(g.units)) for (const [en, ko] of BANK.words[u] || []) out.push({ en, ko, unit: u }); return out; }
function findQ(id) { return BANK.questions.find(q => q.id === id) || customQ.find(q => q.id === id); }

/* ───────── 반 설정 · 게임 ───────── */
const cfg = {}, codes = {}, games = {};
const defCfg = () => ({ units: 0, startZ: 0, traitor: false, dayLen: 90, nightLen: 30, days: 5, moon: true, supply: true, vacWords: '', zpow: 'mid' });
for (const c of CLASSES) { cfg[c] = defCfg(); codes[c] = newCode(); games[c] = newGame(c); }
function newCode() { let x; do { x = String(1000 + Math.floor(Math.random() * 9000)); } while (Object.values(codes).includes(x)); return x; }
function newGame(c) {
  return { cls: c, status: 'lobby', day: 0, phaseEnd: 0, paused: false, pauseLeft: 0, ps: {}, log: [], morning: null, moonDay: 0, moonNow: false,
    vac: null, supply: null, rescue: null, winner: null, why: '', units: cfg[c].units, startedAt: 0, results: null, qwrong: new Map(), pV: 0.1,
    nightBar: {}, stopMsg: '', seq: 0, notice: '' };
}

const players = new Map();       // pid → 학생 연결
const records = new Map();       // "반|이름" → 누적 기록
let lastResults = {};            // 반 → 마지막 게임 결과
let dirty = false, autoStopOn = true, lastAutoStop = '';
const DATA_FILE = path.join(__dirname, 'data.json');
function kst() { const d = new Date(now() + TZ_OFFSET * 3600e3); return { date: d.toISOString().slice(0, 10), hm: d.getUTCHours() * 60 + d.getUTCMinutes() }; }
const stopMin = () => { const [h, m] = AUTO_STOP.split(':').map(Number); return h * 60 + m; };

function sendP(p, ev, data) { if (p) for (const res of p.streams) write(res, ev, data); }
const inGame = g => !['lobby', 'over'].includes(g.status);
const psOf = (g, pid) => g.ps[pid];
const humans = g => Object.values(g.ps).filter(s => s.team === 'human' && !s.traitor);
const zombies = g => Object.values(g.ps).filter(s => s.team === 'zombie');
const nameOf = pid => (players.get(pid) || {}).name || '?';
function log(g, t, kind) { g.log.push({ t, kind: kind || '', at: now(), day: g.day }); if (g.log.length > 60) g.log.shift(); }
function timeLeft(g) { return g.paused ? g.pauseLeft : Math.max(0, g.phaseEnd - now()); }
function setPhase(g, st, sec) { g.status = st; g.phaseEnd = now() + sec * 1000 / SPEED; if (g.paused) g.pauseLeft = sec * 1000 / SPEED; g.seq++; touch(g); }
const touched = new Set();
function touch(g) { touched.add(g.cls); }

/* 학생 한 명에게 보내는 화면 정보 (자기 역할만 보여요) */
function pubFor(g, pid) {
  const s = g.ps[pid], k = cfg[g.cls];
  const H = humans(g).length, Z = zombies(g).length;
  const d = { cls: g.cls, status: g.status, day: g.day, days: k.days, left: timeLeft(g), paused: g.paused, seq: g.seq, serverNow: now(),
    humans: H, zombies: Z, total: Object.keys(g.ps).length, moon: g.moonNow, notice: g.notice, stopMsg: g.stopMsg,
    vac: pubVac(g), lobby: g.status === 'lobby' ? lobbyNames(g) : null, winner: g.winner, why: g.why };
  if (s) {
    const me = { team: s.team, traitor: s.traitor, hero: s.hero, bag: s.bag, energy: s.energy, sab: s.sab, correct: s.correct, wrong: s.wrong, streak: s.streak,
      score: s.score, zone: s.zone, place: s.place, target: s.target, spend: s.spend, sabZone: s.sabZone, shield: s.shield, flash: s.flashHint, news: s.news, origin: s.origin, rescued: s.rescued };
    d.me = me;
    if (g.status === 'night') d.map = mapFor(g, s);
    if (g.status === 'morning' || g.status === 'over' || g.status === 'rescue') d.morning = g.morning;
    if (g.status === 'rescue') d.rescue = { sentence: g.rescue.sentence, ko: g.rescue.ko, ok: g.rescue.ok.length, need: humans(g).length };
    if (g.supply && g.supply.until > now() && !g.supply.done.has(pid)) d.supply = { id: g.supply.id, q: g.supply.q, options: g.supply.options, left: g.supply.until - now(), winners: g.supply.win.length };
    if (g.status === 'over') d.result = g.results && g.results.players.find(r => r.pid === pid) || null;
    if (g.status === 'over' && g.results) d.top = g.results.players.slice(0, 3).map(r => ({ name: r.name, correct: r.correct, team: r.team, traitor: r.traitor }));
    if (g.status === 'over') d.rescuedN = Object.values(g.ps).filter(x => x.rescued).length;
  } else d.me = null;
  return d;
}
function lobbyNames(g) { return [...players.values()].filter(p => p.cls === g.cls && p.streams.size).map(p => p.name).slice(0, 40); }
function pubVac(g) {
  if (!g.vac) return null;
  const v = g.vac, w = v.words[Math.min(v.cur, v.words.length - 1)];
  const letters = [...w.en].map((ch, i) => (v.cur >= v.words.length || v.have[v.cur].has(i)) ? ch.toUpperCase() : '');
  const total = v.words.reduce((n, x) => n + x.en.length, 0), got = v.words.reduce((n, x, i) => n + (i < v.cur ? x.en.length : i === v.cur ? v.have[i].size : 0), 0);
  return { cur: v.cur, n: v.words.length, letters, ko: w.ko, done: v.words.slice(0, v.cur).map(x => x.en.toUpperCase()), got, total };
}
function mapFor(g, s) {
  const isZ = s.team === 'zombie' && !s.traitor;
  return ZONES.map(z => {
    const o = { id: z.id, bar: barOf(g, z.id) };
    if (!z.locked) {
      if (!isZ) { o.people = Object.values(g.ps).filter(x => x.zone === z.id && (x.team === 'human' || x.traitor)).length; o.cap = capOf(g); }
      if (isZ) o.zs = Object.values(g.ps).filter(x => x.team === 'zombie' && !x.traitor && x.target === z.id).length;
    }
    return o;
  });
}
function barOf(g, zid) { return Object.values(g.ps).filter(x => (x.team === 'human' || x.traitor) && x.zone === zid).reduce((n, x) => n + (x.place || 0), 0); }
const capOf = g => Math.max(2, Math.ceil((humans(g).length + (g.ps && Object.values(g.ps).some(x => x.traitor) ? 1 : 0)) / 4));

/* 교사·TV용 전체 정보 */
function pubTeacher(g, roles) {
  const k = cfg[g.cls], online = [...players.values()].filter(p => p.cls === g.cls && p.streams.size);
  const ids = new Set([...online.map(p => p.pid), ...Object.keys(g.ps)]);
  const list = [...ids].map(pid => { const p = players.get(pid), s = g.ps[pid];
    const o = { pid, name: p ? p.name : '?', online: !!(p && p.streams.size), inGame: !!s, correct: s ? s.correct : 0, wrong: s ? s.wrong : 0, score: s ? s.score : 0, acted: s ? s.acted : false };
    if (roles && s) { o.team = s.team; o.traitor = s.traitor; o.hero = s.hero; o.origin = s.origin; o.bag = s.bag; o.energy = s.energy; }
    return o; }).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const inPs = Object.values(g.ps);
  return { cls: g.cls, code: codes[g.cls], cfg: k, status: g.status, day: g.day, left: timeLeft(g), paused: g.paused, serverNow: now(),
    online: online.length, humans: humans(g).length, zombies: zombies(g).length, total: inPs.length,
    acted: inPs.filter(s => s.acted).length, vac: pubVac(g), log: g.log.slice(-14), morning: g.morning, moon: g.moonNow, moonDay: g.moonDay,
    map: ZONES.map(z => ({ id: z.id, name: z.name, icon: z.icon, locked: !!z.locked, bar: g.status === 'night' ? barOf(g, z.id) : (g.nightBar[z.id] || 0) })),
    rescue: g.rescue ? { sentence: g.rescue.sentence, ko: g.rescue.ko, ok: g.rescue.ok.map(nameOf), need: humans(g).length } : null,
    supply: g.supply && g.supply.until > now() ? { q: g.supply.q, winners: g.supply.win.map(nameOf) } : null,
    winner: g.winner, why: g.why, results: g.status === 'over' ? g.results : null, players: list, notice: g.notice, stopMsg: g.stopMsg, units: unitList(k.units) };
}

/* ───────── 게임 시작 ───────── */
function startGame(c) {
  const g0 = games[c], k = cfg[c];
  const online = [...players.values()].filter(p => p.cls === c && p.streams.size);
  if (online.length < 3) return '학생이 3명 이상 들어와야 시작할 수 있어요.';
  const g = games[c] = newGame(c);
  g.units = k.units; g.zpow = k.zpow || 'mid'; g.startedAt = now(); g.notice = g0.notice;
  const n = online.length;
  let nz = k.startZ > 0 ? k.startZ : Math.max(2, Math.round(n * 0.1));
  nz = Math.max(1, Math.min(nz, n - 2));
  const order = shuffle(online.slice());
  order.forEach((p, i) => { g.ps[p.pid] = newPs(i < nz ? 'zombie' : 'human'); p.q = null; });
  if (k.traitor && n - nz >= 4) { const h = order.slice(nz); const t = pick(h); Object.assign(g.ps[t.pid], { team: 'zombie', traitor: true, origin: 'traitor' }); }
  /* 백신 레시피: 고른 단원의 핵심 단어 */
  let vw = [];
  const custom = String(k.vacWords || '').split(/[,\s]+/).map(x => x.trim()).filter(x => /^[A-Za-z]{3,12}$/.test(x));
  const ws = wordsFor(g);
  if (custom.length) vw = custom.slice(0, 5).map(en => ({ en, ko: (ws.find(w => w.en.toLowerCase() === en.toLowerCase()) || {}).ko || '' }));
  else { const cand = shuffle(ws.filter(w => w.en.length >= 5 && w.en.length <= 9)); const seen = new Set(); for (const w of cand) { if (seen.has(w.en.toLowerCase())) continue; seen.add(w.en.toLowerCase()); vw.push(w); if (vw.length >= VAC_WORDS) break; } }
  if (!vw.length) vw = [{ en: 'vaccine', ko: '백신' }];
  g.vac = { words: vw, cur: 0, have: vw.map(() => new Set()) };
  g.moonDay = k.moon && k.days >= 3 ? 2 + Math.floor(Math.random() * (k.days - 2)) : 0;
  log(g, `📢 긴급 방송! Z-바이러스가 퍼졌어요. 사람 ${humans(g).length}명 · 좀비 ${zombies(g).length}명`, 'big');
  setPhase(g, 'role', ROLE_SEC);
  for (const p of online) sendP(p, 'state', pubFor(g, p.pid));
  return '';
}
function newPs(team) {
  return { team, origin: team, traitor: false, hero: false, bag: { b: 0, v: 0, f: 0 }, energy: 0, sab: 1, correct: 0, wrong: 0, streak: 0, score: 0, dayCorrect: 0,
    zone: null, place: 0, target: null, spend: 0, sabZone: null, shield: false, flashHint: '', acted: false, news: null, infectedDay: 0, cured: 0, infects: 0, rescued: false, joinedLate: false };
}
function startDay(g) {
  const k = cfg[g.cls];
  g.day++;
  g.moonNow = false;
  for (const s of Object.values(g.ps)) { s.zone = null; s.place = 0; s.target = null; s.spend = 0; s.sabZone = null; s.shield = false; s.flashHint = ''; s.acted = false; s.dayCorrect = 0; s.news = null; if (s.traitor) s.sab = 1; }
  const H = Math.max(1, humans(g).length), total = g.vac.words.reduce((n, w) => n + w.en.length, 0);
  g.pV = Math.max(0.015, Math.min(0.4, total / (k.days + 0.5) / (H * VAC_PACE)));
  g.supply = null;
  g.supplyAt = k.supply ? now() + k.dayLen * 1000 / SPEED * (0.3 + Math.random() * 0.3) : 0;
  log(g, `☀️ ${g.day}일째 낮이 밝았어요. 문제를 풀어 준비하세요!`, 'day');
  setPhase(g, 'day', k.dayLen);
  updateHero(g);
}
function startNight(g) {
  const k = cfg[g.cls];
  g.supply = null;
  for (const s of Object.values(g.ps)) { s.acted = false; s.zone = null; s.place = 0; s.target = null; s.spend = 0; s.sabZone = null; s.flashHint = ''; }
  g.moonNow = g.day === g.moonDay;
  log(g, g.moonNow ? `🌕 피의 보름달이 떴어요! 오늘 밤 좀비 공격력 2배!` : `🌙 ${g.day}일째 밤이 되었어요. 숨을 곳을 고르세요!`, g.moonNow ? 'moon' : 'night');
  setPhase(g, 'night', k.nightLen);
}

/* ───────── 밤 결과 계산 (서버 무작위) ───────── */
function resolveNight(g) {
  const all = Object.values(g.ps), cap = capOf(g);
  /* 고르지 않은 사람은 자리가 남은 곳에 자동으로 숨고 바리케이드를 모두 설치 */
  for (const s of all) s.back = 0;
  for (const s of all) if ((s.team === 'human' || s.traitor) && !s.zone) {
    const free = HIDE.filter(z => all.filter(x => x.zone === z && (x.team === 'human' || x.traitor)).length < cap);
    s.zone = pick(free.length ? free : HIDE); if (!s.traitor) { s.place = s.bag.b; s.bag.b = 0; }
  }
  const bar = {}; for (const z of HIDE) bar[z] = barOf(g, z);
  /* 배신자: 몰래 바리케이드 부수기 */
  const sabotaged = [];
  for (const s of all) if (s.traitor && s.sabZone && bar[s.sabZone] > 0) { const d = Math.min(s.sab, bar[s.sabZone]); bar[s.sabZone] -= d; sabotaged.push(s.sabZone); }
  /* 좀비 공격 */
  const atk = {}; for (const z of HIDE) atk[z] = 0;
  for (const s of all) if (s.team === 'zombie' && !s.traitor && s.target && s.spend > 0) { const sp = Math.min(s.spend, s.energy); s.energy -= sp; atk[s.target] += sp; }
  const mult = g.moonNow ? 2 : 1;
  const out = { day: g.day, infected: [], defended: [], attacked: [], empty: [], sabotaged: [...new Set(sabotaged)].map(zn), moon: g.moonNow };
  g.nightBar = Object.assign({}, bar);
  for (const z of HIDE) {
    const A = atk[z] * mult, B = bar[z];
    if (!A) { for (const x of all) if (x.zone === z && x.team === 'human' && !x.traitor && x.place > 0) { x.bag.b += x.place; x.back = x.place; } continue; }
    const here = all.filter(x => x.zone === z && x.team === 'human' && !x.traitor);
    if (A <= B) { out.defended.push({ zone: zn(z), a: A, b: B }); log(g, `🛡 ${zn(z)} 방어 성공! (공격 ${A} ≤ 바리케이드 ${B})`, 'good'); continue; }
    const targets = here.filter(x => !x.shield);
    if (!targets.length) { out.empty.push({ zone: zn(z), a: A, b: B }); log(g, here.length ? `🛡 ${zn(z)}: 보호막이 좀비를 막았어요!` : `🧟 ${zn(z)}을(를) 공격했지만 아무도 없었어요.`, ''); continue; }
    const k = Math.min(targets.length, balOf(g).max, 1 + Math.floor((A - B - 1) / balOf(g).step));
    const vict = shuffle(targets).slice(0, k);
    for (const v of vict) infect(g, v);
    out.attacked.push({ zone: zn(z), a: A, b: B, n: vict.length });
    out.infected.push(...vict.map(v => pidOf(g, v)));
    log(g, `🧟 ${zn(z)} ${vict.length}명 감염! (공격 ${A} > 바리케이드 ${B})`, 'bad');
  }
  /* 공격한 좀비 공 기록 */
  for (const s of all) if (s.team === 'zombie' && s.target) { const a = out.attacked.find(x => x.zone === zn(s.target)); if (a) s.infects += 1; }
  out.infectedNames = out.infected.map(nameOf);
  out.humans = humans(g).length; out.zombies = zombies(g).length;
  out.vac = pubVac(g);
  for (const [pid, s] of Object.entries(g.ps)) {
    if (out.infected.includes(pid)) s.news = { kind: 'infected', text: '어젯밤 좀비에게 감염되었어요! 이제 좀비 팀이에요. 🧟' };
    else if (s.team === 'human' && !s.traitor) s.news = { kind: 'safe', text: `${zn(s.zone)}에서 무사히 살아남았어요! 🎉` + (s.back ? ` 공격이 없어서 🧱 바리케이드 ${s.back}개를 돌려받았어요.` : '') };
    else if (s.traitor) s.news = { kind: 'traitor', text: s.sabZone ? `${zn(s.sabZone)}의 바리케이드를 몰래 부쉈어요. 🕵️` : '오늘 밤은 아무것도 하지 않았어요.' };
    else s.news = { kind: 'zombie', text: s.target ? (out.attacked.some(a => a.zone === zn(s.target)) ? `${zn(s.target)} 공격 성공! 🧟` : `${zn(s.target)} 공격 실패… 바리케이드가 막았어요.`) : '오늘 밤은 공격하지 않았어요.' };
  }
  g.morning = out;
  log(g, out.infected.length ? `🌅 어젯밤… ${out.infected.length}명이 감염되었습니다 🧟` : `🌅 어젯밤… 아무도 감염되지 않았어요! 🎉`, 'big');
}
const zn = id => (ZONES.find(z => z.id === id) || {}).name || id;
const pidOf = (g, s) => Object.keys(g.ps).find(k => g.ps[k] === s);
function infect(g, s) { s.team = 'zombie'; s.hero = false; s.energy = 0; s.streak = 0; s.infectedDay = g.day; s.bag = { b: 0, v: 0, f: 0 }; s.zone = s.zone; }
function cure(g, why) {
  const zs = Object.entries(g.ps).filter(([, s]) => s.team === 'zombie' && !s.traitor);
  if (!zs.length) return null;
  const [pid, s] = pick(zs);
  s.team = 'human'; s.energy = 0; s.streak = 0; s.cured++; s.news = { kind: 'cured', text: why + ' 다시 사람이 되었어요! 🧑' };
  sendP(players.get(pid), 'cured', { why });
  return pid;
}
function updateHero(g) {
  const H = humans(g), total = Object.keys(g.ps).length;
  const on = H.length > 0 && H.length <= 3 && total >= 6;
  for (const s of Object.values(g.ps)) { const was = s.hero; s.hero = on && s.team === 'human' && !s.traitor; if (s.hero && !was) { const pid = pidOf(g, s); sendP(players.get(pid), 'hero', {}); } }
  if (on && !g.heroOn) log(g, `🦸 사람이 ${H.length}명만 남았어요! 최후의 히어로 등장! 문제를 맞힐 때마다 좀비 1명 치료!`, 'hero');
  g.heroOn = on;
}
function checkWin(g) {
  if (!inGame(g)) return true;
  if (humans(g).length === 0) { endGame(g, 'zombie', '모든 사람이 감염되었어요.'); return true; }
  return false;
}
function endGame(g, winner, why) {
  g.winner = winner; g.why = why; g.supply = null;
  const ps = Object.entries(g.ps).map(([pid, s]) => ({ pid, name: nameOf(pid), team: s.team, traitor: s.traitor, origin: s.origin, correct: s.correct, wrong: s.wrong,
    score: s.score + ((winner === 'human' && s.team === 'human' && !s.traitor) || (winner === 'zombie' && s.team === 'zombie') ? 50 : 0),
    cured: s.cured, infectedDay: s.infectedDay, rescued: s.rescued }));
  ps.sort((a, b) => b.correct - a.correct || b.score - a.score);
  const wrongTop = [...g.qwrong.values()].sort((a, b) => b.wrong - a.wrong || a.ok - b.ok).slice(0, 5);
  g.results = { winner, why, day: g.day, players: ps, wrongTop, at: now(), units: unitList(g.units) };
  lastResults[g.cls] = g.results;
  for (const r of ps) {
    const k = g.cls + '|' + r.name, o = records.get(k) || { name: r.name, cls: g.cls, games: 0, wins: 0, correct: 0, wrong: 0, total: 0, best: 0, last: 0 };
    o.games++; if ((winner === 'human' && r.team === 'human' && !r.traitor) || (winner === 'zombie' && r.team === 'zombie')) o.wins++;
    o.correct += r.correct; o.wrong += r.wrong; o.total += r.score; o.best = Math.max(o.best, r.score); o.last = now(); records.set(k, o);
  }
  dirty = true;
  log(g, winner === 'human' ? `🚁 사람 팀 승리! ${why}` : winner === 'zombie' ? `🧟 좀비 팀 승리! ${why}` : `🛑 ${why}`, 'big');
  setPhase(g, 'over', 0);
}

/* ───────── 문제 내기 / 채점 ───────── */
function nextQ(g, p) {
  const s = g.ps[p.pid];
  const pool = poolFor(g), ws = wordsFor(g);
  p.recent = p.recent || [];
  const useSpell = ws.length && (Math.random() < 0.25 || !pool.length);
  if (useSpell) {
    const cand = ws.filter(w => !p.recent.includes('w:' + w.en)); const w = pick(cand.length ? cand : ws);
    const letters = [...w.en.toLowerCase()];
    const abc = 'abcdefghijklmnopqrstuvwxyz'; const extra = [];
    while (extra.length < 2) { const ch = abc[Math.floor(Math.random() * 26)]; if (!letters.includes(ch)) extra.push(ch); }
    p.q = { id: 'w:' + w.en, type: 'spell', answer: w.en.toLowerCase(), unit: w.unit, text: `'${w.ko}'을(를) 영어로 완성해요`, explain: `${w.ko} = ${w.en}` };
    p.recent.push(p.q.id); if (p.recent.length > 20) p.recent.shift();
    return { id: p.q.id, type: 'spell', q: p.q.text, len: letters.length, tiles: shuffle(letters.concat(extra)), unit: w.unit };
  }
  const lvMax = g.day <= 2 ? 2 : 3;
  let cand = pool.filter(q => !p.recent.includes(q.id) && (q.lv || 1) <= lvMax);
  if (!cand.length) cand = pool.filter(q => !p.recent.includes(q.id));
  if (!cand.length) cand = pool;
  const q = pick(cand);
  const order = shuffle([0, 1, 2, 3]);
  p.q = { id: q.id, type: 'mc', answer: order.indexOf(q.answer), unit: q.unit, text: q.q, explain: q.explain || '', options: order.map(i => q.options[i]) };
  p.recent.push(q.id); if (p.recent.length > 20) p.recent.shift();
  return { id: q.id, type: 'mc', q: q.q, options: p.q.options, unit: q.unit };
}
function stat(g, cq, ok) {
  const k = cq.id, o = qstats.get(k) || { id: k, u: cq.unit, q: cq.text.slice(0, 120), n: 0, ok: 0 }; o.n++; if (ok) o.ok++; qstats.set(k, o);
  if (qstats.size > 4000) qstats.delete(qstats.keys().next().value);
  const w = g.qwrong.get(k) || { q: cq.text.slice(0, 120), u: cq.unit, ok: 0, wrong: 0, ans: cq.type === 'mc' ? cq.options[cq.answer] : cq.answer }; if (ok) w.ok++; else w.wrong++; g.qwrong.set(k, w);
  dirty = true;
}
function reward(g, pid, s) {
  const out = { items: [], text: '' };
  s.correct++; s.dayCorrect++; s.streak++; s.score += 10;
  const bonus = s.streak > 0 && s.streak % 3 === 0;
  if (s.team === 'human' && !s.traitor) {
    if (s.hero) {
      const c = cure(g, `🦸 히어로 ${nameOf(pid)}의 영어 백신으로`);
      if (c) { out.items.push('cure'); out.text = `🦸 좀비 1명 치료! (${nameOf(c)})`; log(g, `🦸 히어로가 좀비 1명을 치료했어요!`, 'hero'); s.score += 10; updateHero(g); }
    }
    const r = Math.random();
    if (r < g.pV) { out.items.push('v'); addVaccine(g, pid, out); }
    else if (r < g.pV + P_FLASH) { s.bag.f++; out.items.push('f'); }
    else if (r < g.pV + P_FLASH + balOf(g).pb) { s.bag.b++; out.items.push('b'); }
    else { s.score += 5; out.items.push('star'); }
    if (bonus) { s.bag.b++; s.score += 5; out.bonus = `🔥 ${s.streak}연속 정답! 보너스 🧱+1`; }
  } else if (s.traitor) {
    const r = Math.random(); out.items.push(r < 0.5 ? 'b' : 'star'); s.score += 5;    // 겉으로는 사람처럼
    if (s.dayCorrect % 6 === 0) { s.sab++; out.bonus = `🔨 오늘 밤 몰래 부술 수 있는 바리케이드 +1 (${s.sab}개)`; }
    else if (bonus) out.bonus = `🔥 ${s.streak}연속 정답!`;
  } else {
    const H = humans(g).length, Z = Math.max(1, zombies(g).filter(x => !x.traitor).length);
    const bl = balOf(g), e = Math.max(1, Math.min(bl.ze, 1 + Math.floor(H / (Z * bl.div))));
    s.energy += e; out.items.push('e'); out.e = e;
    if (bonus) { s.energy++; s.score += 5; out.bonus = `🔥 ${s.streak}연속 정답! 보너스 ⚡+1`; }
  }
  return out;
}
function addVaccine(g, pid, out) {
  const v = g.vac; if (!v || v.cur >= v.words.length) return;
  const w = v.words[v.cur], have = v.have[v.cur];
  const free = [...w.en].map((_, i) => i).filter(i => !have.has(i));
  const i = pick(free); have.add(i); g.ps[pid].bag.v++;
  out.letter = w.en[i].toUpperCase();
  if (have.size >= w.en.length) {
    log(g, `💉 백신 '${w.en.toUpperCase()}' 완성! (${w.ko})`, 'good');
    v.cur++;
    const c = cure(g, `💉 백신 '${w.en.toUpperCase()}' 덕분에`);
    if (c) log(g, `💉 좀비 1명이 치료되었어요!`, 'good');
    out.complete = w.en.toUpperCase();
    updateHero(g);
    if (v.cur >= v.words.length) { for (const s of Object.values(g.ps)) if (s.team === 'zombie' && !s.traitor) { s.team = 'human'; s.cured++; } g.vacDone = true; setTimeout(() => { if (games[g.cls] === g && inGame(g)) endGame(g, 'human', '백신 레시피를 모두 완성해서 모든 좀비를 치료했어요!'); }, 1500); }
  }
}

/* ───────── 메인 루프 ───────── */
function advance(g) {
  const k = cfg[g.cls];
  if (g.status === 'role') return startDay(g);
  if (g.status === 'day') return startNight(g);
  if (g.status === 'night') { resolveNight(g); if (checkWin(g)) return; setPhase(g, 'morning', MORNING_SEC); updateHero(g); return; }
  if (g.status === 'morning') {
    if (checkWin(g)) return;
    if (g.day >= k.days) {
      const s = pick((BANK.sos[0] || []).concat(...unitList(g.units).map(u => BANK.sos[u] || [])));
      g.rescue = { sentence: s[0], ko: s[1], ok: [] };
      log(g, `🚁 ${g.day}일째 밤을 버텼어요! 옥상으로 가서 영어로 구조 요청을 보내세요!`, 'big');
      setPhase(g, 'rescue', RESCUE_SEC); return;
    }
    return startDay(g);
  }
  if (g.status === 'rescue') {
    if (g.rescue.ok.length) endGame(g, 'human', `구조 헬기가 도착했어요! (${g.rescue.ok.length}명 구조 요청 성공)`);
    else endGame(g, 'zombie', '구조 요청이 늦어 헬기가 돌아갔어요.');
  }
}
setInterval(() => {
  const t = now();
  for (const c of CLASSES) {
    const g = games[c];
    if (!inGame(g) || g.paused) continue;
    if (g.status === 'day' && g.supplyAt && t >= g.supplyAt && !g.supply) startSupply(g);
    if (g.supply && !g.supply.closed && t >= g.supply.until) { g.supply.closed = true; touch(g); }
    if (g.status === 'rescue' && g.rescue.ok.length && g.rescue.ok.length >= humans(g).length) { advance(g); continue; }
    if (t >= g.phaseEnd) advance(g);
  }
  const k = kst();
  if (autoStopOn && k.hm >= stopMin() && lastAutoStop !== k.date) { lastAutoStop = k.date; for (const c of CLASSES) stopClass(c, `⏰ ${AUTO_STOP}이 되어 오늘 게임이 끝났어요.`); }
  for (const [id, p] of players) if (!p.streams.size && t - p.lastSeen > 6 * 3600e3) players.delete(id);
  for (const [tk, exp] of tokens) if (exp < t) tokens.delete(tk);
}, 250);
/* 바뀐 반에만 화면 정보 보내기 (0.3초마다 모아서) */
setInterval(() => {
  for (const c of touched) { const g = games[c]; for (const p of players.values()) if (p.cls === c && p.streams.size) sendP(p, 'state', pubFor(g, p.pid)); }
  touched.clear();
}, 300);
setInterval(() => { for (const c of CLASSES) if (inGame(games[c])) touch(games[c]); }, 5000);   // 시계 맞추기

function startSupply(g) {
  const pool = poolFor(g).filter(q => (q.lv || 1) <= 2); if (!pool.length) { g.supplyAt = 0; return; }
  const q = pick(pool), order = shuffle([0, 1, 2, 3]);
  g.supply = { id: 'S' + rid(3), q: q.q, options: order.map(i => q.options[i]), answer: order.indexOf(q.answer), until: now() + SUPPLY_SEC * 1000 / SPEED, win: [], done: new Set(), closed: false };
  g.supplyAt = 0;
  log(g, `📦 보급 상자 투하! 먼저 맞힌 ${SUPPLY_WIN}명이 희귀 아이템을 받아요!`, 'supply');
  touch(g);
}
function stopClass(c, msg) {
  const g = games[c];
  if (!inGame(g)) return;
  g.paused = false; endGame(g, '', msg || '선생님이 게임을 마쳤어요.');
  g.stopMsg = msg || ''; touch(g);
}

/* ───────── 저장 · 복원 ───────── */
function snapshot() {
  return { v: 1, app: 'zschool', savedAt: now(), records: [...records.values()], customQ, onlyUnits, qstats: [...qstats.values()], autoStop: { on: autoStopOn, time: AUTO_STOP }, cfg, lastResults };
}
const validQ = q => q && q.unit >= 1 && q.unit <= 12 && typeof q.q === 'string' && q.q && Array.isArray(q.options) && q.options.length === 4 && q.options.every(o => typeof o === 'string' && o) && q.answer >= 0 && q.answer <= 3;
function restore(d, merge) {
  if (!d || typeof d !== 'object') throw new Error('기록 파일이 아니에요.');
  if (!merge) { records.clear(); qstats.clear(); }
  for (const r of d.records || []) if (r && r.name && CLASSES.includes(r.cls)) {
    const k = r.cls + '|' + r.name, o = records.get(k);
    if (!o) records.set(k, Object.assign({ games: 0, wins: 0, correct: 0, wrong: 0, total: 0, best: 0, last: 0 }, r));
    else { for (const f of ['games', 'wins', 'correct', 'wrong', 'total']) o[f] += r[f] || 0; o.best = Math.max(o.best, r.best || 0); }
  }
  if (Array.isArray(d.customQ)) { customQ = d.customQ.filter(validQ); customQ.forEach((q, i) => { if (!q.id) q.id = 'c' + rid(4); }); onlyUnits = (d.onlyUnits || []).filter(u => u >= 1 && u <= 12); qv++; }
  for (const x of d.qstats || []) if (x && x.id) { const o = qstats.get(x.id) || { id: x.id, u: x.u, q: x.q, n: 0, ok: 0 }; o.n += x.n || 0; o.ok += x.ok || 0; qstats.set(x.id, o); }
  if (d.autoStop && /^\d{1,2}:\d{2}$/.test(d.autoStop.time || '')) { AUTO_STOP = d.autoStop.time; autoStopOn = !!d.autoStop.on; }
  if (d.cfg) for (const c of CLASSES) if (d.cfg[c]) setCfg(c, d.cfg[c]);
  if (d.lastResults) lastResults = d.lastResults;
  dirty = true;
}
function setCfg(c, x) {
  const k = cfg[c];
  if (x.units != null) k.units = num(x.units, 0, 4095);
  if (x.startZ != null) k.startZ = num(x.startZ, 0, 15);
  if (x.traitor != null) k.traitor = !!x.traitor;
  if (x.dayLen != null) k.dayLen = [45, 60, 90, 120, 150].includes(Number(x.dayLen)) ? Number(x.dayLen) : 90;
  if (x.nightLen != null) k.nightLen = [20, 30, 40, 60].includes(Number(x.nightLen)) ? Number(x.nightLen) : 30;
  if (x.days != null) k.days = num(x.days, 2, 7);
  if (x.moon != null) k.moon = !!x.moon;
  if (x.supply != null) k.supply = !!x.supply;
  if (x.vacWords != null) k.vacWords = clean(x.vacWords, 80);
  if (x.zpow != null) k.zpow = BAL[x.zpow] ? x.zpow : 'mid';
}
try { restore(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')), false); dirty = false; console.log('저장된 기록을 불러왔어요.'); } catch (e) {}
setInterval(() => { if (!dirty) return; dirty = false; fs.writeFile(DATA_FILE, JSON.stringify(snapshot()), () => {}); }, 15000);
setInterval(() => { for (const p of players.values()) for (const res of p.streams) { try { res.write(': ping\n\n'); } catch (e) {} } }, 20000);

function ranking() {
  const all = [...records.values()].sort((a, b) => b.total - a.total || b.correct - a.correct);
  const out = { all: all.slice(0, 50), classes: {} };
  for (const c of CLASSES) out.classes[c] = all.filter(r => r.cls === c).slice(0, 40);
  return out;
}

/* ───────── HTTP ───────── */
function send(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); }
function body(req) {
  return new Promise((ok, bad) => { let d = ''; req.on('data', c => { d += c; if (d.length > 4e5) { bad(new Error('너무 커요')); req.destroy(); } });
    req.on('end', () => { try { ok(d ? JSON.parse(d) : {}); } catch (e) { bad(new Error('잘못된 요청')); } }); });
}
function sse(res) { res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' }); res.write('retry: 2000\n\n'); }

async function api(req, res, url) {
  const P = url.pathname.slice(5);
  const b = req.method === 'POST' ? await body(req) : {};
  const q = k => url.searchParams.get(k);

  /* ── 교사 비밀번호 ── */
  if (P === 'teacher/state') return send(res, 200, { set: passIsSet(), env: !!ENV_PASS });
  if (P === 'teacher/setup') {
    if (passIsSet()) return send(res, 400, { error: '이미 비밀번호가 있어요.' });
    const pw = String(b.password || ''); if (pw.length < 4) return send(res, 400, { error: '비밀번호는 4글자 이상이에요.' });
    savePass(pw); return send(res, 200, { ok: true });
  }
  if (P.startsWith('t/')) {
    const ip = ipOf(req), f = failed.get(ip) || { n: 0, until: 0 };
    if (f.until > now()) return send(res, 429, { error: '잠시 뒤에 다시 해 주세요.' });
    const pw = req.headers['x-teacher-pass'] ? decodeURIComponent(req.headers['x-teacher-pass']) : '';
    if (!checkPass(pw)) { f.n++; if (f.n >= 8) { f.until = now() + 60000; f.n = 0; } failed.set(ip, f); return send(res, 401, { error: '비밀번호가 맞지 않아요.' }); }
    failed.delete(ip);
    const T = P.slice(2), c = CLASSES.includes(String(b.cls || q('cls'))) ? String(b.cls || q('cls')) : CLASSES[0], g = games[c];
    if (T === 'login') return send(res, 200, { ok: true, classes: CLASSES });
    if (T === 'change') {
      if (ENV_PASS) return send(res, 400, { error: 'Render 환경 변수(TEACHER_PASSWORD)로 정한 비밀번호는 Render에서 바꿔요.' });
      const np = String(b.newPassword || ''); if (np.length < 4) return send(res, 400, { error: '비밀번호는 4글자 이상이에요.' });
      savePass(np); return send(res, 200, { ok: true });
    }
    if (T === 'overview') return send(res, 200, { cur: pubTeacher(g, q('roles') === '1'), all: CLASSES.map(x => ({ cls: x, code: codes[x], status: games[x].status, day: games[x].day, online: [...players.values()].filter(p => p.cls === x && p.streams.size).length })),
      autoStop: { on: autoStopOn, time: AUTO_STOP }, qv });
    if (T === 'cfg') { if (inGame(g) && b.units != null && b.units !== cfg[c].units) { /* 진행 중에도 단원은 바로 바뀌어요 */ g.units = num(b.units, 0, 4095); } setCfg(c, b); dirty = true; touch(g); return send(res, 200, { ok: true, cfg: cfg[c] }); }
    if (T === 'start') { if (inGame(g)) return send(res, 400, { error: '이미 게임이 진행 중이에요.' }); const e = startGame(c); return e ? send(res, 400, { error: e }) : send(res, 200, { ok: true }); }
    if (T === 'pause') {
      if (!inGame(g)) return send(res, 400, { error: '진행 중인 게임이 없어요.' });
      if (b.on && !g.paused) { g.pauseLeft = Math.max(0, g.phaseEnd - now()); g.paused = true; if (g.supply) g.supply.pauseLeft = g.supply.until - now(); }
      else if (!b.on && g.paused) { g.phaseEnd = now() + g.pauseLeft; g.paused = false; if (g.supply && g.supply.pauseLeft != null) g.supply.until = now() + g.supply.pauseLeft; if (g.supplyAt) g.supplyAt = Math.max(g.supplyAt, now() + 3000); }
      touch(g); return send(res, 200, { ok: true });
    }
    if (T === 'next') { if (!inGame(g)) return send(res, 400, { error: '진행 중인 게임이 없어요.' }); if (g.paused) { g.paused = false; } advance(g); touch(g); return send(res, 200, { ok: true }); }
    if (T === 'reset') { const n = games[c] = newGame(c); n.notice = g.notice; for (const p of players.values()) if (p.cls === c) p.q = null; touch(n); return send(res, 200, { ok: true }); }
    if (T === 'end') { stopClass(c, '선생님이 게임을 마쳤어요.'); games[c].stopMsg = ''; return send(res, 200, { ok: true }); }
    if (T === 'code') { if (inGame(g)) return send(res, 400, { error: '게임 중에는 반 코드를 바꿀 수 없어요.' }); codes[c] = newCode(); return send(res, 200, { ok: true, code: codes[c] }); }
    if (T === 'notice') { g.notice = clean(b.text, 80); touch(g); return send(res, 200, { ok: true }); }
    if (T === 'kick') { const p = players.get(String(b.pid)); if (p) { sendP(p, 'kicked', { msg: '선생님이 내보냈어요. 다시 입장해 주세요.' }); for (const r of p.streams) { try { r.end(); } catch (e) {} } players.delete(p.pid); if (!inGame(g)) delete g.ps[p.pid]; touch(g); } return send(res, 200, { ok: true }); }
    if (T === 'token') { const tk = rid(12); tokens.set(tk, now() + 12 * 3600e3); return send(res, 200, { token: tk }); }
    if (T === 'results') return send(res, 200, { last: lastResults, ranking: ranking(), qstats: [...qstats.values()].filter(x => x.n >= 2).sort((a, b) => a.ok / a.n - b.ok / b.n).slice(0, 40) });
    if (T === 'questions') return send(res, 200, { units: BANK.units, bank: BANK.questions, custom: customQ, only: onlyUnits, words: BANK.words, qv });
    if (T === 'q/add') {
      const list = Array.isArray(b.list) ? b.list : [b];
      let n = 0; for (const x of list) { const it = { id: 'c' + rid(4), unit: num(x.unit, 1, 12), lv: 2, q: clean(x.q, 200), options: (x.options || []).map(o => clean(o, 80)), answer: num(x.answer, 0, 3), explain: clean(x.explain, 200) };
        if (validQ(it) && customQ.length < 800) { customQ.push(it); n++; } }
      qv++; dirty = true; return send(res, 200, { ok: true, added: n });
    }
    if (T === 'q/del') { if (b.all) customQ = customQ.filter(x => b.unit && x.unit !== Number(b.unit)); else customQ = customQ.filter(x => x.id !== b.id); qv++; dirty = true; return send(res, 200, { ok: true }); }
    if (T === 'q/only') { const u = num(b.unit, 1, 12); onlyUnits = onlyUnits.filter(x => x !== u); if (b.on) onlyUnits.push(u); qv++; dirty = true; return send(res, 200, { ok: true }); }
    if (T === 'settings') {
      if (b.autoStopTime != null) { if (!/^\d{1,2}:\d{2}$/.test(String(b.autoStopTime))) return send(res, 400, { error: '시각은 13:00처럼 써 주세요.' }); AUTO_STOP = String(b.autoStopTime).padStart(5, '0'); lastAutoStop = ''; }
      if (b.autoStopOn != null) autoStopOn = !!b.autoStopOn;
      dirty = true; return send(res, 200, { ok: true });
    }
    if (T === 'clear') { if (b.what === 'records') { records.clear(); qstats.clear(); lastResults = {}; } dirty = true; return send(res, 200, { ok: true }); }
    if (T === 'backup') return send(res, 200, snapshot());
    if (T === 'restore') { try { restore(b.data, !!b.merge); } catch (e) { return send(res, 400, { error: e.message }); } return send(res, 200, { ok: true }); }
    return send(res, 404, { error: '알 수 없는 요청' });
  }
  /* ── TV 화면 (교사 표) ── */
  if (P === 'tv') {
    const tk = q('t'); if (!tk || !tokens.has(tk)) return send(res, 403, { error: '교사 화면에서 TV 화면을 다시 열어 주세요.' });
    const c = CLASSES.includes(q('cls')) ? q('cls') : CLASSES[0];
    return send(res, 200, pubTeacher(games[c], false));
  }

  /* ── 학생: 반 코드로 입장 ── */
  if (P === 'join') {
    const code = String(b.code || '').trim(), name = clean(b.name, 10);
    const cls = CLASSES.find(c => codes[c] === code);
    if (!cls) return send(res, 400, { error: '반 코드가 맞지 않아요. 선생님 화면의 4자리 숫자를 확인해요.' });
    if (!name) return send(res, 400, { error: '이름을 써 주세요.' });
    let p = players.get(String(b.pid)); if (p && p.key !== b.key) p = null;
    const same = [...players.values()].find(x => x.cls === cls && x.name === name && x !== p);
    if (same) {
      if (same.streams.size && !(p && p === same)) return send(res, 400, { error: '같은 이름이 이미 들어와 있어요. 이름 뒤에 번호를 붙여 주세요.' });
      p = same;
    }
    if (!p) { p = { pid: rid(6), key: rid(10), name, cls, streams: new Set(), lastSeen: now(), q: null, recent: [] }; players.set(p.pid, p); }
    if (p.cls !== cls && inGame(games[p.cls]) && games[p.cls].ps[p.pid]) return send(res, 400, { error: '게임 중에는 반을 바꿀 수 없어요.' });
    p.name = name; p.cls = cls; p.lastSeen = now();
    /* 게임 중에 처음 들어온 학생: 1일째 낮까지는 사람, 그 뒤엔 좀비로 참가 */
    const g = games[cls];
    if (inGame(g) && !g.ps[p.pid]) { const late = newPs(g.day <= 1 && ['role', 'day'].includes(g.status) ? 'human' : 'zombie'); late.joinedLate = true; g.ps[p.pid] = late; log(g, `🚪 ${name} 학생이 늦게 들어왔어요.`, ''); }
    touch(g);
    return send(res, 200, { pid: p.pid, key: p.key, cls, name });
  }
  const p = players.get(String(b.pid || q('pid')));
  if (!p || p.key !== String(b.key || q('key'))) return send(res, 401, { error: '다시 입장해 주세요.', relogin: true });
  p.lastSeen = now();
  const g = games[p.cls], s = g.ps[p.pid];

  if (P === 'stream') {
    sse(res); p.streams.add(res);
    write(res, 'state', pubFor(g, p.pid)); touch(g);
    req.on('close', () => { p.streams.delete(res); p.lastSeen = now(); touch(games[p.cls]); });
    return;
  }
  if (P === 'ping') return send(res, 200, { ok: true, cls: p.cls, name: p.name });
  if (P === 'leave') { if (!inGame(g)) { players.delete(p.pid); touch(g); } return send(res, 200, { ok: true }); }
  if (P === 'q') {
    if (!s) return send(res, 400, { error: '게임에 참가하지 않았어요.' });
    if (!(g.status === 'day' || (g.status === 'rescue' && s.team === 'zombie'))) return send(res, 400, { error: '지금은 문제를 풀 시간이 아니에요.', wait: true });
    if (g.paused) return send(res, 400, { error: '선생님이 잠시 멈췄어요.', wait: true });
    return send(res, 200, nextQ(g, p));
  }
  if (P === 'a') {
    if (!s || !p.q || p.q.id !== b.id) return send(res, 400, { error: '문제를 다시 받아요.', again: true });
    if (!(g.status === 'day' || g.status === 'rescue') || g.paused) { p.q = null; return send(res, 400, { error: '시간이 끝났어요.', wait: true }); }
    const cq = p.q; p.q = null;
    const ok = cq.type === 'mc' ? Number(b.choice) === cq.answer : norm(b.text) === norm(cq.answer);
    stat(g, cq, ok);
    s.acted = true;
    const answer = cq.type === 'mc' ? cq.options[cq.answer] : cq.answer;
    if (!ok) { s.wrong++; s.streak = 0; touch(g); return send(res, 200, { ok: false, answer, explain: cq.explain }); }
    const r = reward(g, p.pid, s); touch(g);
    return send(res, 200, Object.assign({ ok: true, answer, explain: cq.explain, me: { bag: s.bag, energy: s.energy, streak: s.streak, score: s.score } }, r));
  }
  if (P === 'supply') {
    const sp = g.supply;
    if (!s || !sp || sp.id !== b.id || sp.until < now() || sp.done.has(p.pid)) return send(res, 400, { error: '보급 상자가 사라졌어요.' });
    sp.done.add(p.pid);
    if (Number(b.choice) !== sp.answer) { touch(g); return send(res, 200, { ok: false, answer: sp.options[sp.answer] }); }
    if (sp.win.length >= SUPPLY_WIN) { touch(g); return send(res, 200, { ok: true, late: true, answer: sp.options[sp.answer] }); }
    sp.win.push(p.pid);
    let prize;
    if (s.team === 'human' && !s.traitor) { const r = Math.random(); if (r < 0.34) { s.bag.b += 3; prize = '🧱 바리케이드 3개'; } else if (r < 0.67) { s.shield = true; prize = '🛡 보호막 (오늘 밤 감염 안 됨)'; } else { s.bag.f += 2; prize = '🔦 손전등 2개'; for (let i = 0; i < 2; i++) addVaccine(g, p.pid, {}); prize += ' + 💉 백신 조각 2개'; } }
    else if (s.traitor) { s.sab += 2; prize = '🔨 몰래 부수기 +2'; }
    else { s.energy += 4; prize = '⚡ 감염 에너지 4'; }
    s.score += 20;
    log(g, `📦 ${p.name} 학생이 보급 상자를 열었어요!`, 'supply');
    if (sp.win.length >= SUPPLY_WIN) sp.until = now();
    touch(g); return send(res, 200, { ok: true, prize });
  }
  if (P === 'hide') {   // 사람: 숨을 구역 + 바리케이드 / 배신자: 숨는 척 + 부술 구역
    if (!s || g.status !== 'night' || g.paused) return send(res, 400, { error: '지금은 밤이 아니에요.' });
    if (!(s.team === 'human' || s.traitor)) return send(res, 400, { error: '좀비는 공격할 구역을 골라요.' });
    const z = String(b.zone); if (!HIDE.includes(z)) return send(res, 400, { error: '그 구역에는 숨을 수 없어요.' });
    const here = Object.values(g.ps).filter(x => x !== s && x.zone === z && (x.team === 'human' || x.traitor)).length;
    if (s.zone !== z && here >= capOf(g)) return send(res, 400, { error: `${zn(z)}은(는) 자리가 꽉 찼어요! 다른 곳을 골라요.` });
    if (!s.traitor) { s.bag.b += s.place || 0; const n = num(b.place, 0, s.bag.b); s.place = n; s.bag.b -= n; }
    else { s.place = 0; if (b.sab && HIDE.includes(String(b.sab))) s.sabZone = String(b.sab); }
    s.zone = z; s.acted = true; touch(g);
    return send(res, 200, { ok: true });
  }
  if (P === 'attack') {
    if (!s || g.status !== 'night' || g.paused) return send(res, 400, { error: '지금은 밤이 아니에요.' });
    if (s.team !== 'zombie' || s.traitor) return send(res, 400, { error: '좀비만 공격할 수 있어요.' });
    const z = String(b.zone); if (!HIDE.includes(z)) return send(res, 400, { error: '그 구역은 공격할 수 없어요.' });
    s.target = z; s.spend = num(b.spend, 0, s.energy); s.acted = true; touch(g);
    return send(res, 200, { ok: true });
  }
  if (P === 'flash') {
    if (!s || g.status !== 'night' || s.team !== 'human' || s.traitor) return send(res, 400, { error: '밤에 사람만 쓸 수 있어요.' });
    if (s.bag.f <= 0) return send(res, 400, { error: '손전등이 없어요.' });
    const atk = {}; for (const x of Object.values(g.ps)) if (x.team === 'zombie' && !x.traitor && x.target) atk[x.target] = (atk[x.target] || 0) + x.spend;
    const top = Object.entries(atk).sort((a, c) => c[1] - a[1])[0];
    if (!top) return send(res, 200, { hint: '아직 아무 좀비도 구역을 고르지 않았어요. 조금 뒤에 다시 비춰 봐요. (손전등은 그대로예요)' });
    s.bag.f--; s.flashHint = `🔦 좀비들이 지금 ${zn(top[0])}을(를) 노리고 있어요!`; touch(g);
    return send(res, 200, { hint: s.flashHint });
  }
  if (P === 'sos') {
    if (!s || g.status !== 'rescue' || s.team !== 'human' || s.traitor) return send(res, 400, { error: '지금은 구조 요청 시간이 아니에요.' });
    if (s.rescued) return send(res, 200, { ok: true });
    const ok = norm(b.text) === norm(g.rescue.sentence);
    if (ok) { s.rescued = true; s.score += 30; g.rescue.ok.push(p.pid); log(g, `📡 ${p.name}: 구조 요청 성공!`, 'good'); touch(g); }
    return send(res, 200, { ok, diff: ok ? null : firstDiff(b.text, g.rescue.sentence) });
  }
  return send(res, 404, { error: '알 수 없는 요청이에요.' });
}
function firstDiff(a, t) { const A = norm(a).split(' '), T = norm(t).split(' '); for (let i = 0; i < T.length; i++) if (A[i] !== T[i]) return i; return A.length > T.length ? T.length : -1; }

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json', '.mp3': 'audio/mpeg' };
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) { try { await api(req, res, url); } catch (e) { if (!res.headersSent) send(res, 400, { error: e.message }); } return; }
  if (url.pathname === '/health') { res.end('ok'); return; }
  let pn = decodeURIComponent(url.pathname).replace(/\/+$/, '') || '/';
  const low = pn.toLowerCase();
  if (pn === '/' || low === '/index') pn = '/index.html';
  else if (low === '/teacher') pn = '/teacher.html';
  else if (low === '/tv') pn = '/tv.html';
  const f = path.normalize(path.join(PUB, pn));
  if (!f.startsWith(PUB + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<meta charset="utf-8"><body style="font-family:sans-serif;padding:24px"><h2>페이지를 찾을 수 없어요</h2><p>학생: <a href="/">/</a> · 교사: <a href="/teacher">/teacher</a></p></body>'); return;
  }
  const st = fs.statSync(f), tag = `"${st.size}-${st.mtimeMs | 0}"`;
  if (req.headers['if-none-match'] === tag) { res.writeHead(304, { ETag: tag }); res.end(); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: tag });
  fs.createReadStream(f).pipe(res);
}).listen(PORT, () => console.log(`Z-스쿨 서버: http://localhost:${PORT}  (교사: /teacher · TV: 교사 화면에서 열기) · 자동 중지 ${AUTO_STOP} · 반 코드 ${CLASSES.map(c => c + '=' + codes[c]).join(' ')}`));
