import { recipientHistory } from '../constants/recipientHistory.js';
import { normalizeUserAssumptions, pruneObject, validateAssumptionsShape } from './assumptionsNormalization.js';

// The snapshot API returns immutable, cacheable records. Validate the original
// record on both sides, including any edits the current client will skip.
// Editor changes and new snapshots must still use the current schema alone.
export const getStoredAssumptionsDefaults = (assumptions, defaults, { recoverUnknown = false } = {}) => {
  let recipients;
  for (const [id, entry] of Object.entries(assumptions?.recipients || {})) {
    const current = defaults.recipients[id];
    const published = Object.hasOwn(recipientHistory, id);
    // A local browser can have visited a newer release before a rollback.
    // Validate unknown entries against known causes before skipping them.
    // Never synthesize associations for known IDs or external snapshots.
    if (!published && (!recoverUnknown || current || !/^[a-z0-9_-]+$/i.test(id))) continue;
    const former = published
      ? recipientHistory[id].categories
      : Object.keys(entry?.categories ?? {}).filter((key) => Object.hasOwn(defaults.categories, key));
    const missing = former.filter((category) => !Object.hasOwn(current?.categories || {}, category));
    if (current && !missing.some((category) => Object.hasOwn(entry?.categories || {}, category))) continue;

    recipients ??= { ...defaults.recipients };
    const categories = { ...current?.categories };
    for (const category of missing) categories[category] = {};
    recipients[id] = { categories };
  }
  return recipients ? { ...defaults, recipients } : defaults;
};

// Return null when no migration is needed. Never translate a grantee's
// assumptions into overrides on the foundation that funded it.
export const migrateRetiredOverrides = (assumptions, defaults, createError, options) => {
  const schema = getStoredAssumptionsDefaults(assumptions, defaults, options);
  if (schema === defaults) return null;

  // Inspect the original before normalization. A deliberate 1x reset of a
  // retired recipient's own override could otherwise look like a no-op.
  validateAssumptionsShape(assumptions, schema, createError);
  const data = { ...assumptions, recipients: { ...assumptions.recipients } };
  const skipped = [];
  pruneObject(data, 'recipients', (id, recipient) => {
    if (schema.recipients[id] === defaults.recipients[id]) return false;
    const current = defaults.recipients[id];
    if (!current) {
      skipped.push(recipientHistory[id]?.names.at(-1) ?? id);
      return true;
    }

    const retained = { categories: { ...recipient.categories } };
    pruneObject(retained, 'categories', (category) => {
      if (Object.hasOwn(current.categories, category)) return false;
      skipped.push(`${current.name} (${defaults.categories[category].name})`);
      return true;
    });
    data.recipients[id] = retained;
    return !retained.categories;
  });
  return { assumptions: normalizeUserAssumptions(data, defaults, createError), skipped };
};

export const describeSkippedOverrides = (skipped) => {
  const names = skipped.slice(0, 3).join(', ');
  const more = skipped.length > 3 ? ` and ${skipped.length - 3} more` : '';
  return `Skipped settings for ${names}${more} because the data for those settings changed.`;
};
