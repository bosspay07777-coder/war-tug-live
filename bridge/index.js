/* ============================================================
   WAR TUG — Bridge TikTok LIVE
   ------------------------------------------------------------
   Escuta os presentes REAIS de uma live do TikTok e grava no
   Supabase (WAR TUG). A arena e o painel leem por Realtime.

   O que este arquivo NÃO faz:
   - não inventa presentes
   - não gera eventos sintéticos em modo normal
     (só com BRIDGE_TEST=1, e esses eventos ficam marcados
      com source='bridge-test')

   Requer .env preenchido (veja .env.example).
   ============================================================ */

import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { WebcastPushConnection } from 'tiktok-live-connector';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const {
  TIKTOK_USERNAME,
  SUPABASE_URL,
  SUPABASE_SERVICE_KEY,
  VERBOSE
} = process.env;

const LOG = (...a) => console.log(`[${new Date().toISOString()}]`, ...a);
const ERR = (...a) => console.error(`[${new Date().toISOString()}] ✖`, ...a);

/* ------------------------------------------------------------
   VALIDAÇÃO DE CONFIGURAÇÃO
   ------------------------------------------------------------ */
const missing = [];
if (!TIKTOK_USERNAME) missing.push('TIKTOK_USERNAME (o @ da conta que está ao vivo)');
if (!SUPABASE_URL) missing.push('SUPABASE_URL');
if (!SUPABASE_SERVICE_KEY) missing.push('SUPABASE_SERVICE_KEY (chave service_role do Supabase)');

