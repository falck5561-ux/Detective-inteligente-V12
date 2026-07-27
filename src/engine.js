import { ALL_CARDS, CARD_BY_KEY, CATEGORIES, cardKey } from './data.js'

const trioKeys = (turn) => [
  cardKey('suspects', turn.suspect),
  cardKey('weapons', turn.weapon),
  cardKey('rooms', turn.room),
].filter((key) => CARD_BY_KEY[key])

function playersBetween(players, actorId, responderId) {
  const actorIndex = players.findIndex((player) => player.id === actorId)
  const responderIndex = players.findIndex((player) => player.id === responderId)
  if (actorIndex < 0 || responderIndex < 0) return []
  const result = []
  let index = (actorIndex + 1) % players.length
  while (index !== responderIndex) {
    result.push(players[index])
    index = (index + 1) % players.length
    if (result.length > players.length) break
  }
  return result
}

function pushUnique(list, message) {
  if (message && !list.includes(message)) list.push(message)
}

function addOwner(ownerByCard, sourceByCard, cardKeyValue, playerId, contradictions, source) {
  if (!CARD_BY_KEY[cardKeyValue] || !playerId) return false
  const current = ownerByCard.get(cardKeyValue)
  if (current && current !== playerId) {
    pushUnique(contradictions, `La carta “${CARD_BY_KEY[cardKeyValue].name}” aparece asignada a dos jugadores.`)
    return false
  }
  if (current === playerId) return false
  ownerByCard.set(cardKeyValue, playerId)
  sourceByCard.set(cardKeyValue, source)
  return true
}

function categoryKeys(category) {
  return category.items.map((name) => cardKey(category.id, name))
}

function clamp(value, min = 0, max = 100) {
  return Math.max(min, Math.min(max, value))
}

