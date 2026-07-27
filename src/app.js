import {
  ALL_CARDS,
  CARD_BY_KEY,
  CATEGORIES,
  MARKS,
  OUTCOMES,
  PLAYER_COLORS,
  cardKey,
  createGame,
  createPlayers,
  getCardName,
  makeId,
  normalizeGame,
  recommendedHandSizes,
} from './data.js'
import { analyzeGame, scoreSuggestion, validateTurn } from './engine.js'
import { clearAllData, exportState, importStateText, loadState, saveState } from './storage.js'

const app = document.querySelector('#app')
let state = loadState()
const undoStack = []
const redoStack = []

const ui = {
  modal: null,
  toast: null,
  setupPlayers: [],
  setupHand: new Set(),
  recordDraft: null,
  sheetFilter: 'all',
  sheetStatusFilter: 'all',
  probabilityFilter: 'all',
  sheetQuery: '',
}

const escapeHtml = (value = '') => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;')

const normalizeText = (value = '') => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

const activeGame = () => state.games.find((game) => game.id === state.activeGameId) || state.games[0]

function save() {
  saveState(state)
}

function snapshot() {
  undoStack.push(JSON.stringify(state))
  if (undoStack.length > 40) undoStack.shift()
  redoStack.length = 0
}

function mutateGame(mutator, options = {}) {
  if (options.snapshot !== false) snapshot()
  const index = state.games.findIndex((game) => game.id === state.activeGameId)
  if (index < 0) return
  const copy = structuredClone(state.games[index])
  mutator(copy)
  copy.updatedAt = new Date().toISOString()
  state.games[index] = normalizeGame(copy)
  save()
  applyTheme()
  render(options.preserveScroll !== false)
}

function setToast(message, type = 'success') {
  ui.toast = { id: makeId(), message, type }
  render(true)
  const toastId = ui.toast.id
  window.setTimeout(() => {
    if (ui.toast?.id === toastId) {
      ui.toast = null
      render(true)
    }
  }, 3500)
}

function haptic(pattern = 12) {
  const game = activeGame()
  if (game.settings.haptics && navigator.vibrate) navigator.vibrate(pattern)
}

function applyTheme() {
  const game = activeGame()
  document.documentElement.dataset.theme = game.settings.theme || 'dark'
  document.documentElement.classList.toggle('reduce-motion', !game.settings.animations)
  document.documentElement.classList.toggle('smart-assistant-off', game.settings.smartAssistant === false)
}

function getAnalysis() {
  return analyzeGame(activeGame())
}

function defaultDraft(actorId = null) {
  const game = activeGame()
  const analysis = analyzeGame(game)
  const actor = actorId || game.players.find((player) => player.isMe)?.id || game.players[0]?.id || ''
  return {
    actorId: actor,
    suspect: analysis.recommendation.suspects?.name || CATEGORIES[0].items[0],
    weapon: analysis.recommendation.weapons?.name || CATEGORIES[1].items[0],
    room: game.currentRoom || analysis.recommendation.rooms?.name || CATEGORIES[2].items[0],
    outcome: 'unknown',
    responderId: '',
    exactCardKey: '',
    note: '',
  }
}

function ensureDraft() {
  const game = activeGame()
  if (!ui.recordDraft || !game.players.some((player) => player.id === ui.recordDraft.actorId)) {
    ui.recordDraft = defaultDraft()
  }
}

function openSetup() {
  const game = activeGame()
  ui.setupPlayers = structuredClone(game.players)
  ui.setupHand = new Set(game.players.find((player) => player.isMe)?.knownCards || [])
  ui.modal = 'setup'
  render(false)
}

function closeModal() {
  ui.modal = null
  syncScrollLock()
  render(true)
}

function syncScrollLock() {
  document.body.classList.toggle('modal-open', Boolean(ui.modal))
}

function playerName(id) {
  return activeGame().players.find((player) => player.id === id)?.name || 'Jugador desconocido'
}

function percentage(key, analysis) {
  return Math.round((analysis.probabilities[key] || 0) * 10) / 10
}

function cardState(card, game, analysis) {
  const ownerId = analysis.ownerByCard[card.key]
  const me = game.players.find((player) => player.isMe)
  if (ownerId && me?.id === ownerId) {
    return { label: 'Tu carta · descartada automáticamente', className: 'self-owned', symbol: '×', source: analysis.ownerSourceByCard[card.key] }
  }
  if (ownerId) return { label: `La tiene ${playerName(ownerId)} · descartada`, className: 'owned', symbol: '×', source: analysis.ownerSourceByCard[card.key] }
  if (analysis.envelopeConfirmed.includes(card.key)) return { label: 'Confirmada en el sobre', className: 'confirmed', symbol: '✓', source: 'Deducción del sobre' }
  if (analysis.logicalExcluded?.includes(card.key)) return { label: 'Fuera del sobre por categoría resuelta', className: 'inferred', symbol: '×', source: 'Deducción automática' }
  const mark = game.marks[card.key]
  if (mark === 'excluded') return { label: 'Descartada manualmente', className: 'excluded', symbol: '×', source: 'Marca manual' }
  if (mark === 'possible') return { label: 'Posible candidata', className: 'possible', symbol: '?', source: 'Marca manual' }
  return { label: 'Sin resolver', className: 'unknown', symbol: '·', source: '' }
}

