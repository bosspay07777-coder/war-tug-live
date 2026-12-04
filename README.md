# ⚔️ WAR TUG — AZUL × VERMELHO

Jogo interativo de **LIVE vertical 9:16**: cabo de guerra 3D disputado por duas equipes de 5 personagens, onde cada presente enviado pelo público empurra a corda para o seu lado.

- **Arena 3D jogável** — Three.js procedural, 10 personagens animados, corda com física de mola, esforço proporcional à força.
- **Placar ao vivo** — pontos, força acumulada, barra de disputa, cronômetro, indicador de domínio.
- **Últimos 5 presenteadores** por equipe + **Top 3 do dia** com troféus.
- **Painel administrativo completo** — força por presente, duração, limite de vitória, personagens, pausar/reiniciar, histórico, ranking.
- **Bridge TikTok LIVE** — recebe presentes reais via `tiktok-live-connector` e grava no Supabase.

---

## 🌐 URLs

| Recurso | URL |
|---|---|
| Repositório | https://github.com/bosspay07777-coder/war-tug-live |
| Jogo (arena) | https://bosspay07777-coder.github.io/war-tug-live/ |
| Painel admin | https://bosspay07777-coder.github.io/war-tug-live/admin.html |
| Supabase | https://tmwejwxkovajbbmpbdvk.supabase.co |

**Senha inicial do painel:** `wartug2026` — troque em *Configurações → Senha do painel*.

---

## 🎮 O jogo (9:16)

Abre em `index.html`. Feito para OBS / celular em retrato (1080×1920). O layout escala fluido para qualquer proporção, mas o enquadramento 9:16 é o alvo.

### Mecânica de força
`process_gift` (função no banco) é a única porta de escrita de eventos. Para cada presente:

1. resolve o presente na tabela `gifts` → força, time, habilidade
2. resolve o time: fixo no presente → senão "sticky" do espectador no dia → senão hash estável do `user_id`
3. insere em `gift_events` com `msg_id` **único** (deduplicação no banco)
4. soma força × quantidade na rodada ativa e nos totais diários
5. calcula o vencedor quando `|azul − vermelho| ≥ win_threshold`

### Corda
Deslocamento normalizado `norm = clamp((azul − vermelho) / limite, -1, 1)`. A cena usa um sistema massa-mola (`tVel`, amortecimento, `tTarget`) — a corda nunca "teleporta", ela puxa com inércia. A intensidade da animação dos personagens vem da fração de força de cada time, então mais força = passos mais rápidos, inclinação maior, aura mais forte.

### Personagens
5 por time, com estilos que alteram a animação:

| Slot | AZUL | VERMELHO | Estilo |
|---|---|---|---|
| 1 | NIX | RIVA | `sprinter` — passada mais rápida |
| 2 | TORK | DARO | `brawler` |
| 3 | BRUNA | SOFI | `tactician` |
| 4 | KAEL | GROM | `tank` — mais firme |
| 5 | ANCHOR-1 | ANCHOR-2 | `giant` — mais lento e pesado |

Comemoração na vitória, colapso na derrota, respiração ofegante quando perde terreno.

---

## 🎁 Presentes e força (padrões)

| Presente | ID | Tier | Força | Habilidade |
|---|---|---|---|---|
| 🌹 Rosa | `rose` | basic | 12 | — |
| ❤️ Coração | `heart` | intermediate | 45 | — |
| 🫰 Coraçãozinho | `finger_heart` | basic | 25 | — |
| 🍦 Sorvete | `ice_cream` | basic | 20 | — |
| 🫶 Mãos de Coração | `hand_hearts` | intermediate | 60 | — |
| 🐕 Corgi | `corgi` | special | 180 | — |
| 🦁 Leão | `lion` | special | 260 | `surge` |
| 👑 Drama Queen | `drama_queen` | special | 320 | `shield` |
| 🎮 GG | `gg` | intermediate | 55 | — |
| 🌌 Galáxia | `galaxy` | rare | 600 | `freeze` |
| 🌠 Universo | `universe` | rare | 1200 | `quake` |

Todos editáveis no painel → **Presentes & Força**. Presentes não cadastrados entram em **Presentes não mapeados** com força padrão de 10 — cadastre o `giftId` real para controlar o valor.

Força individual do personagem (`strength`) multiplica a contribuição visual daquele slot.

---

## 📡 Conectar o TikTok LIVE (passo obrigatório)

O bridge é o único ponto que fala com o TikTok. Ele **não simula presentes**: sem `TIKTOK_USERNAME` válido e uma live ativa, nenhum evento real entra.

```bash
cd bridge
cp .env.example .env
# edite o .env:
#   TIKTOK_USERNAME   -> @ da conta ao vivo, SEM o @
#   SUPABASE_SERVICE_KEY -> chave service_role do projeto
npm install
npm start
```

