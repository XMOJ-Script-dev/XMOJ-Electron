import { computed, reactive, watch } from 'vue';
export type ThemePreference = 'light' | 'dark' | 'auto';
export type FontPreference = 'default' | 'wenkai' | 'custom';
export const FONT_PREFERENCES: readonly FontPreference[] = ['default', 'wenkai', 'custom'];
const FONT_FALLBACK_STACK = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", "Noto Sans CJK SC", Avenir, Helvetica, Arial, sans-serif';
export function normaliseCustomFont(value: string): string {
    return String(value ?? '')
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 200);
}
export interface Preferences {
    theme: ThemePreference;
    fontFamily: FontPreference;
    customFont: string;
    zoom: number;
    animations: boolean;
    units: boolean;
    relativeTime: boolean;
    autoRefresh: boolean;
    autoRefreshSeconds: number;
    confirmLeave: boolean;
}
export const ZOOM_MIN = 0.8;
export const ZOOM_MAX = 1.5;
export const ZOOM_STEP = 0.05;
export function normaliseZoom(value: number): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed))
        return 1;
    const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, parsed));
    return Math.round(clamped * 20) / 20;
}
const STORAGE_KEY = 'xmoj.preferences.v1';
const SCHEMA_VERSION = 2;
const DEFAULTS: Preferences = {
    theme: 'auto',
    fontFamily: 'default',
    customFont: '',
    zoom: 1,
    animations: true,
    units: true,
    relativeTime: false,
    autoRefresh: true,
    autoRefreshSeconds: 10,
    confirmLeave: false,
};
const SYNCED_KEYS = [
    'theme',
    'animations',
    'units',
    'relativeTime',
    'autoRefresh',
    'autoRefreshSeconds',
    'confirmLeave',
] as const satisfies readonly (keyof Preferences)[];
export type SyncedKey = (typeof SYNCED_KEYS)[number];
function load(): Preferences {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw)
            return { ...DEFAULTS };
        const parsed = JSON.parse(raw) as Partial<Preferences>;
        const merged = { ...DEFAULTS };
        for (const key of Object.keys(DEFAULTS) as (keyof Preferences)[]) {
            const value = parsed[key];
            if (typeof value === typeof DEFAULTS[key]) {
                if (key === 'fontFamily' && !FONT_PREFERENCES.includes(value as FontPreference))
                    continue;
                (merged as Record<string, unknown>)[key] = key === 'customFont'
                    ? normaliseCustomFont(String(value))
                    : key === 'zoom'
                        ? normaliseZoom(Number(value))
                        : value;
            }
        }
        return merged;
    }
    catch {
        return { ...DEFAULTS };
    }
}
const state = reactive<Preferences>(load());
const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
function applyTheme(): void {
    const resolved = state.theme === 'auto' ? (mediaQuery.matches ? 'dark' : 'light') : state.theme;
    document.documentElement.classList.toggle('dark', resolved === 'dark');
    document.documentElement.style.colorScheme = resolved;
}
function applyAnimations(): void {
    document.documentElement.dataset.animations = state.animations ? 'on' : 'off';
}
function applyFont(): void {
    const root = document.documentElement;
    root.style.fontFamily = '';
    delete root.dataset.font;
    if (state.fontFamily === 'wenkai') {
        root.dataset.font = 'wenkai';
        return;
    }
    if (state.fontFamily === 'custom') {
        const custom = normaliseCustomFont(state.customFont);
        if (!custom)
            return;
        root.dataset.font = 'custom';
        root.style.fontFamily = `${custom}, ${FONT_FALLBACK_STACK}`;
    }
}
function applyZoom(): void {
    const factor = normaliseZoom(state.zoom);
    const bridge = window.xmoj?.app?.setZoom;
    if (typeof bridge === 'function') {
        try {
            bridge(factor);
            return;
        }
        catch {
        }
    }
    (document.documentElement.style as CSSStyleDeclaration & { zoom?: string }).zoom = factor === 1 ? '' : String(factor);
}
function applyConfirmLeave(): void {
    void window.xmoj?.app?.setConfirmLeave(state.confirmLeave).catch(() => undefined);
}
function persist(): void {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state }));
    }
    catch {
    }
}
watch(() => ({ ...state }), () => {
    applyTheme();
    applyAnimations();
    applyFont();
    applyZoom();
    applyConfirmLeave();
    persist();
}, { deep: true });
mediaQuery.addEventListener('change', () => {
    if (state.theme === 'auto')
        applyTheme();
});
export function initPreferences(): void {
    applyTheme();
    applyAnimations();
    applyFont();
    applyZoom();
    applyConfirmLeave();
}
export interface RemoteSettingsResult {
    applied: number;
    rejected: string[];
}
export function collectSyncedSettings(): Record<string, unknown> {
    const out: Record<string, unknown> = { __version: SCHEMA_VERSION };
    for (const key of SYNCED_KEYS)
        out[key] = state[key];
    return out;
}
export function applySyncedSettings(remote: Record<string, unknown> | null | undefined): RemoteSettingsResult {
    const rejected: string[] = [];
    let applied = 0;
    if (!remote || typeof remote !== 'object')
        return { applied, rejected };
    const source = remote as Record<string, unknown>;
    const needsMigration = typeof source.__version !== 'number' || source.__version < SCHEMA_VERSION;
    for (const key of SYNCED_KEYS) {
        if (!(key in source)) {
            if (needsMigration)
                rejected.push(key);
            continue;
        }
        const value = source[key];
        if (typeof value !== typeof DEFAULTS[key]) {
            rejected.push(key);
            continue;
        }
        if (key === 'theme' && !['light', 'dark', 'auto'].includes(String(value))) {
            rejected.push(key);
            continue;
        }
        if (key === 'autoRefreshSeconds') {
            const seconds = Number(value);
            if (!Number.isFinite(seconds) || seconds < 5 || seconds > 60) {
                rejected.push(key);
                continue;
            }
        }
        ;
        (state as Record<string, unknown>)[key] = value;
        applied += 1;
    }
    return { applied, rejected };
}
export function usePreferences() {
    function reset(): void {
        Object.assign(state, DEFAULTS);
    }
    return {
        preferences: state,
        theme: computed(() => state.theme),
        resolvedTheme: computed<'light' | 'dark'>(() => state.theme === 'auto' ? (mediaQuery.matches ? 'dark' : 'light') : state.theme),
        reset,
    };
}
export { DEFAULTS as DEFAULT_PREFERENCES, SCHEMA_VERSION as PREFERENCES_SCHEMA_VERSION, STORAGE_KEY as PREFERENCES_STORAGE_KEY, SYNCED_KEYS as SYNCED_PREFERENCE_KEYS, };
