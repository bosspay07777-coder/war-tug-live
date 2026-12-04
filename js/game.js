/* ============================================================
   WAR TUG — lógica do jogo / HUD / tempo real
   ============================================================ */
import {
  supabase, loadConfig, loadGifts, loadCharacters, loadCurrentRound,
  loadDailyTop, loadLastFive, ensureRound, subscribe, todayISO, fmt
} from './db.js';
import { createArena } from './arena3d.js';

const $ = id => document.getElementById(id);
const cfgTz = window.WARTUG_CONFIG.TIMEZONE;

const S = {
  config: null,
  gifts: [],
  chars: [],
  round: null,
  last5: { blue: [], red: [] },
  top3: [],
  arena: null,
  finishedShown: null,   // id da rodada cuja vitória já foi exibida
  prevBlue: 0,
  prevRed: 0
};

/* ------------------------------------------------------------
   BOOT
   ------------------------------------------------------------ */
async function boot() {
  const [config, gifts, chars, round] = await Promise.all([
    loadConfig(), loadGifts(), loadCharacters(), loadCurrentRound()
  ]);

  S.config = config || { round_duration_sec: 180, win_threshold: 1500, auto_restart_sec: 10, blue_name: 'AZUL', red_name: 'VERMELHO' };
  S.gifts = gifts;
  S.chars = chars;
  S.round = round;

  applyConfigToUI();

  // arena 3D
  try {
    S.arena = createArena($('arena'));
    S.arena.setTeams(chars.filter(c => c.team === 'blue'), chars.filter(c => c.team === 'red'));
    S.arena.start();
  } catch (e) {
    console.warn('[WAR TUG] WebGL indisponível:', e);
    document.body.classList.add('no-webgl');
  }

  // dados iniciais
  const [b5, r5, top] = await Promise.all([
    loadLastFive('blue'), loadLastFive('red'), loadDailyTop(3)
  ]);
  S.last5.blue = b5; S.last5.red = r5; S.top3 = top;
  renderLast5('blue'); renderLast5('red'); renderTop3();

  if (round) applyRound(round, true);

  // realtime
  subscribe({
    onGift: onGiftInsert,
    onRound: onRoundChange,
    onConfig: c => { S.config = c; applyConfigToUI(); },
    onDaily: () => refreshTop3(),
    onStatus: s => {
      const el = $('conn');
      el.dataset.state = (s === 'SUBSCRIBED') ? 'on' : 'off';
      if (s === 'SUBSCRIBED') refreshAll();
    }
  });

  // relógio: sincroniza estado e auto-restart
  setInterval(tickClock, 250);
  setInterval(pollRound, 3000);
  setInterval(refreshTop3, 20000);

  setTimeout(() => $('setup').classList.add('done'), 600);
}

function applyConfigToUI() {
  const c = S.config || {};
  $('blueName').textContent = (c.blue_name || 'AZUL').toUpperCase();
  $('redName').textContent = (c.red_name || 'VERMELHO').toUpperCase();
  document.documentElement.style.setProperty('--win-threshold', c.win_threshold || 1500);
  if (S.arena) S.arena.setPaused(!!c.paused);
  $('pausedBadge').classList.toggle('hidden', !c.paused);
}

function applyRound(r, silent) {
  if (!r) return;
  const prev = S.round;
  S.round = r;

  $('roundSeq').textContent = r.seq ?? '—';
  $('blueScore').textContent = fmt(r.blue_score);
  $('redScore').textContent = fmt(r.red_score);
  $('blueForce').textContent = fmt(r.blue_score);
  $('redForce').textContent = fmt(r.red_score);
  $('blueGifts').textContent = fmt(r.blue_gifts);
  $('redGifts').textContent = fmt(r.red_gifts);

  updateTugbar(r);

  if (!silent && prev) {
    if (Number(r.blue_score) > Number(prev.blue_score)) bump($('blueScore'));
    if (Number(r.red_score) > Number(prev.red_score)) bump($('redScore'));
  }

  if (r.status === 'finished') {
    showVictory(r);
  }
}

function bump(el) {
  el.classList.remove('bump');
  void el.offsetWidth;
  el.classList.add('bump');
  setTimeout(() => el.classList.remove('bump'), 200);
}

/* ------------------------------------------------------------
   BARRA DE DISPUTA / FORÇA
   ------------------------------------------------------------ */