export function analyzeGame(game) {
  const contradictions = []
  const ownerByCard = new Map()
  const sourceByCard = new Map()
  const impossibleByPlayer = new Map(game.players.map((player) => [player.id, new Set()]))
  const responseGroups = []
  const envelopeConfirmed = new Set()
  const manualExcluded = new Set()
  const logicalExcluded = new Set()

  Object.entries(game.marks || {}).forEach(([key, state]) => {
    if (!CARD_BY_KEY[key]) return
    if (state === 'confirmed') envelopeConfirmed.add(key)
    if (state === 'excluded') manualExcluded.add(key)
  })

  game.players.forEach((player) => {
    player.knownCards.forEach((key) => {
      addOwner(ownerByCard, sourceByCard, key, player.id, contradictions, 'Carta conocida')
    })
  })

  game.turns.forEach((turn) => {
    const cards = trioKeys(turn)
    if (cards.length !== 3 || turn.outcome === 'no-suggestion') return

    if (turn.outcome === 'none') {
      game.players
        .filter((player) => player.id !== turn.actorId)
        .forEach((player) => cards.forEach((key) => impossibleByPlayer.get(player.id)?.add(key)))
    }

    if (['responded', 'exact'].includes(turn.outcome) && turn.responderId) {
      playersBetween(game.players, turn.actorId, turn.responderId)
        .forEach((player) => cards.forEach((key) => impossibleByPlayer.get(player.id)?.add(key)))
      responseGroups.push({ playerId: turn.responderId, cards, turnId: turn.id })
    }

    if (turn.outcome === 'exact' && turn.responderId && turn.exactCardKey) {
      addOwner(ownerByCard, sourceByCard, turn.exactCardKey, turn.responderId, contradictions, 'Carta vista directamente')
    }

    if (turn.outcome === 'self-showed' && turn.exactCardKey) {
      const me = game.players.find((player) => player.isMe)
      if (me) addOwner(ownerByCard, sourceByCard, turn.exactCardKey, me.id, contradictions, 'Carta que mostraste')
    }
  })

  let changed = true
  let rounds = 0
  while (changed && rounds < 50) {
    changed = false
    rounds += 1

    // Una carta solo puede estar en una mano. Al conocer al propietario,
    // queda automáticamente descartada para todos los demás jugadores.
    ownerByCard.forEach((ownerId, key) => {
      game.players.forEach((player) => {
        if (player.id !== ownerId) impossibleByPlayer.get(player.id)?.add(key)
      })
    })

    // Toda carta confirmada en el sobre es imposible para cualquier mano.
    envelopeConfirmed.forEach((key) => {
      game.players.forEach((player) => impossibleByPlayer.get(player.id)?.add(key))
    })

    game.players.forEach((player) => {
      const owned = [...ownerByCard.entries()]
        .filter(([, playerId]) => playerId === player.id)
        .map(([key]) => key)

      if (owned.length > player.cardCount) {
        pushUnique(contradictions, `${player.name} tiene ${owned.length} cartas identificadas, pero su mano está configurada con ${player.cardCount}.`)
      }

      if (owned.length === player.cardCount && player.cardCount > 0) {
        ALL_CARDS.forEach((card) => {
          if (!ownerByCard.has(card.key)) impossibleByPlayer.get(player.id)?.add(card.key)
        })
      }

      const remainingSlots = Math.max(0, player.cardCount - owned.length)
      if (!remainingSlots) return
      const possibleCards = ALL_CARDS
        .map((card) => card.key)
        .filter((key) => !ownerByCard.has(key))
        .filter((key) => !envelopeConfirmed.has(key))
        .filter((key) => !impossibleByPlayer.get(player.id)?.has(key))

      // Deducción por capacidad: si a un jugador le faltan N cartas y solo
      // existen N cartas que todavía podría tener, todas le pertenecen.
      if (possibleCards.length === remainingSlots) {
        possibleCards.forEach((key) => {
          changed = addOwner(ownerByCard, sourceByCard, key, player.id, contradictions, 'Deducida por tamaño de mano') || changed
        })
      }
    })

    responseGroups.forEach((group) => {
      const alreadyOwned = group.cards.find((key) => ownerByCard.get(key) === group.playerId)
      if (alreadyOwned) return
      const possible = group.cards.filter((key) => {
        const owner = ownerByCard.get(key)
        return !owner && !envelopeConfirmed.has(key) && !impossibleByPlayer.get(group.playerId)?.has(key)
      })
      if (possible.length === 1) {
        changed = addOwner(ownerByCard, sourceByCard, possible[0], group.playerId, contradictions, 'Deducida por respuesta') || changed
      }
      if (possible.length === 0) {
        pushUnique(contradictions, 'Hay una respuesta registrada que ya no tiene ninguna carta posible para el jugador que respondió.')
      }
    })

    ALL_CARDS.forEach((card) => {
      if (ownerByCard.has(card.key) || manualExcluded.has(card.key) || envelopeConfirmed.has(card.key)) return
      const impossibleForEveryone = game.players.every((player) => impossibleByPlayer.get(player.id)?.has(card.key))
      if (impossibleForEveryone) {
        envelopeConfirmed.add(card.key)
        changed = true
      }
    })

    CATEGORIES.forEach((category) => {
      const keys = categoryKeys(category)
      const confirmed = keys.filter((key) => envelopeConfirmed.has(key))
      if (confirmed.length > 1) {
        pushUnique(contradictions, `Hay más de una carta confirmada en ${category.label.toLowerCase()}.`)
        return
      }

      if (confirmed.length === 1) {
        keys.filter((key) => key !== confirmed[0]).forEach((key) => logicalExcluded.add(key))
        return
      }

      const candidates = keys.filter((key) => !ownerByCard.has(key) && !manualExcluded.has(key))
      if (candidates.length === 1) {
        envelopeConfirmed.add(candidates[0])
        changed = true
      }
    })
  }

  envelopeConfirmed.forEach((key) => {
    if (ownerByCard.has(key)) {
      pushUnique(contradictions, `La carta “${CARD_BY_KEY[key].name}” está en una mano y también confirmada en el sobre.`)
    }
  })

  const possibleOwnersByCard = {}
  ALL_CARDS.forEach((card) => {
    if (ownerByCard.has(card.key) || envelopeConfirmed.has(card.key)) {
      possibleOwnersByCard[card.key] = []
      return
    }
    possibleOwnersByCard[card.key] = game.players
      .filter((player) => !impossibleByPlayer.get(player.id)?.has(card.key))
      .map((player) => player.id)
  })

  const probabilities = {}
  CATEGORIES.forEach((category) => {
    const keys = categoryKeys(category)
    const confirmed = keys.filter((key) => envelopeConfirmed.has(key))
    if (confirmed.length) {
      keys.forEach((key) => { probabilities[key] = confirmed.includes(key) ? 100 : 0 })
      return
    }

    const unresolved = keys.filter((key) => (
      !ownerByCard.has(key)
      && !manualExcluded.has(key)
      && !logicalExcluded.has(key)
    ))

    const weights = unresolved.map((key) => {
      const impossibleCount = game.players.filter((player) => impossibleByPlayer.get(player.id)?.has(key)).length
      const noShowCount = game.turns.filter((turn) => turn.outcome === 'none' && trioKeys(turn).includes(key)).length
      const responseGroupCount = responseGroups.filter((group) => group.cards.includes(key)).length
      const markBoost = game.marks?.[key] === 'possible' ? 0.9 : 0
      const ownerScarcity = game.players.length - (possibleOwnersByCard[key]?.length || 0)
      return {
        key,
        weight: 1 + markBoost + (impossibleCount / Math.max(1, game.players.length)) * 2 + noShowCount * 0.5 + responseGroupCount * 0.1 + ownerScarcity * 0.08,
      }
    })

    const total = weights.reduce((sum, item) => sum + item.weight, 0)
    keys.forEach((key) => { probabilities[key] = 0 })
    weights.forEach((item) => {
      probabilities[item.key] = total ? Math.round((item.weight / total) * 1000) / 10 : 0
    })
  })

  const informationValue = {}
  ALL_CARDS.forEach((card) => {
    if (ownerByCard.has(card.key) || envelopeConfirmed.has(card.key) || manualExcluded.has(card.key) || logicalExcluded.has(card.key)) {
      informationValue[card.key] = 0
      return
    }
    const possibleOwnerCount = possibleOwnersByCard[card.key]?.length || 0
    const stateBreadth = possibleOwnerCount + 1 // manos posibles + sobre
    const breadthScore = stateBreadth / Math.max(2, game.players.length + 1)
    const envelopePct = probabilities[card.key] || 0
    const probabilityTension = 1 - Math.abs(envelopePct - 35) / 65
    const groupBoost = responseGroups.filter((group) => group.cards.includes(card.key)).length * 0.06
    informationValue[card.key] = Math.round(clamp((breadthScore * 0.68 + probabilityTension * 0.26 + groupBoost) * 100))
  })

  const recommendation = {}
  const recommendationDetails = {}
  CATEGORIES.forEach((category) => {
    const cards = category.items
      .map((name) => CARD_BY_KEY[cardKey(category.id, name)])
      .filter(Boolean)
      .map((card) => ({
        ...card,
        envelope: probabilities[card.key] || 0,
        info: informationValue[card.key] || 0,
        score: (informationValue[card.key] || 0) * 0.68 + (probabilities[card.key] || 0) * 0.32,
      }))
      .sort((a, b) => b.score - a.score)

    const best = cards.find((card) => !ownerByCard.has(card.key) && !manualExcluded.has(card.key) && !logicalExcluded.has(card.key)) || cards[0]
    recommendation[category.id] = best
    recommendationDetails[category.id] = {
      information: best?.info || 0,
      envelopeProbability: best?.envelope || 0,
      reason: best?.info >= 70
        ? 'Puede revelar mucha información nueva'
        : best?.envelope >= 40
          ? 'Es uno de los candidatos más fuertes del sobre'
          : 'Mantiene abiertas varias líneas de investigación',
    }
  })

  const ownerObject = Object.fromEntries(ownerByCard)
  const impossibleObject = Object.fromEntries([...impossibleByPlayer.entries()].map(([playerId, set]) => [playerId, [...set]]))
  const discardedCards = new Set([...ownerByCard.keys(), ...manualExcluded, ...logicalExcluded])
  const me = game.players.find((player) => player.isMe)
  const myCards = me ? [...ownerByCard.entries()].filter(([, playerId]) => playerId === me.id).map(([key]) => key) : []
  const resolvedCards = new Set([...discardedCards, ...envelopeConfirmed])
  const progress = Math.round((resolvedCards.size / ALL_CARDS.length) * 100)

  const categoryStats = Object.fromEntries(CATEGORIES.map((category) => {
    const keys = categoryKeys(category)
    const candidates = keys
      .filter((key) => !ownerByCard.has(key) && !manualExcluded.has(key) && !logicalExcluded.has(key))
      .map((key) => ({ key, name: CARD_BY_KEY[key].name, probability: probabilities[key] || 0, information: informationValue[key] || 0 }))
      .sort((a, b) => b.probability - a.probability)
    const confirmed = keys.find((key) => envelopeConfirmed.has(key)) || ''
    const gap = candidates.length > 1 ? candidates[0].probability - candidates[1].probability : 100
    const certainty = confirmed ? 100 : clamp(Math.round((100 / Math.max(1, candidates.length)) * 0.55 + gap * 1.15))
    return [category.id, {
      total: keys.length,
      resolved: keys.filter((key) => resolvedCards.has(key)).length,
      remaining: candidates.length,
      confirmed,
      candidates,
      certainty,
    }]
  }))

  const playerIntel = game.players.map((player) => {
    const known = [...ownerByCard.values()].filter((playerId) => playerId === player.id).length
    const remaining = Math.max(0, player.cardCount - known)
    const impossible = impossibleByPlayer.get(player.id)?.size || 0
    const possible = ALL_CARDS.filter((card) => (
      !ownerByCard.has(card.key)
      && !envelopeConfirmed.has(card.key)
      && !impossibleByPlayer.get(player.id)?.has(card.key)
    )).length
    return {
      playerId: player.id,
      known,
      remaining,
      impossible,
      possible,
      completion: player.cardCount ? Math.round((known / player.cardCount) * 100) : 0,
    }
  })

  const unresolvedGroups = responseGroups.filter((group) => !group.cards.some((key) => ownerByCard.get(key) === group.playerId)).length
  const setupPenalty = me && myCards.length !== me.cardCount ? 18 : 0
  const caseHealth = clamp(100 - contradictions.length * 24 - setupPenalty)
  const intelligenceScore = clamp(Math.round(progress * 0.65 + Math.min(20, game.turns.length * 2) + caseHealth * 0.15))

  const insights = []
  if (contradictions.length) {
    insights.push({ tone: 'danger', icon: '!', title: 'Revisa una contradicción', text: contradictions[0], tab: 'analysis' })
  }
  if (me && myCards.length !== me.cardCount) {
    insights.push({ tone: 'warning', icon: '🖐️', title: 'Tu mano está incompleta', text: `Registraste ${myCards.length} de ${me.cardCount} cartas. Completarla mejora todas las deducciones.`, action: 'setup' })
  }
  const almostSolved = Object.entries(categoryStats).find(([, stats]) => !stats.confirmed && stats.remaining === 2)
  if (almostSolved) {
    const category = CATEGORIES.find((item) => item.id === almostSolved[0])
    insights.push({ tone: 'priority', icon: category?.icon || '◎', title: `${category?.label || 'Categoría'} casi resuelta`, text: `Solo quedan ${almostSolved[1].candidates.map((item) => item.name).join(' y ')}.`, tab: 'analysis' })
  }
  if (envelopeConfirmed.size) {
    insights.push({ tone: 'success', icon: '✓', title: `${envelopeConfirmed.size}/3 cartas del sobre confirmadas`, text: [...envelopeConfirmed].map((key) => CARD_BY_KEY[key]?.name).filter(Boolean).join(' · '), tab: 'analysis' })
  }
  if (unresolvedGroups) {
    insights.push({ tone: 'info', icon: '◈', title: `${unresolvedGroups} respuesta${unresolvedGroups === 1 ? '' : 's'} aún abierta${unresolvedGroups === 1 ? '' : 's'}`, text: 'Nuevos turnos pueden revelar cuál carta mostró cada jugador.', tab: 'record' })
  }
  if (!game.turns.length) {
    insights.push({ tone: 'info', icon: '＋', title: 'Registra el primer turno', text: 'La inteligencia del caso aumenta con cada respuesta, negación y carta vista.', tab: 'record' })
  }
  if (!insights.length) {
    insights.push({ tone: 'success', icon: '✓', title: 'Investigación consistente', text: 'No detecté contradicciones. Continúa con la pregunta recomendada.', tab: 'record' })
  }

  return {
    ownerByCard: ownerObject,
    ownerSourceByCard: Object.fromEntries(sourceByCard),
    impossibleByPlayer: impossibleObject,
    possibleOwnersByCard,
    envelopeConfirmed: [...envelopeConfirmed],
    manualExcluded: [...manualExcluded],
    logicalExcluded: [...logicalExcluded],
    probabilities,
    informationValue,
    recommendation,
    recommendationDetails,
    categoryStats,
    playerIntel,
    insights: insights.slice(0, 4),
    caseHealth,
    intelligenceScore,
    contradictions,
    responseGroups,
    unresolvedGroups,
    discardedCards: [...discardedCards],
    myCards,
    ownedCount: ownerByCard.size,
    progress,
    resolvedCount: resolvedCards.size,
    unresolvedCount: ALL_CARDS.length - resolvedCards.size,
  }
}

