export const makeId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`

export const CATEGORIES = [
  {
    id: 'suspects',
    label: 'Sospechosos',
    singular: 'sospechoso',
    icon: '🕵️',
    color: '#ff746c',
    items: ['Srta. Escarlata', 'Coronel Mostaza', 'Sra. Blanco', 'Reverendo Verde', 'Sra. Marlene', 'Profesor Moradillo'],
  },
  {
    id: 'weapons',
    label: 'Armas',
    singular: 'arma',
    icon: '🗡️',
    color: '#f3c86b',
    items: ['Candelabro', 'Daga', 'Tubería de plomo', 'Revólver', 'Soga', 'Llave inglesa'],
  },
  {
    id: 'rooms',
    label: 'Habitaciones',
    singular: 'habitación',
    icon: '🏛️',
    color: '#69d2ba',
    items: ['Cocina', 'Salón de baile', 'Pasillo', 'Comedor', 'Sala de billar', 'Biblioteca', 'Sala', 'Terraza', 'Estudio'],
  },
]

export const LEGACY_CARD_NAMES = {
  'Sra. Pavo Real': 'Sra. Marlene',
  'Profesor Ciruela': 'Profesor Moradillo',
  Cuerda: 'Soga',
  Invernadero: 'Pasillo',
  Salón: 'Sala',
  Vestíbulo: 'Terraza',
}

export const migrateCardName = (name) => LEGACY_CARD_NAMES[name] || name

export function cardKey(categoryId, name) {
  return `${categoryId}:${name}`
}

export function migrateCardKey(key) {
  if (typeof key !== 'string' || !key.includes(':')) return key
  const index = key.indexOf(':')
  const categoryId = key.slice(0, index)
  const name = key.slice(index + 1)
  return cardKey(categoryId, migrateCardName(name))
}

export const ALL_CARDS = CATEGORIES.flatMap((category) =>
  category.items.map((name) => ({
    key: cardKey(category.id, name),
    name,
    categoryId: category.id,
    categoryLabel: category.label,
    categoryIcon: category.icon,
    color: category.color,
  })),
)

export const CARD_BY_KEY = Object.fromEntries(ALL_CARDS.map((card) => [card.key, card]))
export const EVIDENCE_CARD_COUNT = ALL_CARDS.length - CATEGORIES.length

export const PLAYER_COLORS = ['#7c8cff', '#ff786e', '#55cdb5', '#f1bd56', '#b985ff', '#ef78b5']

export const MARKS = {
  unknown: { symbol: '·', label: 'Sin marcar', help: 'Aún no hay una conclusión manual.' },
  excluded: { symbol: '×', label: 'Descartada', help: 'No puede estar en el sobre.' },
  possible: { symbol: '?', label: 'Posible', help: 'Sospechas que podría estar en el sobre.' },
  confirmed: { symbol: '✓', label: 'Confirmada', help: 'Confirmaste que pertenece al sobre.' },
}

export const OUTCOMES = [
  { id: 'unknown', label: 'No conozco el resultado', icon: '…' },
  { id: 'none', label: 'Nadie mostró carta', icon: '✕' },
  { id: 'responded', label: 'Alguien mostró una carta', icon: '👁️' },
  { id: 'exact', label: 'Vi la carta exacta', icon: '🎯' },
  { id: 'self-showed', label: 'Yo mostré una carta', icon: '🙋' },
  { id: 'no-suggestion', label: 'No hubo sugerencia', icon: '—' },
]

export function recommendedHandSizes(playerCount, firstRecipientIndex = 0) {
  const base = Math.floor(EVIDENCE_CARD_COUNT / playerCount)
  const extra = EVIDENCE_CARD_COUNT % playerCount
  return Array.from({ length: playerCount }, (_, index) => {
    const relative = (index - firstRecipientIndex + playerCount) % playerCount
    return base + (relative < extra ? 1 : 0)
  })
}

export function createPlayers(count = 4) {
  const safeCount = Math.max(3, Math.min(6, Number(count) || 4))
  const sizes = recommendedHandSizes(safeCount)
  return Array.from({ length: safeCount }, (_, index) => ({
    id: index === 0 ? 'me' : makeId(),
    name: index === 0 ? 'Yo' : `Jugador ${index + 1}`,
    color: PLAYER_COLORS[index % PLAYER_COLORS.length],
    cardCount: sizes[index],
    knownCards: [],
    isMe: index === 0,
  }))
}

export function createGame() {
  return {
    id: makeId(),
    name: 'Nueva investigación',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    version: 14,
    players: createPlayers(4),
    firstRecipientIndex: 0,
    marks: {},
    turns: [],
    notes: '',
    currentRoom: '',
    setupCompleted: false,
    activeTab: 'dashboard',
    settings: {
      theme: 'dark',
      animations: true,
      haptics: true,
      showProbabilities: true,
      compactCards: false,
      smartAssistant: true,
      showCardHints: true,
    },
  }
}

function migrateMarks(input = {}) {
  const source = input.marks || input.envelope || {}
  const next = {}
  Object.entries(source).forEach(([rawKey, rawState]) => {
    const key = migrateCardKey(rawKey)
    if (!CARD_BY_KEY[key]) return
    const state = rawState === 'no'
      ? 'excluded'
      : rawState === 'maybe'
        ? 'possible'
        : rawState === 'yes'
          ? 'confirmed'
          : rawState
    if (['excluded', 'possible', 'confirmed'].includes(state)) next[key] = state
  })
  return next
}

function migrateTurn(turn = {}) {
  return {
    id: turn.id || makeId(),
    createdAt: turn.createdAt || new Date().toISOString(),
    actorId: turn.actorId || turn.playerId || 'me',
    suspect: migrateCardName(turn.suspect || ''),
    weapon: migrateCardName(turn.weapon || ''),
    room: migrateCardName(turn.room || ''),
    outcome: turn.outcome || 'unknown',
    responderId: turn.responderId || '',
    exactCardKey: migrateCardKey(turn.exactCardKey || ''),
    note: turn.note || '',
  }
}

export function normalizeGame(input = {}) {
  const base = createGame()
  const sourcePlayers = Array.isArray(input.players) ? input.players : []
  const players = sourcePlayers.length >= 3
    ? sourcePlayers.slice(0, 6).map((player, index) => ({
        id: player.id || (index === 0 ? 'me' : makeId()),
        name: String(player.name || (index === 0 ? 'Yo' : `Jugador ${index + 1}`)).trim(),
        color: player.color || PLAYER_COLORS[index % PLAYER_COLORS.length],
        cardCount: Math.max(0, Number(player.cardCount) || 0),
        knownCards: Array.isArray(player.knownCards)
          ? [...new Set(player.knownCards.map(migrateCardKey).filter((key) => CARD_BY_KEY[key]))]
          : [],
        isMe: Boolean(player.isMe) || index === 0,
      }))
    : base.players

  if (!players.some((player) => player.isMe)) players[0].isMe = true
  let meFound = false
  players.forEach((player) => {
    if (player.isMe && !meFound) meFound = true
    else if (player.isMe) player.isMe = false
  })

  // Una carta solo puede pertenecer a una mano. Se prioriza la mano del usuario
  // para conservar correctamente sus cartas iniciales durante migraciones antiguas.
  const claimedCards = new Set()
  const ownershipOrder = [...players].sort((a, b) => Number(b.isMe) - Number(a.isMe))
  ownershipOrder.forEach((player) => {
    player.knownCards = player.knownCards.filter((key) => {
      if (claimedCards.has(key)) return false
      claimedCards.add(key)
      return true
    })
  })

  const marks = migrateMarks(input)
  claimedCards.forEach((key) => delete marks[key])

  return {
    ...base,
    ...input,
    id: input.id || base.id,
    name: input.name || base.name,
    version: 14,
    players,
    marks,
    turns: Array.isArray(input.turns) ? input.turns.map(migrateTurn) : [],
    notes: typeof input.notes === 'string' ? input.notes : '',
    currentRoom: migrateCardName(input.currentRoom || ''),
    setupCompleted: Boolean(input.setupCompleted),
    activeTab: input.activeTab || 'dashboard',
    settings: { ...base.settings, ...(input.settings || {}) },
  }
}

export function getCardName(key) {
  return CARD_BY_KEY[migrateCardKey(key)]?.name || key || 'Carta desconocida'
}
