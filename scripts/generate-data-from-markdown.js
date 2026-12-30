#!/usr/bin/env node

/* eslint-env node */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import matter from 'gray-matter';
import { glob } from 'glob';
// Shared validation modules (pure ES6, also used by app startup validation).
// The pipeline test harness copies these into its temp workspaces.
import {
  assertSafeIdentifier,
  assertValidEffectFieldValue,
  assertValidEntityId,
  assertValidTimeInterval,
  validateCategory,
  validateRecipient,
  validateRecipientEffectAgainstBase,
} from '../src/utils/dataValidation.js';
import { CHALLENGE_ASSUMPTION_TITLE_PREFIX } from '../src/utils/constants.js';
import { resolveSiteOrigin } from './siteOrigin.js';
import {
  GLOBAL_PARAMETER_NAMES,
  assertValidGlobalParameters,
  getGlobalParameterError,
} from '../src/utils/globalParameterRules.js';

// Get current directory path in ES modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Paths
const categoriesDir = path.join(__dirname, '../content/categories');
const donorsDir = path.join(__dirname, '../content/donors');
const recipientsDir = path.join(__dirname, '../content/recipients');
const donationsDir = path.join(__dirname, '../content/donations');
const globalParametersFile = path.join(__dirname, '../content/globalParameters.md');
const assumptionProfilesDir = path.join(__dirname, '../content/assumptions/profiles');
const outputFile = path.join(__dirname, '../src/data/generatedData.js');

const QALY_LINK_WITH_TOOLTIP = `[QALY](https://en.wikipedia.org/wiki/Quality-adjusted_life_year "tooltip:qaly")`;
const QALYS_LINK_WITH_TOOLTIP = `[QALYs](https://en.wikipedia.org/wiki/Quality-adjusted_life_year "tooltip:qaly")`;

// {{CHALLENGE_ASSUMPTION:n}} renders a "Challenge assumption" link that opens the feedback form
// (the same form CONTRIBUTION_NOTE links to) with its first field pre-filled to identify the
// page and assumption number being challenged. The entry id targets the form's
// "What's your feedback?" paragraph field.
const CHALLENGE_FORM_PREFILL_URL =
  'https://docs.google.com/forms/d/e/1FAIpQLSeyolsqiakbi83k8GKUj91_sWbuxu1rW-RKTnSOZ-8IU7veNQ/viewform?usp=pp_url&entry.899420459=';

// The pre-filled text ends with a newline so the respondent's cursor starts on the line
// below the reference when the field gains focus. The markdown link title carries the
// accessible label behind CHALLENGE_ASSUMPTION_TITLE_PREFIX, which also tells
// MarkdownContent to render the link as the chip-styled button.
function prefilledFormLink(linkText, prefillText, ariaLabel) {
  // encodeURIComponent leaves ' ( ) unescaped; encode them too so the URL survives
  // markdown link syntax regardless of the page name.
  const encoded = encodeURIComponent(prefillText).replace(
    /[()']/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `[${linkText}](${CHALLENGE_FORM_PREFILL_URL}${encoded} "${CHALLENGE_ASSUMPTION_TITLE_PREFIX}${ariaLabel}")`;
}

// `sectionLabel` (the optional second token argument) disambiguates pages with several
// Assumptions sections whose numbering each restarts at 1 (e.g. ai_capabilities'
// per-effect sections). The accessible label repeats the number and section so screen
// readers can tell a page's many identically-worded challenge buttons apart.
function challengeAssumptionLink(pageKind, pageName, assumptionNumber, sectionLabel) {
  const section = sectionLabel ? ` (under '${sectionLabel}')` : '';
  const prefill = `Challenging assumption ${assumptionNumber}${section} on the '${pageName}' ${pageKind} page:\n`;
  const ariaLabel = `Challenge assumption ${assumptionNumber}${section}`;
  return prefilledFormLink('Challenge assumption', prefill, ariaLabel);
}

// Page-level "submit feedback" button used by the boilerplate notes (CONTRIBUTION_NOTE
// and the injected PAGE_FEEDBACK_NOTE): same form and chip styling as the challenge
// links, pre-filled with the page instead of a numbered assumption.
function submitFeedbackLink(pageKind, pageName) {
  const prefill = `Feedback about the '${pageName}' ${pageKind} page:\n`;
  return prefilledFormLink('submit feedback', prefill, 'Submit feedback about this page');
}

// Enforce the challenge-token contract documented in content/CLAUDE.md: inside every
// "Assumptions" section, each numbered item ends with a {{CHALLENGE_ASSUMPTION:n}} token
// whose n matches the item's visible number; pages with several Assumptions sections
// additionally label each token with its enclosing heading; tokens appear nowhere else.
// Enforced at build time so list edits can't silently mislabel challenge-form feedback.
function validateChallengeAssumptionTokens(content, context) {
  const fail = (message) => {
    throw new Error(`Error: ${context} ${message}`);
  };

  const lines = content.split('\n');
  const headingStack = []; // headingStack[level] = latest non-Assumptions heading at that level
  let inFence = false;
  let section = null;
  const sections = [];
  const closeSection = () => {
    if (section) sections.push(section);
    section = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^```/.test(line.trim())) inFence = !inFence;
    if (inFence) continue;

    const heading = line.match(/^(#{1,6})\s+(.+?)\s*$/);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2];
      if (section && level <= section.level) closeSection();
      if (!section && /^assumptions$/i.test(text)) {
        // Parent = nearest enclosing heading shallower than the Assumptions heading.
        section = { level, parent: headingStack.slice(0, level).filter(Boolean).pop() ?? null, items: [] };
      } else if (!section) {
        headingStack[level] = text;
        headingStack.length = level + 1; // deeper headings are no longer enclosing
      }
      continue;
    }
    if (!section) continue;

    const item = line.match(/^\s{0,3}(\d+)\.\s/);
    if (item) {
      section.items.push({ num: Number(item[1]), end: i });
    } else if (section.items.length > 0 && line.trim() !== '') {
      // Indented lines, and non-blank lines directly after the item, continue the item.
      const last = section.items[section.items.length - 1];
      const prevBlank = lines[i - 1].trim() === '';
      if (/^\s{2,}/.test(line) || (!prevBlank && last.end === i - 1)) last.end = i;
    }
  }
  closeSection();

  const itemsByEndLine = new Map();
  for (const s of sections) {
    for (const it of s.items) itemsByEndLine.set(it.end, { ...it, parent: s.parent });
  }
  const useLabels = sections.length > 1;

  const tokenRe = /\{\{CHALLENGE_ASSUMPTION:(\d+)(?::([^}]+))?\}\}/g;
  for (let i = 0; i < lines.length; i++) {
    const matches = [...lines[i].matchAll(tokenRe)];
    const expected = itemsByEndLine.get(i);
    if (!expected) {
      if (matches.length > 0) {
        fail(
          `has ${matches[0][0]} on line ${i + 1}, but the token is only allowed at the end of a numbered item's last line inside an Assumptions section.`
        );
      }
      continue;
    }
    if (matches.length === 0) {
      fail(
        `assumption ${expected.num} (ending on line ${i + 1}) is missing its {{CHALLENGE_ASSUMPTION:${expected.num}}} token.`
      );
    }
    if (matches.length > 1) {
      fail(`assumption ${expected.num} (line ${i + 1}) has more than one challenge token.`);
    }
    const [token, number, label] = matches[0];
    if (!lines[i].trimEnd().endsWith(token)) {
      fail(`assumption ${expected.num} (line ${i + 1}) must end with its challenge token; found ${token} mid-line.`);
    }
    if (Number(number) !== expected.num) {
      fail(`assumption ${expected.num} (line ${i + 1}) carries mismatched token ${token}.`);
    }
    if (useLabels) {
      if (label !== expected.parent) {
        fail(
          `assumption ${expected.num} (line ${i + 1}) must carry its enclosing section as a label: expected {{CHALLENGE_ASSUMPTION:${expected.num}:${expected.parent}}}, found ${token}.`
        );
      }
    } else if (label) {
      fail(
        `assumption ${expected.num} (line ${i + 1}) has section label '${label}', but this page has only one Assumptions section, so the label must be omitted.`
      );
    }
  }
}

// Shared text variables for markdown substitution
const MARKDOWN_VARIABLES = {
  GLOBAL_ASSUMPTIONS_NOTE: `_All estimates rely on global assumptions, such as years per life, discounting, population growth, and how far into the future we care about. You can view or edit these on the [Assumptions page](/assumptions). Additional assumptions specific to this estimate follow._`,
  QALY: QALY_LINK_WITH_TOOLTIP,
  QALYS: QALYS_LINK_WITH_TOOLTIP,
  STANDARD_QALY_METHOD_NOTE: `We arrive at the cost per life by estimating the cost per ${QALY_LINK_WITH_TOOLTIP} and multiplying this by the global years-per-life parameter, which is shown with the other global parameters on the [Assumptions page](/assumptions).`,
  RECIPIENT_DEFAULT_JUSTIFICATION: `The cost per life of this recipient is assumed to be the same as for the baseline for each of its cause areas.
You can see how these cost per life values were calculated by going to the pages of its associated cause areas (see above).`,
  // Inline definition tooltip for the term "plausible range". Use at the FIRST mention of
  // a plausible range on a page; the link is rendered as a hover/tap tooltip (not a link)
  // by MarkdownContent's CustomLink, with the text sourced from src/constants/contentTooltips.js.
  // PLAUSIBLE_RANGE_CAP is the sentence-case variant for the start of a sentence or label;
  // PLAUSIBLE_RANGES is the plural (used in the cost-per-life "Point estimates and plausible
  // ranges" heading, where the tooltip labels the parenthetical ranges in that section).
  PLAUSIBLE_RANGE: `[plausible range](#tooltip:plausible-range)`,
  PLAUSIBLE_RANGE_CAP: `[Plausible range](#tooltip:plausible-range)`,
  PLAUSIBLE_RANGES: `[plausible ranges](#tooltip:plausible-range)`,
};

