import { seedDemo } from './data/seed';
import type { DemoRole, DemoState } from './demoTypes';
import { validateState } from './services/demoService';
export const storageKey = (role: DemoRole) => `pgbuddy.demo.v1.${role}`;
export function readDemo(role: DemoRole): DemoState {
  try {
    const raw = localStorage.getItem(storageKey(role));
    if (raw) {
      const value = JSON.parse(raw) as DemoState;
      if (value.version === 1 && value.role === role && value.records && value.preferences && validateState(value).length === 0) {
        const defaults = seedDemo(role);
        for (const key of Object.keys(defaults.records)) {
          if (!Array.isArray(value.records[key])) value.records[key]=defaults.records[key];
          if (value.records[key].some(record=>!record||typeof record.title!=='string'||typeof record.description!=='string'||!Array.isArray(record.history))) return defaults;
        }
        return value;
      }
    }
  } catch { /* Corrupt or unavailable storage falls back to an in-memory seed. */ }
  return seedDemo(role);
}
export function saveDemo(s: DemoState) {
  try { localStorage.setItem(storageKey(s.role), JSON.stringify(s)); return true; } catch { return false; }
}
