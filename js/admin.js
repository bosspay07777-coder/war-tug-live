/* ============================================================
   WAR TUG — Painel Administrativo
   ============================================================ */
import {
  supabase, loadConfig, loadGifts, loadCharacters, loadCurrentRound, loadRoundHistory,
  loadDailyTop, loadUnmapped, adminLogin, adminAction, ensureRound, subscribe, todayISO, fmt
} from './db.js';

const $ = id => document.getElementById(id);
const CFG = window.WARTUG_CONFIG;

let PASS = sessionStorage.getItem('wartug_pass') || '';
const S = { config: null, gifts: [], chars: [], round: null, hist: [], top: [], unmapped: [] };

/* ================= GATE ================= */
$('gateForm').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = $('gateBtn');
  btn.disabled = true; btn.textContent = 'VERIFICANDO…';
  const p = $('passInput').value;
  const r = await adminLogin(p);
  if (r && r.ok) {
    PASS = p;
    sessionStorage.setItem('wartug_pass', p);
    enterApp();
  } else {
    $('gateErr').textContent = 'Senha incorreta. Tente novamente.';
    btn.disabled = false; btn.textContent = 'ENTRAR';
  }
});

$('logoutBtn').onclick = () => { sessionStorage.removeItem('wartug_pass'); location.reload(); };

async function tryStored() {
  if (!PASS) return false;
  const r = await adminLogin(PASS);
  if (r && r.ok) { enterApp(); return true; }
  sessionStorage.removeItem('wartug_pass'); PASS = '';
  return false;
}

async function enterApp() {
  $('gate').classList.add('hidden');
  $('app').classList.remove('hidden');
  $('kvUrl').textContent = CFG.SUPABASE_URL.replace('https://', '');
  $('kvRef').textContent = CFG.SUPABASE_URL.split('//')[1].split('.')[0];
  await reloadAll();
  startRealtime();
  setInterval(clockTick, 500);
  setInterval(() => loadCurrentRound().then(r => { if (r) applyRound(r); }), 3000);
}

/* ================= NAV ================= */
$('nav').addEventListener('click', e => {
  const b = e.target.closest('.nav-item');
  if (!b) return;
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  b.classList.add('active');
  const tab = b.dataset.tab;
  $(`tab-${tab}`).classList.add('active');
  $('tabTitle').textContent = b.textContent.replace(/^[^\s]+\s/, '');
  if (tab === 'history') reloadHistory();
  if (tab === 'ranking') reloadRanking();
  if (tab === 'tiktok') loadBridgeStats();
  if (tab === 'gifts') { reloadGifts(); loadUnmapped().then(u => { S.unmapped = u; renderUnmapped(); }); }
});

/* ================= LOAD ================= */
async function reloadAll() {
  const [config, gifts, chars, round] = await Promise.all([
    loadConfig(), loadGifts(), loadCharacters(), loadCurrentRound()
  ]);
  S.config = config; S.gifts = gifts; S.chars = chars; S.round = round;
  fillConfigForm();
  renderGifts();
  renderChars();
  if (round) applyRound(round);
  await Promise.all([reloadHistory(), reloadRanking(), loadUnmapped().then(u => { S.unmapped = u; renderUnmapped(); })]);
  fillTestGifts();
}