// Variables that embed the page's pre-filled "submit feedback" button, so they can only
// be substituted on content types that carry page context (category, recipient, and
// assumption files). PAGE_FEEDBACK_NOTE is injected automatically at the top of every
// authored justification (see injectPageFeedbackNote); writing it manually also works.
const PAGE_MARKDOWN_VARIABLES = {
  CONTRIBUTION_NOTE: (page) =>
    `_These estimates are approximate and we welcome contributions to improve them. You can ${submitFeedbackLink(page.kind, page.name)} or get more involved [here](https://github.com/impactlist/impactlist/blob/master/CONTRIBUTING.md)._`,
  PAGE_FEEDBACK_NOTE: (page) =>
    `_If you think anything on this page is wrong, please ${submitFeedbackLink(page.kind, page.name)}._`,
};

// The top-of-justification feedback note goes only on pages with an authored write-up.
// A line that is exactly a {{TOKEN}} is shared boilerplate by definition (default
// justification, contribution note, global-assumptions note, ...), so a body whose
// every line is a heading or a full-line token has nothing page-specific to be wrong
// about. Matching the token SHAPE rather than a name list keeps this from drifting
// when new shared variables are added.
const FULL_LINE_TOKEN_PATTERN = /^\{\{[A-Z0-9_]+(?::[^}]*)?\}\}$/;

function hasAuthoredJustification(content) {
  if (!content) return false;
  return content.split('\n').some((line) => {
    const trimmed = line.trim();
    return trimmed !== '' && !/^#{1,6}\s/.test(trimmed) && !FULL_LINE_TOKEN_PATTERN.test(trimmed);
  });
}

// Prepend the {{PAGE_FEEDBACK_NOTE}} token to authored justifications — after the
// leading heading when the body starts with one, so the note reads as part of the
// section rather than a banner floating above its title.
function injectPageFeedbackNote(content) {
  // A hand-placed token overrides the automatic position.
  if (!hasAuthoredJustification(content) || content.includes('{{PAGE_FEEDBACK_NOTE}}')) return content;
  const lines = content.split('\n');
  const firstContentIndex = lines.findIndex((line) => line.trim() !== '');
  const insertAt = /^#{1,6}\s/.test(lines[firstContentIndex].trim()) ? firstContentIndex + 1 : firstContentIndex;
  // Blank lines on BOTH sides: without the trailing one, a body whose next
  // line is immediate prose (e.g. a heading with no blank line under it, or
  // a headingless body) would merge the note and the prose into one
  // markdown paragraph.
  lines.splice(insertAt, 0, '', '{{PAGE_FEEDBACK_NOTE}}', '');
  return lines.join('\n');
}

// glob does not guarantee result ordering (it's filesystem-dependent), and
// loader insertion order leaks into the generated output. Sort for
// deterministic builds.
function sortedGlobSync(pattern) {
  return glob.sync(pattern).sort();
}

// Reject unknown frontmatter keys: a typo'd key (e.g. 'effect:' for
// 'effects:') would otherwise be silently ignored and the site would ship
// default values with no error.
function assertOnlyKnownKeys(obj, allowedKeys, context) {
  for (const key of Object.keys(obj)) {
    if (!allowedKeys.has(key)) {
      throw new Error(`Error: ${context} has unknown field '${key}'. Allowed fields: ${[...allowedKeys].join(', ')}.`);
    }
  }
}

// Track entity ids across files so two files declaring the same id fail the
// build instead of silently last-write-winning in glob order.
function assertUniqueId(seenIds, id, fileName, entityLabel) {
  const existingFile = seenIds.get(id);
  if (existingFile) {
    throw new Error(
      `Error: Duplicate ${entityLabel} id "${id}" declared in both ${existingFile} and ${fileName}. Ids must be unique.`
    );
  }
  seenIds.set(id, fileName);
}

// Replace {{VARIABLE_NAME}} placeholders with actual values. `page` ({kind, name}) enables the
// parameterized {{CHALLENGE_ASSUMPTION:n}} token on the content types that support it.
function replaceVariables(content, context = 'content', page = null) {
  if (!content) return content;
  let result = content;
  for (const [key, value] of Object.entries(MARKDOWN_VARIABLES)) {
    result = result.replace(new RegExp(`\\{\\{${key}\\}\\}`, 'g'), value);
  }

  for (const [key, buildValue] of Object.entries(PAGE_MARKDOWN_VARIABLES)) {
    const token = `{{${key}}}`;
    if (!result.includes(token)) continue;
    if (!page) {
      throw new Error(
        `Error: ${context} contains ${token}, which is only supported in category, recipient, and assumption files.`
      );
    }
    result = result.replaceAll(token, buildValue(page));
  }

  if (page) {
    validateChallengeAssumptionTokens(result, context);
  }

  result = result.replace(
    /\{\{CHALLENGE_ASSUMPTION:(\d+)(?::([^}]+))?\}\}/g,
    (token, assumptionNumber, sectionLabel) => {
      if (!page) {
        throw new Error(
          `Error: ${context} contains ${token}, which is only supported in category, recipient, and assumption files.`
        );
      }
      return challengeAssumptionLink(page.kind, page.name, assumptionNumber, sectionLabel);
    }
  );

  // A leftover {{TOKEN}} or {{TOKEN:arg}} means a typo'd or unknown variable that would ship
  // as literal text on the site.
  const leftover = result.match(/\{\{[A-Z0-9_]+(?::[^}]*)?\}\}/);
  if (leftover) {
    throw new Error(
      `Error: ${context} contains unreplaced placeholder ${leftover[0]}. Known variables: ${[...Object.keys(MARKDOWN_VARIABLES), ...Object.keys(PAGE_MARKDOWN_VARIABLES)].join(', ')}.`
    );
  }

  return result;
}

function getRawFrontmatterScalar(fileContent, key) {
  const frontmatterMatch = fileContent.match(/^---\s*\n([\s\S]*?)\n---/);
  if (!frontmatterMatch) {
    return null;
  }

  const fieldMatch = frontmatterMatch[1].match(new RegExp(`^${key}:\\s*(.+)$`, 'm'));
  return fieldMatch ? fieldMatch[1].trim() : null;
}

