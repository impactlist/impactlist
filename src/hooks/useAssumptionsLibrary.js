import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAssumptions } from '../contexts/AssumptionsContext';
import { useNotificationActions } from '../contexts/NotificationContext';
import { DEFAULT_ASSUMPTIONS_ENTRY_ID } from '../constants/assumptionsLibraryEntries';
import { getCuratedAssumptionsEntries, isCuratedAssumptionsEntryId } from '../utils/curatedAssumptionsProfiles';
import {
  createComparableAssumptionsFingerprint,
  findMatchingAssumptionsLibraryEntry,
  getActiveSavedAssumptionsId,
  getSavedAssumptions,
  markSavedAssumptionsLoaded,
  SAVED_ASSUMPTIONS_CHANGED_EVENT,
  setActiveSavedAssumptionsId,
} from '../utils/savedAssumptionsStore';
import { describeSkippedOverrides } from '../utils/assumptionsMigration';
import { getAssumptionsLoadRequest } from '../utils/assumptionsLoadHelpers';
import { getActiveAssumptionsLabel } from '../utils/assumptionsSelectorDisplayPreference';

export const STORAGE_ERROR_MESSAGE = 'Could not save assumptions locally. Delete some saved assumptions and try again.';

/**
 * The saved-assumptions library state machine, shared by AssumptionsPage and
 * AssumptionsSelector (previously two hand-copied near-twins with drift):
 * entries (curated + saved), the active entry, fingerprint-based
 * unsaved-changes detection, the change-event subscription, and the
 * load/confirm/replace flow (`pendingLoadEntry` + the continue/cancel pair —
 * the caller renders the confirmation modal).
 *
 * `notifyOnEntrySwitch` adds the Assumptions page's informational
 * notifications when activating an entry whose values already match the
 * current state; the compact selector stays quiet.
 */
