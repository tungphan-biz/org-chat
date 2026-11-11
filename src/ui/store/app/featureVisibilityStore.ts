import { create } from 'zustand';

export type FeatureVisibilityKey =
  | 'dashboard'
  | 'chat'
  | 'crm'
  | 'workflow'
  | 'integration'
  | 'analytics'
  | 'erp'
  | 'plugins'
  | 'settings';

// Use a new key so old Deplao menu preferences cannot re-enable the legacy UI.
const STORAGE_KEY = 'orgchat:simple-navigation-v1';

const DEFAULT_VISIBILITY: Record<FeatureVisibilityKey, boolean> = {
  dashboard: false,
  chat: true,
  crm: true,
  workflow: false,
  integration: false,
  analytics: false,
  erp: false,
  plugins: false,
  settings: true,
};

function loadVisibility(): Record<FeatureVisibilityKey, boolean> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_VISIBILITY };
    const parsed = JSON.parse(raw) as Partial<Record<FeatureVisibilityKey, boolean>>;
    // Dashboard and Chat are core navigation and are intentionally not toggleable.
    return { ...DEFAULT_VISIBILITY, ...parsed, dashboard: false, chat: true };
  } catch {
    return { ...DEFAULT_VISIBILITY };
  }
}

function persistVisibility(value: Record<FeatureVisibilityKey, boolean>) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch { /* storage may be unavailable */ }
}

interface FeatureVisibilityStore {
  enabled: Record<FeatureVisibilityKey, boolean>;
  setEnabled: (feature: FeatureVisibilityKey, enabled: boolean) => void;
  toggle: (feature: FeatureVisibilityKey) => void;
  reset: () => void;
}

export const useFeatureVisibilityStore = create<FeatureVisibilityStore>((set) => ({
  enabled: loadVisibility(),
  setEnabled: (feature, enabled) => set((state) => {
    if (feature === 'dashboard' || feature === 'chat') return state;
    const next = { ...state.enabled, [feature]: enabled };
    persistVisibility(next);
    return { enabled: next };
  }),
  toggle: (feature) => set((state) => {
    if (feature === 'dashboard' || feature === 'chat') return state;
    const next = { ...state.enabled, [feature]: !state.enabled[feature] };
    persistVisibility(next);
    return { enabled: next };
  }),
  reset: () => {
    const next = { ...DEFAULT_VISIBILITY };
    persistVisibility(next);
    set({ enabled: next });
  },
}));