function updateTugbar(r) {
  const th = Number(S.config?.win_threshold) || 1500;
  const b = Number(r.blue_score) || 0;
  const red = Number(r.red_score) || 0;
  const diff = b - red;                       // >0 azul na frente
  const norm = Math.max(-1, Math.min(1, diff / th));   // -1..1 (negativo = vermelho)

  const bluePct = 50 - norm * 50;   // azul forte => vermelho perde % ...
  // convenção visual: fill azul cresce quando AZUL domina
  const azulPct = 50 + norm * 50;

  $('tugBlue').style.width = azulPct.toFixed(2) + '%';
  $('tugRed').style.width = (100 - azulPct).toFixed(2) + '%';
  $('tugPin').style.left = azulPct.toFixed(2) + '%';

  const total = b + red || 1;
  $('blueMini').style.width = Math.min(100, (b / total) * 100).toFixed(1) + '%';
  $('redMini').style.width = Math.min(100, (red / total) * 100).toFixed(1) + '%';

  const dom = $('dominating');
  dom.classList.remove('blue', 'red');
  if (norm > 0.04) { dom.textContent = 'AZUL DOMINA'; dom.classList.add('blue'); }
  else if (norm < -0.04) { dom.textContent = 'VERMELHO DOMINA'; dom.classList.add('red'); }
  else { dom.textContent = 'EQUILÍBRIO'; }

  $('blueSide').classList.toggle('leading', norm > 0.04);
  $('redSide').classList.toggle('leading', norm < -0.04);

  if (S.arena) {
    // arena: +1 => vermelho avançando (empurra a corda para a esquerda do azul)
    S.arena.setTug(norm);
    S.arena.setEffort(
      Math.min(1, 0.2 + (red / total) * 1.1),
      Math.min(1, 0.2 + (b / total) * 1.1)
    );
  }
}

/* ------------------------------------------------------------
   EVENTO DE PRESENTE
   ------------------------------------------------------------ */
function onGiftInsert(g) {
  if (!g) return;
  const team = g.team === 'blue' ? 'blue' : 'red';

  // força para a arena
  if (S.arena) {
    const tierBoost = { basic: 0.32, intermediate: 0.55, special: 0.9, rare: 1.5 }[g.tier] || 0.4;
    S.arena.pulse(team, tierBoost * Math.min(2, 1 + (g.repeat_count - 1) * 0.12));
  }

  // flash
  const flash = $('fxFlash');
  flash.className = 'fx-flash on ' + (g.tier === 'rare' ? 'gold' : team);
  setTimeout(() => { flash.className = 'fx-flash'; }, 140);

  // últimos 5
  S.last5[team].unshift({
    id: g.id, user_name: g.user_name, avatar_url: g.avatar_url,
    gift_name: g.gift_name, gift_emoji: g.gift_emoji,
    repeat_count: g.repeat_count, force: g.force * g.repeat_count, created_at: g.created_at
  });
  S.last5[team] = S.last5[team].slice(0, 5);
  renderLast5(team);

  // ticker
  pushTicker(g);

  // top3 (realtime em daily_scores costuma vir junto; garantimos aqui também)
  refreshTop3();

  // placar local otimista (o realtime de rounds confirma)
  if (S.round && S.round.status === 'running') {
    const key = team === 'blue' ? 'blue_score' : 'red_score';
    const gkey = team === 'blue' ? 'blue_gifts' : 'red_gifts';
    const add = Number(g.force) * Number(g.repeat_count);
    const nr = {
      ...S.round,
      [key]: Number(S.round[key]) + add,
      [gkey]: Number(S.round[gkey]) + Number(g.repeat_count)
    };
    if (Number(nr.blue_score) - Number(nr.red_score) >= (S.config.win_threshold || 1500)) nr.status = 'running';
    applyRound(nr, true);
  }
}

function onRoundChange(r, type) {
  if (r.status === 'finished') {
    applyRound(r);
  } else if (r.status === 'running') {
    if (!S.round || S.round.id !== r.id) {
      // nova rodada começou
      hideVictory();
      if (S.arena) S.arena.reset();
      S.prevBlue = 0; S.prevRed = 0;
    }
    applyRound(r);
  }
}

/* ------------------------------------------------------------
   VITÓRIA
   ------------------------------------------------------------ */
