// utils/slotRequirements.js

/**
 * Defines which slots each flow (intent) requires.
 * Each slot has a validator and a prompt for clarification.
 */

const requirements = {
  browse: {
    required: ['type', 'brand', 'budgetMax'],
    prompts: {
      type: "What type of car are you looking for? (SUV, Sedan, Hatchback, etc.)",
      brand: "Do you have a preferred brand? (Hyundai, Honda, Toyota, etc.)",
      budgetMax: "What’s your budget range? (e.g. under 10 lakhs, 10-15 lakhs)"
    }
  },
  valuation: {
    required: ['brand', 'year', 'kms', 'fuel'],
    prompts: {
      brand: "Which brand is your car?",
      year: "What’s the year of manufacture?",
      kms: "How many kilometers has it run?",
      fuel: "What fuel type? (Petrol, Diesel, Electric, CNG)"
    }
  },
  contact: {
    required: ['action'],
    prompts: {
      action: "Would you like to call us directly or request a callback?"
    }
  },
  about: {
    required: ['section'],
    prompts: {
      section: "What would you like to know? (Company Story, Services, Locations)"
    }
  },
  book: {
    required: ['car', 'date', 'time'],
    prompts: {
      car: "Which car would you like a test drive for?",
      date: "What date suits you for the test drive?",
      time: "What time works best? (Morning, Afternoon, Evening)"
    }
  }
};

function getMissingSlots(intent, filledSlots = {}) {
  if (!requirements[intent]) return [];
  const { required } = requirements[intent];
  return required.filter(slot => !filledSlots[slot]);
}

function getPromptFor(intent, slot) {
  return requirements[intent]?.prompts?.[slot] || null;
}

function buildConfirmation(intent, slots) {
  if (!intent || !requirements[intent]) return null;

  if (intent === 'browse') {
    return `So you’re looking for a ${slots.type || '...'} from ${slots.brand || 'any brand'} under ₹${slots.budgetMax || '...'} ?`;
  }
  if (intent === 'valuation') {
    return `You want a valuation for your ${slots.year || '...'} ${slots.brand || '...'} (${slots.fuel || '...'}, ${slots.kms || '...'} km). Is that correct?`;
  }
  if (intent === 'book') {
    return `You’d like to book a test drive for ${slots.car || '...'} on ${slots.date || '...'} at ${slots.time || '...'} ?`;
  }
  return null;
}

module.exports = { requirements, getMissingSlots, getPromptFor, buildConfirmation };
