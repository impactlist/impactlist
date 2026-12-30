import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { createCombinedAssumptions, createDefaultAssumptions } from '../utils/assumptionsDataHelpers';
import * as apiHelpers from '../utils/assumptionsAPIHelpers';
import { describeSkippedOverrides } from '../utils/assumptionsMigration';
import { useNotificationActions } from './NotificationContext';
import {
  SESSION_APPLIED_ASSUMPTIONS_KEY,
  loadActiveAppliedAssumptions,
  persistActiveAppliedAssumptions,
} from '../utils/activeAppliedAssumptionsStore';
import { getLocalStorage } from '../utils/safeStorage';

const AssumptionsContext = createContext();
const defaultAssumptions = createDefaultAssumptions();
const LEGACY_ACTIVE_SAVED_ASSUMPTIONS_ID_KEY = 'activeSavedAssumptionsId:v1';
const SESSION_STORAGE_CLEANUP_KEY = 'assumptionsSessionStorageCleanup:v1';

const hasCustomValues = (assumptions) => {
  if (!assumptions) return false;
  if (Object.keys(assumptions).length === 0) return false;

  return (
    (assumptions.globalParameters && Object.keys(assumptions.globalParameters).length > 0) ||
    (assumptions.categories && Object.keys(assumptions.categories).length > 0) ||
    (assumptions.recipients && Object.keys(assumptions.recipients).length > 0)
  );
};

export const useAssumptions = () => {
  const context = useContext(AssumptionsContext);
  if (!context) {
    throw new Error('useAssumptions must be used within an AssumptionsProvider');
  }
  return context;
};

export const AssumptionsProvider = ({ children }) => {
  const { showNotification } = useNotificationActions();
  const [{ value: initial, problem }] = useState(() => {
    const localStorage = getLocalStorage();
    try {
      localStorage.removeItem('customCostPerLifeValues');

      if (localStorage.getItem(SESSION_STORAGE_CLEANUP_KEY) !== '1') {
        // The former browser-wide value used the same unversioned key that is
        // now retained only as the session fallback.
        localStorage.removeItem(SESSION_APPLIED_ASSUMPTIONS_KEY);
        localStorage.removeItem(LEGACY_ACTIVE_SAVED_ASSUMPTIONS_ID_KEY);
        localStorage.setItem(SESSION_STORAGE_CLEANUP_KEY, '1');
      }
    } catch (error) {
      // Storage can be revoked after the availability probe (privacy-setting
      // changes, sandboxed iframes, WebViews). Legacy cleanup is best-effort;
      // it must never stop the assumptions provider from mounting.
      console.error('Could not clean up legacy assumptions storage', error);
    }

    return loadActiveAppliedAssumptions((stored) =>
      apiHelpers.normalizeStoredAssumptions(stored, defaultAssumptions, { recoverUnknown: true })
    );
  });
  const [userAssumptions, setAppliedAssumptions] = useState(initial?.assumptions ?? null);
  const [persistencePaused, setPersistencePaused] = useState(problem === 'unreadable');

  useEffect(() => {
    const messages = [];
    if (problem) messages.push('Some saved settings could not be read.');
    if (initial?.skipped.length) {
      messages.push(describeSkippedOverrides(initial.skipped));
      messages.push(initial.assumptions ? 'Your other settings are still applied.' : 'Using default assumptions.');
    } else if (problem) {
      messages.push(initial?.assumptions ? 'Loaded the fallback settings.' : 'Using default assumptions.');
    }
    if (messages.length) {
      showNotification(problem ? 'error' : 'info', messages.join(' '), { persistent: true });
    }
  }, [initial, problem, showNotification]);

  const combinedAssumptions = useMemo(
    () => createCombinedAssumptions(defaultAssumptions, userAssumptions),
    [userAssumptions]
  );

  // Only an explicit edit or reset can resume saving after a blocked read.
  const setUserAssumptions = useCallback((update) => {
    setAppliedAssumptions(update);
    setPersistencePaused(false);
  }, []);

  useEffect(() => {
    if (!persistencePaused) persistActiveAppliedAssumptions(userAssumptions);
  }, [persistencePaused, userAssumptions]);

  // The mutators close over nothing but the stable setter and module-scope
  // defaults, so they're created once — consumers can safely list them in
  // effect/memo dependencies.
  const mutators = useMemo(
    () => ({
      replaceCategoryEffects: (categoryId, effectsData) => {
        if (!categoryId) {
          throw new Error("Required parameter 'categoryId' is missing");
        }

        setUserAssumptions((prev) => apiHelpers.setCategoryEffects(prev, defaultAssumptions, categoryId, effectsData));
      },

      resetCategoryToDefaults: (categoryId) => {
        setUserAssumptions((prev) => apiHelpers.clearCategoryCustomValues(prev, categoryId));
      },

      replaceRecipientCategoryEffects: (recipientId, categoryId, effectsData) => {
        if (!recipientId) {
          throw new Error("Required parameter 'recipientId' is missing");
        }
        if (!categoryId) {
          throw new Error("Required parameter 'categoryId' is missing");
        }

        setUserAssumptions((prev) =>
          apiHelpers.setRecipientCategoryEffects(prev, defaultAssumptions, recipientId, categoryId, effectsData)
        );
      },

      replaceRecipientEffectsByCategory: (recipientId, effectsByCategory) => {
        if (!recipientId) {
          throw new Error("Required parameter 'recipientId' is missing");
        }

        setUserAssumptions((prev) =>
          apiHelpers.setRecipientEffectsByCategory(prev, defaultAssumptions, recipientId, effectsByCategory)
        );
      },

      resetRecipientToDefaults: (recipientId) => {
        if (!recipientId) {
          throw new Error("Required parameter 'recipientId' is missing");
        }
        setUserAssumptions((prev) => apiHelpers.clearRecipientOverrides(prev, recipientId));
      },

      updateGlobalParameterValue: (parameterName, value) => {
        setUserAssumptions((prev) => apiHelpers.setGlobalParameter(prev, defaultAssumptions, parameterName, value));
      },

      resetGlobalParameter: (parameterName) => {
        setUserAssumptions((prev) => apiHelpers.clearGlobalParameter(prev, parameterName));
      },

      setAllUserAssumptions: (nextUserAssumptions) => {
        const normalized = apiHelpers.normalizeUserAssumptions(nextUserAssumptions, defaultAssumptions);
        setUserAssumptions(normalized);
      },
    }),
    [setUserAssumptions]
  );

  // Re-normalized once per assumptions change instead of per caller per
  // render (several consumers fingerprint or serialize this).
  const normalizedUserAssumptionsForSharing = useMemo(
    () => apiHelpers.normalizeUserAssumptions(userAssumptions, defaultAssumptions),
    [userAssumptions]
  );

  const contextValue = useMemo(
    () => ({
      defaultAssumptions,
      userAssumptions,
      combinedAssumptions,
      persistencePaused,
      isUsingCustomValues: hasCustomValues(userAssumptions),
      ...mutators,
      getNormalizedUserAssumptionsForSharing: () => normalizedUserAssumptionsForSharing,
    }),
    [userAssumptions, combinedAssumptions, persistencePaused, mutators, normalizedUserAssumptionsForSharing]
  );

  return <AssumptionsContext.Provider value={contextValue}>{children}</AssumptionsContext.Provider>;
};

export default AssumptionsContext;
