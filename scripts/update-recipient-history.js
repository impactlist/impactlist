import fs from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';
import { recipientsById } from '../src/data/generatedData.js';

// Append-only. A published pair can outlive its last donation in a library,
// a shared link or an applied edit. Keep old display names for legacy calculators.
const file = new URL('../src/data/recipientHistory.json', import.meta.url);
const original = fs.readFileSync(file, 'utf8');
const history = JSON.parse(original);
const previousFile = process.argv[2] === '--check' && process.argv[3];
if (previousFile) {
  const previous = JSON.parse(fs.readFileSync(previousFile, 'utf8'));
  for (const [id, record] of Object.entries(previous)) {
    for (const field of ['names', 'categories']) {
      if (record[field].some((value) => !history[id]?.[field].includes(value))) {
        throw new Error(`Lost published ${field} for ${id}. Keep the history when retiring a recipient.`);
      }
    }
  }
}
for (const [id, { name, categories }] of Object.entries(recipientsById)) {
  const prior = history[id] ?? { names: [], categories: [] };
  history[id] = {
    names: [...new Set([...prior.names, name])],
    categories: [...new Set([...prior.categories, ...Object.keys(categories)])].sort(),
  };
}
const lines = Object.keys(history)
  .sort()
  .map((id) => '  ' + JSON.stringify(id) + ': ' + JSON.stringify(history[id]));
const updated = '{\n' + lines.join(',\n') + '\n}\n';
if (process.argv.includes('--check')) {
  if (original !== updated)
    throw new Error(
      'New recipient names or categories. Run npm run generate-data && node scripts/update-recipient-history.js and include the updated history.'
    );
} else {
  fs.writeFileSync(file, updated);
}
