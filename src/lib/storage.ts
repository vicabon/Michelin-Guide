import type {
  ApiSettings,
  DeepAuditReport,
  UserRestaurantOverride,
} from '../types/michelin';
import { AUDIT_CACHE_TTL_MS, DEFAULT_GEMINI_MODEL } from './constants';

const SETTINGS_KEY = 'michelin_byok_settings_v1';
const DB_NAME = 'michelin_guide_user_db_v1';
const DB_VERSION = 1;
const STORE_OVERRIDES = 'overrides';
const STORE_AUDITS = 'audits';

export function loadApiSettings(): ApiSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) {
      return {
        googleMapsApiKey: '',
        geminiApiKey: '',
        geminiModel: DEFAULT_GEMINI_MODEL,
      };
    }
    const parsed = JSON.parse(raw) as Partial<ApiSettings>;
    return {
      googleMapsApiKey: typeof parsed.googleMapsApiKey === 'string' ? parsed.googleMapsApiKey.trim() : '',
      geminiApiKey: typeof parsed.geminiApiKey === 'string' ? parsed.geminiApiKey.trim() : '',
      geminiModel:
        parsed.geminiModel === 'gemini-4-neon' ? 'gemini-4-neon' : DEFAULT_GEMINI_MODEL,
    };
  } catch {
    return {
      googleMapsApiKey: '',
      geminiApiKey: '',
      geminiModel: DEFAULT_GEMINI_MODEL,
    };
  }
}

export function saveApiSettings(settings: ApiSettings): void {
  const clean: ApiSettings = {
    googleMapsApiKey: settings.googleMapsApiKey.trim(),
    geminiApiKey: settings.geminiApiKey.trim(),
    geminiModel: settings.geminiModel === 'gemini-4-neon' ? 'gemini-4-neon' : DEFAULT_GEMINI_MODEL,
  };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(clean));
}

export function clearApiSettings(): void {
  localStorage.removeItem(SETTINGS_KEY);
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_OVERRIDES)) {
        db.createObjectStore(STORE_OVERRIDES, { keyPath: 'restaurantId' });
      }
      if (!db.objectStoreNames.contains(STORE_AUDITS)) {
        db.createObjectStore(STORE_AUDITS, { keyPath: 'restaurantId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadAllOverrides(): Promise<Record<string, UserRestaurantOverride>> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_OVERRIDES, 'readonly');
      const store = tx.objectStore(STORE_OVERRIDES);
      const req = store.getAll();
      req.onsuccess = () => {
        const map: Record<string, UserRestaurantOverride> = {};
        for (const item of req.result as UserRestaurantOverride[]) {
          if (item?.restaurantId) map[item.restaurantId] = item;
        }
        resolve(map);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return {};
  }
}

export async function saveOverride(override: UserRestaurantOverride): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_OVERRIDES, 'readwrite');
    tx.objectStore(STORE_OVERRIDES).put(override);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Only caches Gemini-synthesized audit summaries (never raw Google Places names,
 * addresses, hours, coordinates, or reviews — strictly obeying Google Maps Platform ToS).
 */
export async function loadCachedAudit(
  restaurantId: string
): Promise<DeepAuditReport | null> {
  try {
    const db = await openDb();
    const record = await new Promise<DeepAuditReport | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_AUDITS, 'readonly');
      const req = tx.objectStore(STORE_AUDITS).get(restaurantId);
      req.onsuccess = () => resolve(req.result as DeepAuditReport | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!record) return null;
    const age = Date.now() - Date.parse(record.generatedAt);
    if (!Number.isFinite(age) || age > AUDIT_CACHE_TTL_MS) {
      return null;
    }
    return record;
  } catch {
    return null;
  }
}

export async function saveCachedAudit(report: DeepAuditReport): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_AUDITS, 'readwrite');
    tx.objectStore(STORE_AUDITS).put(report);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAuditCache(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_AUDITS, 'readwrite');
    tx.objectStore(STORE_AUDITS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function exportUserDataJson(): Promise<string> {
  const overrides = await loadAllOverrides();
  return JSON.stringify(
    {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      overrides: Object.values(overrides),
    },
    null,
    2
  );
}

export async function importUserDataJson(jsonText: string): Promise<number> {
  const parsed = JSON.parse(jsonText) as { overrides?: UserRestaurantOverride[] };
  const list = parsed.overrides;
  if (!Array.isArray(list)) {
    throw new Error('JSON 格式錯誤：缺少 overrides 陣列。');
  }
  const db = await openDb();
  let count = 0;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_OVERRIDES, 'readwrite');
    const store = tx.objectStore(STORE_OVERRIDES);
    for (const item of list) {
      if (item && typeof item.restaurantId === 'string' && item.restaurantId.trim()) {
        store.put({
          restaurantId: item.restaurantId.trim(),
          bookmarked: Boolean(item.bookmarked),
          note: typeof item.note === 'string' ? item.note : '',
          customLocalName:
            typeof item.customLocalName === 'string' ? item.customLocalName : undefined,
          customLocalAddress:
            typeof item.customLocalAddress === 'string' ? item.customLocalAddress : undefined,
          customIsEnglishOfficial:
            typeof item.customIsEnglishOfficial === 'boolean'
              ? item.customIsEnglishOfficial
              : undefined,
          placeId: typeof item.placeId === 'string' ? item.placeId : undefined,
          updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
        });
        count++;
      }
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return count;
}
