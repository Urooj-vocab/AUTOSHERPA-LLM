// utils/llmHandler.js
// Lightweight REST-based Gemini (Generative Language) fallback using axios.
// We use the v1 REST endpoints directly to avoid SDK compatibility issues.
try {
  require('dotenv').config();
} catch (_) {}

const axios = require('axios');

const API_KEY = process.env.GEMINI_API_KEY;
const DEFAULT_MODEL = process.env.GEMINI_MODEL || 'models/gemini-2.5-flash';

// Try to load SDK if present to prefer it for paraphrasing (optional)
let GoogleGenerativeAI = null;
try {
  GoogleGenerativeAI = require('@google/generative-ai').GoogleGenerativeAI;
} catch (_) {
  GoogleGenerativeAI = null;
}

const genAISDK = (API_KEY && GoogleGenerativeAI) ? new GoogleGenerativeAI(API_KEY) : null;

if (!API_KEY) {
  console.warn('⚠️ GEMINI_API_KEY not set. LLM fallback disabled.');
}

async function callGemini(userMsg) {
  if (!API_KEY) return { intent: null, entities: {}, confidence: 0, llmUsed: false };

  const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
  const url = `https://generativelanguage.googleapis.com/v1beta/${model}:generateContent`;

  const systemPrompt = `You are a strict intent and entity classifier for a car dealership WhatsApp bot.`;

  // Use the systemInstruction field and put the user's message in contents
  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: [
      { role: 'user', parts: [{ text: userMsg }] }
    ]
  };

  try {
    const res = await axios.post(url, body, { headers: { 'x-goog-api-key': API_KEY } });
    const data = res.data;

    // Attempt to extract text from the first candidate
    let text = '';
    if (data && data.candidates && data.candidates.length > 0) {
      const first = data.candidates[0];
      if (first && first.content && first.content.length > 0) {
        // join any text parts
        text = first.content.map(p => p.text || '').join('');
      }
    }

    if (!text) {
      console.warn('⚠️ Gemini returned empty text payload', data);
      return { intent: null, entities: {}, confidence: 0, llmUsed: false };
    }

    let parsed;
    try { parsed = JSON.parse(text); } catch (e) {
      console.error('⚠️ Gemini returned non-JSON:', text);
      return { intent: null, entities: {}, confidence: 0.5, llmUsed: true };
    }

    return { intent: parsed.intent || null, entities: parsed.entities || {}, confidence: 0.75, llmUsed: true };
  } catch (err) {
    console.error('❌ Gemini REST error:', (err.response && err.response.data) || err.message);
    return { intent: null, entities: {}, confidence: 0, llmUsed: false };
  }
}

/**
 * Paraphrases deterministic messages to a WhatsApp-friendly tone.
 * REST-first implementation; if SDK is available we use it (cleaner).
 */
async function paraphraseResponse(messageText) {
  if (!API_KEY && !genAISDK) return messageText;

  const modelName = process.env.GEMINI_MODEL || DEFAULT_MODEL;

  const systemPrompt = `You are a WhatsApp tone improver.\nRephrase the following text to sound natural, conversational, and user-friendly. Do NOT add new information. Keep emojis where useful, make it engaging but accurate. Reply with plain text only.`;

  // Prefer SDK if available
  if (genAISDK) {
    try {
      const model = genAISDK.getGenerativeModel({ model: modelName });
      const result = await model.generateContent({ contents: [{ role: 'user', parts: [{ text: systemPrompt + '\n\nOriginal: ' + messageText }] }] });
      const text = result && result.response && typeof result.response.text === 'function' ? result.response.text().trim() : '';
      return text || messageText;
    } catch (e) {
      console.error('❌ Gemini SDK paraphrase error:', e && e.message ? e.message : e);
      // fallthrough to REST attempt
    }
  }

  // REST fallback
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/${modelName}:generateContent`;
    const body = {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [ { role: 'user', parts: [{ text: messageText }] } ]
    };
    const res = await axios.post(url, body, { headers: { 'x-goog-api-key': API_KEY } });
    const data = res.data;
    let text = '';
    if (data && data.candidates && data.candidates.length > 0) {
      const first = data.candidates[0];
      if (first && first.content && first.content.length > 0) {
        text = first.content.map(p => p.text || '').join('').trim();
      }
    }
    return text || messageText;
  } catch (err) {
    console.error('❌ Gemini REST paraphrase error:', (err.response && err.response.data) || err.message);
    return messageText;
  }
}

// alias to match naming in responseGenerator examples
const paraphraseText = paraphraseResponse;

module.exports = { callGemini, paraphraseResponse, paraphraseText };
