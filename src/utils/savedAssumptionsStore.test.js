import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  attachSavedAssumptionsShareReference,
  completeSavedAssumptionsMigration,
  createAssumptionsFingerprint,
  createComparableAssumptionsFingerprint,
  deleteSavedAssumptions,
  findMatchingAssumptionsLibraryEntry,
  getActiveSavedAssumptionsId,
  getSavedAssumptions,
  markSavedAssumptionsLoaded,
  maybeRunSavedAssumptionsMigration,
  renameSavedAssumptions,
  saveNewAssumptions,
  setActiveSavedAssumptionsId,
  upsertImportedSavedAssumptions,
  __internal,
} from './savedAssumptionsStore';

/* global localStorage, sessionStorage, Storage */

const buildAssumptions = (timeLimit) => ({
  globalParameters: {
    timeLimit,
  },
  categories: {},
  recipients: {},
});

describe('savedAssumptionsStore', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  describe('findMatchingAssumptionsLibraryEntry', () => {
    const matchingAssumptions = { globalParameters: { timeLimit: 500 } };
    const currentFingerprint = createComparableAssumptionsFingerprint(matchingAssumptions);
    const libraryEntries = [
      { id: 'first-match', assumptions: matchingAssumptions },
      { id: 'second-match', assumptions: matchingAssumptions },
      { id: 'different', assumptions: { globalParameters: { timeLimit: 100 } } },
    ];

    it('returns the preferred entry when duplicate library entries match', () => {
      expect(
        findMatchingAssumptionsLibraryEntry({
          currentFingerprint,
          libraryEntries,
          preferredEntryId: 'second-match',
        })
      ).toBe(libraryEntries[1]);
    });

    it('uses deterministic library order when the preferred entry does not match', () => {
      expect(
        findMatchingAssumptionsLibraryEntry({
          currentFingerprint,
          libraryEntries,
          preferredEntryId: 'different',
        })
      ).toBe(libraryEntries[0]);
    });

    it('returns null when there is no comparable current state', () => {
      expect(findMatchingAssumptionsLibraryEntry({ currentFingerprint: '', libraryEntries })).toBeNull();
      expect(findMatchingAssumptionsLibraryEntry({ currentFingerprint, libraryEntries: null })).toBeNull();
    });
  });

  it('saves and returns local assumptions entries', () => {
    const saveResult = saveNewAssumptions({
      label: 'My Model',
      description: 'Baseline assumptions for 2026 giving decisions.',
      assumptions: buildAssumptions(120),
    });

    expect(saveResult.ok).toBe(true);

    const entries = getSavedAssumptions();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      label: 'My Model',
      description: 'Baseline assumptions for 2026 giving decisions.',
      source: 'local',
      reference: null,
      shareUrl: null,
    });
    expect(entries[0].fingerprint).toBe(createAssumptionsFingerprint(buildAssumptions(120)));
  });

  it('derives share url for imported entries and keeps user rename on re-import', () => {
    const firstImport = upsertImportedSavedAssumptions({
      label: 'Incoming A',
      description: 'Imported note',
      assumptions: buildAssumptions(100),
      reference: 'incoming-a',
    });

    expect(firstImport.ok).toBe(true);
    const firstEntry = getSavedAssumptions()[0];
    expect(firstEntry.shareUrl).toBe(`${window.location.origin}/?shared=incoming-a`);

    const renameResult = renameSavedAssumptions(firstEntry.id, 'My Renamed Copy');
    expect(renameResult.ok).toBe(true);

    const secondImport = upsertImportedSavedAssumptions({
      label: 'New Upstream Name',
      assumptions: buildAssumptions(160),
      reference: 'incoming-a',
    });

    expect(secondImport.ok).toBe(true);

    const latest = getSavedAssumptions()[0];
    expect(latest.label).toBe('My Renamed Copy');
    expect(latest.description).toBe('Imported note');
    expect(latest.reference).toBe('incoming-a');
    expect(latest.fingerprint).toBe(createAssumptionsFingerprint(buildAssumptions(160)));
  });

  it('stores imported descriptions from shared snapshots', () => {
    const importResult = upsertImportedSavedAssumptions({
      label: 'Incoming Description',
      description: 'Shared snapshot description',
      assumptions: buildAssumptions(123),
      reference: 'incoming-description',
    });

    expect(importResult.ok).toBe(true);
    expect(getSavedAssumptions()[0].description).toBe('Shared snapshot description');
  });

  it('appends a numeric suffix when imported label collides with an existing entry label', () => {
    const local = saveNewAssumptions({
      label: 'Shared Name',
      assumptions: buildAssumptions(101),
      source: 'local',
    });
    expect(local.ok).toBe(true);

    const importResult = upsertImportedSavedAssumptions({
      label: 'Shared Name',
      assumptions: buildAssumptions(202),
      reference: 'incoming-shared-name',
    });

    expect(importResult.ok).toBe(true);

    const entries = getSavedAssumptions();
    expect(entries).toHaveLength(2);
    const importedEntry = entries.find((entry) => entry.reference === 'incoming-shared-name');
    expect(importedEntry).toBeTruthy();
    expect(importedEntry.label).toBe('Shared Name (2)');
  });

  it('tracks and clears active saved assumptions id', () => {
    const saveResult = saveNewAssumptions({
      label: 'Current',
      assumptions: buildAssumptions(130),
    });

    expect(saveResult.ok).toBe(true);
    setActiveSavedAssumptionsId(saveResult.entry.id);
    expect(getActiveSavedAssumptionsId()).toBe(saveResult.entry.id);

    const deleteResult = deleteSavedAssumptions(saveResult.entry.id);
    expect(deleteResult.ok).toBe(true);
    expect(getActiveSavedAssumptionsId()).toBeNull();
  });

  it('stores the active saved assumptions id in sessionStorage instead of localStorage', () => {
    const saveResult = saveNewAssumptions({
      label: 'Session Scoped',
      assumptions: buildAssumptions(131),
    });

    expect(saveResult.ok).toBe(true);
    setActiveSavedAssumptionsId(saveResult.entry.id);

    expect(sessionStorage.getItem('activeSavedAssumptionsId:v1')).toBe(saveResult.entry.id);
    expect(localStorage.getItem('activeSavedAssumptionsId:v1')).toBeNull();
  });

  it('marks entries loaded and updates lastLoadedAt', () => {
    const saveResult = saveNewAssumptions({
      label: 'Loadable',
      assumptions: buildAssumptions(111),
    });

    expect(saveResult.ok).toBe(true);
    const markResult = markSavedAssumptionsLoaded(saveResult.entry.id);
    expect(markResult.ok).toBe(true);

    const entries = getSavedAssumptions();
    expect(entries[0].lastLoadedAt).toBeTruthy();
  });

  it('attaches a share reference to a matching local entry', () => {
    const saved = saveNewAssumptions({
      label: 'Local Snapshot',
      assumptions: buildAssumptions(140),
      source: 'local',
    });

    expect(saved.ok).toBe(true);

    const attachResult = attachSavedAssumptionsShareReference({
      reference: 'shared-140',
      assumptions: buildAssumptions(140),
      preferredId: saved.entry.id,
    });

    expect(attachResult.ok).toBe(true);

    const entries = getSavedAssumptions();
    expect(entries).toHaveLength(1);
    expect(entries[0].source).toBe('local');
    expect(entries[0].reference).toBe('shared-140');
    expect(entries[0].shareUrl).toBe(`${window.location.origin}/?shared=shared-140`);
  });

  it('runs one-time migration and records migration flag on decline', () => {
    const shouldPrompt = maybeRunSavedAssumptionsMigration({
      currentAssumptions: buildAssumptions(145),
      defaultLabel: 'My Current Assumptions',
    });

    expect(shouldPrompt.shouldPrompt).toBe(true);

    const declineResult = completeSavedAssumptionsMigration({
      accepted: false,
      currentAssumptions: buildAssumptions(145),
    });

    expect(declineResult.ok).toBe(true);

    const secondCheck = maybeRunSavedAssumptionsMigration({
      currentAssumptions: buildAssumptions(145),
      defaultLabel: 'My Current Assumptions',
    });

    expect(secondCheck.shouldPrompt).toBe(false);
    expect(secondCheck.reason).toBe('already_migrated');
    expect(getSavedAssumptions()).toHaveLength(0);
  });

  it('stores migrated entry and sets active id on migration accept', () => {
    const migrationResult = completeSavedAssumptionsMigration({
      accepted: true,
      currentAssumptions: buildAssumptions(160),
      label: 'Migrated',
    });

    expect(migrationResult.ok).toBe(true);

    const entries = getSavedAssumptions();
    expect(entries).toHaveLength(1);
    expect(entries[0].label).toBe('Migrated');
    expect(getActiveSavedAssumptionsId()).toBe(entries[0].id);
  });

  it('returns over_limit when a single protected save cannot fit max serialized size', () => {
    const hugeAssumptions = {
      globalParameters: {
        oversizedPayload: 'x'.repeat(__internal.MAX_SAVED_ASSUMPTIONS_BYTES + 1024),
      },
      categories: {},
      recipients: {},
    };

    const result = saveNewAssumptions({
      label: 'Too Big',
      assumptions: hugeAssumptions,
    });

    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('over_limit');
    expect(getSavedAssumptions()).toHaveLength(0);
  });

  it('does not evict local entries when auto-capturing imported assumptions over capacity', () => {
    for (let i = 0; i < __internal.MAX_SAVED_ASSUMPTIONS; i += 1) {
      const saveResult = saveNewAssumptions({
        label: `Local ${i + 1}`,
        assumptions: buildAssumptions(200 + i),
      });
      expect(saveResult.ok).toBe(true);
    }

    const importResult = upsertImportedSavedAssumptions({
      label: 'Incoming',
      assumptions: buildAssumptions(999),
      reference: 'incoming-over-limit',
    });

    expect(importResult.ok).toBe(false);
    expect(importResult.errorCode).toBe('over_limit');

    const entries = getSavedAssumptions();
    expect(entries).toHaveLength(__internal.MAX_SAVED_ASSUMPTIONS);
    expect(entries.every((entry) => entry.source === 'local')).toBe(true);
  });

  it('returns storage_write_failed when localStorage write throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded');
    });

    const saveResult = saveNewAssumptions({
      label: 'Will Fail',
      assumptions: buildAssumptions(170),
    });

    expect(saveResult.ok).toBe(false);
    expect(saveResult.errorCode).toBe('storage_write_failed');
  });

  it('does not match a malformed set on the strength of just its valid sections', () => {
    const assumptions = buildAssumptions(137);
    expect(createComparableAssumptionsFingerprint({ ...assumptions, bogus: 1 })).toBe('');
    expect(createComparableAssumptionsFingerprint({ ...assumptions, recipients: [] })).toBe('');
  });

  it('keeps the full local set through sharing and repeated imports of its compatible settings', () => {
    const previous = buildAssumptions(140);
    previous.recipients['university-of-toronto'] = {
      categories: { education: { effects: [{ effectId: 'standard', disabled: true }] } },
    };
    const saved = saveNewAssumptions({ label: 'Prior values', assumptions: previous });
    const link = attachSavedAssumptionsShareReference({
      reference: 'older-set',
      assumptions: { globalParameters: previous.globalParameters },
    });
    expect(link.entry.id).toBe(saved.entry.id);
    expect(getSavedAssumptions()[0].skipped).toEqual(['University of Toronto']);
    for (let i = 0; i < 2; i++) {
      const result = upsertImportedSavedAssumptions({
        label: 'Shared copy',
        reference: 'older-set',
        assumptions: { globalParameters: previous.globalParameters },
      });
      expect(result.wasExisting).toBe(true);
      const stored = JSON.parse(localStorage.getItem(__internal.SAVED_ASSUMPTIONS_KEY));
      expect(stored).toHaveLength(1);
      expect(stored[0]).toMatchObject({
        id: saved.entry.id,
        label: 'Prior values',
        source: 'local',
        assumptions: previous,
        fingerprint: saved.entry.fingerprint,
        reference: 'older-set',
      });
    }
  });

  it('does not replace another snapshot link when two sets have matching values', () => {
    const assumptions = buildAssumptions(140);
    const original = saveNewAssumptions({ label: 'Prior link', assumptions, reference: 'first' });
    const result = attachSavedAssumptionsShareReference({
      reference: 'second',
      preferredId: original.entry.id,
      assumptions,
    });
    expect(result).toEqual({ ok: false, errorCode: 'not_found' });
    expect(getSavedAssumptions()[0].reference).toBe('first');
  });

  it('treats malformed or newly-unreadable localStorage as an empty library instead of throwing', () => {
    localStorage.setItem(__internal.SAVED_ASSUMPTIONS_KEY, 'not-json{{');
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(getSavedAssumptions()).toEqual([]);

    const originalGetItem = Storage.prototype.getItem;
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (key) {
      if (this === localStorage && key === __internal.SAVED_ASSUMPTIONS_KEY) {
        throw new Error('SecurityError: storage access was revoked');
      }
      return originalGetItem.call(this, key);
    });

    expect(getSavedAssumptions()).toEqual([]);
    expect(console.error).toHaveBeenCalled();
  });

  it('does not crash when active-entry sessionStorage becomes unavailable', () => {
    const originalGetItem = Storage.prototype.getItem;
    const originalSetItem = Storage.prototype.setItem;
    const originalRemoveItem = Storage.prototype.removeItem;
    const isActiveKey = (storage, key) =>
      storage === sessionStorage && key === __internal.ACTIVE_SAVED_ASSUMPTIONS_ID_KEY;

    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (key) {
      if (isActiveKey(this, key)) throw new Error('SecurityError');
      return originalGetItem.call(this, key);
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (isActiveKey(this, key)) throw new Error('QuotaExceededError');
      return originalSetItem.call(this, key, value);
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (key) {
      if (isActiveKey(this, key)) throw new Error('SecurityError');
      return originalRemoveItem.call(this, key);
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => setActiveSavedAssumptionsId('entry-id')).not.toThrow();
    expect(getActiveSavedAssumptionsId()).toBeNull();
    expect(() => setActiveSavedAssumptionsId(null)).not.toThrow();
    expect(console.error).toHaveBeenCalled();
  });

  it('creates stable fingerprints regardless of object key order', () => {
    const fp1 = createAssumptionsFingerprint({
      globalParameters: {
        b: 2,
        a: 1,
      },
      categories: {
        z: { effects: [] },
        a: { effects: [] },
      },
      recipients: {},
    });

    const fp2 = createAssumptionsFingerprint({
      recipients: {},
      categories: {
        a: { effects: [] },
        z: { effects: [] },
      },
      globalParameters: {
        a: 1,
        b: 2,
      },
    });

    expect(fp1).toBe(fp2);
  });

  it('rejects saving a new entry with a duplicate label (case-insensitive)', () => {
    const first = saveNewAssumptions({
      label: 'My Model',
      assumptions: buildAssumptions(100),
    });
    expect(first.ok).toBe(true);

    const duplicate = saveNewAssumptions({
      label: ' my model ',
      assumptions: buildAssumptions(120),
    });
    expect(duplicate.ok).toBe(false);
    expect(duplicate.errorCode).toBe('duplicate_label');

    const entries = getSavedAssumptions();
    expect(entries).toHaveLength(1);
  });

  it('can auto-resolve duplicate labels when requested', () => {
    const first = saveNewAssumptions({
      label: 'My Model',
      assumptions: buildAssumptions(100),
    });
    expect(first.ok).toBe(true);

    const duplicateResolved = saveNewAssumptions({
      label: ' my model ',
      assumptions: buildAssumptions(120),
      resolveDuplicateLabel: true,
    });
    expect(duplicateResolved.ok).toBe(true);
    expect(duplicateResolved.entry.label).toBe('my model (2)');

    const entries = getSavedAssumptions();
    expect(entries).toHaveLength(2);
  });

  it('rejects renaming an entry to a label already used by another entry', () => {
    const first = saveNewAssumptions({
      label: 'First Label',
      assumptions: buildAssumptions(100),
    });
    const second = saveNewAssumptions({
      label: 'Second Label',
      assumptions: buildAssumptions(120),
    });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);

    const renameResult = renameSavedAssumptions(second.entry.id, ' first label ');
    expect(renameResult.ok).toBe(false);
    expect(renameResult.errorCode).toBe('duplicate_label');
  });
});
