import history from '../data/recipientHistory.json' with { type: 'json' };

// Only persisted reads may consult this catalog. Derive retirements against
// the caller's active defaults so restored recipients automatically work again.
export const recipientHistory = history;

export const historicalRecipientIds = new Map(
  Object.entries(history).flatMap(([id, { names }]) => names.map((name) => [name, id]))
);
