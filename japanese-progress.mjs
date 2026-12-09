const fields = ['seen', 'fav', 'wrong', 'days'];
const item = '(?:w|s)(?:0|[1-9][0-9]?)';
const date = '[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])';
const keyPattern = new RegExp(`^(?:(?:seen|fav|wrong)_${item}|days_${date})$`);
const versionPattern = /^(?:0|[0-9]{16}:[0-9a-f-]{36})$/;

export function normalize(progress) {
  return Object.fromEntries(fields.map(field => [
    field,
    [...new Set((Array.isArray(progress?.[field]) ? progress[field] : [])
      .filter(id => typeof id === 'string' && keyPattern.test(`${field}_${id}`)))].sort()
  ]));
}

export function changes(before, after, version) {
  const entries = {};
  for (const field of fields) {
    const previous = new Set(before[field]);
    const current = new Set(after[field]);
    for (const id of current) {
      if (!previous.has(id)) entries[`${field}_${id}`] = { value: true, version };
    }
    if (field === 'fav' || field === 'wrong') {
      for (const id of previous) {
        if (!current.has(id)) entries[`${field}_${id}`] = { value: false, version };
      }
    }
  }
  return entries;
}

export function merge(base, incoming) {
  const result = { ...base };
  for (const [key, entry] of Object.entries(incoming ?? {})) {
    if (!keyPattern.test(key) || typeof entry?.value !== 'boolean' ||
        typeof entry.version !== 'string' || !versionPattern.test(entry.version)) continue;
    if (!entry.value && (entry.version === '0' || /^(seen|days)_/.test(key))) continue;
    if (!result[key] || result[key].version < entry.version) result[key] = entry;
  }
  return result;
}

export function progressFrom(entries) {
  const progress = normalize(null);
  for (const [key, entry] of Object.entries(entries)) {
    if (!entry.value) continue;
    const [field, id] = key.split('_');
    progress[field].push(id);
  }
  return normalize(progress);
}