const useAssumptionsLibrary = ({ notifyOnEntrySwitch = false } = {}) => {
  const { getNormalizedUserAssumptionsForSharing, isUsingCustomValues, setAllUserAssumptions } = useAssumptions();
  const { showNotification } = useNotificationActions();

  // Read the store for the first render so the selector never flashes the
  // default/custom identity before the mount refresh catches up. Both readers
  // are storage-safe and return fallbacks when browser storage is unavailable.
  const [savedAssumptions, setSavedAssumptions] = useState(getSavedAssumptions);
  const [persistedActiveSavedAssumptionsId, setActiveSavedAssumptionsIdState] = useState(getActiveSavedAssumptionsId);
  const [pendingLoadEntry, setPendingLoadEntry] = useState(null);

  const assumptionsForSharing = useMemo(
    () => getNormalizedUserAssumptionsForSharing(),
    [getNormalizedUserAssumptionsForSharing]
  );
  const curatedAssumptions = useMemo(() => getCuratedAssumptionsEntries(), []);
  const libraryEntries = useMemo(
    () => [...curatedAssumptions, ...savedAssumptions],
    [curatedAssumptions, savedAssumptions]
  );
  const currentFingerprint = useMemo(
    () => createComparableAssumptionsFingerprint(assumptionsForSharing),
    [assumptionsForSharing]
  );
  const matchingLibraryEntry = useMemo(
    () =>
      isUsingCustomValues
        ? findMatchingAssumptionsLibraryEntry({
            currentFingerprint,
            libraryEntries,
            preferredEntryId: persistedActiveSavedAssumptionsId,
          })
        : null,
    [currentFingerprint, isUsingCustomValues, libraryEntries, persistedActiveSavedAssumptionsId]
  );
  // The active identity follows the normalized values, not merely the last
  // entry the user clicked. Default assumptions use null by convention; a
  // matching saved/curated entry becomes active immediately. Unmatched edits
  // retain the previous entry as their save/update baseline while displaying
  // the custom pseudo-entry through hasUnsavedChanges.
  const activeSavedAssumptionsId = isUsingCustomValues
    ? matchingLibraryEntry?.id || persistedActiveSavedAssumptionsId
    : null;
  const activeLibraryEntry = useMemo(
    () => libraryEntries.find((entry) => entry.id === activeSavedAssumptionsId) || null,
    [activeSavedAssumptionsId, libraryEntries]
  );
  const activeLibraryEntryFingerprint = useMemo(
    () => createComparableAssumptionsFingerprint(activeLibraryEntry?.assumptions),
    [activeLibraryEntry?.assumptions]
  );
  const hasUnsavedChanges = activeLibraryEntry
    ? activeLibraryEntryFingerprint !== currentFingerprint
    : isUsingCustomValues;
  const isCurrentStateRepresentedBySavedAssumptions = !isUsingCustomValues || Boolean(matchingLibraryEntry);
  const activeAssumptionsLabel = useMemo(
    () =>
      getActiveAssumptionsLabel({
        activeLibraryEntry,
        activeSavedAssumptionsId,
        hasUnsavedChanges,
      }),
    [activeLibraryEntry, activeSavedAssumptionsId, hasUnsavedChanges]
  );

  const refreshSavedAssumptions = useCallback(() => {
    const entries = getSavedAssumptions();
    const activeId = getActiveSavedAssumptionsId();
    const activeExists =
      activeId && (entries.some((entry) => entry.id === activeId) || isCuratedAssumptionsEntryId(activeId));

    // A persisted active id whose entry no longer exists is stale — clear it
    // from storage too, not just locally.
    if (activeId && !activeExists) {
      setActiveSavedAssumptionsId(null);
      setActiveSavedAssumptionsIdState(null);
    } else {
      setActiveSavedAssumptionsIdState(activeId || null);
    }

    setSavedAssumptions(entries);
  }, []);

  useEffect(() => {
    refreshSavedAssumptions();
  }, [refreshSavedAssumptions]);

  useEffect(() => {
    const handleSavedAssumptionsChanged = () => {
      refreshSavedAssumptions();
    };

    globalThis.addEventListener(SAVED_ASSUMPTIONS_CHANGED_EVENT, handleSavedAssumptionsChanged);
    return () => {
      globalThis.removeEventListener(SAVED_ASSUMPTIONS_CHANGED_EVENT, handleSavedAssumptionsChanged);
    };
  }, [refreshSavedAssumptions]);

  useEffect(() => {
    if (activeSavedAssumptionsId === persistedActiveSavedAssumptionsId) {
      return;
    }

    // This is identity reconciliation, not a library mutation. Every mounted
    // consumer derives the same identity from AssumptionsContext, so emitting
    // the library-change event here would only create redundant refreshes.
    setActiveSavedAssumptionsId(activeSavedAssumptionsId, { emitChange: false });
    setActiveSavedAssumptionsIdState(activeSavedAssumptionsId);
  }, [activeSavedAssumptionsId, persistedActiveSavedAssumptionsId]);

  const persistAsActive = useCallback(
    (entryId) => {
      setActiveSavedAssumptionsId(entryId);
      setActiveSavedAssumptionsIdState(entryId);
      refreshSavedAssumptions();
    },
    [refreshSavedAssumptions]
  );

  const activateEntry = useCallback(
    (entry, matching = false) => {
      if (entry.source !== 'curated' && !markSavedAssumptionsLoaded(entry.id).ok) {
        showNotification('error', STORAGE_ERROR_MESSAGE);
        return;
      }
      persistAsActive(entry.id);
      if (entry.skipped?.length) {
        showNotification('info', describeSkippedOverrides(entry.skipped), { persistent: true });
      } else if (matching && notifyOnEntrySwitch) {
        showNotification(
          'info',
          activeSavedAssumptionsId === entry.id
            ? 'These assumptions are already loaded.'
            : 'Switched active saved assumptions entry.'
        );
      }
    },
    [activeSavedAssumptionsId, notifyOnEntrySwitch, persistAsActive, showNotification]
  );

  const applySavedAssumptionsEntry = useCallback(
    (entry) => {
      if (!entry?.assumptions) {
        showNotification('error', 'Saved assumptions entry is invalid.');
        return;
      }

      try {
        setAllUserAssumptions(entry.assumptions);
      } catch (error) {
        // Saved entries can outlive a data update; loading one must not
        // crash the app.
        console.error('Failed to load saved assumptions entry', error);
        showNotification('error', `Could not load "${entry.label || 'saved assumptions'}": ${error.message}`);
        return;
      }

      activateEntry(entry);
    },
    [activateEntry, setAllUserAssumptions, showNotification]
  );

  const applyDefaultAssumptions = useCallback(() => {
    setAllUserAssumptions(null);
    setActiveSavedAssumptionsId(null);
    setActiveSavedAssumptionsIdState(null);
    refreshSavedAssumptions();
  }, [refreshSavedAssumptions, setAllUserAssumptions]);

  const handleLoadEntry = useCallback(
    (entry) => {
      if (entry?.skipped?.length && !entry.assumptions) {
        showNotification('info', `${describeSkippedOverrides(entry.skipped)} Your current assumptions are unchanged.`);
        return;
      }

      const loadRequest = getAssumptionsLoadRequest({
        entry,
        activeId: activeSavedAssumptionsId,
        currentFingerprint,
        isUsingCustomValues,
        isCurrentStateRepresentedBySavedAssumptions,
        defaultEntryId: DEFAULT_ASSUMPTIONS_ENTRY_ID,
      });

      if (loadRequest.type === 'already-default') {
        showNotification('info', 'Default assumptions are already loaded.');
        return;
      }

      if (loadRequest.type === 'activate-matching-entry') {
        activateEntry(entry, true);
        return;
      }

      if (loadRequest.type === 'confirm') {
        setPendingLoadEntry(entry);
        return;
      }

      if (loadRequest.type === 'apply-default') {
        applyDefaultAssumptions();
        return;
      }

      if (loadRequest.type === 'apply-entry') {
        applySavedAssumptionsEntry(entry);
      }
    },
    [
      activeSavedAssumptionsId,
      applyDefaultAssumptions,
      applySavedAssumptionsEntry,
      currentFingerprint,
      isCurrentStateRepresentedBySavedAssumptions,
      isUsingCustomValues,
      activateEntry,
      showNotification,
    ]
  );

  const handleContinuePendingLoad = useCallback(() => {
    if (!pendingLoadEntry) {
      return;
    }

    if (pendingLoadEntry.id === DEFAULT_ASSUMPTIONS_ENTRY_ID) {
      applyDefaultAssumptions();
      setPendingLoadEntry(null);
      return;
    }

    applySavedAssumptionsEntry(pendingLoadEntry);
    setPendingLoadEntry(null);
  }, [applyDefaultAssumptions, applySavedAssumptionsEntry, pendingLoadEntry]);

  const handleCancelPendingLoad = useCallback(() => {
    setPendingLoadEntry(null);
  }, []);

  return {
    assumptionsForSharing,
    libraryEntries,
    savedAssumptions,
    activeSavedAssumptionsId,
    activeLibraryEntry,
    hasUnsavedChanges,
    isCurrentStateRepresentedBySavedAssumptions,
    activeAssumptionsLabel,
    pendingLoadEntry,
    handleLoadEntry,
    handleContinuePendingLoad,
    handleCancelPendingLoad,
    applyDefaultAssumptions,
    applySavedAssumptionsEntry,
    persistAsActive,
    refreshSavedAssumptions,
  };
};

export default useAssumptionsLibrary;