function topbarTemplate(game) {
  return `
    <header class="topbar">
      <button class="brand" data-action="go-tab" data-tab="dashboard" aria-label="Ir al inicio">
        <span class="brand__icon">🔎</span>
        <span class="brand__text"><strong>Clue Notes</strong><small>Detective inteligente V14</small></span>
      </button>
      <label class="game-switcher">
        <span class="sr-only">Investigación activa</span>
        <select data-action="switch-game">
          ${state.games.map((item) => `<option value="${item.id}" ${item.id === game.id ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join('')}
        </select>
      </label>
      <div class="topbar__actions">
        <button class="icon-button" data-action="undo" aria-label="Deshacer" title="Deshacer" ${undoStack.length ? '' : 'disabled'}>↶</button>
        <button class="icon-button" data-action="redo" aria-label="Rehacer" title="Rehacer" ${redoStack.length ? '' : 'disabled'}>↷</button>
        <button class="icon-button" data-action="new-game" aria-label="Nueva investigación" title="Nueva investigación">＋</button>
        <button class="icon-button" data-action="open-settings" aria-label="Ajustes" title="Ajustes">⚙</button>
      </div>
    </header>
  `
}

const navItems = [
  ['dashboard', '⌂', 'Inicio'],
  ['sheet', '▦', 'Hoja'],
  ['record', '＋', 'Turno'],
  ['players', '♟', 'Jugadores'],
  ['analysis', '◎', 'Análisis'],
  ['history', '≡', 'Historial'],
]

function navTemplate(game, mobile = false) {
  return `
    <nav class="${mobile ? 'mobile-nav' : 'desktop-nav'}" aria-label="Navegación principal">
      ${navItems.map(([id, icon, label]) => `
        <button data-action="go-tab" data-tab="${id}" class="${game.activeTab === id ? 'active' : ''}" aria-current="${game.activeTab === id ? 'page' : 'false'}">
          <span>${icon}</span><small>${label}</small>
        </button>
      `).join('')}
    </nav>
  `
}

function heroTemplate(game, analysis) {
  const confidence = analysis.envelopeConfirmed.length
  const healthLabel = analysis.caseHealth >= 90 ? 'Caso consistente' : analysis.caseHealth >= 70 ? 'Revisión recomendada' : 'Hay datos por corregir'
  return `
    <section class="case-hero case-hero--v14">
      <div class="hero-glow hero-glow--one"></div><div class="hero-glow hero-glow--two"></div>
      <div class="case-hero__copy">
        <div class="hero-kicker"><span class="live-dot"></span> EXPEDIENTE ACTIVO · ${game.turns.length} TURNOS</div>
        <h1>${escapeHtml(game.name)}</h1>
        <p>Un asistente de deducción que cruza manos, turnos, respuestas y negaciones para decirte qué preguntar y por qué.</p>
        <div class="hero-actions">
          <button class="button button--primary button--shine" data-action="go-tab" data-tab="record">＋ Registrar turno</button>
          <button class="button button--ghost" data-action="use-recommendation">⚡ Usar mejor pregunta</button>
          <button class="button button--ghost" data-action="open-setup">Configurar mesa</button>
        </div>
        <div class="hero-health"><span class="hero-health__dot hero-health__dot--${analysis.caseHealth >= 90 ? 'good' : analysis.caseHealth >= 70 ? 'warn' : 'bad'}"></span><strong>${healthLabel}</strong><small>Salud de datos ${analysis.caseHealth}%</small></div>
      </div>
      <div class="case-hero__visual" aria-label="Inteligencia del caso ${analysis.intelligenceScore}%">
        <div class="progress-orbit intelligence-orbit" style="--progress:${analysis.intelligenceScore * 3.6}deg">
          <strong>${analysis.intelligenceScore}</strong><span>nivel detective</span>
        </div>
        <small class="orbit-caption">La puntuación aumenta con evidencia útil y consistente.</small>
      </div>
      <div class="case-hero__metrics">
        <div><strong>${analysis.progress}%</strong><span>mapa resuelto</span></div>
        <div><strong>${analysis.resolvedCount}</strong><span>cartas descartadas o ubicadas</span></div>
        <div><strong>${confidence}/3</strong><span>sobre confirmado</span></div>
        <div><strong>${analysis.unresolvedGroups}</strong><span>respuestas abiertas</span></div>
      </div>
    </section>
  `
}

function recommendationTemplate(analysis) {
  const averageInfo = Math.round(CATEGORIES.reduce((sum, category) => sum + (analysis.recommendationDetails[category.id]?.information || 0), 0) / CATEGORIES.length)
  return `
    <section class="panel recommendation-panel recommendation-panel--v14">
      <div class="section-heading">
        <div><span class="eyebrow">PREGUNTA ÓPTIMA</span><h2>Máxima información por turno</h2><p>El motor mezcla probabilidad del sobre, propietarios posibles y pistas todavía abiertas.</p></div>
        <div class="info-score"><strong>${averageInfo}</strong><span>potencial informativo</span></div>
      </div>
      <div class="recommendation-grid">
        ${CATEGORIES.map((category) => {
          const card = analysis.recommendation[category.id]
          const details = analysis.recommendationDetails[category.id]
          const pct = card ? percentage(card.key, analysis) : 0
          return `<article class="recommendation-card recommendation-card--smart" style="--accent:${category.color}">
            <div class="recommendation-card__header"><span class="recommendation-card__icon">${category.icon}</span><span class="smart-rank">INFO ${details?.information || 0}</span></div>
            <small>${category.singular}</small>
            <strong>${escapeHtml(card?.name || 'Sin opción')}</strong>
            <div class="dual-meter"><span style="width:${Math.min(100, details?.information || 0)}%"></span></div>
            <em>${escapeHtml(details?.reason || 'Candidato activo')} · ${pct}% sobre</em>
          </article>`
        }).join('')}
      </div>
      <div class="recommendation-footer">
        <p><span>✦</span> Esta combinación busca descubrir una carta o reducir varios candidatos a la vez.</p>
        <button class="button button--primary" data-action="use-recommendation">Usar esta pregunta</button>
      </div>
    </section>
  `
}

function dashboardTemplate(game, analysis) {
  const recent = [...game.turns].slice(-4).reverse()
  const insightButton = (insight) => insight.action === 'setup'
    ? '<button class="text-button" data-action="open-setup">Resolver ahora →</button>'
    : `<button class="text-button" data-action="go-tab" data-tab="${insight.tab || 'analysis'}">Abrir →</button>`
  return `
    <section class="smart-command-center panel">
      <div class="section-heading section-heading--wrap">
        <div><span class="eyebrow">ASISTENTE DEL CASO</span><h2>Qué necesita tu investigación ahora</h2><p>Prioridades calculadas en tiempo real según la calidad y utilidad de tus pistas.</p></div>
        <div class="case-health-card"><span>salud del caso</span><strong>${analysis.caseHealth}%</strong><div><i style="width:${analysis.caseHealth}%"></i></div></div>
      </div>
      <div class="insight-grid">
        ${analysis.insights.map((insight, index) => `<article class="insight-card insight-card--${insight.tone}">
          <div class="insight-card__index">${String(index + 1).padStart(2, '0')}</div>
          <span class="insight-card__icon">${insight.icon}</span>
          <div><strong>${escapeHtml(insight.title)}</strong><p>${escapeHtml(insight.text)}</p>${insightButton(insight)}</div>
        </article>`).join('')}
      </div>
    </section>
    <div class="dashboard-grid dashboard-grid--v14">
      ${recommendationTemplate(analysis)}
      <section class="panel quick-panel quick-panel--v14">
        <div class="section-heading"><div><span class="eyebrow">CENTRO DE ACCIONES</span><h2>Continúa sin perder tiempo</h2></div></div>
        <div class="quick-grid">
          <button data-action="go-tab" data-tab="sheet"><span>▦</span><strong>Explorar hoja</strong><small>Busca, filtra y asigna cartas</small><b>${analysis.unresolvedCount} activas</b></button>
          <button data-action="go-tab" data-tab="analysis"><span>◎</span><strong>Mapa inteligente</strong><small>Probabilidades y certeza</small><b>${analysis.progress}% resuelto</b></button>
          <button data-action="open-setup"><span>♟</span><strong>Editar mesa</strong><small>Jugadores y mano inicial</small><b>${game.players.length} jugadores</b></button>
          <button data-action="export"><span>⇩</span><strong>Crear respaldo</strong><small>Protege toda la partida</small><b>JSON seguro</b></button>
        </div>
      </section>
    </div>
    ${analysis.contradictions.length ? `
      <section class="panel warning-panel">
        <div class="section-heading"><div><span class="eyebrow">REVISIÓN NECESARIA</span><h2>Detecté ${analysis.contradictions.length} contradicción${analysis.contradictions.length === 1 ? '' : 'es'}</h2></div><button class="button button--small" data-action="go-tab" data-tab="analysis">Revisar análisis</button></div>
        <ul>${analysis.contradictions.map((text) => `<li>${escapeHtml(text)}</li>`).join('')}</ul>
      </section>
    ` : ''}
    <div class="dashboard-grid dashboard-grid--lower">
      <section class="panel">
        <div class="section-heading"><div><span class="eyebrow">ACTIVIDAD RECIENTE</span><h2>Últimos movimientos</h2></div><button class="text-button" data-action="go-tab" data-tab="history">Ver todos</button></div>
        ${recent.length ? `<div class="timeline">${recent.map(turnTemplate).join('')}</div>` : emptyTemplate('Todavía no hay turnos', 'Registra la primera sugerencia para comenzar a cruzar evidencia.')}
      </section>
      <section class="panel notes-panel notes-panel--v14">
        <div class="section-heading"><div><span class="eyebrow">MEMORIA DEL DETECTIVE</span><h2>Notas del caso</h2></div><span class="autosave-badge">● autoguardado</span></div>
        <textarea data-action="notes" rows="9" placeholder="Comportamientos, dudas, patrones o detalles que quieras recordar…">${escapeHtml(game.notes)}</textarea>
        <small>Se guarda automáticamente en este dispositivo.</small>
      </section>
    </div>
  `
}

function sheetStatusMatches(card, game, analysis) {
  const ownerId = analysis.ownerByCard[card.key]
  const me = game.players.find((player) => player.isMe)
  const queryMatches = !ui.sheetQuery || normalizeText(`${card.name} ${card.categoryLabel}`).includes(normalizeText(ui.sheetQuery))
  if (!queryMatches) return false
  const status = ui.sheetStatusFilter
  if (status === 'all') return true
  if (status === 'mine') return ownerId === me?.id
  if (status === 'discarded') return Boolean(ownerId) || game.marks[card.key] === 'excluded' || analysis.logicalExcluded?.includes(card.key)
  if (status === 'envelope') return analysis.envelopeConfirmed.includes(card.key)
  if (status === 'unresolved') {
    return !ownerId
      && !analysis.envelopeConfirmed.includes(card.key)
      && game.marks[card.key] !== 'excluded'
      && !analysis.logicalExcluded?.includes(card.key)
  }
  return true
}

function sheetTemplate(game, analysis) {
  const me = game.players.find((player) => player.isMe)
  const myCards = ALL_CARDS.filter((card) => analysis.ownerByCard[card.key] === me?.id)
  const discardedCount = analysis.discardedCards.length
  const statusFilters = [
    ['all', 'Todas'],
    ['unresolved', 'Activas'],
    ['mine', 'Mis cartas'],
    ['discarded', 'Descartadas'],
    ['envelope', 'Sobre'],
  ]

  return `
    <section class="panel page-panel">
      <div class="section-heading section-heading--wrap">
        <div><span class="eyebrow">HOJA DE DEDUCCIÓN INTELIGENTE</span><h2>Las 21 cartas</h2><p>Toda carta asignada a una mano se descarta automáticamente del sobre. Tus cartas quedan resaltadas y protegidas contra marcas contradictorias.</p></div>
      </div>

      <div class="sheet-summary" aria-label="Resumen de la hoja">
        <article><span>🖐️</span><div><strong>${myCards.length}/${me?.cardCount || 0}</strong><small>cartas en tu mano</small></div></article>
        <article><span>×</span><div><strong>${discardedCount}</strong><small>descartadas automáticamente</small></div></article>
        <article><span>?</span><div><strong>${analysis.unresolvedCount}</strong><small>cartas por resolver</small></div></article>
        <article><span>✉️</span><div><strong>${analysis.envelopeConfirmed.length}/3</strong><small>confirmadas en el sobre</small></div></article>
      </div>

      <section class="my-hand-panel">
        <div class="my-hand-panel__heading">
          <div><span class="eyebrow">TU MANO</span><h3>Descartadas desde el inicio</h3></div>
          <button class="button button--small button--ghost" data-action="open-setup">Editar mi mano</button>
        </div>
        <div class="my-hand-chips">
          ${myCards.length
            ? myCards.map((card) => `<span style="--chip:${card.color}"><b>${card.categoryIcon}</b>${escapeHtml(card.name)}<em>× descartada</em></span>`).join('')
            : '<p class="inline-warning">Todavía no has registrado tus cartas. Configura tu mano para que la deducción sea precisa.</p>'}
        </div>
      </section>

      <div class="sheet-search-bar">
        <label><span>⌕</span><input data-action="sheet-search" type="search" value="${escapeHtml(ui.sheetQuery)}" placeholder="Buscar carta por nombre o categoría…" autocomplete="off" /></label>
        <div><strong>${ALL_CARDS.filter((card) => (ui.sheetFilter === 'all' || ui.sheetFilter === card.categoryId) && sheetStatusMatches(card, game, analysis)).length}</strong><small>resultados visibles</small></div>
      </div>

      <div class="sheet-toolbar">
        <div>
          <small>FILTRAR POR CATEGORÍA</small>
          <div class="filter-pills" role="group" aria-label="Filtrar categorías">
            ${['all', ...CATEGORIES.map((category) => category.id)].map((id) => `<button data-action="sheet-filter" data-filter="${id}" class="${ui.sheetFilter === id ? 'active' : ''}">${id === 'all' ? 'Todas' : CATEGORIES.find((category) => category.id === id).label}</button>`).join('')}
          </div>
        </div>
        <div>
          <small>FILTRAR POR ESTADO</small>
          <div class="filter-pills filter-pills--status" role="group" aria-label="Filtrar estados">
            ${statusFilters.map(([id, label]) => `<button data-action="sheet-status-filter" data-filter="${id}" class="${ui.sheetStatusFilter === id ? 'active' : ''}">${label}</button>`).join('')}
          </div>
        </div>
      </div>

      <div class="legend">
        <span><b class="dot dot--unknown"></b>Sin resolver</span><span><b class="dot dot--possible"></b>Posible</span><span><b class="dot dot--mine"></b>Tu carta</span><span><b class="dot dot--owned"></b>Otra mano</span><span><b class="dot dot--confirmed"></b>Sobre</span>
      </div>
      <div class="category-stack">
        ${CATEGORIES.filter((category) => ui.sheetFilter === 'all' || ui.sheetFilter === category.id).map((category) => {
          const visibleCards = category.items
            .map((name) => CARD_BY_KEY[cardKey(category.id, name)])
            .filter((card) => sheetStatusMatches(card, game, analysis))
          if (!visibleCards.length) return ''
          return `
            <section class="card-category" style="--accent:${category.color}">
              <header><span>${category.icon}</span><div><h3>${category.label}</h3><small>${visibleCards.length} de ${category.items.length} visibles</small></div></header>
              <div class="deduction-grid ${game.settings.compactCards ? 'deduction-grid--compact' : ''}">
                ${visibleCards.map((card) => deductionCardTemplate(card, game, analysis)).join('')}
              </div>
            </section>
          `
        }).join('') || emptyTemplate('No hay cartas con este filtro', 'Cambia la categoría o el estado para volver a mostrar cartas.')}
      </div>
    </section>
  `
}

function deductionCardTemplate(card, game, analysis) {
  const stateInfo = cardState(card, game, analysis)
  const mark = game.marks[card.key] || 'unknown'
  const ownerId = analysis.ownerByCard[card.key] || ''
  const me = game.players.find((player) => player.isMe)
  const isMine = ownerId === me?.id
  const isOwned = Boolean(ownerId)
  const pct = percentage(card.key, analysis)
  const info = analysis.informationValue?.[card.key] || 0
  const possibleOwners = (analysis.possibleOwnersByCard?.[card.key] || []).map((id) => playerName(id))
  const canToggleMine = !ownerId || (isMine && analysis.ownerSourceByCard[card.key] === 'Carta conocida')
  return `
    <article class="deduction-card deduction-card--${stateInfo.className}" style="--card-accent:${card.color}">
      ${isMine ? '<span class="auto-ribbon">TU CARTA</span>' : ''}
      <div class="deduction-card__top">
        <span class="status-symbol">${stateInfo.symbol}</span>
        <div><strong>${escapeHtml(card.name)}</strong><small>${escapeHtml(stateInfo.label)}</small></div>
        <span class="probability-badge">${isOwned || analysis.logicalExcluded?.includes(card.key) ? '0%' : `${pct}%`}</span>
      </div>
      <div class="probability-line"><span style="width:${isOwned ? 0 : Math.min(100, pct)}%"></span></div>

      ${game.settings.showCardHints ? `<div class="card-intel-row">
        <span><b>${info}</b> info</span>
        <span><b>${possibleOwners.length}</b> manos posibles</span>
        ${stateInfo.source ? `<span title="Origen de la deducción"><b>✦</b> ${escapeHtml(stateInfo.source)}</span>` : ''}
      </div>` : ''}

      ${isOwned ? `
        <div class="auto-discard-note ${isMine ? 'auto-discard-note--mine' : ''}">
          <span>×</span>
          <div><strong>Descartada automáticamente</strong><small>${isMine ? 'Está registrada en tu mano y no puede estar en el sobre.' : `Pertenece a ${escapeHtml(playerName(ownerId))}.`}</small></div>
        </div>
      ` : analysis.logicalExcluded?.includes(card.key) ? `
        <div class="auto-discard-note auto-discard-note--inferred"><span>✦</span><div><strong>Descarte lógico</strong><small>Otra carta de esta categoría ya está confirmada en el sobre.</small></div></div>
      ` : ''}

      <div class="deduction-card__controls ${isOwned ? 'deduction-card__controls--owned' : ''}">
        ${isOwned ? '' : `<label><span>Marca manual</span><select data-action="set-mark" data-card="${escapeHtml(card.key)}">
          ${Object.entries(MARKS).map(([id, meta]) => `<option value="${id}" ${mark === id ? 'selected' : ''}>${meta.symbol} ${meta.label}</option>`).join('')}
        </select></label>`}
        <label><span>Propietario</span><select data-action="set-owner" data-card="${escapeHtml(card.key)}">
          <option value="">Sin asignar</option>
          ${game.players.map((player) => `<option value="${player.id}" ${ownerId === player.id ? 'selected' : ''}>${player.isMe ? 'Yo · mi mano' : escapeHtml(player.name)}</option>`).join('')}
        </select></label>
      </div>
      ${canToggleMine ? `<button type="button" class="quick-own-button ${isMine ? 'active' : ''}" data-action="toggle-my-card" data-card="${escapeHtml(card.key)}">${isMine ? '− Quitar de mi mano' : '＋ Esta carta la tengo yo'}</button>` : ''}
    </article>
  `
}

function recordTemplate(game, analysis) {
  ensureDraft()
  const draft = ui.recordDraft
  const trio = [
    cardKey('suspects', draft.suspect),
    cardKey('weapons', draft.weapon),
    cardKey('rooms', draft.room),
  ]
  const me = game.players.find((player) => player.isMe)
  const exactChoices = draft.outcome === 'self-showed'
    ? trio.filter((key) => me?.knownCards.includes(key))
    : trio
  const quality = scoreSuggestion(game, draft, analysis)

  return `
    <section class="panel recorder-panel recorder-panel--v14">
      <div class="section-heading section-heading--wrap"><div><span class="eyebrow">NUEVA EVIDENCIA</span><h2>Registrar turno</h2><p>Reproduce exactamente lo que ocurrió. El asistente evalúa la calidad de la pregunta antes de guardarla.</p></div><button class="button button--ghost button--small" data-action="reset-recommendation">⚡ Usar pregunta óptima</button></div>

      <div class="question-quality question-quality--${quality.tone}">
        <div class="question-quality__score" style="--score:${quality.score * 3.6}deg"><strong>${quality.score}</strong><span>/100</span></div>
        <div><span class="eyebrow">CALIDAD DE LA PREGUNTA</span><h3>${quality.label}</h3><p>${escapeHtml(quality.reasons[0] || 'Selecciona las tres cartas para evaluar la pregunta.')}</p></div>
        <div class="quality-cards">${trio.map((key) => `<span><b>${CARD_BY_KEY[key]?.categoryIcon || '🃏'}</b><small>${analysis.informationValue?.[key] || 0} info</small></span>`).join('')}</div>
      </div>

      <form id="turn-form" class="turn-form">
        <fieldset class="form-section">
          <legend><span>1</span> ¿Quién hizo la sugerencia?</legend>
          <div class="actor-strip">
            ${game.players.map((player) => `<button type="button" data-action="select-actor" data-player="${player.id}" class="actor-chip ${draft.actorId === player.id ? 'active' : ''}" style="--player:${player.color}"><i></i><span><strong>${escapeHtml(player.name)}</strong><small>${player.isMe ? 'Tu turno' : 'Turno ajeno'}</small></span></button>`).join('')}
          </div>
        </fieldset>

        <fieldset class="form-section">
          <legend><span>2</span> ¿Cuál fue la sugerencia?</legend>
          <div class="suggestion-grid">
            ${CATEGORIES.map((category) => {
              const field = category.id === 'suspects' ? 'suspect' : category.id === 'weapons' ? 'weapon' : 'room'
              return `<label class="smart-select"><span>${category.icon} ${category.singular}</span><select data-action="draft-field" data-field="${field}">
                ${category.items.map((name) => {
                  const key = cardKey(category.id, name)
                  const owner = analysis.ownerByCard[key]
                  const suffix = owner
                    ? ` · × ${playerName(owner)}`
                    : analysis.logicalExcluded?.includes(key)
                      ? ' · × resuelta'
                      : ` · ${percentage(key, analysis)}% · info ${analysis.informationValue?.[key] || 0}`
                  return `<option value="${escapeHtml(name)}" ${draft[field] === name ? 'selected' : ''}>${escapeHtml(name + suffix)}</option>`
                }).join('')}
              </select></label>`
            }).join('')}
          </div>
          <div class="smart-combination-note"><span>✦</span><p>${escapeHtml(quality.reasons[1] || 'La puntuación se actualiza al cambiar cualquier carta.')}</p></div>
        </fieldset>

        <fieldset class="form-section">
          <legend><span>3</span> ¿Qué ocurrió?</legend>
          <div class="outcome-grid">
            ${OUTCOMES.map((outcome) => `<button type="button" data-action="select-outcome" data-outcome="${outcome.id}" class="outcome-card ${draft.outcome === outcome.id ? 'active' : ''}"><span>${outcome.icon}</span><strong>${outcome.label}</strong></button>`).join('')}
          </div>
        </fieldset>

        ${['responded', 'exact'].includes(draft.outcome) ? `
          <fieldset class="form-section form-section--nested">
            <legend><span>4</span> ¿Quién respondió?</legend>
            <div class="responder-grid">
              ${game.players.filter((player) => player.id !== draft.actorId).map((player) => {
                const intel = analysis.playerIntel.find((item) => item.playerId === player.id)
                return `<button type="button" data-action="select-responder" data-player="${player.id}" class="responder-card ${draft.responderId === player.id ? 'active' : ''}" style="--player:${player.color}"><i></i><span><strong>${escapeHtml(player.name)}</strong><small>${intel?.remaining || 0} cartas por descubrir</small></span></button>`
              }).join('')}
            </div>
          </fieldset>
        ` : ''}

        ${['exact', 'self-showed'].includes(draft.outcome) ? `
          <fieldset class="form-section form-section--nested">
            <legend><span>${draft.outcome === 'self-showed' ? '4' : '5'}</span> ¿Cuál fue la carta?</legend>
            <div class="exact-card-grid">
              ${exactChoices.length ? exactChoices.map((key) => `<button type="button" data-action="select-exact" data-card="${escapeHtml(key)}" class="exact-card ${draft.exactCardKey === key ? 'active' : ''}"><span>${CARD_BY_KEY[key]?.categoryIcon || '🃏'}</span><strong>${escapeHtml(getCardName(key))}</strong></button>`).join('') : '<p class="inline-warning">Ninguna de las tres cartas está registrada en tu mano. Corrige tu mano desde Configurar mesa.</p>'}
            </div>
          </fieldset>
        ` : ''}

        <fieldset class="form-section">
          <legend><span>＋</span> Nota opcional</legend>
          <textarea data-action="draft-field" data-field="note" rows="3" placeholder="Ejemplo: dudó antes de mostrar la carta…">${escapeHtml(draft.note)}</textarea>
        </fieldset>

        <div class="save-turn-bar save-turn-bar--v14">
          <div><strong>${quality.score >= 65 ? 'Pregunta lista para guardar' : 'Puedes guardarla o mejorarla'}</strong><small>La pista se cruzará inmediatamente con toda la investigación.</small></div>
          <button type="submit" class="button button--primary button--large">Guardar turno y analizar</button>
        </div>
      </form>
    </section>
  `
}

function playersTemplate(game, analysis) {
  return `
    <section class="panel page-panel">
      <div class="section-heading section-heading--wrap">
        <div><span class="eyebrow">MAPA DE PROPIETARIOS</span><h2>Jugadores y manos conocidas</h2><p>La app usa el tamaño de cada mano para deducir cartas automáticamente cuando ya no quedan alternativas.</p></div>
        <button class="button button--primary" data-action="open-setup">Editar mesa</button>
      </div>
      <div class="players-grid players-grid--intel">
        ${game.players.map((player, index) => {
          const known = ALL_CARDS.filter((card) => analysis.ownerByCard[card.key] === player.id)
          const intel = analysis.playerIntel.find((item) => item.playerId === player.id)
          return `<article class="player-card player-card--intel" style="--player:${player.color}">
            <header><span class="player-avatar">${player.name.trim().slice(0, 1).toUpperCase()}</span><div><small>POSICIÓN ${index + 1}</small><h3>${escapeHtml(player.name)}</h3></div>${player.isMe ? '<b>TÚ</b>' : ''}</header>
            <div class="player-completion"><div><i style="width:${intel?.completion || 0}%"></i></div><span>${intel?.completion || 0}% de su mano identificada</span></div>
            <div class="player-stats"><div><strong>${known.length}</strong><span>conocidas</span></div><div><strong>${player.cardCount}</strong><span>en su mano</span></div><div><strong>${intel?.possible || 0}</strong><span>posibles</span></div></div>
            <div class="known-list">${known.length ? known.map((card) => `<span>${card.categoryIcon} ${escapeHtml(card.name)}</span>`).join('') : '<em>Ninguna carta identificada todavía.</em>'}</div>
            <footer><span>× ${intel?.impossible || 0} cartas imposibles</span><span>Faltan ${intel?.remaining || 0}</span></footer>
          </article>`
        }).join('')}
      </div>
    </section>
  `
}

function analysisTemplate(game, analysis) {
  const confirmedCards = analysis.envelopeConfirmed.map((key) => CARD_BY_KEY[key]).filter(Boolean)
  return `
    <section class="panel page-panel analysis-hero-panel">
      <div class="section-heading section-heading--wrap">
        <div><span class="eyebrow">LABORATORIO DE DEDUCCIÓN</span><h2>Análisis profundo del caso</h2><p>Probabilidad, certeza, propietarios posibles y calidad de la evidencia en una sola vista.</p></div>
        <div class="analysis-score analysis-score--v14"><strong>${analysis.intelligenceScore}</strong><span>nivel detective</span><small>${analysis.caseHealth}% salud de datos</small></div>
      </div>
      <div class="category-intelligence-grid">
        ${CATEGORIES.map((category) => {
          const stats = analysis.categoryStats[category.id]
          const confirmed = confirmedCards.find((card) => card.categoryId === category.id)
          const top = stats.candidates.slice(0, 2)
          return `<article style="--accent:${category.color}">
            <div class="category-intelligence__top"><span>${category.icon}</span><div><small>${category.label}</small><strong>${confirmed ? escapeHtml(confirmed.name) : `${stats.remaining} candidatos`}</strong></div><b>${stats.certainty}%</b></div>
            <div class="certainty-meter"><i style="width:${stats.certainty}%"></i></div>
            <p>${confirmed ? 'Carta confirmada en el sobre.' : top.map((item) => `${item.name} ${item.probability}%`).join(' · ')}</p>
          </article>`
        }).join('')}
      </div>
      <div class="solution-grid solution-grid--v14">
        ${CATEGORIES.map((category) => {
          const confirmed = confirmedCards.find((card) => card.categoryId === category.id)
          return `<article style="--accent:${category.color}"><span>${category.icon}</span><small>${category.singular} del sobre</small><strong>${escapeHtml(confirmed?.name || 'Sin confirmar')}</strong><em>${confirmed ? 'Confirmado por evidencia' : 'Continúa investigando'}</em></article>`
        }).join('')}
      </div>
    </section>
    ${analysis.contradictions.length ? `<section class="panel warning-panel"><div class="section-heading"><div><span class="eyebrow">CONTRADICCIONES</span><h2>Revisa estas pistas</h2></div></div><ul>${analysis.contradictions.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul></section>` : ''}
    <section class="panel page-panel">
      <div class="section-heading section-heading--wrap">
        <div><span class="eyebrow">MAPA DE CANDIDATOS</span><h2>Probabilidades e información</h2><p>“Info” mide cuánto podría enseñarte volver a incluir esa carta en una sugerencia.</p></div>
        <div class="filter-pills">${['all', ...CATEGORIES.map((category) => category.id)].map((id) => `<button data-action="probability-filter" data-filter="${id}" class="${ui.probabilityFilter === id ? 'active' : ''}">${id === 'all' ? 'Todas' : CATEGORIES.find((category) => category.id === id).label}</button>`).join('')}</div>
      </div>
      <div class="probability-categories">
        ${CATEGORIES.filter((category) => ui.probabilityFilter === 'all' || ui.probabilityFilter === category.id).map((category) => `
          <section class="probability-category probability-category--v14" style="--accent:${category.color}">
            <header><span>${category.icon}</span><div><h3>${category.label}</h3><small>${analysis.categoryStats[category.id].remaining} candidatos activos</small></div></header>
            <div class="probability-list">
              ${category.items.map((name) => {
                const key = cardKey(category.id, name)
                const pct = percentage(key, analysis)
                const info = analysis.informationValue?.[key] || 0
                const infoState = cardState(CARD_BY_KEY[key], game, analysis)
                const owners = analysis.possibleOwnersByCard?.[key]?.length || 0
                return `<article><div class="probability-row"><span><strong>${escapeHtml(name)}</strong><small>${escapeHtml(infoState.label)}</small></span><div class="probability-numbers"><b>${pct}%</b><em>${info} info</em></div></div><div class="probability-bar"><span style="width:${Math.min(100, pct)}%"></span></div><small class="owner-possibility">${owners ? `${owners} mano${owners === 1 ? '' : 's'} posible${owners === 1 ? '' : 's'}` : 'Sin propietario posible'}</small></article>`
              }).join('')}
            </div>
          </section>
        `).join('')}
      </div>
    </section>
  `
}

function historyTemplate(game) {
  const turns = [...game.turns].reverse()
  return `
    <section class="panel page-panel">
      <div class="section-heading section-heading--wrap"><div><span class="eyebrow">CRONOLOGÍA</span><h2>Historial completo</h2><p>${turns.length} turno${turns.length === 1 ? '' : 's'} registrado${turns.length === 1 ? '' : 's'}.</p></div>${turns.length ? '<button class="button button--danger" data-action="clear-history">Vaciar historial</button>' : ''}</div>
      ${turns.length ? `<div class="history-list">${turns.map((turn) => `<div class="history-item">${turnTemplate(turn)}<button class="icon-button icon-button--danger" data-action="delete-turn" data-turn="${turn.id}" aria-label="Eliminar turno">⌫</button></div>`).join('')}</div>` : emptyTemplate('Historial vacío', 'Los turnos aparecerán aquí en orden cronológico.')}
    </section>
  `
}

function turnTemplate(turn) {
  const outcome = OUTCOMES.find((item) => item.id === turn.outcome)
  const suggestion = turn.outcome === 'no-suggestion'
    ? 'No hubo sugerencia'
    : `${turn.suspect} · ${turn.weapon} · ${turn.room}`
  const detail = turn.outcome === 'exact'
    ? `${playerName(turn.responderId)} mostró ${getCardName(turn.exactCardKey)}`
    : turn.outcome === 'responded'
      ? `${playerName(turn.responderId)} mostró una carta no identificada`
      : turn.outcome === 'self-showed'
        ? `Mostraste ${getCardName(turn.exactCardKey)}`
        : outcome?.label || 'Resultado desconocido'
  return `<article class="turn-item"><span class="turn-item__icon">${outcome?.icon || '…'}</span><div><strong>${escapeHtml(playerName(turn.actorId))}</strong><p>${escapeHtml(suggestion)}</p><small>${escapeHtml(detail)} · ${new Date(turn.createdAt).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}</small>${turn.note ? `<em>${escapeHtml(turn.note)}</em>` : ''}</div></article>`
}

function emptyTemplate(title, text) {
  return `<div class="empty-state"><span>🗂️</span><strong>${escapeHtml(title)}</strong><p>${escapeHtml(text)}</p></div>`
}

function tabTemplate(game, analysis) {
  switch (game.activeTab) {
    case 'sheet': return sheetTemplate(game, analysis)
    case 'record': return recordTemplate(game, analysis)
    case 'players': return playersTemplate(game, analysis)
    case 'analysis': return analysisTemplate(game, analysis)
    case 'history': return historyTemplate(game)
    default: return dashboardTemplate(game, analysis)
  }
}

function setupModalTemplate(game) {
  const meIndex = ui.setupPlayers.findIndex((player) => player.isMe)
  const me = ui.setupPlayers[meIndex] || ui.setupPlayers[0]
  const required = me?.cardCount || 0
  return `
    <div class="modal-backdrop" data-action="modal-backdrop">
      <section class="modal-card modal-card--wide" role="dialog" aria-modal="true" aria-labelledby="setup-title">
        <header class="modal-card__header"><div><span class="eyebrow">CONFIGURACIÓN DE PARTIDA</span><h2 id="setup-title">Prepara la mesa</h2></div>${game.setupCompleted ? '<button class="icon-button" data-action="close-modal" aria-label="Cerrar">×</button>' : ''}</header>
        <div class="modal-card__body">
          <section class="setup-block">
            <div class="setup-block__heading"><span>1</span><div><h3>Jugadores</h3><p>Configura entre 3 y 6 personas en el orden real de la mesa.</p></div></div>
            <label class="field"><span>Número de jugadores</span><select data-action="setup-count">${[3, 4, 5, 6].map((count) => `<option value="${count}" ${ui.setupPlayers.length === count ? 'selected' : ''}>${count} jugadores</option>`).join('')}</select></label>
            <div class="setup-player-list">
              ${ui.setupPlayers.map((player, index) => `<article class="setup-player-row" style="--player:${player.color}"><span class="player-order">${index + 1}</span><label><span>Nombre</span><input data-action="setup-player-name" data-index="${index}" value="${escapeHtml(player.name)}" maxlength="22" /></label><label><span>Cartas</span><input value="${player.cardCount}" readonly /></label><button type="button" data-action="setup-me" data-index="${index}" class="me-toggle ${player.isMe ? 'active' : ''}">${player.isMe ? '✓ Soy yo' : 'Elegir como yo'}</button></article>`).join('')}
            </div>
          </section>

          <section class="setup-block">
            <div class="setup-block__heading"><span>2</span><div><h3>Tu mano inicial</h3><p>Selecciona exactamente ${required} cartas. Cada una quedará marcada automáticamente como descartada en la hoja.</p></div><b class="hand-counter ${ui.setupHand.size === required ? 'complete' : ''}">${ui.setupHand.size}/${required}</b></div>
            <div class="setup-hand-categories">
              ${CATEGORIES.map((category) => `<section style="--accent:${category.color}"><header><span>${category.icon}</span><h4>${category.label}</h4></header><div>${category.items.map((name) => { const key = cardKey(category.id, name); return `<label class="hand-option ${ui.setupHand.has(key) ? 'selected' : ''}"><input type="checkbox" data-action="setup-hand" data-card="${escapeHtml(key)}" ${ui.setupHand.has(key) ? 'checked' : ''}/><span>${escapeHtml(name)}</span></label>` }).join('')}</div></section>`).join('')}
            </div>
          </section>
        </div>
        <footer class="modal-actions"><div><strong>${ui.setupHand.size === required ? 'Configuración completa' : `Faltan ${Math.abs(required - ui.setupHand.size)} carta${Math.abs(required - ui.setupHand.size) === 1 ? '' : 's'}`}</strong><small>Puedes volver a editar la mesa más adelante.</small></div><button class="button button--primary button--large" data-action="save-setup">Guardar y comenzar</button></footer>
      </section>
    </div>
  `
}

function settingsModalTemplate(game) {
  return `
    <div class="modal-backdrop" data-action="modal-backdrop">
      <section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header class="modal-card__header"><div><span class="eyebrow">PREFERENCIAS</span><h2 id="settings-title">Ajustes</h2></div><button class="icon-button" data-action="close-modal" aria-label="Cerrar">×</button></header>
        <div class="modal-card__body settings-list">
          <label class="field"><span>Nombre de la investigación</span><input data-action="game-name" value="${escapeHtml(game.name)}" maxlength="45" /></label>
          <div class="setting-row"><div><strong>Tema oscuro</strong><small>Cambia el aspecto de toda la aplicación.</small></div><button class="toggle ${game.settings.theme === 'dark' ? 'active' : ''}" data-action="toggle-setting" data-setting="theme"><i></i></button></div>
          <div class="setting-row"><div><strong>Animaciones</strong><small>Desactívalas si prefieres menos movimiento.</small></div><button class="toggle ${game.settings.animations ? 'active' : ''}" data-action="toggle-setting" data-setting="animations"><i></i></button></div>
          <div class="setting-row"><div><strong>Vibración táctil</strong><small>Respuesta breve en celulares compatibles.</small></div><button class="toggle ${game.settings.haptics ? 'active' : ''}" data-action="toggle-setting" data-setting="haptics"><i></i></button></div>
          <div class="setting-row"><div><strong>Tarjetas compactas</strong><small>Muestra más cartas por fila en pantallas amplias.</small></div><button class="toggle ${game.settings.compactCards ? 'active' : ''}" data-action="toggle-setting" data-setting="compactCards"><i></i></button></div>
          <div class="setting-row"><div><strong>Asistente inteligente</strong><small>Muestra prioridades, recomendaciones y calidad de preguntas.</small></div><button class="toggle ${game.settings.smartAssistant !== false ? 'active' : ''}" data-action="toggle-setting" data-setting="smartAssistant"><i></i></button></div>
          <div class="setting-row"><div><strong>Detalles avanzados en cartas</strong><small>Muestra valor informativo, posibles manos y origen de deducción.</small></div><button class="toggle ${game.settings.showCardHints !== false ? 'active' : ''}" data-action="toggle-setting" data-setting="showCardHints"><i></i></button></div>
          <hr />
          <div class="settings-actions">
            <button class="button" data-action="export">⇩ Descargar respaldo</button>
            <button class="button" data-action="trigger-import">⇧ Importar respaldo</button>
            <input id="import-file" type="file" accept="application/json,.json" hidden />
            <button class="button button--danger" data-action="delete-game">Eliminar esta investigación</button>
          </div>
        </div>
      </section>
    </div>
  `
}

function render(preserveScroll = true) {
  const oldScroll = window.scrollY
  const oldModalScroll = document.querySelector('.modal-card__body')?.scrollTop || 0
  const game = activeGame()
  if (!game) return
  const analysis = analyzeGame(game)
  ensureDraft()
  applyTheme()

  app.innerHTML = `
    ${topbarTemplate(game)}
    ${navTemplate(game)}
    <main class="app-shell">
      ${heroTemplate(game, analysis)}
      <div class="tab-content">${tabTemplate(game, analysis)}</div>
    </main>
    ${navTemplate(game, true)}
    ${game.activeTab !== 'record' && !ui.modal ? '<button class="mobile-fab" data-action="go-tab" data-tab="record" aria-label="Registrar turno"><span>＋</span><small>Turno</small></button>' : ''}
    ${ui.toast ? `<div class="toast toast--${ui.toast.type}" role="status"><span>${ui.toast.type === 'error' ? '!' : '✓'}</span><p>${escapeHtml(ui.toast.message)}</p><button data-action="close-toast" aria-label="Cerrar">×</button></div>` : ''}
    ${ui.modal === 'setup' ? setupModalTemplate(game) : ''}
    ${ui.modal === 'settings' ? settingsModalTemplate(game) : ''}
  `

  syncScrollLock()
  requestAnimationFrame(() => {
    if (ui.modal) {
      const modalBody = document.querySelector('.modal-card__body')
      if (modalBody) modalBody.scrollTop = oldModalScroll
    } else if (preserveScroll) {
      window.scrollTo(0, oldScroll)
    }
  })
}

function updateSetupCount(count) {
  const current = ui.setupPlayers
  const sizes = recommendedHandSizes(count)
  const next = Array.from({ length: count }, (_, index) => {
    const existing = current[index]
    return {
      id: existing?.id || (index === 0 ? 'me' : makeId()),
      name: existing?.name || (index === 0 ? 'Yo' : `Jugador ${index + 1}`),
      color: existing?.color || PLAYER_COLORS[index % PLAYER_COLORS.length],
      cardCount: sizes[index],
      knownCards: existing?.knownCards || [],
      isMe: existing?.isMe || false,
    }
  })
  if (!next.some((player) => player.isMe)) next[0].isMe = true
  ui.setupPlayers = next
  render(true)
}

function saveSetup() {
  const names = ui.setupPlayers.map((player) => player.name.trim())
  if (names.some((name) => !name)) return setToast('Todos los jugadores necesitan un nombre.', 'error')
  if (new Set(names.map((name) => name.toLowerCase())).size !== names.length) return setToast('Los nombres de los jugadores deben ser distintos.', 'error')
  const me = ui.setupPlayers.find((player) => player.isMe)
  if (!me) return setToast('Selecciona cuál jugador eres tú.', 'error')
  if (ui.setupHand.size !== me.cardCount) return setToast(`Selecciona exactamente ${me.cardCount} cartas para tu mano.`, 'error')

  snapshot()
  const game = activeGame()
  const updated = structuredClone(game)
  updated.players = ui.setupPlayers.map((player) => ({
    ...player,
    knownCards: player.isMe ? [...ui.setupHand] : player.knownCards.filter((key) => !ui.setupHand.has(key)),
  }))
  // Las cartas propias son evidencia definitiva: se eliminan marcas manuales
  // incompatibles y quedan descartadas automáticamente por el motor.
  ui.setupHand.forEach((key) => delete updated.marks[key])
  updated.setupCompleted = true
  updated.updatedAt = new Date().toISOString()
  const index = state.games.findIndex((item) => item.id === game.id)
  state.games[index] = normalizeGame(updated)
  ui.modal = null
  ui.recordDraft = defaultDraft(me.id)
  save()
  haptic([12, 45, 12])
  setToast('Mesa configurada correctamente.')
}

function handleClick(event) {
  const target = event.target.closest('[data-action]')
  if (!target) return
  const action = target.dataset.action
  const game = activeGame()

  if (action === 'go-tab') {
    const tab = target.dataset.tab
    mutateGame((draft) => { draft.activeTab = tab }, { snapshot: false, preserveScroll: false })
    window.scrollTo({ top: 0, behavior: game.settings.animations ? 'smooth' : 'auto' })
  }
  if (action === 'open-setup') openSetup()
  if (action === 'open-settings') { ui.modal = 'settings'; render(false) }
  if (action === 'close-modal') closeModal()
  if (action === 'modal-backdrop' && event.target === target && game.setupCompleted) closeModal()
  if (action === 'close-toast') { ui.toast = null; render(true) }

  if (action === 'new-game') {
    snapshot()
    const newGame = createGame()
    state.games.push(newGame)
    state.activeGameId = newGame.id
    ui.recordDraft = null
    save()
    openSetup()
  }

  if (action === 'undo' && undoStack.length) {
    redoStack.push(JSON.stringify(state))
    state = JSON.parse(undoStack.pop())
    save()
    ui.recordDraft = null
    render(true)
  }

  if (action === 'redo' && redoStack.length) {
    undoStack.push(JSON.stringify(state))
    state = JSON.parse(redoStack.pop())
    save()
    ui.recordDraft = null
    render(true)
  }

  if (action === 'use-recommendation') {
    ui.recordDraft = defaultDraft(game.players.find((player) => player.isMe)?.id)
    mutateGame((draft) => { draft.activeTab = 'record' }, { snapshot: false, preserveScroll: false })
    window.scrollTo(0, 0)
  }

  if (action === 'sheet-filter') { ui.sheetFilter = target.dataset.filter; render(true) }
  if (action === 'sheet-status-filter') { ui.sheetStatusFilter = target.dataset.filter; render(true) }
  if (action === 'probability-filter') { ui.probabilityFilter = target.dataset.filter; render(true) }

  if (action === 'select-actor') {
    ui.recordDraft.actorId = target.dataset.player
    ui.recordDraft.responderId = ''
    ui.recordDraft.exactCardKey = ''
    render(true)
  }
  if (action === 'select-outcome') {
    ui.recordDraft.outcome = target.dataset.outcome
    ui.recordDraft.responderId = ''
    ui.recordDraft.exactCardKey = ''
    render(true)
  }
  if (action === 'select-responder') { ui.recordDraft.responderId = target.dataset.player; render(true) }
  if (action === 'select-exact') { ui.recordDraft.exactCardKey = target.dataset.card; render(true) }
  if (action === 'reset-recommendation') {
    const fresh = defaultDraft(ui.recordDraft.actorId)
    ui.recordDraft.suspect = fresh.suspect
    ui.recordDraft.weapon = fresh.weapon
    ui.recordDraft.room = fresh.room
    ui.recordDraft.exactCardKey = ''
    render(true)
  }

  if (action === 'setup-me') {
    const index = Number(target.dataset.index)
    ui.setupPlayers.forEach((player, playerIndex) => { player.isMe = playerIndex === index })
    ui.setupHand = new Set(ui.setupPlayers[index].knownCards || [])
    render(true)
  }
  if (action === 'save-setup') saveSetup()

  if (action === 'toggle-my-card') {
    const key = target.dataset.card
    const me = game.players.find((player) => player.isMe)
    if (!me || !CARD_BY_KEY[key]) return
    const currentAnalysis = analyzeGame(game)
    const currentOwner = currentAnalysis.ownerByCard[key] || ''
    const alreadyMine = currentOwner === me.id
    if (!alreadyMine && currentAnalysis.myCards.length >= me.cardCount) {
      return setToast(`Tu mano ya tiene ${me.cardCount} cartas. Quita una antes de agregar otra.`, 'error')
    }
    mutateGame((draft) => {
      const draftMe = draft.players.find((player) => player.isMe)
      draft.players.forEach((player) => {
        player.knownCards = player.knownCards.filter((card) => card !== key)
      })
      if (!alreadyMine && draftMe) draftMe.knownCards.push(key)
      delete draft.marks[key]
    })
    haptic(14)
    setToast(alreadyMine ? 'Carta retirada de tu mano.' : 'Carta agregada a tu mano y descartada automáticamente.')
  }

  if (action === 'export') exportState(state)
  if (action === 'trigger-import') document.querySelector('#import-file')?.click()

  if (action === 'toggle-setting') {
    const setting = target.dataset.setting
    mutateGame((draft) => {
      if (setting === 'theme') draft.settings.theme = draft.settings.theme === 'dark' ? 'light' : 'dark'
      else draft.settings[setting] = !draft.settings[setting]
    })
  }

  if (action === 'delete-turn') {
    const id = target.dataset.turn
    mutateGame((draft) => { draft.turns = draft.turns.filter((turn) => turn.id !== id) })
    setToast('Turno eliminado.')
  }

  if (action === 'clear-history') {
    if (window.confirm('¿Eliminar todos los turnos de esta investigación?')) {
      mutateGame((draft) => { draft.turns = [] })
      setToast('Historial eliminado.')
    }
  }

  if (action === 'delete-game') {
    if (!window.confirm(`¿Eliminar “${game.name}”? Esta acción no se puede deshacer.`)) return
    snapshot()
    state.games = state.games.filter((item) => item.id !== game.id)
    if (!state.games.length) state.games = [createGame()]
    state.activeGameId = state.games[0].id
    ui.modal = null
    ui.recordDraft = null
    save()
    render(false)
  }
}

function handleChange(event) {
  const target = event.target
  const action = target.dataset.action
  if (!action) return

  if (action === 'switch-game') {
    state.activeGameId = target.value
    ui.recordDraft = null
    ui.modal = null
    save()
    render(false)
    window.scrollTo(0, 0)
  }

  if (action === 'set-mark') {
    const key = target.dataset.card
    const value = target.value
    mutateGame((draft) => {
      // Una marca manual solo se aplica a cartas sin propietario conocido.
      draft.players.forEach((player) => {
        player.knownCards = player.knownCards.filter((card) => card !== key)
      })
      if (value === 'unknown') delete draft.marks[key]
      else draft.marks[key] = value
    })
  }

  if (action === 'set-owner') {
    const key = target.dataset.card
    const ownerId = target.value
    mutateGame((draft) => {
      draft.players.forEach((player) => {
        player.knownCards = player.knownCards.filter((card) => card !== key)
        if (player.id === ownerId) player.knownCards.push(key)
      })
      if (ownerId) delete draft.marks[key]
    })
  }

  if (action === 'draft-field') {
    ui.recordDraft[target.dataset.field] = target.value
    if (['suspect', 'weapon', 'room'].includes(target.dataset.field)) ui.recordDraft.exactCardKey = ''
  }

  if (action === 'setup-count') updateSetupCount(Number(target.value))
  if (action === 'setup-player-name') {
    ui.setupPlayers[Number(target.dataset.index)].name = target.value
  }
  if (action === 'setup-hand') {
    const key = target.dataset.card
    if (target.checked) ui.setupHand.add(key)
    else ui.setupHand.delete(key)
    render(true)
  }

  if (action === 'game-name') {
    mutateGame((draft) => { draft.name = target.value.trim() || 'Investigación sin nombre' }, { preserveScroll: true })
  }
}

function handleInput(event) {
  const target = event.target
  const action = target.dataset.action
  if (action === 'sheet-search') {
    ui.sheetQuery = target.value
    const cursor = target.selectionStart || target.value.length
    render(true)
    requestAnimationFrame(() => {
      const input = document.querySelector('[data-action="sheet-search"]')
      if (input) {
        input.focus({ preventScroll: true })
        input.setSelectionRange(cursor, cursor)
      }
    })
    return
  }
  if (action === 'notes') {
    const index = state.games.findIndex((game) => game.id === state.activeGameId)
    state.games[index].notes = target.value
    state.games[index].updatedAt = new Date().toISOString()
    save()
  }
  if (action === 'draft-field') ui.recordDraft[target.dataset.field] = target.value
  if (action === 'setup-player-name') ui.setupPlayers[Number(target.dataset.index)].name = target.value
}

function handleSubmit(event) {
  if (event.target.id !== 'turn-form') return
  event.preventDefault()
  const game = activeGame()
  const analysis = analyzeGame(game)
  const error = validateTurn(game, ui.recordDraft, analysis)
  if (error) return setToast(error, 'error')

  const savedDraft = structuredClone(ui.recordDraft)
  let nextActorId = savedDraft.actorId
  mutateGame((draft) => {
    draft.turns.push({ ...savedDraft, id: makeId(), createdAt: new Date().toISOString() })
    if (savedDraft.room) draft.currentRoom = savedDraft.room
    const actorIndex = draft.players.findIndex((player) => player.id === savedDraft.actorId)
    nextActorId = draft.players[(actorIndex + 1) % draft.players.length]?.id || savedDraft.actorId
    draft.activeTab = 'record'
  })
  ui.recordDraft = defaultDraft(nextActorId)
  haptic([18, 45, 18])
  setToast('Turno guardado y análisis actualizado.')
}

async function handleFileImport(event) {
  if (event.target.id !== 'import-file') return
  const file = event.target.files?.[0]
  if (!file) return
  try {
    const imported = importStateText(await file.text())
    snapshot()
    state = imported
    ui.modal = null
    ui.recordDraft = null
    save()
    render(false)
    setToast('Respaldo importado correctamente.')
  } catch (error) {
    setToast(error.message || 'No pude importar el respaldo.', 'error')
  }
}

app.addEventListener('click', handleClick)
app.addEventListener('change', (event) => { handleChange(event); handleFileImport(event) })
app.addEventListener('input', handleInput)
app.addEventListener('submit', handleSubmit)

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && ui.modal && activeGame().setupCompleted) closeModal()
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    mutateGame((draft) => { draft.activeTab = 'sheet' }, { snapshot: false, preserveScroll: false })
    requestAnimationFrame(() => document.querySelector('[data-action="sheet-search"]')?.focus())
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault()
    if (event.shiftKey) document.querySelector('[data-action="redo"]')?.click()
    else document.querySelector('[data-action="undo"]')?.click()
  }
})

window.addEventListener('pageshow', () => {
  document.body.classList.remove('modal-open')
  syncScrollLock()
})

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}))
}

applyTheme()
ensureDraft()
if (!activeGame().setupCompleted) openSetup()
else render(false)
