import assert from 'node:assert/strict'
import { cardKey, createGame, normalizeGame } from '../src/data.js'
import { analyzeGame, scoreSuggestion } from '../src/engine.js'

const game = createGame()
const me = game.players.find((player) => player.isMe)
const myCard = cardKey('suspects', 'Srta. Escarlata')
me.knownCards = [myCard]
game.marks[myCard] = 'confirmed'

const normalized = normalizeGame(game)
assert.equal(normalized.version, 14)
assert.equal(normalized.marks[myCard], undefined, 'Una carta propia no debe conservar una marca manual contradictoria')

const analysis = analyzeGame(normalized)
assert.equal(analysis.ownerByCard[myCard], me.id)
assert.equal(analysis.probabilities[myCard], 0)
assert.ok(analysis.discardedCards.includes(myCard))
assert.ok(analysis.myCards.includes(myCard))
assert.ok(Number.isFinite(analysis.intelligenceScore))
assert.ok(Array.isArray(analysis.insights))
const quality = scoreSuggestion(normalized, { actorId: me.id, suspect: 'Coronel Mostaza', weapon: 'Daga', room: 'Cocina' }, analysis)
assert.ok(quality.score >= 0 && quality.score <= 100)

const duplicate = createGame()
duplicate.players[0].knownCards = [myCard]
duplicate.players[1].knownCards = [myCard]
const clean = normalizeGame(duplicate)
assert.equal(clean.players.filter((player) => player.knownCards.includes(myCard)).length, 1)
assert.ok(clean.players.find((player) => player.isMe).knownCards.includes(myCard))

console.log('✓ Pruebas V14 superadas: descarte automático, probabilidad cero y propiedad única.')
