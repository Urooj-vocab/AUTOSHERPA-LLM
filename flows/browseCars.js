// flows/browseCars.js
const pool = require('../db');
const { generateResponse } = require('../utils/responseGenerator');

/**
 * BrowseCars Flow
 * Uses collected slots (brand, type, budgetMax) to query cars table.
 */
async function handleBrowseCars(slots = {}) {
  const brand = slots.brand ? slots.brand.toLowerCase() : null;
  const type = slots.type ? slots.type.toLowerCase() : null;
  const budgetMax = slots.budgetMax || null;

  let conditions = [];
  let values = [];
  let i = 1;

  if (brand) {
    conditions.push(`LOWER(brand) = $${i++}`);
    values.push(brand);
  }
  if (type) {
    conditions.push(`LOWER(type) = $${i++}`);
    values.push(type);
  }
  if (budgetMax) {
    conditions.push(`price <= $${i++}`);
    values.push(budgetMax);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const query = `
    SELECT id, brand, model, type, year, kms, fuel, price
    FROM cars
    ${where}
    ORDER BY price ASC
    LIMIT 3
  `;

  try {
    const result = await pool.query(query, values);

    if (result.rows.length === 0) {
      return await generateResponse(
        { type: 'text', data: { text: "❌ Sorry, I couldn’t find any cars matching your filters. Would you like to adjust your budget or brand?" } },
        { to: (slots._userPhone || slots.userPhone || ''), paraphrase: true }
      );
    }

    // Build a list response
    const cars = result.rows.map(c => ({
      id: String(c.id),
      title: `${c.brand} ${c.model}`,
      description: `${c.year} • ${c.kms} km • ${c.fuel} • ₹${c.price.toLocaleString()}`
    }));

    return await generateResponse(
      {
        type: 'list',
        data: {
          header: "🚗 Available Cars",
          body: "Here are some cars you may like:",
          button: "View Cars",
          sections: [ { title: "Matching Cars", rows: cars } ]
        }
      },
      { to: (slots._userPhone || slots.userPhone || ''), paraphrase: true }
    );
  } catch (e) {
    console.error("DB error in browseCars flow:", e);
    return await generateResponse(
      { type: 'text', data: { text: "⚠️ Something went wrong while fetching cars. Please try again later." } },
      { to: (slots._userPhone || slots.userPhone || '') }
    );
  }
}

module.exports = { handleBrowseCars };