/* ================= ESTADO / PLACAR ================= */
function applyRound(r) {
  S.round = r;
  $('aBlue').textContent = fmt(r.blue_score);
  $('aRed').textContent = fmt(r.red_score);
  $('aBlueG').textContent = `${fmt(r.blue_gifts)} 🎁`;
  $('aRedG').textContent = `${fmt(r.red_gifts)} 🎁`;
  $('roundPill').textContent = `Rodada ${r.seq ?? '—'}`;

  const th = Number(S.config?.win_threshold) || 1500;
  const norm = Math.max(-1, Math.min(1, (Number(r.blue_score) - Number(r.red_score)) / th));
  const pct = 50 + norm * 50;
  $('aTugB').style.width = pct.toFixed(1) + '%';
  $('aTugR').style.width = (100 - pct).toFixed(1) + '%';
  $('aTugP').style.left = pct.toFixed(1) + '%';
  $('aDom').textContent = norm > 0.04 ? 'AZUL DOMINA' : norm < -0.04 ? 'VERMELHO DOMINA' : 'EQUILÍBRIO';
  $('aDiff').textContent = `diferença ${fmt(Math.abs(Number(r.blue_score) - Number(r.red_score)))} / ${fmt(th)}`;

  const st = r.status === 'finished' ? 'ENCERRADA' : (S.config?.paused ? 'PAUSADO' : 'AO VIVO');
  const el = $('statePill');
  el.textContent = st;
  el.className = 'pill ' + (r.status === 'finished' ? 'red' : S.config?.paused ? 'gold' : 'blue');

  $('btnPause').textContent = S.config?.paused ? '▶ Retomar' : '⏸ Pausar';
}

