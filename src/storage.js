import { createGame, normalizeGame } from './data.js'

const STORAGE_KEY = 'clue-notes-v14-state'
const LEGACY_KEYS = ['clue-notes-v13-state', 'clue-notes-v12-state', 'clue-notes-v11-state', 'clue-notes-v10-state', 'clue-notes-state']

function safeParse(value) {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

export function loadState() {
  const keys = [STORAGE_KEY, ...LEGACY_KEYS]
  for (const key of keys) {
    const raw = localStorage.getItem(key)
    if (!raw) continue
    const parsed = safeParse(raw)
    if (!parsed) continue

    const sourceGames = Array.isArray(parsed.games)
      ? parsed.games
      : parsed.game
        ? [parsed.game]
        : parsed.players
          ? [parsed]
          : []

    if (!sourceGames.length) continue
    const games = sourceGames.map(normalizeGame)
    const activeGameId = games.some((game) => game.id === parsed.activeGameId)
      ? parsed.activeGameId
      : games[0].id

    const state = {
      games,
      activeGameId,
      updatedAt: new Date().toISOString(),
    }
    saveState(state)
    return state
  }

  const first = createGame()
  return { games: [first], activeGameId: first.id, updatedAt: new Date().toISOString() }
}

export function saveState(state) {
  const clean = {
    games: state.games.map(normalizeGame),
    activeGameId: state.activeGameId,
    updatedAt: new Date().toISOString(),
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(clean))
}

export function exportState(state) {
  const payload = {
    app: 'Clue Notes',
    version: 14,
    exportedAt: new Date().toISOString(),
    ...state,
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `clue-notes-respaldo-${new Date().toISOString().slice(0, 10)}.json`
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

export function importStateText(text) {
  const parsed = safeParse(text)
  if (!parsed) throw new Error('El archivo no contiene JSON válido.')

  const sourceGames = Array.isArray(parsed.games)
    ? parsed.games
    : parsed.game
      ? [parsed.game]
      : parsed.players
        ? [parsed]
        : []

  if (!sourceGames.length) throw new Error('No encontré investigaciones dentro del archivo.')
  const games = sourceGames.map(normalizeGame)
  return {
    games,
    activeGameId: games.some((game) => game.id === parsed.activeGameId)
      ? parsed.activeGameId
      : games[0].id,
    updatedAt: new Date().toISOString(),
  }
}

export function clearAllData() {
  localStorage.removeItem(STORAGE_KEY)
}