export function scoreSuggestion(game, draft, analysis) {
  const keys = trioKeys(draft)
  if (keys.length !== 3) {
    return { score: 0, label: 'Incompleta', tone: 'danger', reasons: ['Selecciona las tres cartas.'], cardScores: {} }
  }

  const cardScores = {}
  const reasons = []
  let total = 0
  let knownCount = 0

  keys.forEach((key) => {
    const owner = analysis.ownerByCard[key]
    const confirmed = analysis.envelopeConfirmed.includes(key)
    const excluded = analysis.manualExcluded.includes(key) || analysis.logicalExcluded.includes(key)
    let value = analysis.informationValue[key] || 0
    if (owner || excluded) {
      value = 8
      knownCount += 1
    }
    if (confirmed) value = 45
    cardScores[key] = value
    total += value
  })

  let score = Math.round(total / 3)
  if (!knownCount) {
    score += 10
    reasons.push('Las tres cartas siguen activas y pueden producir información nueva.')
  } else if (knownCount === 1) {
    reasons.push('Una carta conocida puede servir como control para aislar la respuesta.')
  } else {
    score -= 12
    reasons.push('Incluye varias cartas ya resueltas; aprenderás menos con esta pregunta.')
  }

  const currentRoom = game.currentRoom
  if (currentRoom && draft.room === currentRoom) {
    score += 4
    reasons.push('La habitación coincide con tu ubicación registrada.')
  }

  const averageEnvelope = keys.reduce((sum, key) => sum + (analysis.probabilities[key] || 0), 0) / 3
  if (averageEnvelope >= 32) reasons.push('Combina candidatos fuertes del sobre.')

  score = clamp(score)
  const label = score >= 82 ? 'Excelente' : score >= 66 ? 'Muy buena' : score >= 48 ? 'Útil' : 'Débil'
  const tone = score >= 82 ? 'success' : score >= 66 ? 'primary' : score >= 48 ? 'warning' : 'danger'

  return { score, label, tone, reasons: reasons.slice(0, 2), cardScores }
}

