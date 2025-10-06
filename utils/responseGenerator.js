const { paraphraseText } = require('./llmHandler');

/**
 * Build a WhatsApp-compatible payload. Selectively applies paraphrasing
 * when options.paraphrase is true and LLM is enabled.
 *
 * payload: { type, data }
 * options: { to, paraphrase }
 */
async function generateResponse(payload, options = {}) {
  const { type, data } = payload || {};
  const to = options.to;

  switch (type) {
    case 'text': {
      let text = data && data.text ? data.text : '';
      const shouldParaphrase = options.paraphrase || false;
      if (shouldParaphrase && (process.env.LLM_ENABLED === 'true' || process.env.LLM_ENABLED === '1')) {
        try {
          const out = await paraphraseText(text);
          if (out && out.length > 0) text = out;
        } catch (err) {
          console.error('Paraphrase error:', err && err.message ? err.message : err);
        }
      }

      return {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'text',
        text: { body: text }
      };
    }

    // Keep other structured payloads unchanged
    case 'buttons':
    case 'list':
    case 'media':
      return payload;

    default:
      return payload;
  }
}

module.exports = { generateResponse };
