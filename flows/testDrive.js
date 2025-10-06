// flows/testDrive.js
const pool = require('../db');
const { generateResponse } = require('../utils/responseGenerator');

/**
 * Test Drive Flow
 * Saves a test drive booking in DB
 */
async function handleTestDrive(slots = {}) {
  const { car, date, time, name, phone, location } = slots;

  try {
    const query = `
      INSERT INTO test_drive_bookings
        (user_name, phone, car_id, date, time, location)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id
    `;
    const values = [
      name || 'Unknown',
      phone || null,
      car || null,
      date || null,
      time || null,
      location || null
    ];
    const result = await pool.query(query, values);

    console.log("📅 Test drive booked:", result.rows[0].id);

    return await generateResponse(
      { type: 'text', data: { text: `✅ Your test drive has been booked for ${car || 'a car'} on ${date || '...'} at ${time || '...'}.
Our team will contact you at ${phone || 'your phone number'}.` } },
      { to: (slots._userPhone || slots.userPhone || ''), paraphrase: false }
    );
  } catch (e) {
    console.error("DB error in testDrive flow:", e);
    return await generateResponse(
      { type: 'text', data: { text: "⚠️ Couldn’t save your test drive booking. Please try again later." } },
      { to: (slots._userPhone || slots.userPhone || '') }
    );
  }
}

module.exports = { handleTestDrive };
