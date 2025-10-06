// utils/ruleEngine.js
const {
  extractBrowseSlots,
  extractValuationSlots,
  extractContactSlots,
  extractAboutSlots
} = require('./intentExtractor');

/**
 * Simple keyword maps for quick intent scoring.
 * We keep this deterministic; we’ll add LLM fallback later.
 */
const INTENT_KEYWORDS = {
  browse: ['browse', 'buy', 'see', 'show', 'find', 'cars', 'view'],
  valuation: ['valuation', 'value', 'sell', 'resale', 'price my car', 'estimate'],
  contact: ['contact', 'call', 'phone', 'email', 'address', 'location', 'reach'],
  about: ['about', 'who are you', 'dealer', 'showroom', 'hours', 'timing', 'story'],
  book: ['test drive', 'book', 'schedule', 'appointment']
};

function scoreFor(text, keywords) {
  const lower = text.toLowerCase();
  let hits = 0;
  for (const k of keywords) if (lower.includes(k)) hits++;
  // keep score 0..1; a couple of hits is usually enough
  const denom = Math.max(2, Math.ceil(keywords.length / 3));
  return Math.min(1, hits / denom);
}

/**
 * Classify a message and extract entities via the existing extractors.
 * Returns { intent, entities, confidence, scores }
 */
async function classifyMessage(message = '', session = {}) {
  const text = String(message || '').trim();
  if (!text) return { intent: null, entities: {}, confidence: 0, scores: {} };

  const scores = {
    browse: scoreFor(text, INTENT_KEYWORDS.browse),
    valuation: scoreFor(text, INTENT_KEYWORDS.valuation),
    contact: scoreFor(text, INTENT_KEYWORDS.contact),
    about: scoreFor(text, INTENT_KEYWORDS.about),
    book: scoreFor(text, INTENT_KEYWORDS.book),
  };

  // pick best-scoring intent (>= 0.3 to avoid noise)
  let best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
  let intent = null, confidence = 0, entities = {};

  if (best && best[1] >= 0.3) {
    intent = best[0];
    confidence = best[1];
  }

  // Extract entities using your existing extractors
  try {
    if (intent === 'browse') {
      entities = await extractBrowseSlots(text);
    } else if (intent === 'valuation') {
      entities = await extractValuationSlots(text);
    } else if (intent === 'contact') {
      entities = await extractContactSlots(text);
    } else if (intent === 'about') {
      entities = await extractAboutSlots(text);
    } else {
      // unknown: try browse/valuation extractors opportunistically
      const b = await extractBrowseSlots(text);
      const v = await extractValuationSlots(text);
      // choose the one with more fields
      entities = Object.keys(v || {}).length > Object.keys(b || {}).length ? v : b;
    }
  } catch (e) {
    // keep it silent; we don’t want to break the flow
    console.error('ruleEngine extraction error:', e.message);
  }

  // boost confidence if we actually extracted useful entities
  const fields = Object.keys(entities || {}).length;
  if (fields >= 2) confidence = Math.max(confidence, 0.6);
  else if (fields === 1) confidence = Math.max(confidence, 0.5);

  return { intent, entities, confidence, scores };
}

module.exports = { classifyMessage };
