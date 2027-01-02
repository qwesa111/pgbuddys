import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import React from 'react';
import { renderToString } from 'react-dom/server';
import * as Router from 'react-router-dom';

test('picker renders private avatars only for the initialized matching account', async () => {
  // Compile only the picker for a server-rendered UI test. Auth/media adapters are mocks.
  const result = await build({ entryPoints: ['src/pages/public/RememberedProfilesPage.tsx'], bundle: true,
    write: false, platform: 'node', format: 'cjs', packages: 'external', loader: { '.css': 'empty' },
    plugins: [{ name: 'isolated-picker', setup(builder) {
      builder.onResolve({ filter: /^react$/, namespace: 'fixture' }, args => ({ path: args.path, external: true }));
      builder.onResolve({ filter: /(?:AuthContext|OwnerIdentityAvatar|TenantAvatar|Primitives)$/ }, args => ({ path: args.path, namespace: 'fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => {
        if (args.path.endsWith('AuthContext')) return { contents: 'export const useAuth = () => globalThis.__pickerAuth;' };
        if (args.path.endsWith('Primitives')) return { contents: 'export const ThemeSwitch = () => null; export const ModalSheet = () => null;' };
        const name = args.path.endsWith('OwnerIdentityAvatar') ? 'OwnerIdentityAvatar' : 'TenantAvatar';
        return { contents: `import React from 'react'; export const ${name} = () => React.createElement('i', { 'data-private-avatar': '${name}' });` };
      });
    } }],
  });
  const compiled = { exports: {} as { RememberedProfilesPage: React.ComponentType } };
  const require = createRequire(import.meta.url);
  new Function('require', 'module', 'exports', result.outputFiles[0].text)((id: string) => id === 'react-router-dom' ? Router : require(id), compiled, compiled.exports);
  const globals = globalThis as unknown as Record<string, unknown>;
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousAuth = globals.__pickerAuth;
  const userId = '00000000-0000-4000-8000-000000000001';
  const profiles = [1, 2, 3].map(n => ({ userId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    displayName: `Person ${n}`, maskedEmail: 'p***@e***', role: 'TENANT', remembered: true, lastUsedAt: n }));
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: {
    getItem: () => JSON.stringify({ version: 1, profiles }),
  } } });
  const render = () => renderToString(React.createElement(Router.MemoryRouter, null, React.createElement(compiled.exports.RememberedProfilesPage)));
  try {
    const auth = { loading: false, profileLoading: false, profileLoadError: null, user: { id: userId }, role: 'TENANT',
      profile: { id: userId, full_name: 'Person 1', registration_status: 'COMPLETED', account_status: 'ACTIVE', avatar_media_id: 'private-photo' } };
    globals.__pickerAuth = auth;
    const active = render();
    assert.equal((active.match(/data-private-avatar=/g) ?? []).length, 1);
    assert.equal((active.match(/Session available/g) ?? []).length, 1);
    assert.equal((active.match(/Sign-in required/g) ?? []).length, 2);
    assert.match(active, /Add another account/);
    assert.match(active, /Manage saved profiles/);
    for (const state of [{ ...auth, user: null, profile: null, role: null }, { ...auth, role: 'SUPER_ADMIN' },
      { ...auth, profileLoading: true }, { ...auth, profile: { ...auth.profile, account_status: 'SUSPENDED' } }]) {
      globals.__pickerAuth = state;
      assert.doesNotMatch(render(), /data-private-avatar=/);
    }
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow); else Reflect.deleteProperty(globalThis, 'window');
    if (previousAuth === undefined) delete globals.__pickerAuth; else globals.__pickerAuth = previousAuth;
  }
});
