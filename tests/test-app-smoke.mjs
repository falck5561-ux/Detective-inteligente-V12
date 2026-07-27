import assert from 'node:assert/strict'
import { cardKey, createGame } from '../src/data.js'

const game = createGame()
game.setupCompleted = true
game.activeTab = 'sheet'
const me = game.players.find((player) => player.isMe)
me.knownCards = [cardKey('suspects', 'Srta. Escarlata')]
const saved = JSON.stringify({ games: [game], activeGameId: game.id })

const app = {
  innerHTML: '',
  addEventListener() {},
}
const classList = { toggle() {}, remove() {}, add() {} }

globalThis.localStorage = {
  getItem(key) { return key === 'clue-notes-v14-state' ? saved : null },
  setItem() {},
  removeItem() {},
}
globalThis.document = {
  documentElement: { dataset: {}, classList },
  body: { classList, append() {} },
  querySelector(selector) { return selector === '#app' ? app : null },
  createElement() { return { click() {}, remove() {}, set href(value) {}, set download(value) {} } },
}
globalThis.window = {
  scrollY: 0,
  scrollTo() {},
  setTimeout() { return 0 },
  addEventListener() {},
  confirm() { return true },
}
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true })
globalThis.location = { protocol: 'http:' }
globalThis.requestAnimationFrame = (callback) => callback()

await import(`../src/app.js?smoke=${Date.now()}`)

assert.match(app.innerHTML, /Detective inteligente V14/)
assert.match(app.innerHTML, /HOJA DE DEDUCCIÓN INTELIGENTE/)
assert.match(app.innerHTML, /TU MANO/)
assert.match(app.innerHTML, /Srta\. Escarlata/)
assert.match(app.innerHTML, /Descartada automáticamente/)
assert.match(app.innerHTML, /Buscar carta por nombre o categoría/)
assert.match(app.innerHTML, /nivel detective/)
assert.match(app.innerHTML, /Sra\. Marlene/)
assert.match(app.innerHTML, /Profesor Moradillo/)
console.log('✓ Prueba de interfaz V14 superada: hoja, nombres y descarte automático renderizados.')
