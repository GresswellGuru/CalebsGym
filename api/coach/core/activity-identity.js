export const SPORTS = ['run', 'ride', 'swim', 'hike', 'row', 'ski', 'football', 'racket', 'ball', 'climb', 'fight', 'yoga', 'dance', 'walk', 'skateboard', 'skate', 'work', 'other'];

const SAME_START_MS = 5 * 60e3;

function sameSession(a, b) {
  if (a.sport !== b.sport || !a.at || !b.at || Math.abs(a.at - b.at) >= SAME_START_MS) return false;
  // With two hand-entered times, require an exact match. A close cross-source
  // match also needs overlapping time when both durations are known.
  if (a.src === 'manual' && b.src === 'manual') return a.at === b.at && a.min === b.min;
  if (a.at === b.at) return true;
  if (a.min == null || b.min == null) return false;
  return a.at < (b.end ?? b.at + b.min * 60e3) && b.at < (a.end ?? a.at + a.min * 60e3);
}

function matchingIndex() {
  const buckets = new Map();
  const sources = new Map();
  const sourceKeys = a => [
    ...(a.sourceId ? [JSON.stringify([a.src, a.origin, 'id', a.sourceId])] : []),
    ...(a.origin && a.clientId ? [JSON.stringify([a.src, a.origin, 'client', a.clientId])] : []),
  ];
  const key = (a, offset = 0) => a.sport + ':' + (Math.floor(a.at / SAME_START_MS) + offset);
  return {
    add(activity, value, matchTime = true) {
      for (const source of sourceKeys(activity)) sources.set(source, value);
      if (!matchTime || !activity.at) return;
      const bucket = key(activity);
      const list = buckets.get(bucket) || [];
      list.push({ activity, value });
      buckets.set(bucket, list);
    },
    find(activity, allows = () => true) {
      for (const source of sourceKeys(activity)) {
        if (sources.has(source)) return sources.get(source);
      }
      if (!activity.at) return undefined;
      const matches = new Set([-1, 0, 1].flatMap(offset => buckets.get(key(activity, offset)) || [])
        .filter(candidate => sameSession(candidate.activity, activity) && allows(candidate.value)).map(candidate => candidate.value));
      return matches.size === 1 ? matches.values().next().value : undefined;
    },
  }
}

// Used by History, planning and the server's streak summary so a late report
// cannot revive a removed session on just one of those surfaces.
const distinctPair = (a, b) => a.distinctFrom?.includes(b.id) || b.distinctFrom?.includes(a.id);
export function activityReview(map, manual, imported) {
  const review = map[manual]?.matchReviews?.[imported];
  return Number.isFinite(review?.at) && ['same', 'distinct', 'conflict'].includes(review.decision) ? review.decision : null;
}

export function groupActivityReports(map, rows) {
  const deleted = matchingIndex();
  for (const raw of Object.values(map)) if (raw?.removed?.at) deleted.add(raw.removed, true);
  // Choose a stable primary independently of sync or import order. An
  // explicitly corrected report takes precedence over an unedited one.
  rows.sort((a, b) => Number(!!map[b.id].originalTime) - Number(!!map[a.id].originalTime)
    || Number(b.src === 'manual') - Number(a.src === 'manual')
    || (a.id < b.id ? -1 : 1));
  const starts = matchingIndex();
  const byId = new Map(rows.map(row => [row.id, [row]]));
  for (const row of rows) {
    const identity = map[row.id].originalTime ?? row;
    if (deleted.find(identity)) byId.delete(row.id);
  }
  const reviewedLinks = new Map();
  for (const row of rows) {
    for (const id of Object.keys(map[row.id].matchReviews || {})) {
      const decision = activityReview(map, row.id, id);
      if (decision === 'same' || decision === 'conflict') reviewedLinks.set(id, row.id);
    }
  }
  for (const row of rows) {
    const linked = reviewedLinks.get(row.id) ?? map[row.id].duplicateOf;
    if (linked && linked !== row.id && Object.hasOwn(map, linked) && !map[linked]?.duplicateOf && byId.has(row.id)) {
      const group = byId.get(linked);
      if (activityReview(map, linked, row.id) === 'distinct') continue;
      if (activityReview(map, linked, row.id) === 'conflict' || (activityReview(map, linked, row.id) !== 'same' && group?.some(report => distinctPair(report, row)))) {
        for (const report of [...(group || []), row]) report.matchConflict = true;
        continue;
      }
      group?.push(row);
      byId.delete(row.id);
    }
  }
  for (const row of rows) {
    const group = byId.get(row.id);
    if (!group) continue;
    const identity = map[row.id].originalTime ?? row;
    const match = starts.find(identity, candidate => !group.some(a => candidate.some(b => distinctPair(a, b))));
    if (match) {
      if ([...match, ...group].some(report => report.matchConflict)) {
        for (const report of [...match, ...group]) report.matchConflict = true;
      }
      match.push(...group);
      starts.add(identity, match, false);
      byId.delete(row.id);
    } else starts.add(identity, group);
  }
  return [...byId.values()];
}