function clockTick() {
  const r = S.round;
  if (!r || r.status !== 'running') { $('clockPill').textContent = '--:--'; return; }
  const dur = Number(S.config?.round_duration_sec) || 180;
  const left = Math.max(0, dur - (Date.now() - new Date(r.started_at).getTime()) / 1000);
  $('clockPill').textContent = `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
}

/* ================= CONTROLES ================= */
async function act(action, payload = {}, logEl = 'testLog') {
  const r = await adminAction(PASS, action, payload);
  const log = $(logEl);
  if (r && r.ok) {
    log.className = 'log ok';
    log.textContent = `✔ ${action} — ok ${r.seq ? `(rodada ${r.seq})` : ''}`;
    return r;
  }
  log.className = 'log err';
  log.textContent = `✖ ${action} — ${r?.error || 'falha'}`;
  return null;
}

$('btnNewRound').onclick = async () => {
  const r = await act('new_round');
  if (r) { const nr = await loadCurrentRound(); if (nr) applyRound(nr); reloadHistory(); }
};
$('btnResetRound').onclick = async () => {
  if (!confirm('Zerar o placar da rodada atual? A força acumulada será perdida.')) return;
  const r = await act('reset_round');
  if (r) { const nr = await loadCurrentRound(); if (nr) applyRound(nr); }
};
$('btnPause').onclick = async () => {
  const next = !S.config?.paused;
  await act('pause', { paused: next });
  S.config = await loadConfig();
  if (S.round) applyRound(S.round);
};
$('btnForceWinBlue').onclick = async () => {
  if (!confirm('Encerrar a rodada declarando vitória do AZUL?')) return;
  await adminAction(PASS, 'config', { win_threshold: 1 });
  const g = S.gifts[0];
  await adminAction(PASS, 'test_gift', { team: 'blue', gift_id: g ? g.id : 'rose', repeat_count: 5, user_name: 'VITÓRIA FORÇADA' });
  await adminAction(PASS, 'config', { win_threshold: Number(S.config?.win_threshold) || 1500 });
};
$('btnForceWinRed').onclick = async () => {
  if (!confirm('Encerrar a rodada declarando vitória do VERMELHO?')) return;
  await adminAction(PASS, 'config', { win_threshold: 1 });
  const g = S.gifts[0];
  await adminAction(PASS, 'test_gift', { team: 'red', gift_id: g ? g.id : 'rose', repeat_count: 5, user_name: 'VITÓRIA FORÇADA' });
  await adminAction(PASS, 'config', { win_threshold: Number(S.config?.win_threshold) || 1500 });
};

/* ================= TESTE ================= */
function fillTestGifts() {
  const sel = $('testGift');
  sel.innerHTML = S.gifts.map(g => `<option value="${g.id}">${g.emoji} ${g.name} · ${g.force} força</option>`).join('');
}
$('btnTestGift').onclick = async () => {
  const payload = {
    team: $('testTeam').value,
    gift_id: $('testGift').value,
    repeat_count: Number($('testQty').value) || 1,
    user_name: $('testName').value || 'TESTE ADMIN',
    user_id: 'test-' + ($('testName').value || 'admin').toLowerCase().replace(/\s+/g, '-')
  };
  const r = await act('test_gift', payload);
  if (r) {
    $('testLog').textContent += `\n   → força ${fmt(r.result?.force)} · ${r.result?.team}`;
    const nr = await loadCurrentRound(); if (nr) applyRound(nr);
  }
};
$('btnClearTest').onclick = () => act('clear_events');

/* ================= EVENTOS (TABELA) ================= */
async function loadEvents() {
  const { data } = await supabase.from('gift_events')
    .select('id,created_at,user_name,gift_name,gift_emoji,repeat_count,force,team,source')
    .order('id', { ascending: false }).limit(40);
  const tb = $('eventsTbl').querySelector('tbody');
  if (!data || !data.length) {
    tb.innerHTML = '<tr><td colspan="7" class="empty">Nenhum evento ainda.</td></tr>';
    return;
  }
  tb.innerHTML = data.map(e => {
    const t = new Date(e.created_at).toLocaleTimeString('pt-BR', { timeZone: CFG.TIMEZONE });
    return `<tr>
      <td>${t}</td>
      <td>${esc(e.user_name)}</td>
      <td>${e.gift_emoji || '🎁'} ${esc(e.gift_name)}</td>
      <td>${e.repeat_count}</td>
      <td><b>+${fmt(e.force * e.repeat_count)}</b></td>
      <td><span class="tag ${e.team}">${e.team === 'blue' ? 'AZUL' : 'VERMELHO'}</span></td>
      <td><span class="tag ${e.source === 'test' ? 'test' : 'tiktok'}">${e.source}</span></td>
    </tr>`;
  }).join('');
}

/* ================= PRESENTES ================= */
const ABILITIES = ['', 'freeze', 'surge', 'quake', 'shield', 'overdrive', 'steal'];
function renderGifts() {
  const tb = $('giftsTbl').querySelector('tbody');
  tb.innerHTML = S.gifts.map(g => `
    <tr data-id="${g.id}">
      <td><input class="wide" data-f="emoji" value="${esc(g.emoji)}" style="min-width:56px;text-align:center"></td>
      <td><code>${esc(g.id)}</code></td>
      <td><input class="wide" data-f="name" value="${esc(g.name)}"></td>
      <td>
        <select data-f="tier">
          ${['basic', 'intermediate', 'special', 'rare'].map(t =>
            `<option value="${t}" ${g.tier === t ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
      </td>
      <td><input type="number" data-f="force" value="${g.force}" min="0" step="1"></td>
      <td>
        <select data-f="team">
          ${['auto', 'blue', 'red'].map(t =>
            `<option value="${t}" ${g.team === t ? 'selected' : ''}>${t === 'auto' ? 'auto' : t === 'blue' ? 'AZUL' : 'VERM'}</option>`).join('')}
        </select>
      </td>
      <td>
        <select data-f="ability">
          ${ABILITIES.map(a => `<option value="${a}" ${(g.ability || '') === a ? 'selected' : ''}>${a || '—'}</option>`).join('')}
        </select>
      </td>
      <td><input type="checkbox" data-f="enabled" ${g.enabled ? 'checked' : ''} style="width:17px;height:17px;accent-color:#2f7bff"></td>
      <td>
        <button class="btn sm" data-act="save">Salvar</button>
        <button class="btn sm danger" data-act="del">✕</button>
      </td>
    </tr>`).join('');

  tb.onclick = async e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const tr = btn.closest('tr');
    const id = tr.dataset.id;
    if (btn.dataset.act === 'del') {
      if (!confirm(`Remover o presente "${id}"?`)) return;
      await adminAction(PASS, 'gift_delete', { id });
      await reloadGifts();
      return;
    }
    const payload = { id };
    tr.querySelectorAll('[data-f]').forEach(el => {
      const f = el.dataset.f;
      if (el.type === 'checkbox') payload[f] = el.checked;
      else if (el.type === 'number') payload[f] = Number(el.value);
      else payload[f] = el.value;
    });
    if (!payload.ability) payload.ability = null;
    const r = await adminAction(PASS, 'gift_save', payload);
    btn.textContent = r?.ok ? '✔' : '✖';
    setTimeout(() => { btn.textContent = 'Salvar'; }, 1200);
    if (r?.ok) await reloadGifts();
  };
}

