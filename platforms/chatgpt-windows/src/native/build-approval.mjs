export const BUILD_CONTRACT = 4;
const fields = ['package', 'image', 'executableSha256', 'archiveSha256'];

export function validateBuild(build) {
  if (!build || !/^OpenAI\.Codex_[0-9.]+_x64__2p2nqsd0c76g0$/.test(build.package) || typeof build.image !== 'string' || !/[\\/]app[\\/]ChatGPT\.exe$/i.test(build.image)) throw new Error('Unsupported registered app identity or layout');
  for (const key of ['executableSha256', 'archiveSha256']) if (!/^[0-9a-f]{64}$/i.test(build[key])) throw new Error('Invalid app fingerprint');
  return build;
}

function passing(proof) {
  if (proof?.contract !== BUILD_CONTRACT || proof.passed !== true) return false;
  if (!['imageVisible','fixturePassed','settingsChanged','restored','installedFilesUnchanged','listenerClosed']
      .every(key => proof.checks?.[key] === true)) return false;
  return ['main','backing','title','footer'].every(key => {
    const live = proof.coverage?.[key], fixture = proof.fixtureCoverage?.[key];
    return Number.isSafeInteger(live?.count) && live.count >= 0 && live.blocked === 0 &&
      live.status === (live.count ? 'pass' : 'unobserved') &&
      Number.isSafeInteger(fixture?.count) && fixture.count > 0 && fixture.blocked === 0 && fixture.status === 'pass';
  });
}

export function approvedBuild(cache, candidate) {
  validateBuild(candidate);
  return cache?.schema === 1 ? cache.builds?.find(build => passing(build) && fields.every(key => build[key]?.toLowerCase() === candidate[key]?.toLowerCase())) ?? null : null;
}

export function addApproval(cache, approval) {
  validateBuild(approval);
  if (!passing(approval)) throw new Error('A passing renderer contract is required');
  return { schema: 1, builds: [...(cache?.builds ?? []).filter(build => !fields.every(key => build[key] === approval[key])), approval].slice(-16) };
}
