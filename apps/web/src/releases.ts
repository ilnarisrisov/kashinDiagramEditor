export const latestUrl = 'https://api.github.com/repos/ilnarisrisov/kashinDiagramEditor/releases/latest';

function parts(version: string) {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
    throw new Error('Invalid release version');
  }
  const numbers = version.split('.').map(Number);
  if (!numbers.every(Number.isSafeInteger)) throw new Error('Invalid release version');
  return numbers;
}

export function newerRelease(current: string, value: unknown): string | null {
  const release = value as {
    tag_name?: string;
    draft?: boolean;
    prerelease?: boolean;
    assets?: { name: string; state: string; size: number }[];
  };
  if (release?.draft !== false || release.prerelease !== false ||
      typeof release.tag_name !== 'string' || !release.tag_name.startsWith('v')) {
    throw new Error('Expected a stable GitHub release');
  }
  const version = release.tag_name.slice(1);
  const local = parts(current);
  const remote = parts(version);
  const difference = remote.findIndex((part, i) => part !== local[i]);
  if (difference < 0 || remote[difference] < local[difference]) return null;

  if (!Array.isArray(release.assets) || !release.assets.some(asset =>
    asset?.name === 'Kashin-x64.msi' && asset.state === 'uploaded' && asset.size > 0)) {
    throw new Error('Windows installer unavailable');
  }
  return version;
}