export function validateTurn(game, draft, analysis) {
  if (!draft.actorId) return 'Selecciona quién realizó el turno.'
  if (draft.outcome === 'no-suggestion') return ''
  if (!draft.suspect || !draft.weapon || !draft.room) return 'Selecciona sospechoso, arma y habitación.'

  const cards = trioKeys(draft)
  if (cards.length !== 3) return 'La sugerencia contiene una carta no válida.'

  if (['responded', 'exact'].includes(draft.outcome) && !draft.responderId) {
    return 'Selecciona quién mostró la carta.'
  }

  if (draft.outcome === 'exact') {
    if (!draft.exactCardKey || !cards.includes(draft.exactCardKey)) return 'Selecciona cuál de las tres cartas viste.'
  }

  if (draft.outcome === 'self-showed') {
    const me = game.players.find((player) => player.isMe)
    if (!draft.exactCardKey || !cards.includes(draft.exactCardKey)) return 'Selecciona cuál carta mostraste.'
    if (!me?.knownCards.includes(draft.exactCardKey)) return 'Solo puedes mostrar una carta que esté registrada en tu mano.'
  }

  if (draft.outcome === 'none') {
    const knownToOthers = cards.some((key) => analysis.ownerByCard[key] && analysis.ownerByCard[key] !== draft.actorId)
    if (knownToOthers) return 'No puede registrarse “nadie mostró”: una de las cartas pertenece a otro jugador.'
  }

  if (draft.responderId === draft.actorId) return 'La persona que preguntó no puede responderse a sí misma.'
  return ''
}