if (missing.length) {
  ERR('Configuração incompleta. Faltando:');
  missing.forEach(m => console.error('   •', m));
  console.error('\nCopie bridge/.env.example para bridge/.env e preencha.');
  console.error('Sem TIKTOK_USERNAME o bridge NÃO conecta e nenhum presente real é processado.\n');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

/* ------------------------------------------------------------
   MAPA DE PRESENTES (opcional)
   giftMap: { "<giftId do TikTok>": "<id na tabela gifts>" }
   Deixe vazio para o banco resolver por giftId ou por nome.
   Gift IDs desconhecidos aparecem no painel (Presentes não mapeados).
   ------------------------------------------------------------ */
let giftMap = {};
const MAP_FILE = new URL('./gift-map.json', import.meta.url);
if (existsSync(MAP_FILE)) {
  try {
    giftMap = JSON.parse(await readFile(MAP_FILE, 'utf8'));
    LOG(`gift-map.json carregado (${Object.keys(giftMap).length} entradas)`);
  } catch (e) {
    ERR('gift-map.json inválido:', e.message);
  }
}

/* ------------------------------------------------------------
   DEDUPLICAÇÃO E COMBOS
   ------------------------------------------------------------
   O TikTok manda o MESMO presente várias vezes enquanto o
   espectador segura o botão (combo). Cada mensagem traz
   repeatCount = total acumulado do combo até agora.
   Regra: creditar apenas o DELTA (repeatCount - já creditado).
   ------------------------------------------------------------ */
const combos = new Map();       // `${userId}:${giftId}` -> { credited, lastAt }
const COMBO_TTL = 60_000;       // limpa combos parados há 60s

function pruneCombos() {
  const now = Date.now();
  for (const [k, v] of combos) {
    if (now - v.lastAt > COMBO_TTL) combos.delete(k);
  }
}
setInterval(pruneCombos, 15_000).unref?.();

/**
 * Calcula quantas unidades deste presente devem ser creditadas agora.
 * Retorna 0 quando a mensagem é uma repetição já contabilizada.
 */
function deltaFor(userId, giftId, repeatCount, repeatEnd) {
  const key = `${userId}:${giftId}`;
  const prev = combos.get(key);
  const total = Math.max(1, Number(repeatCount) || 1);

  if (!prev) {
    combos.set(key, { credited: total, lastAt: Date.now() });
    return total;
  }

  const delta = total - prev.credited;
  if (delta <= 0) {
    // mesma snapshot reenviada — não credita de novo
    prev.lastAt = Date.now();
    if (repeatEnd) combos.delete(key);
    return 0;
  }

  prev.credited = total;
  prev.lastAt = Date.now();
  if (repeatEnd) combos.delete(key);   // combo encerrado
  return delta;
}

/* ------------------------------------------------------------
   PROCESSAMENTO DE PRESENTE
   ------------------------------------------------------------ */
const stats = { received: 0, scored: 0, skipped: 0, errors: 0, bytes: 0 };

async function handleGift(data) {
  stats.received++;

  const giftId = String(data.giftId ?? data.gift?.id ?? '');
  const giftName = data.giftName || data.gift?.name || 'Presente';
  const repeatCount = Number(data.repeatCount) || 1;
  const repeatEnd = data.repeatEnd !== false;

  const user = data.user || {};
  const userId = String(user.uniqueId || user.userId || user.id || 'desconhecido');
  const userName = user.nickname || user.uniqueId || 'Espectador';
  const avatar = user.profilePictureUrl || user.avatarThumb || null;

  if (VERBOSE === '1') {
    LOG(`gift ${giftId} "${giftName}" repeat=${repeatCount} end=${repeatEnd} from ${userName}`);
  }

  const delta = deltaFor(userId, giftId, repeatCount, repeatEnd);
  if (delta === 0) {
    stats.skipped++;
    if (VERBOSE === '1') LOG(`  ↳ já contabilizado (combo ${repeatCount}), ignorado`);
    return;
  }

  // msgId único e estável: mesma mensagem + snapshot => nenhuma duplicata no banco
  const msgId = `${data.msgId || data.id || `${userId}-${giftId}-${Date.now()}`}:${repeatCount}`;

  const payload = {
    msg_id: msgId,
    user_id: userId,
    user_name: userName,
    avatar_url: avatar,
    gift_id: giftMap[giftId] || giftId,
    gift_name: giftName,
    repeat_count: delta,
    source: 'tiktok'
  };

  const { data: res, error } = await supabase.rpc('process_gift', { p: payload });

  if (error) {
    stats.errors++;
    ERR('process_gift falhou:', error.message, '| gift:', giftName);
    return;
  }

  if (res?.duplicate) {
    stats.skipped++;
    return;
  }

  stats.scored++;
  const tag = res.team === 'blue' ? '🔵 AZUL' : '🔴 VERMELHO';
  LOG(`+${res.force} força → ${tag} | ${userName} enviou ${delta}× ${giftName} | placar ${res.blue_score ?? '?'} × ${res.red_score ?? '?'}${res.winner ? ` | 🏆 ${res.winner.toUpperCase()} VENCEU` : ''}`);
}

/* ------------------------------------------------------------
   CONEXÃO TIKTOK
   ------------------------------------------------------------ */
let connection = null;
let reconnectDelay = 4000;

async function connect() {
  LOG(`Conectando à live de @${TIKTOK_USERNAME} …`);

  connection = new WebcastPushConnection(TIKTOK_USERNAME, {
    processInitialData: false,
    enableExtendedGiftInfo: true,
    enableWebsocketUpgrade: true,
    requestPollingIntervalMs: 2000,
    sessionId: process.env.TIKTOK_SESSIONID || undefined
  });

  connection.on('gift', data => {
    handleGift(data).catch(e => {
      stats.errors++;
      ERR('erro ao tratar presente:', e.message);
    });
  });

  connection.on('streamEnd', () => {
    LOG('A live terminou (streamEnd). Aguardando nova conexão…');
    scheduleReconnect(15_000);
  });

  connection.on('disconnected', () => {
    ERR('Desconectado do TikTok. Tentando reconectar…');
    scheduleReconnect(reconnectDelay);
  });

  try {
    const state = await connection.connect();
    const room = state?.roomInfo || {};
    LOG('✔ Conectado!');
    LOG(`  sala: ${room.title || '(sem título)'}`);
    LOG(`  espectadores: ${room.userCount ?? '?'}`);
    reconnectDelay = 4000;
  } catch (e) {
    ERR(`Falha ao conectar: ${e.message}`);
    ERR('Verifique: o @ está ao vivo agora? O username está correto (sem @)?');
    scheduleReconnect(reconnectDelay);
  }
}

let reconnectTimer = null;
function scheduleReconnect(ms) {
  if (reconnectTimer) return;
  reconnectDelay = Math.min(reconnectDelay * 1.8, 60_000);
  LOG(`Nova tentativa em ${Math.round(ms / 1000)}s`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, ms);
}

/* ------------------------------------------------------------
   HEARTBEAT
   ------------------------------------------------------------ */
setInterval(() => {
  LOG(`♥ recebidos ${stats.received} · pontuados ${stats.scored} · ignorados(combo/dup) ${stats.skipped} · erros ${stats.errors}`);
}, 60_000).unref?.();

/* ------------------------------------------------------------
   SHUTDOWN LIMPO
   ------------------------------------------------------------ */
async function shutdown(sig) {
  LOG(`Encerrando (${sig})…`);
  try { await connection?.disconnect(); } catch { }
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

/* ------------------------------------------------------------
   GO
   ------------------------------------------------------------ */
LOG('=========================================================');
LOG(' WAR TUG — BRIDGE TIKTOK LIVE');
LOG('=========================================================');
LOG(`Supabase: ${SUPABASE_URL}`);
LOG(`Conta TikTok: @${TIKTOK_USERNAME}`);
LOG(`Fonte dos eventos: presentes reais do TikTok (source='tiktok')`);
LOG('---------------------------------------------------------');
connect();