async function showVictory(r) {
  if (S.finishedShown === r.id) return;
  S.finishedShown = r.id;

  const winner = r.winner;
  const title = $('victoryTitle');
  title.classList.remove('red', 'draw');

  if (winner === 'blue' || winner === 'red') {
    title.textContent = (winner === 'blue' ? (S.config.blue_name || 'AZUL') : (S.config.red_name || 'VERMELHO')) + ' VENCEU';
    if (winner === 'red') title.classList.add('red');
    if (S.arena) S.arena.celebrate(winner);
  } else {
    title.textContent = 'EMPATE';
    title.classList.add('draw');
  }

  $('victorySub').textContent = `RODADA ${r.seq ?? ''} · ENCERRADA`;
  $('victoryStats').innerHTML = `
    <div class="vs-item" style="color:#8fc0ff">AZUL<b>${fmt(r.blue_score)}</b></div>
    <div class="vs-item" style="color:#ff8e9d">VERMELHO<b>${fmt(r.red_score)}</b></div>
    <div class="vs-item">PRESENTES<b>${fmt(Number(r.blue_gifts) + Number(r.red_gifts))}</b></div>`;

  // MVP da rodada (calculado no banco; fallback: consulta)
  let mvp = r.mvp_user_name, mvpF = r.mvp_force;
  if (!mvp && winner) {
    const { data } = await supabase.from('gift_events')
      .select('user_name,force,repeat_count').eq('round_id', r.id).eq('team', winner)
      .order('force', { ascending: false }).limit(40);
    if (data && data.length) {
      const agg = {};
      data.forEach(d => { agg[d.user_name] = (agg[d.user_name] || 0) + Number(d.force) * Number(d.repeat_count); });
      const top = Object.entries(agg).sort((a, b) => b[1] - a[1])[0];
      if (top) { mvp = top[0]; mvpF = top[1]; }
    }
  }
  $('victoryMvp').innerHTML = mvp
    ? `🏅 MVP DA RODADA · <b style="color:#fff">${escapeHtml(mvp)}</b> · ${fmt(mvpF || 0)} FORÇA`
    : '';

  $('victory').classList.remove('hidden');
  confetti(winner === 'red' ? ['#ff2f4a', '#ff8e9d', '#ffffff'] : ['#2f7bff', '#8fc0ff', '#ffffff']);

  // contagem para a próxima rodada
  const wait = Number(S.config.auto_restart_sec) || 10;
  let left = wait;
  $('victoryNext').innerHTML = `Nova rodada em <b>${left}</b>s`;
  clearInterval(showVictory._t);
  showVictory._t = setInterval(async () => {
    left--;
    $('victoryNext').innerHTML = left > 0 ? `Nova rodada em <b>${left}</b>s` : 'Iniciando…';
    if (left <= 0) {
      clearInterval(showVictory._t);
      await ensureRound();
      pollRound();
    }
  }, 1000);
}

function hideVictory() {
  $('victory').classList.add('hidden');
  clearInterval(showVictory._t);
  S.finishedShown = null;
}

/* confete */
function confetti(colors) {
  const c = $('confetti');
  const ctx = c.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = c.getBoundingClientRect();
  c.width = rect.width * dpr; c.height = rect.height * dpr;
  ctx.scale(dpr, dpr);
  const W = rect.width, H = rect.height;
  const P = Array.from({ length: 160 }, () => ({
    x: Math.random() * W, y: -Math.random() * H * 0.6,
    w: 3 + Math.random() * 7, h: 6 + Math.random() * 12,
    vy: 60 + Math.random() * 170, vx: (Math.random() - 0.5) * 70,
    rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 9,
    col: colors[(Math.random() * colors.length) | 0]
  }));
  let last = performance.now(), raf;
  const step = now => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    ctx.clearRect(0, 0, W, H);
    P.forEach(p => {
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      if (p.y > H + 20) { p.y = -20; p.x = Math.random() * W; }
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.fillStyle = p.col; ctx.globalAlpha = 0.9;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    });
    raf = requestAnimationFrame(step);
  };
  cancelAnimationFrame(confetti._raf);
  raf = requestAnimationFrame(step);
  confetti._raf = raf;
  setTimeout(() => cancelAnimationFrame(raf), 12000);
}

/* ------------------------------------------------------------
   ÚLTIMOS 5
   ------------------------------------------------------------ */
function renderLast5(team) {
  const wrap = $(team === 'blue' ? 'lfBlue' : 'lfRed');
  const list = S.last5[team] || [];
  if (!list.length) { wrap.innerHTML = '<div class="lf-empty">—</div>'; return; }

  wrap.innerHTML = list.map(e => {
    const av = e.avatar_url
      ? `<img class="av" src="${escapeAttr(e.avatar_url)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`
      : `<img class="av" src="${initialsAvatar(e.user_name)}" alt="">`;
    const qty = Number(e.repeat_count) > 1 ? ` ×${e.repeat_count}` : '';
    return `<div class="lfi">
      ${av}
      <div class="body">
        <div class="nm">${escapeHtml(e.user_name || 'Espectador')}</div>
        <div class="sub"><span class="em">${e.gift_emoji || '🎁'}</span>${escapeHtml(e.gift_name || 'Presente')}${qty}</div>
      </div>
      <div class="fw">+${fmt(e.force)}</div>
    </div>`;
  }).join('');
}

/* ------------------------------------------------------------
   TOP 3 DO DIA
   ------------------------------------------------------------ */
async function refreshTop3() {
  const top = await loadDailyTop(3);
  const sig = top.map(t => `${t.user_id}:${t.force}`).join('|');
  if (sig === refreshTop3._sig) return;
  refreshTop3._sig = sig;
  S.top3 = top;
  renderTop3();
}

