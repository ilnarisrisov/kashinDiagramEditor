import assert from 'node:assert/strict';
import test from 'node:test';
import { newerRelease } from './src/releases.ts';

const release = {
  draft: false, prerelease: false, tag_name: 'v0.10.0',
  assets: [{ name: 'Kashin-x64.msi', state: 'uploaded', size: 1024 }],
};

test('numeric versions, including major and patch changes', () => {
  assert.equal(newerRelease('0.9.9', release), '0.10.0');
  assert.equal(newerRelease('0.10.0', { ...release, tag_name: 'v1.0.0' }), '1.0.0');
  assert.equal(newerRelease('0.10.0', { ...release, tag_name: 'v0.10.1' }), '0.10.1');
});

test('same and older versions never prompt a download', () => {
  for (const local of ['0.10.0', '0.10.1', '1.0.0']) assert.equal(newerRelease(local, release), null);
});

test('reject unpublished releases, bad versions and incomplete installers', () => {
  for (const patch of [
    { draft: true }, { prerelease: true }, { tag_name: 'v1.2.3-beta' },
    { tag_name: 'v1.2.3/other' }, { tag_name: 'v1.2' }, { assets: [] },
    { assets: [{ ...release.assets[0], size: 0 }] },
    { assets: [{ ...release.assets[0], state: 'starter' }] },
    { assets: [{ ...release.assets[0], name: 'other.msi' }] },
  ]) assert.throws(() => newerRelease('0.4.0', { ...release, ...patch }));
});