async function reloadGifts() {
  S.gifts = await loadGifts();
  renderGifts();
  fillTestGifts();
}

$('btnAddGift').onclick = async () => {
  const id = prompt('ID do presente (ex: tiktok_gift_id numérico ou nome):');
  if (!id) return;
  const name = prompt('Nome de exibição:', id) || id;
  const force = Number(prompt('Força base:', '100')) || 100;
  const r = await adminAction(PASS, 'gift_save', { id, name, force, tier: 'intermediate', team: 'auto', emoji: '🎁' });
  if (r?.ok) await reloadGifts();
};
$('btnReloadGifts').onclick = reloadGifts;

function renderUnmapped() {
  const tb = $('unmappedBody');
  if (!S.unmapped.length) { tb.innerHTML = '<tr><td colspan="4" class="empty">Nenhum presente desconhecido. 🎉</td></tr>'; return; }
  tb.innerHTML = S.unmapped.map(u => `<tr>
    <td><code>${esc(u.gift_id)}</code></td>
    <td>${esc(u.gift_name)}</td>
    <td>${u.hits}</td>
    <td>${new Date(u.last_seen).toLocaleString('pt-BR', { timeZone: CFG.TIMEZONE })}</td>
  </tr>`).join('');
}

/* ================= PERSONAGENS ================= */
const STYLES = ['sprinter', 'brawler', 'tactician', 'tank', 'giant'];
function renderChars() {
  ['blue', 'red'].forEach(team => {
    const box = $(team === 'blue' ? 'charsBlue' : 'charsRed');
    const list = S.chars.filter(c => c.team === team).sort((a, b) => a.slot - b.slot);
    box.innerHTML = list.map(c => `
      <div class="char-row" data-team="${team}" data-slot="${c.slot}">
        <div class="slot">${c.slot}</div>
        <label>Nome<input data-f="name" value="${esc(c.name)}" maxlength="14"></label>
        <label>Estilo
          <select data-f="style">
            ${STYLES.map(s => `<option value="${s}" ${c.style === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
        </label>
        <label>Força ×<input type="number" data-f="strength" value="${c.strength}" min="0.2" max="3" step="0.05"></label>
        <label class="check"><input type="checkbox" data-f="enabled" ${c.enabled ? 'checked' : ''}></label>
      </div>`).join('');
  });
}

$('btnSaveChars').onclick = async () => {
  const rows = document.querySelectorAll('.char-row');
  let ok = 0;
  for (const row of rows) {
    const payload = { team: row.dataset.team, slot: Number(row.dataset.slot) };
    row.querySelectorAll('[data-f]').forEach(el => {
      const f = el.dataset.f;
      if (el.type === 'checkbox') payload[f] = el.checked;
      else if (el.type === 'number') payload[f] = Number(el.value);
      else payload[f] = el.value;
    });
    const r = await adminAction(PASS, 'char_save', payload);
    if (r?.ok) ok++;
  }
  alert(`${ok}/${rows.length} personagens salvos. Recarregue a arena para ver.`);
  S.chars = await loadCharacters();
};

/* ================= HISTÓRICO ================= */
async function reloadHistory() {
  S.hist = await loadRoundHistory(40);
  const tb = $('histTbl').querySelector('tbody');
  if (!S.hist.length) { tb.innerHTML = '<tr><td colspan="7" class="empty">Nenhuma rodada encerrada.</td></tr>'; return; }
  tb.innerHTML = S.hist.map(r => `<tr>
    <td><b>${r.seq}</b></td>
    <td>${new Date(r.started_at).toLocaleString('pt-BR', { timeZone: CFG.TIMEZONE, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
    <td>${r.ended_at ? new Date(r.ended_at).toLocaleTimeString('pt-BR', { timeZone: CFG.TIMEZONE }) : '—'}</td>
    <td style="color:#8fc0ff">${fmt(r.blue_score)}</td>
    <td style="color:#ffb3bd">${fmt(r.red_score)}</td>
    <td><span class="tag ${r.winner === 'red' ? 'red' : r.winner === 'blue' ? 'blue' : 'auto'}">${r.winner === 'blue' ? 'AZUL' : r.winner === 'red' ? 'VERMELHO' : (r.winner || '—')}</span></td>
    <td>${r.mvp_user_name ? `${esc(r.mvp_user_name)} <small style="color:#8494b0">${fmt(r.mvp_force || 0)}</small>` : '—'}</td>
  </tr>`).join('');
}
$('btnReloadHist').onclick = reloadHistory;

/* ================= RANKING ================= */
async function reloadRanking() {
  const top = await loadDailyTop(50);
  $('rankDate').textContent = new Date().toLocaleDateString('pt-BR', { timeZone: CFG.TIMEZONE, weekday: 'long', day: '2-digit', month: 'long' });

  const tr = ['🥇', '🥈', '🥉'];
  const podium = $('podium');
  podium.innerHTML = [0, 1, 2].map(i => {
    const t = top[i];
    if (!t) return `<div class="pod p${i + 1}"><div class="tr">${tr[i]}</div><div class="nm" style="color:#8494b0">— vazio —</div><div class="vv">0</div></div>`;
    const img = t.avatar_url ? `<img src="${escAttr(t.avatar_url)}" onerror="this.style.visibility='hidden'">` : `<img src="${initials(t.user_name)}">`;
    return `<div class="pod p${i + 1}">
      <div class="tr">${tr[i]}</div>${img}
      <div class="nm">${esc(t.user_name)}</div>
      <div class="vv">${fmt(t.force)}</div>
      <div class="gg">🎁 ${fmt(t.gifts)}</div>
    </div>`;
  }).join('');

  const tb = $('rankTbl').querySelector('tbody');
  if (!top.length) { tb.innerHTML = '<tr><td colspan="5" class="empty">Sem presentes hoje.</td></tr>'; return; }
  tb.innerHTML = top.map((t, i) => `<tr>
    <td>${i + 1}</td>
    <td>${esc(t.user_name)}</td>
    <td>${fmt(t.gifts)}</td>
    <td><b>${fmt(t.force)}</b></td>
    <td><span class="tag ${t.team_last === 'red' ? 'red' : 'blue'}">${t.team_last === 'red' ? 'VERM' : 'AZUL'}</span></td>
  </tr>`).join('');
}

/* ================= TIKTOK / BRIDGE ================= */
async function loadBridgeStats() {
  const today = todayISO();
  const { data } = await supabase.from('gift_events')
    .select('created_at,source,user_id')
    .eq('day', today).order('id', { ascending: false }).limit(1000);
  const real = (data || []).filter(d => d.source !== 'test');
  $('bLast').textContent = real.length
    ? new Date(real[0].created_at).toLocaleString('pt-BR', { timeZone: CFG.TIMEZONE })
    : '— nenhum evento real recebido';
  $('bToday').textContent = real.length;
  $('bUsers').textContent = new Set(real.map(d => d.user_id)).size;

  const box = $('ttStatus');
  if (real.length) {
    box.classList.add('ok');
    box.innerHTML = `<span class="dot-on"></span><div><b>BRIDGE RECEBENDO EVENTOS</b><small>${real.length} eventos reais hoje · último em ${new Date(real[0].created_at).toLocaleTimeString('pt-BR', { timeZone: CFG.TIMEZONE })}</small></div>`;
  } else {
    box.classList.remove('ok');
    box.innerHTML = `<span class="dot-off"></span><div><b>NÃO CONECTADO</b><small>Nenhum evento real do TikTok recebido hoje. Inicie o bridge com o @username da sua live para ativar.</small></div>`;
  }
}

/* ================= CONFIG ================= */
function fillConfigForm() {
  const c = S.config || {};
  $('cfgDuration').value = c.round_duration_sec ?? 180;
  $('cfgThreshold').value = c.win_threshold ?? 1500;
  $('cfgRestart').value = c.auto_restart_sec ?? 10;
  $('cfgRope').value = c.rope_max_shift ?? 1;
  $('cfgBlueName').value = c.blue_name ?? 'AZUL';
  $('cfgRedName').value = c.red_name ?? 'VERMELHO';
  $('cfgAutoRound').checked = c.auto_round !== false;
  $('cfgPaused').checked = !!c.paused;
}

$('btnSaveCfg').onclick = async () => {
  const payload = {
    round_duration_sec: Number($('cfgDuration').value),
    win_threshold: Number($('cfgThreshold').value),
    auto_restart_sec: Number($('cfgRestart').value),
    rope_max_shift: Number($('cfgRope').value),
    blue_name: $('cfgBlueName').value,
    red_name: $('cfgRedName').value,
    auto_round: $('cfgAutoRound').checked,
    paused: $('cfgPaused').checked
  };
  const r = await adminAction(PASS, 'config', payload);
  $('cfgLog').className = 'log ' + (r?.ok ? 'ok' : 'err');
  $('cfgLog').textContent = r?.ok ? '✔ Configurações salvas e aplicadas ao vivo.' : `✖ ${r?.error}`;
  S.config = await loadConfig();
  if (S.round) applyRound(S.round);
};

$('btnSetPass').onclick = async () => {
  const p = $('newPass').value;
  const r = await adminAction(PASS, 'set_pass', { pass: p });
  $('passLog').className = 'log ' + (r?.ok ? 'ok' : 'err');
  if (r?.ok) {
    PASS = p; sessionStorage.setItem('wartug_pass', p);
    $('passLog').textContent = '✔ Senha alterada com sucesso.';
    $('newPass').value = '';
  } else {
    $('passLog').textContent = `✖ ${r?.error}`;
  }
};

/* ================= REALTIME ================= */
function startRealtime() {
  subscribe({
    onGift: () => { loadEvents(); },
    onRound: r => { applyRound(r); if (r.status === 'finished') reloadHistory(); },
    onConfig: c => { S.config = c; applyRound(S.round); fillConfigForm(); },
    onDaily: () => { if ($('tab-ranking').classList.contains('active')) reloadRanking(); },
    onStatus: s => {
      const on = s === 'SUBSCRIBED';
      $('adminConn').className = on ? 'on' : '';
      $('adminConnTxt').textContent = on ? 'tempo real ativo' : 'offline';
      if (on) { loadEvents(); reloadRanking(); }
    }
  });
}

/* ================= util ================= */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function escAttr(s) { return esc(s); }
function initials(name) {
  const txt = encodeURIComponent((name || '?').trim().slice(0, 2).toUpperCase());
  return 'data:image/svg+xml;charset=utf-8,' + `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="%23131d33"/><text x="50%25" y="50%25" dy=".35em" text-anchor="middle" font-family="sans-serif" font-size="30" fill="%237f95bd" font-weight="700">${txt}</text></svg>`;
}

/* boot */
document.addEventListener('DOMContentLoaded', async () => {
  if (!(await tryStored())) {
    $('passInput').focus();
  }
});
