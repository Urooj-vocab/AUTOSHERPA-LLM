// flows/valuation.js
const pool = require('../db');
const { generateResponse } = require('../utils/responseGenerator');

/**
 * Valuation Flow
 * Inserts a valuation request into car_valuations table.
 * Optionally returns an estimated price range (if you want to extend later).
 */
async function handleValuation(slots = {}) {
  const { brand, model, year, fuel, kms, condition, name, phone, location } = slots;

  try {
    const query = `
      INSERT INTO car_valuations
        (brand, model, year, fuel, kms, condition, name, phone, location, status)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'active')
      RETURNING id
    `;
    const values = [brand, model, year, fuel, kms, condition, name, phone, location];
    const result = await pool.query(query, values);

    console.log("📥 Valuation request saved:", result.rows[0].id);

    return await generateResponse(
      { type: 'text', data: { text: `✅ Got it! We’ve recorded your ${year || ''} ${brand || ''} ${model || ''} for valuation. Our team will get back to you shortly.` } },
      { to: (slots._userPhone || slots.userPhone || ''), paraphrase: false }
    );
  } catch (e) {
    console.error("DB error in valuation flow:", e);
    return await generateResponse(
      { type: 'text', data: { text: "⚠️ Couldn’t save your valuation request. Please try again later." } },
      { to: (slots._userPhone || slots.userPhone || '') }
    );
  }
}

module.exports = { handleValuation };
