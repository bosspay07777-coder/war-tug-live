/* ============================================================
   Camada de dados — Supabase REST + Realtime
   Tudo via API do Supabase. Nenhum SQL, nenhuma tabela espelho.
   ============================================================ */
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';

const cfg = window.WARTUG_CONFIG;

export const supabase = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
  realtime: { params: { eventsPerSecond: 40 } },
  auth: { persistSession: false }
});

/* ---------- leitura ---------- */
export async function loadConfig() {
  const { data } = await supabase.from('game_config').select('*').eq('id', 1).maybeSingle();
  return data;
}
export async function loadGifts() {
  const { data } = await supabase.from('gifts').select('*').eq('enabled', true).order('sort');
  return data || [];
}
export async function loadCharacters() {
  const { data } = await supabase.from('characters').select('*').order('slot');
  return data || [];
}
export async function loadCurrentRound() {
  const { data } = await supabase.from('rounds').select('*')
    .eq('status', 'running').order('id', { ascending: false }).limit(1).maybeSingle();
  return data;
}
export async function loadRoundHistory(limit = 30) {
  const { data } = await supabase.from('rounds').select('*')
    .eq('status', 'finished').order('id', { ascending: false }).limit(limit);
  return data || [];
}
export async function loadDailyTop(limit = 3) {
  const today = todayISO();
  const { data } = await supabase.from('daily_scores').select('*')
    .eq('day', today).order('force', { ascending: false }).limit(limit);
  return data || [];
}
export async function loadLastFive(team) {
  const { data } = await supabase.from('gift_events')
    .select('id,user_name,avatar_url,gift_name,gift_emoji,repeat_count,force,created_at,team')
    .eq('team', team).order('id', { ascending: false }).limit(5);
  return data || [];
}
export async function loadUnmapped() {
  const { data } = await supabase.from('unmapped_gifts').select('*')
    .order('last_seen', { ascending: false }).limit(50);
  return data || [];
}

/* ---------- ações públicas ---------- */
export async function ensureRound() {
  const { data, error } = await supabase.rpc('ensure_round');
  if (error) return null;
  return data;
}
export async function adminLogin(pass) {
  const { data, error } = await supabase.rpc('admin_login', { p_pass: pass });
  if (error) return { ok: false, error: error.message };
  return data;
}
export async function adminAction(pass, action, payload = {}) {
  const { data, error } = await supabase.rpc('admin_action', {
    p_pass: pass, p_action: action, p_payload: payload
  });
  if (error) return { ok: false, error: error.message };
  return data;
}

/* ---------- realtime ---------- */
export function subscribe(handlers) {
  const ch = supabase.channel('wartug-live', { config: { broadcast: { self: true } } });

  ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'gift_events' },
    p => handlers.onGift && handlers.onGift(p.new));

  ch.on('postgres_changes', { event: '*', schema: 'public', table: 'rounds' },
    p => handlers.onRound && handlers.onRound(p.new, p.eventType));

  ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'game_config' },
    p => handlers.onConfig && handlers.onConfig(p.new));

  ch.on('postgres_changes', { event: '*', schema: 'public', table: 'daily_scores' },
    p => handlers.onDaily && handlers.onDaily(p));

  ch.subscribe(status => handlers.onStatus && handlers.onStatus(status));
  return ch;
}

/* ---------- util ---------- */
export function todayISO() {
  // data de São Paulo — a mesma usada pelo banco para o ranking diário
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: cfg.TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
  return f.format(new Date());
}
export function fmt(n) {
  const v = Number(n) || 0;
  if (v >= 1000000) return (v / 1000000).toFixed(1).replace('.0', '') + 'M';
  if (v >= 10000) return (v / 1000).toFixed(1).replace('.0', '') + 'k';
  return Math.round(v).toLocaleString('pt-BR');
}