// Validate a date written as YYYY-MM-DD and confirm it's a real calendar date.
// Content dates must always be validated from the raw frontmatter text, never
// from parsed YAML values: YAML silently rolls invalid dates over
// (2021-02-30 becomes 2021-03-02) and parses non-ISO formats in the build
// machine's local timezone.
function normalizeStrictDateString(rawValue, errorPrefix) {
  const normalized = String(rawValue)
    .trim()
    .replace(/^['"]|['"]$/g, '');

  const match = normalized.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    throw new Error(`${errorPrefix} Expected YYYY-MM-DD.`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // Date.UTC treats years 0-99 as 1900-1999. Set the full year explicitly so
  // the four-digit format is validated consistently without a hidden lower
  // year bound.
  const normalizedDate = new Date(0);
  normalizedDate.setUTCHours(0, 0, 0, 0);
  normalizedDate.setUTCFullYear(year, month - 1, day);

  if (
    normalizedDate.getUTCFullYear() !== year ||
    normalizedDate.getUTCMonth() !== month - 1 ||
    normalizedDate.getUTCDate() !== day
  ) {
    throw new Error(`${errorPrefix} Expected a real calendar date.`);
  }

  return normalized;
}

function normalizeBirthDate(rawBirthDate, filename) {
  return normalizeStrictDateString(rawBirthDate, `Error: Donor file ${filename} has invalid 'birthDate'.`);
}

// Pull the raw text of every (uncommented) `date:` line out of a donations
// file's frontmatter, in document order. See normalizeStrictDateString for why
// we can't use the YAML-parsed date values.
function extractRawDonationDates(fileContent, fileName) {
  // Like gray-matter, accept frontmatter terminated by either a closing
  // delimiter or the end of the file.
  const frontmatterMatch = fileContent.match(/^---\s*\n([\s\S]*?)(?:\n---|$)/);
  if (!frontmatterMatch) {
    throw new Error(`Error: Donations file ${fileName} has no frontmatter block.`);
  }

  return frontmatterMatch[1]
    .split('\n')
    .filter((line) => !/^\s*#/.test(line))
    .map((line) => line.match(/^\s*(?:-\s+)?date:\s*(.+?)\s*$/))
    .filter(Boolean)
    .map((match) => match[1]);
}

// Helper function to extract content excluding "Internal Notes" section
function extractContentExcludingInternalNotes(content, context = 'content') {
  // Split the content into sections based on headers
  const sections = content.split(/(?=^# )/m);

  // Filter out the "Internal Notes" section and join the rest
  const filteredContent = sections
    .filter((section) => !section.trim().startsWith('# Internal Notes'))
    .join('')
    .trim();

  // Only the exact level-1 '# Internal Notes' heading is stripped. Any other
  // variant (different level, different casing) would ship editorial notes to
  // the public site — fail instead of publishing them.
  const variantHeading = filteredContent.match(/^#{1,6}\s+internal\s+notes\s*$/im);
  if (variantHeading) {
    throw new Error(
      `Error: ${context} contains an internal-notes heading variant ("${variantHeading[0].trim()}") that would be ` +
        `published. Use exactly '# Internal Notes' (level-1, this casing) so the section is stripped.`
    );
  }

  return filteredContent || null;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// Curated assumption overrides only compare scalar fields plus scalar arrays, never nested objects.
function areComparableFieldValuesEqual(valueA, valueB) {
  if (Array.isArray(valueA) && Array.isArray(valueB)) {
    if (valueA.length !== valueB.length) {
      return false;
    }

    return valueA.every((item, index) => areComparableFieldValuesEqual(item, valueB[index]));
  }

  if (Array.isArray(valueA) || Array.isArray(valueB)) {
    return false;
  }

  return valueA === valueB;
}

function buildDefaultAssumptions(globalParameters, categories, recipients) {
  return {
    globalParameters: JSON.parse(JSON.stringify(globalParameters)),
    categories: JSON.parse(JSON.stringify(categories)),
    recipients: JSON.parse(JSON.stringify(recipients)),
  };
}

const CATEGORY_FIELDS = new Set(['id', 'name', 'effects']);
const CATEGORY_EFFECT_FIELDS = new Set([
  'effectId',
  'startTime',
  'windowLength',
  'costPerQALY',
  'costPerMicroprobability',
  'populationFractionAffected',
  'qalyImprovementPerYear',
  'validTimeInterval',
]);

// Load all categories
function loadCategories() {
  const categoryFiles = sortedGlobSync(path.join(categoriesDir, '*.md'));
  const categories = Object.create(null);
  const seenIds = new Map();

  categoryFiles.forEach((file) => {
    if (path.basename(file) === '_index.md') return;

    const fileName = path.basename(file);
    const fileContent = fs.readFileSync(file, 'utf8');
    const { data, content } = matter(fileContent);

    // Validate required fields
    if (!data.id || typeof data.id !== 'string') {
      throw new Error(`Error: Category file ${fileName} is missing required 'id' field.`);
    }
    assertValidEntityId(data.id, 'id', `in Category file ${fileName}`);
    if (!data.name || typeof data.name !== 'string') {
      throw new Error(`Error: Category file ${fileName} is missing required 'name' field.`);
    }
    assertOnlyKnownKeys(data, CATEGORY_FIELDS, `Category file ${fileName}`);
    assertUniqueId(seenIds, data.id, fileName, 'category');

    // Use ID as the key
    categories[data.id] = {
      name: data.name,
    };

    // Require effects structure - no backwards compatibility
    if (!data.effects || !Array.isArray(data.effects)) {
      throw new Error(
        `Error: Category file ${path.basename(file)} is missing required 'effects' array. All categories must have an effects array in the new format.`
      );
    }

    // Validate each effect has required fields
    const seenEffectIds = new Set();
    data.effects.forEach((effect, index) => {
      if (!isPlainObject(effect)) {
        throw new Error(`Error: Category file ${fileName}, effect #${index + 1} must be an object.`);
      }
      assertOnlyKnownKeys(effect, CATEGORY_EFFECT_FIELDS, `Category file ${fileName}, effect #${index + 1}`);
      if (!effect.effectId || typeof effect.effectId !== 'string') {
        throw new Error(
          `Error: Category file ${path.basename(file)}, effect #${index + 1} is missing required 'effectId' field.`
        );
      }
      assertValidEntityId(effect.effectId, 'effectId', `in Category file ${fileName}, effect #${index + 1}`);
      if (seenEffectIds.has(effect.effectId)) {
        throw new Error(`Error: Category file ${fileName} has duplicate effectId "${effect.effectId}".`);
      }
      seenEffectIds.add(effect.effectId);
      if (typeof effect.startTime !== 'number') {
        throw new Error(
          `Error: Category file ${path.basename(file)}, effect #${index + 1} is missing required 'startTime' number field.`
        );
      }
      if (typeof effect.windowLength !== 'number') {
        throw new Error(
          `Error: Category file ${path.basename(file)}, effect #${index + 1} is missing required 'windowLength' number field.`
        );
      }

      // Validate that effect has either costPerQALY or costPerMicroprobability
      const hasCostPerQALY = Object.hasOwn(effect, 'costPerQALY');
      const hasCostPerMicroprobability = Object.hasOwn(effect, 'costPerMicroprobability');

      if (hasCostPerQALY === hasCostPerMicroprobability) {
        throw new Error(
          `Error: Category file ${path.basename(file)}, effect #${index + 1} must have exactly one of 'costPerQALY' or 'costPerMicroprobability'.`
        );
      }

      // If it has costPerMicroprobability, it should also have the required population fields
      if (hasCostPerMicroprobability) {
        if (typeof effect.populationFractionAffected !== 'number') {
          throw new Error(
            `Error: Category file ${path.basename(file)}, effect #${index + 1} with costPerMicroprobability must have 'populationFractionAffected' number field.`
          );
        }
        if (typeof effect.qalyImprovementPerYear !== 'number') {
          throw new Error(
            `Error: Category file ${path.basename(file)}, effect #${index + 1} with costPerMicroprobability must have 'qalyImprovementPerYear' number field.`
          );
        }
      }
    });

    categories[data.id].effects = data.effects;

    // Extract content excluding "Internal Notes" section
    const extractedContent = extractContentExcludingInternalNotes(content, `Category file ${fileName}`);
    if (extractedContent) {
      categories[data.id].content = replaceVariables(
        injectPageFeedbackNote(extractedContent),
        `Category file ${fileName}`,
        {
          kind: 'cause',
          name: data.name,
        }
      );
    }
  });

  return categories;
}

const DONOR_FIELDS = new Set(['id', 'name', 'birthDate', 'deathDate', 'netWorth', 'about', 'totalDonated']);

// Load all donors
function loadDonors() {
  const donorFiles = sortedGlobSync(path.join(donorsDir, '*.md'));
  const donors = Object.create(null);
  const seenIds = new Map();

  donorFiles.forEach((file) => {
    if (path.basename(file) === '_index.md') return;

    const fileName = path.basename(file);
    const fileContent = fs.readFileSync(file, 'utf8');
    const { data, content } = matter(fileContent);

    // Validate required fields
    if (!data.id || typeof data.id !== 'string') {
      throw new Error(`Error: Donor file ${fileName} is missing required 'id' field.`);
    }
    assertValidEntityId(data.id, 'id', `in Donor file ${fileName}`);
    if (!data.name || typeof data.name !== 'string') {
      throw new Error(`Error: Donor file ${fileName} is missing required 'name' field.`);
    }
    if (typeof data.netWorth !== 'number' || !Number.isFinite(data.netWorth)) {
      throw new Error(`Error: Donor file ${fileName} is missing required 'netWorth' number field.`);
    }
    if (!data.about || typeof data.about !== 'string' || data.about.trim().length === 0) {
      throw new Error(`Error: Donor file ${fileName} is missing required 'about' string field.`);
    }
    if (
      data.totalDonated !== undefined &&
      (typeof data.totalDonated !== 'number' || !Number.isFinite(data.totalDonated) || data.totalDonated <= 0)
    ) {
      throw new Error(`Error: Donor file ${fileName} must use a positive number for 'totalDonated'.`);
    }
    assertOnlyKnownKeys(data, DONOR_FIELDS, `Donor file ${fileName}`);
    assertUniqueId(seenIds, data.id, fileName, 'donor');

    // Use ID as the key
    donors[data.id] = {
      name: data.name,
      netWorth: data.netWorth,
      about: data.about.trim(),
    };

    const rawBirthDate = getRawFrontmatterScalar(fileContent, 'birthDate');
    if (rawBirthDate !== null) {
      donors[data.id].birthDate = normalizeBirthDate(rawBirthDate, fileName);
    }

    if (Object.hasOwn(data, 'deathDate')) {
      const date = normalizeStrictDateString(
        getRawFrontmatterScalar(fileContent, 'deathDate'),
        `Error: Donor file ${fileName} has invalid 'deathDate'.`
      );
      if (date <= donors[data.id].birthDate) throw new Error(`Invalid lifespan in ${fileName}`);
      donors[data.id].deathDate = date;
    }

    if (data.totalDonated) {
      donors[data.id].totalDonated = data.totalDonated;
    }

    // Extract content excluding "Internal Notes" section
    const extractedContent = extractContentExcludingInternalNotes(content, `Donor file ${fileName}`);
    if (extractedContent) {
      donors[data.id].content = replaceVariables(extractedContent, `Donor file ${fileName}`);
    }
  });

  return donors;
}

const RECIPIENT_FIELDS = new Set(['id', 'name', 'categories']);
const RECIPIENT_CATEGORY_FIELDS = new Set(['id', 'fraction', 'amount', 'effects']);
const RECIPIENT_EFFECT_FIELDS = new Set(['effectId', 'overrides', 'multipliers']);

// Fixed amounts are a use of the original deposits, never extra donations.
function resolveAllocations(data, fileName, deposits) {
  const total = deposits.get(data.id);
  const context = `Recipient file ${fileName}`;
  const remainder = [];
  let allocated = 0;
  for (const category of data.categories) {
    if (!isPlainObject(category)) continue; // shape checked by the loader
    const label = `${context}, category ${category.id}`;
    if (category.fraction === 'remainder') {
      if (category.id !== 'other' || category.amount !== undefined) {
        throw new Error(`${label} only unallocated Other may use 'remainder'.`);
      }
      remainder.push(category);
      continue;
    }
    if (category.amount !== undefined) {
      if (category.fraction !== undefined || !Number.isFinite(category.amount) || category.amount <= 0 || !total) {
        throw new Error(`${label} needs deposits and a positive amount instead of a fraction.`);
      }
      category.fraction = category.amount / total;
    }
    allocated += category.fraction;
  }
  for (const category of remainder) category.fraction = 1 - allocated;
}

function loadRecipients(donations) {
  const deposits = new Map();
  for (const row of donations) {
    deposits.set(row.recipientId, (deposits.get(row.recipientId) ?? 0) + row.creditedAmount);
  }
  const recipientFiles = sortedGlobSync(path.join(recipientsDir, '*.md'));
  const recipients = Object.create(null);
  const seenIds = new Map();

  recipientFiles.forEach((file) => {
    if (path.basename(file) === '_index.md') return;

    const fileName = path.basename(file);
    const fileContent = fs.readFileSync(file, 'utf8');
    const { data, content } = matter(fileContent);

    // Validate required fields
    if (!data.id || typeof data.id !== 'string') {
      throw new Error(`Error: Recipient file ${fileName} is missing required 'id' field.`);
    }
    assertValidEntityId(data.id, 'id', `in Recipient file ${fileName}`);
    if (!data.name || typeof data.name !== 'string') {
      throw new Error(`Error: Recipient file ${fileName} is missing required 'name' field.`);
    }
    if (!data.categories || !Array.isArray(data.categories)) {
      throw new Error(`Error: Recipient file ${fileName} is missing required 'categories' array.`);
    }
    assertOnlyKnownKeys(data, RECIPIENT_FIELDS, `Recipient file ${fileName}`);
    assertUniqueId(seenIds, data.id, fileName, 'recipient');

    const categoriesObj = Object.create(null);
    const seenCategoryIds = new Set();
    resolveAllocations(data, fileName, deposits);

    data.categories.forEach((category, index) => {
      // Validate category structure
      if (!isPlainObject(category)) {
        throw new Error(`Error: Recipient file ${fileName}, category #${index + 1} must be an object.`);
      }
      if (!category.id || typeof category.id !== 'string') {
        throw new Error(`Error: Recipient file ${fileName}, category #${index + 1} is missing required 'id' field.`);
      }
      assertValidEntityId(category.id, 'id', `in Recipient file ${fileName}, category #${index + 1}`);
      if (seenCategoryIds.has(category.id)) {
        throw new Error(`Error: Recipient file ${fileName} has duplicate category id "${category.id}".`);
      }
      seenCategoryIds.add(category.id);
      if (
        typeof category.fraction !== 'number' ||
        !Number.isFinite(category.fraction) ||
        category.fraction <= 0 ||
        category.fraction > 1
      ) {
        throw new Error(
          `Error: Recipient file ${fileName}, category ${category.id} must have 'fraction' field as a number between 0 and 1.`
        );
      }
      assertOnlyKnownKeys(category, RECIPIENT_CATEGORY_FIELDS, `Recipient file ${fileName}, category ${category.id}`);

      const categoryData = { fraction: category.fraction };

      // Handle effects structure with overrides and multipliers (optional for recipients)
      if (category.effects !== undefined) {
        if (!Array.isArray(category.effects)) {
          throw new Error(
            `Error: Recipient file ${fileName}, category ${category.id} must use an array for 'effects'.`
          );
        }

        // Validate each effect override/multiplier has proper structure
        const seenEffectIds = new Set();
        category.effects.forEach((effect, effectIndex) => {
          if (!isPlainObject(effect)) {
            throw new Error(
              `Error: Recipient file ${fileName}, category ${category.id}, effect #${effectIndex + 1} must be an object.`
            );
          }
          if (!effect.effectId || typeof effect.effectId !== 'string') {
            throw new Error(
              `Error: Recipient file ${fileName}, category ${category.id}, effect #${effectIndex + 1} is missing required 'effectId' field.`
            );
          }
          assertValidEntityId(
            effect.effectId,
            'effectId',
            `in Recipient file ${fileName}, category ${category.id}, effect #${effectIndex + 1}`
          );
          if (seenEffectIds.has(effect.effectId)) {
            throw new Error(
              `Error: Recipient file ${fileName}, category ${category.id} has duplicate effectId "${effect.effectId}".`
            );
          }
          seenEffectIds.add(effect.effectId);
          assertOnlyKnownKeys(
            effect,
            RECIPIENT_EFFECT_FIELDS,
            `Recipient file ${fileName}, category ${category.id}, effect #${effectIndex + 1}`
          );

          // Must have either overrides or multipliers (or both)
          const hasOverrides = effect.overrides !== undefined;
          const hasMultipliers = effect.multipliers !== undefined;

          if (!hasOverrides && !hasMultipliers) {
            throw new Error(
              `Error: Recipient file ${fileName}, category ${category.id}, effect #${effectIndex + 1} must have either 'overrides' or 'multipliers' object.`
            );
          }
          for (const mapName of ['overrides', 'multipliers']) {
            if (effect[mapName] !== undefined && !isPlainObject(effect[mapName])) {
              throw new Error(
                `Error: Recipient file ${fileName}, category ${category.id}, effect #${effectIndex + 1} must use an object for '${mapName}'.`
              );
            }
          }
        });

        categoryData.effects = category.effects;
      }

      categoriesObj[category.id] = categoryData;
    });

    // Use ID as the key
    recipients[data.id] = {
      name: data.name,
      categories: categoriesObj,
    };

    // Extract content excluding "Internal Notes" section
    const extractedContent = extractContentExcludingInternalNotes(content, `Recipient file ${fileName}`);
    if (extractedContent) {
      recipients[data.id].content = replaceVariables(
        injectPageFeedbackNote(extractedContent),
        `Recipient file ${fileName}`,
        {
          kind: 'recipient',
          name: data.name,
        }
      );
    }
  });

  return recipients;
}

const DONATION_FIELDS = new Set(['date', 'recipient', 'amount', 'credit', 'source', 'notes']);
const CREDIT_SUM_TOLERANCE = 0.001;

// Identities of a donation event, used to reject duplicates (the same event
// recorded twice double-counts the donor and/or the recipient):
// - exactKey catches byte-for-byte re-records (credit included).
// - eventKey additionally catches the same event attributed to different
//   donors in different files (e.g. two research passes each crediting "their"
//   donor with 1.0) by excluding credit.
// 'notes' is part of both identities so genuinely separate-but-identical
// donations can be disambiguated with distinct notes. 'source' is part of
// neither: the same event cited from two sources is still the same event.
function buildDonationKeys(donation, date) {
  const creditKey = Object.entries(donation.credit)
    .map(([donorId, creditAmount]) => `${donorId}:${creditAmount}`)
    .sort()
    .join(',');
  const eventIdentity = [donation.recipient, date, donation.amount, donation.notes ?? null];
  return {
    exactKey: JSON.stringify([...eventIdentity, creditKey]),
    eventKey: JSON.stringify(eventIdentity),
  };
}

function validateDonationFields(donation, context) {
  if (!isPlainObject(donation)) {
    throw new Error(`${context} must be an object.`);
  }
  Object.keys(donation).forEach((key) => {
    if (!DONATION_FIELDS.has(key)) {
      throw new Error(`${context} has unknown field '${key}'. Allowed fields: ${[...DONATION_FIELDS].join(', ')}.`);
    }
  });

  if (typeof donation.recipient !== 'string' || donation.recipient.trim() === '') {
    throw new Error(`${context} is missing a valid 'recipient'. Got: ${JSON.stringify(donation.recipient)}`);
  }
  assertValidEntityId(donation.recipient, 'recipient', context);
}

function validateDonationAmountAndCredit(donation, context) {
  if (typeof donation.amount !== 'number' || !Number.isFinite(donation.amount) || donation.amount <= 0) {
    throw new Error(`${context} must have a positive numeric 'amount'. Got: ${JSON.stringify(donation.amount)}`);
  }

  if (!isPlainObject(donation.credit) || Object.keys(donation.credit).length === 0) {
    throw new Error(
      `${context} must have a non-empty 'credit' object mapping donor IDs to credit fractions. ` +
        `Got: ${JSON.stringify(donation.credit)}`
    );
  }

  let creditSum = 0;
  Object.entries(donation.credit).forEach(([donorId, creditAmount]) => {
    assertValidEntityId(donorId, 'donor ID', context);
    if (typeof creditAmount !== 'number' || !Number.isFinite(creditAmount) || creditAmount <= 0 || creditAmount > 1) {
      throw new Error(
        `${context} has invalid credit for donor "${donorId}". ` +
          `Credit must be a number in (0, 1]. Got: ${JSON.stringify(creditAmount)}`
      );
    }
    creditSum += creditAmount;
  });

  if (Math.abs(creditSum - 1) > CREDIT_SUM_TOLERANCE) {
    throw new Error(
      `${context} has credit values that sum to ${creditSum} instead of 1. ` +
        `Credit must describe how 100% of the donation is attributed across donors.`
    );
  }

  ['source', 'notes'].forEach((field) => {
    if (donation[field] !== undefined && (typeof donation[field] !== 'string' || donation[field].trim() === '')) {
      throw new Error(`${context} has invalid '${field}'. Got: ${JSON.stringify(donation[field])}`);
    }
  });
}

// Load all donations
function loadDonations() {
  const donationFiles = sortedGlobSync(path.join(donationsDir, '*.md'));
  const donations = [];
  // Map each donation's identities (see buildDonationKeys) to the file that
  // first declared them, so duplicates fail the build instead of silently
  // inflating totals.
  const seenDonations = new Map();
  const seenDonationEvents = new Map();

  donationFiles.forEach((file) => {
    if (path.basename(file) === '_index.md') return;

    const fileName = path.basename(file);
    const fileContent = fs.readFileSync(file, 'utf8');
    const { data } = matter(fileContent);

    if (!Array.isArray(data.donations)) {
      throw new Error(
        `Error: Donations file ${fileName} must contain a 'donations' array in its frontmatter. ` +
          `Use 'donations: []' if the file intentionally has no donations yet.`
      );
    }

    const rawDates = extractRawDonationDates(fileContent, fileName);
    if (rawDates.length !== data.donations.length) {
      throw new Error(
        `Error: Donations file ${fileName} has ${rawDates.length} uncommented 'date:' lines but ` +
          `${data.donations.length} donations. Every donation must have exactly one 'date:' line and no other ` +
          `frontmatter key may be named 'date'.`
      );
    }

    data.donations.forEach((donation, index) => {
      validateDonationFields(donation, `Error: Donation #${index + 1} in ${fileName}`);

      const date = normalizeStrictDateString(
        rawDates[index],
        `Error: Donation #${index + 1} in ${fileName} (recipient: ${donation.recipient}) has invalid date ` +
          `"${rawDates[index]}".`
      );
      const context = `Error: Donation #${index + 1} in ${fileName} (recipient: ${donation.recipient}, date: ${date})`;

      validateDonationAmountAndCredit(donation, context);

      const { exactKey, eventKey } = buildDonationKeys(donation, date);
      const exactDuplicateFile = seenDonations.get(exactKey);
      if (exactDuplicateFile) {
        throw new Error(
          `${context} is an exact duplicate of a donation in ${exactDuplicateFile}. Every donation event must be ` +
            `recorded exactly once across all files; use the 'credit' map to attribute joint donations. ` +
            `If these are genuinely separate donations, give each a distinct 'notes' field explaining the difference.`
        );
      }

      const sameEventFile = seenDonationEvents.get(eventKey);
      if (sameEventFile) {
        throw new Error(
          `${context} matches a donation in ${sameEventFile} on recipient, date, and amount but with different ` +
            `credit — this usually means the same donation event was recorded once per donor. If so, merge them ` +
            `into a single entry (in one file) whose 'credit' map covers all donors. If these are genuinely ` +
            `separate donations, give each a distinct 'notes' field explaining the difference.`
        );
      }

      seenDonations.set(exactKey, fileName);
      seenDonationEvents.set(eventKey, fileName);

      Object.entries(donation.credit).forEach(([donorId, creditAmount]) => {
        donations.push({
          date,
          donorId,
          recipientId: donation.recipient,
          amount: donation.amount,
          credit: creditAmount,
          creditedAmount: donation.amount * creditAmount,
          source: donation.source,
          notes: donation.notes,
          // Build-time-only context for error messages; stripped before output.
          sourceFile: fileName,
        });
      });
    });
  });

  // Sort donations by date (newest first)
  donations.sort((a, b) => new Date(b.date) - new Date(a.date));

  return donations;
}

const ASSUMPTION_FIELDS = new Set(['id', 'name']);

// Load all assumptions
function loadAssumptions() {
  const assumptionsDir = path.join(__dirname, '../content/assumptions');

  // Return empty object if directory doesn't exist
  if (!fs.existsSync(assumptionsDir)) {
    return {};
  }

  const assumptionFiles = sortedGlobSync(path.join(assumptionsDir, '*.md'));
  const assumptions = Object.create(null);
  const seenIds = new Map();

  assumptionFiles.forEach((file) => {
    if (path.basename(file) === '_index.md') return;

    const fileName = path.basename(file);
    const fileContent = fs.readFileSync(file, 'utf8');
    const { data, content } = matter(fileContent);

    // Validate required fields
    if (!data.id || typeof data.id !== 'string') {
      throw new Error(`Error: Assumption file ${fileName} is missing required 'id' field.`);
    }
    assertValidEntityId(data.id, 'id', `in Assumption file ${fileName}`);
    if (!data.name || typeof data.name !== 'string') {
      throw new Error(`Error: Assumption file ${fileName} is missing required 'name' field.`);
    }
    assertOnlyKnownKeys(data, ASSUMPTION_FIELDS, `Assumption file ${fileName}`);
    assertUniqueId(seenIds, data.id, fileName, 'assumption');

    // Extract content excluding "Internal Notes" section
    const extractedContent = extractContentExcludingInternalNotes(content, `Assumption file ${fileName}`);

    assumptions[data.id] = {
      id: data.id,
      name: data.name,
      content:
        replaceVariables(injectPageFeedbackNote(extractedContent), `Assumption file ${fileName}`, {
          kind: 'assumption',
          name: data.name,
        }) || '',
    };
  });

  return assumptions;
}

function getCategoryDefaultEffect(defaultAssumptions, categoryId, effectId) {
  return defaultAssumptions.categories?.[categoryId]?.effects?.find((effect) => effect.effectId === effectId) || null;
}

// A recipient's own default effect entry is a WRAPPER ({effectId, overrides,
// multipliers, disabled?}), not a raw effect — it must never be used for
// field-name legality checks (the base category effect defines the fields),
// only for default-value comparisons.
function getRecipientDefaultWrapper(defaultAssumptions, recipientId, categoryId, effectId) {
  return (
    defaultAssumptions.recipients?.[recipientId]?.categories?.[categoryId]?.effects?.find(
      (effect) => effect.effectId === effectId
    ) || null
  );
}

function assertCuratedEffectArray(effects, fileName, scopeLabel) {
  if (!Array.isArray(effects)) {
    throw new Error(`Error: Curated assumptions profile ${fileName} ${scopeLabel} must have an 'effects' array.`);
  }
}

function assertCuratedDisabledBoolean(value, fileName, scopeLabel, effectId) {
  if (typeof value !== 'boolean') {
    throw new Error(
      `Error: Curated assumptions profile ${fileName} ${scopeLabel} effect "${effectId}" must use a boolean for 'disabled'.`
    );
  }
}

function normalizeCategoryEffectField(normalizedEffect, defaultEffect, fieldName, value, fileName, scopeLabel) {
  if (fieldName === 'disabled') {
    assertCuratedDisabledBoolean(value, fileName, scopeLabel, normalizedEffect.effectId);
    if (value !== Boolean(defaultEffect.disabled)) {
      normalizedEffect.disabled = value;
    }
    return;
  }

  if (!Object.hasOwn(defaultEffect, fieldName)) {
    throw new Error(
      `Error: Curated assumptions profile ${fileName} ${scopeLabel} effect "${normalizedEffect.effectId}" references unknown field "${fieldName}".`
    );
  }

  const valueContext = `in curated assumptions profile ${fileName}, ${scopeLabel} effect "${normalizedEffect.effectId}"`;
  if (fieldName === 'validTimeInterval') {
    assertValidTimeInterval(value, fieldName, valueContext);
  } else {
    if (typeof defaultEffect[fieldName] !== 'number') {
      throw new Error(
        `Error: Curated assumptions profile ${fileName} ${scopeLabel} effect "${normalizedEffect.effectId}" field "${fieldName}" is not an editable numeric field.`
      );
    }
    assertValidEffectFieldValue(value, fieldName, valueContext);
  }

  if (!areComparableFieldValuesEqual(value, defaultEffect[fieldName])) {
    normalizedEffect[fieldName] = value;
  }
}

function normalizeCuratedEffects(effects, { fileName, scopeLabel, getDefaultEffect, normalizeEffectFields }) {
  assertCuratedEffectArray(effects, fileName, scopeLabel);

  const normalizedEffects = [];
  const seenEffectIds = new Set();

  effects.forEach((effect, effectIndex) => {
    if (!isPlainObject(effect)) {
      throw new Error(
        `Error: Curated assumptions profile ${fileName} ${scopeLabel} effect #${effectIndex + 1} must be an object.`
      );
    }

    if (!effect.effectId || typeof effect.effectId !== 'string') {
      throw new Error(
        `Error: Curated assumptions profile ${fileName} ${scopeLabel} effect #${effectIndex + 1} is missing required 'effectId'.`
      );
    }
    assertValidEntityId(
      effect.effectId,
      'effectId',
      `in Curated assumptions profile ${fileName}, ${scopeLabel}, effect #${effectIndex + 1}`
    );
    if (seenEffectIds.has(effect.effectId)) {
      throw new Error(
        `Error: Curated assumptions profile ${fileName} ${scopeLabel} has duplicate effectId "${effect.effectId}".`
      );
    }
    seenEffectIds.add(effect.effectId);

    const defaultEffect = getDefaultEffect(effect.effectId);
    if (!defaultEffect) {
      throw new Error(
        `Error: Curated assumptions profile ${fileName} references unknown effect "${effect.effectId}" in ${scopeLabel}.`
      );
    }

    const normalizedEffect = { effectId: effect.effectId };
    normalizeEffectFields({ effect, normalizedEffect, defaultEffect, fileName, scopeLabel });

    if (Object.keys(normalizedEffect).length > 1) {
      normalizedEffects.push(normalizedEffect);
    }
  });

  return normalizedEffects;
}

function normalizeCuratedCategoryEffects(effects, defaultAssumptions, categoryId, fileName) {
  const scopeLabel = `category "${categoryId}"`;

  return normalizeCuratedEffects(effects, {
    fileName,
    scopeLabel,
    getDefaultEffect: (effectId) => getCategoryDefaultEffect(defaultAssumptions, categoryId, effectId),
    normalizeEffectFields: ({ effect, normalizedEffect, defaultEffect, fileName: effectFileName, scopeLabel }) => {
      Object.entries(effect).forEach(([fieldName, value]) => {
        if (fieldName === 'effectId' || fieldName.startsWith('_')) {
          return;
        }

        normalizeCategoryEffectField(normalizedEffect, defaultEffect, fieldName, value, effectFileName, scopeLabel);
      });
    },
  });
}

function normalizeCuratedRecipientEffects(effects, defaultAssumptions, recipientId, categoryId, fileName) {
  const scopeLabel = `recipient "${recipientId}" category "${categoryId}"`;

  return normalizeCuratedEffects(effects, {
    fileName,
    scopeLabel,
    // Field legality always comes from the base category effect; the
    // recipient's own wrapper only supplies default values to diff against.
    getDefaultEffect: (effectId) => getCategoryDefaultEffect(defaultAssumptions, categoryId, effectId),
    normalizeEffectFields: ({
      effect,
      normalizedEffect,
      defaultEffect: baseEffect,
      fileName: effectFileName,
      scopeLabel,
    }) => {
      const recipientDefault = getRecipientDefaultWrapper(defaultAssumptions, recipientId, categoryId, effect.effectId);
      validateRecipientEffectAgainstBase(
        effect,
        baseEffect,
        `in curated assumptions profile ${effectFileName}, ${scopeLabel}, effect "${effect.effectId}"`
      );

      Object.entries(effect).forEach(([fieldName, value]) => {
        if (fieldName === 'effectId' || fieldName.startsWith('_')) {
          return;
        }

        if (fieldName === 'overrides') {
          if (!isPlainObject(value)) {
            throw new Error(
              `Error: Curated assumptions profile ${effectFileName} ${scopeLabel} effect "${effect.effectId}" must use an object for 'overrides'.`
            );
          }

          const normalizedOverrides = Object.create(null);
          Object.entries(value).forEach(([overrideFieldName, overrideValue]) => {
            assertSafeIdentifier(
              overrideFieldName,
              'override field',
              `in Curated assumptions profile ${effectFileName}, ${scopeLabel}, effect "${effect.effectId}"`
            );
            if (!Object.hasOwn(baseEffect, overrideFieldName)) {
              throw new Error(
                `Error: Curated assumptions profile ${effectFileName} ${scopeLabel} effect "${effect.effectId}" override references unknown field "${overrideFieldName}".`
              );
            }

            if (
              !recipientDefault?.overrides &&
              (Object.hasOwn(recipientDefault?.multipliers || {}, overrideFieldName) ||
                !areComparableFieldValuesEqual(overrideValue, baseEffect[overrideFieldName]))
            ) {
              normalizedOverrides[overrideFieldName] = overrideValue;
            }
          });

          if (recipientDefault?.overrides) {
            const overrideKeys = Object.keys(value);
            const defaultOverrideKeys = Object.keys(recipientDefault.overrides);
            const matchesRecipientDefault =
              overrideKeys.length === defaultOverrideKeys.length &&
              overrideKeys.every((key) => areComparableFieldValuesEqual(value[key], recipientDefault.overrides[key]));

            // Recipient override objects replace the default override set as a
            // whole at combine time. Unless the whole object is a no-op, keep
            // every supplied field so normalization cannot change semantics.
            if (!matchesRecipientDefault) {
              Object.assign(normalizedOverrides, value);
            }
          }

          if (Object.keys(normalizedOverrides).length > 0) {
            normalizedEffect.overrides = normalizedOverrides;
          }
          return;
        }

        if (fieldName === 'multipliers') {
          if (!isPlainObject(value)) {
            throw new Error(
              `Error: Curated assumptions profile ${effectFileName} ${scopeLabel} effect "${effect.effectId}" must use an object for 'multipliers'.`
            );
          }

          const normalizedMultipliers = Object.create(null);
          Object.entries(value).forEach(([multiplierFieldName, multiplierValue]) => {
            assertSafeIdentifier(
              multiplierFieldName,
              'multiplier field',
              `in Curated assumptions profile ${effectFileName}, ${scopeLabel}, effect "${effect.effectId}"`
            );
            if (!Object.hasOwn(baseEffect, multiplierFieldName)) {
              throw new Error(
                `Error: Curated assumptions profile ${effectFileName} ${scopeLabel} effect "${effect.effectId}" multiplier references unknown field "${multiplierFieldName}".`
              );
            }

            // Diff against the recipient's default multiplier (1 when none),
            // so a profile that resets a customized recipient back to the
            // category baseline is preserved instead of dropped as a no-op.
            const defaultMultiplier = recipientDefault?.multipliers?.[multiplierFieldName] ?? 1;
            if (
              Object.hasOwn(recipientDefault?.overrides || {}, multiplierFieldName) ||
              multiplierValue !== defaultMultiplier
            ) {
              normalizedMultipliers[multiplierFieldName] = multiplierValue;
            }
          });

          if (Object.keys(normalizedMultipliers).length > 0) {
            normalizedEffect.multipliers = normalizedMultipliers;
          }
          return;
        }

        if (fieldName === 'disabled') {
          assertCuratedDisabledBoolean(value, effectFileName, scopeLabel, effect.effectId);
          if (value !== Boolean(recipientDefault?.disabled ?? baseEffect.disabled)) {
            normalizedEffect.disabled = value;
          }
          return;
        }

        throw new Error(
          `Error: Curated assumptions profile ${effectFileName} ${scopeLabel} effect "${effect.effectId}" has unsupported field "${fieldName}".`
        );
      });
    },
  });
}

function mergeRecipientWrapperForValidation(defaultWrapper, profileWrapper) {
  const merged = defaultWrapper ? JSON.parse(JSON.stringify(defaultWrapper)) : { effectId: profileWrapper.effectId };
  if (!profileWrapper) return merged;

  if (profileWrapper.overrides) {
    merged.overrides = { ...profileWrapper.overrides };
    Object.keys(profileWrapper.overrides).forEach((fieldName) => {
      if (merged.multipliers) delete merged.multipliers[fieldName];
    });
  }
  if (profileWrapper.multipliers) {
    merged.multipliers = { ...(merged.multipliers || {}), ...profileWrapper.multipliers };
    Object.keys(profileWrapper.multipliers).forEach((fieldName) => {
      if (merged.overrides) delete merged.overrides[fieldName];
    });
  }
  if (profileWrapper.disabled !== undefined) {
    merged.disabled = profileWrapper.disabled;
  }

  if (merged.overrides && Object.keys(merged.overrides).length === 0) delete merged.overrides;
  if (merged.multipliers && Object.keys(merged.multipliers).length === 0) delete merged.multipliers;
  return merged;
}

// A category-level profile edit changes the base value used by every recipient
// multiplier. Validate the fully merged profile/default combinations so two
// individually finite inputs cannot overflow or violate a field domain only
// after they meet at runtime.
function validateCuratedRecipientCombinations(normalized, defaultAssumptions, fileName) {
  Object.entries(defaultAssumptions.recipients).forEach(([recipientId, recipient]) => {
    Object.entries(recipient.categories).forEach(([categoryId, recipientCategory]) => {
      const baseCategory = defaultAssumptions.categories[categoryId];
      if (!baseCategory) return;

      const categoryProfileEffects = normalized.categories?.[categoryId]?.effects || [];
      const recipientProfileEffects = normalized.recipients?.[recipientId]?.categories?.[categoryId]?.effects || [];
      const defaultWrappers = recipientCategory.effects || [];
      const wrapperEffectIds = new Set([
        ...defaultWrappers.map((effect) => effect.effectId),
        ...recipientProfileEffects.map((effect) => effect.effectId),
      ]);

      wrapperEffectIds.forEach((effectId) => {
        const defaultBaseEffect = baseCategory.effects.find((effect) => effect.effectId === effectId);
        const categoryProfileEffect = categoryProfileEffects.find((effect) => effect.effectId === effectId);
        const effectiveBaseEffect = categoryProfileEffect
          ? { ...defaultBaseEffect, ...categoryProfileEffect }
          : defaultBaseEffect;
        const defaultWrapper = defaultWrappers.find((effect) => effect.effectId === effectId) || null;
        const profileWrapper = recipientProfileEffects.find((effect) => effect.effectId === effectId) || null;
        const effectiveWrapper = mergeRecipientWrapperForValidation(defaultWrapper, profileWrapper);

        validateRecipientEffectAgainstBase(
          effectiveWrapper,
          effectiveBaseEffect,
          `in curated assumptions profile ${fileName}, recipient "${recipientId}" category "${categoryId}" effect "${effectId}"`
        );
      });
    });
  });
}

const PROFILE_FIELDS = new Set(['id', 'name', 'description', 'sortOrder', 'assumptions']);
const PROFILE_CATEGORY_ENTRY_FIELDS = new Set(['effects']);
const PROFILE_RECIPIENT_ENTRY_FIELDS = new Set(['categories']);

function normalizeCuratedAssumptions(assumptions, defaultAssumptions, fileName) {
  if (!isPlainObject(assumptions)) {
    throw new Error(`Error: Curated assumptions profile ${fileName} must define 'assumptions' as an object.`);
  }

  const normalized = Object.create(null);
  const allowedTopLevelKeys = new Set(['globalParameters', 'categories', 'recipients']);

  Object.keys(assumptions).forEach((key) => {
    if (!allowedTopLevelKeys.has(key)) {
      throw new Error(`Error: Curated assumptions profile ${fileName} has unknown top-level assumptions key "${key}".`);
    }
  });

  if (assumptions.globalParameters !== undefined) {
    if (!isPlainObject(assumptions.globalParameters)) {
      throw new Error(`Error: Curated assumptions profile ${fileName} must use an object for 'globalParameters'.`);
    }

    const normalizedGlobalParameters = Object.create(null);
    Object.entries(assumptions.globalParameters).forEach(([parameterName, value]) => {
      assertSafeIdentifier(parameterName, 'global parameter', `in Curated assumptions profile ${fileName}`);
      if (!Object.hasOwn(defaultAssumptions.globalParameters, parameterName)) {
        throw new Error(
          `Error: Curated assumptions profile ${fileName} references unknown global parameter "${parameterName}".`
        );
      }

      const semanticError = getGlobalParameterError(parameterName, value);
      if (semanticError) {
        throw new Error(`Error: Curated assumptions profile ${fileName}: ${semanticError}.`);
      }

      if (!areComparableFieldValuesEqual(value, defaultAssumptions.globalParameters[parameterName])) {
        normalizedGlobalParameters[parameterName] = value;
      }
    });

    if (Object.keys(normalizedGlobalParameters).length > 0) {
      normalized.globalParameters = normalizedGlobalParameters;
    }
  }

  if (assumptions.categories !== undefined) {
    if (!isPlainObject(assumptions.categories)) {
      throw new Error(`Error: Curated assumptions profile ${fileName} must use an object for 'categories'.`);
    }

    const normalizedCategories = Object.create(null);
    Object.entries(assumptions.categories).forEach(([categoryId, categoryData]) => {
      assertValidEntityId(categoryId, 'category id', `in Curated assumptions profile ${fileName}`);
      if (!Object.hasOwn(defaultAssumptions.categories, categoryId)) {
        throw new Error(`Error: Curated assumptions profile ${fileName} references unknown category "${categoryId}".`);
      }

      if (!isPlainObject(categoryData)) {
        throw new Error(`Error: Curated assumptions profile ${fileName} category "${categoryId}" must be an object.`);
      }
      assertOnlyKnownKeys(
        categoryData,
        PROFILE_CATEGORY_ENTRY_FIELDS,
        `Curated assumptions profile ${fileName} category "${categoryId}"`
      );

      const normalizedEffects = normalizeCuratedCategoryEffects(
        categoryData.effects,
        defaultAssumptions,
        categoryId,
        fileName
      );

      if (normalizedEffects.length > 0) {
        normalizedCategories[categoryId] = { effects: normalizedEffects };
      }
    });

    if (Object.keys(normalizedCategories).length > 0) {
      normalized.categories = normalizedCategories;
    }
  }

  if (assumptions.recipients !== undefined) {
    if (!isPlainObject(assumptions.recipients)) {
      throw new Error(`Error: Curated assumptions profile ${fileName} must use an object for 'recipients'.`);
    }

    const normalizedRecipients = Object.create(null);
    Object.entries(assumptions.recipients).forEach(([recipientId, recipientData]) => {
      assertValidEntityId(recipientId, 'recipient id', `in Curated assumptions profile ${fileName}`);
      if (!Object.hasOwn(defaultAssumptions.recipients, recipientId)) {
        throw new Error(
          `Error: Curated assumptions profile ${fileName} references unknown recipient "${recipientId}".`
        );
      }

      if (!isPlainObject(recipientData) || !isPlainObject(recipientData.categories)) {
        throw new Error(
          `Error: Curated assumptions profile ${fileName} recipient "${recipientId}" must define a 'categories' object.`
        );
      }
      assertOnlyKnownKeys(
        recipientData,
        PROFILE_RECIPIENT_ENTRY_FIELDS,
        `Curated assumptions profile ${fileName} recipient "${recipientId}"`
      );

      const normalizedRecipientCategories = Object.create(null);
      Object.entries(recipientData.categories).forEach(([categoryId, categoryData]) => {
        assertValidEntityId(
          categoryId,
          'category id',
          `in Curated assumptions profile ${fileName}, recipient "${recipientId}"`
        );
        if (!Object.hasOwn(defaultAssumptions.recipients[recipientId].categories || {}, categoryId)) {
          throw new Error(
            `Error: Curated assumptions profile ${fileName} recipient "${recipientId}" references unknown category "${categoryId}".`
          );
        }

        if (!isPlainObject(categoryData)) {
          throw new Error(
            `Error: Curated assumptions profile ${fileName} recipient "${recipientId}" category "${categoryId}" must be an object.`
          );
        }
        assertOnlyKnownKeys(
          categoryData,
          PROFILE_CATEGORY_ENTRY_FIELDS,
          `Curated assumptions profile ${fileName} recipient "${recipientId}" category "${categoryId}"`
        );

        const normalizedEffects = normalizeCuratedRecipientEffects(
          categoryData.effects,
          defaultAssumptions,
          recipientId,
          categoryId,
          fileName
        );

        if (normalizedEffects.length > 0) {
          normalizedRecipientCategories[categoryId] = { effects: normalizedEffects };
        }
      });

      if (Object.keys(normalizedRecipientCategories).length > 0) {
        normalizedRecipients[recipientId] = { categories: normalizedRecipientCategories };
      }
    });

    if (Object.keys(normalizedRecipients).length > 0) {
      normalized.recipients = normalizedRecipients;
    }
  }

  validateCuratedRecipientCombinations(normalized, defaultAssumptions, fileName);

  if (Object.keys(normalized).length === 0) {
    throw new Error(`Error: Curated assumptions profile ${fileName} has no effect after normalization.`);
  }

  return normalized;
}

function loadCuratedAssumptionProfiles(defaultAssumptions) {
  if (!fs.existsSync(assumptionProfilesDir)) {
    return {};
  }

  const profileFiles = sortedGlobSync(path.join(assumptionProfilesDir, '*.md'));
  const profiles = Object.create(null);

  profileFiles.forEach((file) => {
    if (path.basename(file) === '_index.md') return;

    const fileName = path.basename(file);
    const fileContent = fs.readFileSync(file, 'utf8');
    const { data, content } = matter(fileContent);

    if (!data.id || typeof data.id !== 'string') {
      throw new Error(`Error: Curated assumptions profile ${fileName} is missing required 'id' field.`);
    }
    assertValidEntityId(data.id, 'id', `in Curated assumptions profile ${fileName}`);
    if (!data.name || typeof data.name !== 'string') {
      throw new Error(`Error: Curated assumptions profile ${fileName} is missing required 'name' field.`);
    }
    if (data.assumptions === undefined) {
      throw new Error(`Error: Curated assumptions profile ${fileName} is missing required 'assumptions' field.`);
    }
    if (data.description !== undefined && typeof data.description !== 'string') {
      throw new Error(`Error: Curated assumptions profile ${fileName} must use a string for 'description'.`);
    }
    if (data.sortOrder !== undefined && (typeof data.sortOrder !== 'number' || !Number.isFinite(data.sortOrder))) {
      throw new Error(`Error: Curated assumptions profile ${fileName} must use a finite number for 'sortOrder'.`);
    }
    assertOnlyKnownKeys(data, PROFILE_FIELDS, `Curated assumptions profile ${fileName}`);
    if (Object.hasOwn(profiles, data.id)) {
      throw new Error(`Error: Duplicate curated assumptions profile id "${data.id}".`);
    }

    const normalizedAssumptions = normalizeCuratedAssumptions(data.assumptions, defaultAssumptions, fileName);
    const extractedContent = extractContentExcludingInternalNotes(content, `Curated assumptions profile ${fileName}`);

    profiles[data.id] = {
      id: data.id,
      name: data.name,
      description: typeof data.description === 'string' ? data.description.trim() : '',
      sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 0,
      assumptions: normalizedAssumptions,
      content: replaceVariables(extractedContent, `Curated assumptions profile ${fileName}`) || '',
    };
  });

  return profiles;
}

// Load global parameters
function loadGlobalParameters() {
  if (!fs.existsSync(globalParametersFile)) {
    throw new Error(`Global parameters file not found: ${globalParametersFile}`);
  }

  const fileContent = fs.readFileSync(globalParametersFile, 'utf8');
  const parsed = matter(fileContent);
  const data = parsed.data;

  // The shared rules table enforces presence, numeric type, value bounds,
  // and rejects unknown parameter names.
  assertOnlyKnownKeys(data, new Set(GLOBAL_PARAMETER_NAMES), 'globalParameters.md');
  assertValidGlobalParameters(data, 'in globalParameters.md');

  return data;
}

// Add human-readable fields for compatibility with old code
function addReadableFields(categories, donors, recipients, donations) {
  // Create maps to quickly look up names from IDs
  const donorNameMap = Object.fromEntries(Object.entries(donors).map(([id, data]) => [id, data.name]));

  const recipientNameMap = Object.fromEntries(Object.entries(recipients).map(([id, data]) => [id, data.name]));

  // Add readable fields to each donation
  return donations.map((donation) => {
    const enhanced = { ...donation };
    // sourceFile is build-time-only context for error messages.
    delete enhanced.sourceFile;
    enhanced.donor = donorNameMap[donation.donorId] || donation.donorId;
    enhanced.recipient = recipientNameMap[donation.recipientId] || donation.recipientId;

    // Clean up undefined fields
    Object.keys(enhanced).forEach((key) => {
      if (enhanced[key] === undefined) {
        delete enhanced[key];
      }
    });

    return enhanced;
  });
}

// Validate that all referenced entities exist in their respective collections
function validateDataIntegrity(categories, donors, recipients, donations) {
  const errors = [];

  // Check all donations reference valid donors and recipients
  donations.forEach((donation) => {
    const label = `Error: Donation in ${donation.sourceFile} (recipient "${donation.recipientId}", date ${donation.date}, amount ${donation.amount})`;

    // Check donor exists
    if (!Object.hasOwn(donors, donation.donorId)) {
      errors.push(`${label} references non-existent donor ID "${donation.donorId}"`);
    }

    if (donation.date > donors[donation.donorId]?.deathDate) {
      errors.push(`${label} is after the donor's death`);
    }

    // Check recipient exists
    if (!Object.hasOwn(recipients, donation.recipientId)) {
      errors.push(`${label} references non-existent recipient ID "${donation.recipientId}"`);
    }
  });

  // Check all recipients reference valid categories and effect IDs
  Object.entries(recipients).forEach(([recipientId, recipient]) => {
    Object.entries(recipient.categories).forEach(([categoryId, categoryData]) => {
      // Check category exists
      if (!Object.hasOwn(categories, categoryId)) {
        errors.push(`Error: Recipient "${recipientId}" references non-existent category ID "${categoryId}"`);
        return; // Skip effect validation if category doesn't exist
      }

      // Check that effect IDs referenced by recipient exist in the base category
      if (categoryData.effects && Array.isArray(categoryData.effects)) {
        const categoryEffectIds = new Set(categories[categoryId].effects.map((effect) => effect.effectId));

        categoryData.effects.forEach((recipientEffect) => {
          if (!categoryEffectIds.has(recipientEffect.effectId)) {
            errors.push(
              `Error: Recipient "${recipientId}" references effect ID "${recipientEffect.effectId}" in category "${categoryId}" that doesn't exist in the base category. ` +
                `Available effect IDs in category "${categoryId}": ${Array.from(categoryEffectIds).join(', ')}`
            );
          }
        });
      }
    });
  });

  // Report errors if any (throw like every other validation failure here —
  // the top-level handler decides the exit).
  if (errors.length > 0) {
    throw new Error(
      `=== VALIDATION ERRORS ===\n${errors.join('\n')}\n\nData validation failed. Please fix the errors above before continuing.`
    );
  }

  console.log('All data references validated successfully.');
}

// Generate the JavaScript file
function generateJavaScriptFile() {
  console.log('Loading categories...');
  const categories = loadCategories();

  console.log('Loading donors...');
  const donors = loadDonors();

  console.log('Loading donations...');
  const rawDonations = loadDonations();

  console.log('Loading recipients...');
  const recipients = loadRecipients(rawDonations);

  console.log('Loading global parameters...');
  const globalParameters = loadGlobalParameters();

  console.log('Loading assumptions...');
  const assumptions = loadAssumptions();

  // Enforce the same structural rules the app asserts at startup
  // (fraction sums, positive windows, non-zero costs, NaN rejection) so bad
  // content fails the BUILD instead of crashing the deployed site.
  console.log('Validating categories and recipients against shared rules...');
  Object.entries(categories).forEach(([categoryId, category]) => validateCategory(category, categoryId));
  Object.entries(recipients).forEach(([recipientId, recipient]) =>
    validateRecipient(recipient, recipientId, categories)
  );

  console.log('Validating data integrity...');
  validateDataIntegrity(categories, donors, recipients, rawDonations);

  console.log('Processing donations...');
  const donations = addReadableFields(categories, donors, recipients, rawDonations);

  console.log('Filtering unused entities...');
  const { filteredDonors, filteredRecipients, filteredCategories } = filterUnusedEntities(
    donors,
    recipients,
    categories,
    rawDonations
  );

  // Profiles are validated against the FILTERED sets — the data that actually
  // ships — so a profile referencing a donation-less (filtered-out) recipient
  // fails the build instead of dangling at runtime.
  console.log('Loading curated assumptions profiles...');
  const curatedAssumptionProfiles = loadCuratedAssumptionProfiles(
    buildDefaultAssumptions(globalParameters, filteredCategories, filteredRecipients)
  );

  // Keep lifetime records addressable without leaking them into rankings or aggregate totals.
  const historical = Object.fromEntries(Object.entries(filteredDonors).filter(([, d]) => d.deathDate));
  const ranked = Object.fromEntries(Object.entries(filteredDonors).filter(([, d]) => !d.deathDate));
  for (const [id, donor] of Object.entries(historical)) {
    historical[id] = { ...donor, donations: donations.filter((row) => row.donorId === id) };
  }
  const activeDonations = donations.filter((row) => Object.hasOwn(ranked, row.donorId));

  let jsContent = `// THIS FILE IS AUTOMATICALLY GENERATED
// DO NOT EDIT DIRECTLY

// Categories by ID
export const categoriesById = ${JSON.stringify(filteredCategories, null, 2)};

// Donors by ID
export const donorsById = ${JSON.stringify(ranked, null, 2)};
export const historicalDonorsById = ${JSON.stringify(historical, null, 2)};

// Recipients by ID
export const recipientsById = ${JSON.stringify(filteredRecipients, null, 2)};

// Assumptions by ID
export const assumptionsById = ${JSON.stringify(assumptions, null, 2)};

// Curated assumptions profiles by ID
export const curatedAssumptionProfilesById = ${JSON.stringify(curatedAssumptionProfiles, null, 2)};

// Ranked donors' donations, expanded to one row per credited donor, newest first
export const donations = ${JSON.stringify(activeDonations, null, 2)};

// Global parameters
export const globalParameters = ${JSON.stringify(globalParameters, null, 2)};
`;

  // Create the directory if it doesn't exist
  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  fs.writeFileSync(outputFile, jsContent);
  console.log(`Data file generated at ${outputFile}`);

  console.log('Writing sitemap.xml and robots.txt...');
  writeSeoFiles(filteredDonors, filteredRecipients, filteredCategories, assumptions);

  // Provide some stats
  console.log('');
  console.log('=== STATS ===');
  console.log(`Categories: ${Object.keys(filteredCategories).length} (of ${Object.keys(categories).length} total)`);
  console.log(
    `Donors: ${Object.keys(ranked).length} ranked, ${Object.keys(historical).length} historical (of ${Object.keys(donors).length} total)`
  );
  console.log(`Recipients: ${Object.keys(filteredRecipients).length} (of ${Object.keys(recipients).length} total)`);
  console.log(`Donations: ${activeDonations.length} active, ${donations.length - activeDonations.length} historical`);
}

// The absolute origin for sitemap/robots URLs comes from the shared
// resolver in ./siteOrigin.js (also used for index.html's social meta
// tags). Both files are gitignored build output, so no guessed domain is
// ever committed.

// Emit sitemap.xml and robots.txt into public/ so Vite copies them into the
// deploy. URLs mirror the app's routes (and its encodeURIComponent hrefs).
// No <lastmod>: it's optional, and stamping build time would break the
// pipeline's deterministic-output guarantee.
function writeSeoFiles(filteredDonors, filteredRecipients, filteredCategories, assumptions) {
  const origin = resolveSiteOrigin();
  const paths = [
    '/',
    '/causes',
    '/recipients',
    '/calculator',
    '/faq',
    '/assumptions',
    '/image-credits',
    ...Object.keys(filteredDonors).map((id) => `/donor/${encodeURIComponent(id)}`),
    ...Object.keys(filteredRecipients).map((id) => `/recipient/${encodeURIComponent(id)}`),
    ...Object.keys(filteredCategories).map((id) => `/cause/${encodeURIComponent(id)}`),
    ...Object.keys(assumptions).map((id) => `/assumption/${encodeURIComponent(id)}`),
  ];

  const urlEntries = paths.map((urlPath) => `  <url><loc>${origin}${urlPath}</loc></url>`).join('\n');
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlEntries}\n</urlset>\n`;
  const robots = `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`;

  const publicDir = path.join(__dirname, '../public');
  fs.mkdirSync(publicDir, { recursive: true });
  fs.writeFileSync(path.join(publicDir, 'sitemap.xml'), sitemap);
  fs.writeFileSync(path.join(publicDir, 'robots.txt'), robots);
}

// Filter out entities that are not used
function filterUnusedEntities(donors, recipients, categories, donations) {
  // Find donors and recipients with donations
  const donorsWithDonations = new Set();
  const recipientsWithDonations = new Set();

  donations.forEach((donation) => {
    donorsWithDonations.add(donation.donorId);
    recipientsWithDonations.add(donation.recipientId);
  });

  // Filter donors and recipients
  const filteredDonors = Object.fromEntries(Object.entries(donors).filter(([id]) => donorsWithDonations.has(id)));

  const filteredRecipients = Object.fromEntries(
    Object.entries(recipients).filter(
      ([id, recipient]) =>
        recipientsWithDonations.has(id) ||
        Object.values(recipient.categories).some((category) => category.effects?.length)
    )
  );

  // Find categories used by recipients who received donations
  const usedCategories = new Set();
  Object.values(filteredRecipients).forEach((recipient) => {
    Object.keys(recipient.categories).forEach((categoryId) => {
      usedCategories.add(categoryId);
    });
  });

  // Filter categories
  const filteredCategories = Object.fromEntries(Object.entries(categories).filter(([id]) => usedCategories.has(id)));

  return {
    filteredDonors,
    filteredRecipients,
    filteredCategories,
  };
}

generateJavaScriptFile();