O que você precisa fornecer:

| Variável | Onde obter |
|---|---|
| `TIKTOK_USERNAME` | o @ da conta que está transmitindo (ex.: `minhalive`) |
| `SUPABASE_SERVICE_KEY` | Supabase → Project Settings → API → `service_role` |
| `TIKTOK_SESSIONID` (opcional) | cookie de sessão do TikTok, evita novo login |

Saída esperada ao conectar:

```
[2026-…] ✔ Conectado!
[2026-…]   sala: <título da live>
[2026-…] +45 força → 🔵 AZUL | fulano enviou 1× Coração | placar 120 × 80
```

### Combos e duplicação
O TikTok reenvia a mesma mensagem com `repeatCount` acumulado enquanto o espectador segura o botão. O bridge credita **apenas o delta** (`repeatCount − já creditado`) e mantém o mapa de combos com TTL de 60 s. Além disso, `gift_events.msg_id` é `UNIQUE` no banco: mesmo que dois processos rodem, o segundo insert é descartado e o RPC devolve `{ duplicate: true }`.

---

## 🛠️ Painel administrativo

`admin.html` — autenticado por senha (hash SHA-256 com salt no banco; a tabela `admin_secrets` não tem policy de leitura pública).

| Aba | O que faz |
|---|---|
| **Controle** | placar ao vivo, barra de disputa, nova rodada, zerar placar, pausar, vitória forçada, disparo de presente **de teste** (`source=test`) |
| **Presentes & Força** | edita emoji, nome, tier, força, time fixo, habilidade, ativo; criar/remover; lista de não mapeados |
| **Personagens** | nome, estilo, multiplicador de força e ativo — 5 por time |
| **TikTok LIVE** | status real do bridge, último evento real, contagem do dia, passo a passo de conexão |
| **Histórico** | rodadas encerradas com placar, vencedor e MVP |
| **Ranking Diário** | pódio + tabela completa do dia (America/Sao_Paulo) |
| **Configurações** | duração, limite de vitória, intervalo, escala da corda, nomes das equipes, auto-rodada, pausa, troca de senha |

> Os botões de teste geram eventos marcados como `source=test` e o botão **Limpar testes de hoje** remove apenas esses. Nada de presente real é inventado.

---

## 🗄️ Modelo de dados

Sem arquivos `.sql` — o schema foi aplicado via **Supabase Management API** (`POST /v1/projects/{ref}/database/query`).

| Tabela | Função |
|---|---|
| `game_config` | duração, limite, auto-restart, pausa, nomes, escala da corda |
| `admin_secrets` | salt + hash da senha (RLS sem policy pública) |
| `gifts` | catálogo de presentes: força, tier, time, habilidade |
| `characters` | 10 personagens (5 azul + 5 vermelho) |
| `rounds` | rodadas, placar, vencedor, MVP, timestamps |
| `gift_events` | eventos brutos, `msg_id UNIQUE`, dia em SP, `source` |
| `daily_scores` | ranking por espectador/dia (PK `day+user_id`) |
| `unmapped_gifts` | giftIds desconhecidos vindos do TikTok |

### Funções
- `process_gift(jsonb)` — `security definer`; única escrita de evento; dedup + pontuação + vitória + ranking
- `ensure_round()` — cria a próxima rodada respeitando `auto_restart_sec`; pública e idempotente (usada pelo polling da arena)
- `admin_login(text)` / `admin_action(text, text, jsonb)` — todas as ações do painel validam a senha no banco

### Realtime
`gift_events`, `rounds`, `game_config`, `daily_scores` estão na publicação `supabase_realtime`. A arena escuta inserts e atualiza corda, placar, últimos 5 e top 3 sem recarregar.

---

## 🚀 Rodar local

```bash
# qualquer servidor estático na raiz do projeto
npx serve .
# ou
python3 -m http.server 8080
```

Abrir `http://localhost:8080/index.html`. É necessário HTTP (módulos ES + importmap).

---

## ⚠️ Segurança

- No repositório existe **apenas** a chave `anon` (pública por design) e a URL do projeto.
- A `service_role` fica só no `bridge/.env` (ignorado pelo git).
- As tabelas têm RLS ativa com policy de `SELECT` público; nenhuma escrita pública direta — tudo passa pelas funções `security definer`.
- Tokens usados no provisionamento **não foram commitados**. Recomendado revogá-los/rotacioná-los após o setup.

---

## 🧩 O que ainda precisa ser conectado

1. `TIKTOK_USERNAME` — sem isso, zero presentes reais.
2. `SUPABASE_SERVICE_KEY` no `bridge/.env`.
3. Opcional: `TIKTOK_SESSIONID` para reaproveitar sessão.
4. Apontar o OBS para a URL do Pages em 1080×1920.
