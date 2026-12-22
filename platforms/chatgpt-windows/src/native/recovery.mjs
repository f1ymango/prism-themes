export function discoveryDue(failure, now) {
  if (!failure) return true;
  const delay = 3000 * 2 ** Math.min(5, Math.max(0, failure.count - 7));
  return now - failure.at >= Math.min(60000, delay);
}

export function visualHealth(snapshot) {
  if (!snapshot?.coverage) return 'unobserved';
  if (!snapshot.visible || !snapshot.surfaceCount || !snapshot.stylePresent || !snapshot.rootAttributePresent ||
      Object.values(snapshot.coverage).some(role => role.blocked)) return 'obstructed';
  return Object.values(snapshot.coverage).every(role => role.status === 'pass') ? 'pass' : 'unobserved';
}