function renderTop3() {
  const row = $('top3Row');
  const d = new Date();
  $('top3Date').textContent = d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', timeZone: cfgTz }).toUpperCase();

  if (!S.top3.length) {
    row.innerHTML = '<div class="empty">Aguardando presentes de hoje…</div>';
    return;
  }
  const trophies = ['🥇', '🥈', '🥉'];
  row.innerHTML = S.top3.map((t, i) => {
    const av = t.avatar_url
      ? `<img class="av" src="${escapeAttr(t.avatar_url)}" alt="" onerror="this.style.visibility='hidden'">`
      : `<img class="av" src="${initialsAvatar(t.user_name)}" alt="">`;
    return `<div class="t3 rank${i + 1}">
      <div class="trophy">${trophies[i]}</div>
      ${av}
      <div class="nm">${escapeHtml(t.user_name || 'Espectador')}</div>
      <div class="v">${fmt(t.force)}</div>
      <div class="g">🎁 ${fmt(t.gifts)}</div>
    </div>`;
  }).join('');
}

/* ------------------------------------------------------------
   TICKER
   ------------------------------------------------------------ */
const tickerItems = [];
function pushTicker(g) {
  tickerItems.unshift({
    team: g.team, name: g.user_name, emoji: g.gift_emoji || '🎁',
    qty: g.repeat_count, force: g.force * g.repeat_count
  });
  if (tickerItems.length > 8) tickerItems.pop();
  const track = $('tickerTrack');
  track.innerHTML = tickerItems.map(t => `
    <span class="tick ${t.team === 'blue' ? 'b' : 'r'}">
      <span class="em">${t.emoji}</span>
      <span class="nm">${escapeHtml(t.name || 'Espectador')}</span>
      ${t.qty > 1 ? `<span style="color:#8ea0bd">×${t.qty}</span>` : ''}
      <span class="fw">+${fmt(t.force)}</span>
    </span>`).join('');
}

/* ------------------------------------------------------------
   RELÓGIO / SINCRONIZAÇÃO
   ------------------------------------------------------------ */
function tickClock() {
  const r = S.round;
  if (!r) { $('timer').textContent = '--:--'; return; }

  if (r.status === 'finished') {
    $('timer').textContent = '00:00';
    $('timerBox').classList.add('warn');
    return;
  }

  const dur = Number(S.config?.round_duration_sec) || 180;
  const started = new Date(r.started_at).getTime();
  const elapsed = (Date.now() - started) / 1000;
  const left = Math.max(0, dur - elapsed);
  const m = Math.floor(left / 60);
  const s = Math.floor(left % 60);
  $('timer').textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  $('timerBox').classList.toggle('warn', left <= 15);
}

async function pollRound() {
  const r = await loadCurrentRound();
  if (r) {
    if (!S.round || S.round.id !== r.id) {
      hideVictory();
      if (S.arena) S.arena.reset();
      S.finishedShown = null;
    }
    applyRound(r, true);
    return;
  }
  // nenhuma rodada ativa → pede uma nova (auto-restart do servidor)
  if (!S.config?.paused) {
    const res = await ensureRound();
    if (res && res.created) {
      hideVictory();
      if (S.arena) S.arena.reset();
      S.finishedShown = null;
      const nr = await loadCurrentRound();
      if (nr) applyRound(nr);
    } else if (S.round && S.round.status === 'running') {
      // a rodada acabou de encerrar
      const { data } = await supabase.from('rounds').select('*')
        .eq('status', 'finished').order('id', { ascending: false }).limit(1).maybeSingle();
      if (data) applyRound(data);
    }
  }
}

async function refreshAll() {
  const [round, b5, r5] = await Promise.all([loadCurrentRound(), loadLastFive('blue'), loadLastFive('red')]);
  if (round) applyRound(round, true);
  S.last5.blue = b5; S.last5.red = r5;
  renderLast5('blue'); renderLast5('red');
  refreshTop3._sig = null;
  refreshTop3();
}

/* ------------------------------------------------------------
   util
   ------------------------------------------------------------ */
function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function escapeAttr(s) { return escapeHtml(s).replace(/`/g, ''); }
function initialsAvatar(name) {
  const txt = encodeURIComponent((name || '?').trim().slice(0, 2).toUpperCase());
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="%23131d33"/><text x="50%25" y="50%25" dy=".35em" text-anchor="middle" font-family="sans-serif" font-size="30" fill="%237f95bd" font-weight="700">${txt}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + svg;
}

/* deep-link: ?demo=1 nunca é usado — eventos só entram pelo bridge real */
document.addEventListener('DOMContentLoaded', boot);
