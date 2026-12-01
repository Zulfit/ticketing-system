export function updatedLabel(updatedAt: string, now = Date.now()) {
  const elapsed = Math.max(0, now - Date.parse(updatedAt));
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return 'updated just now';
  if (minutes < 60) {
    return minutes === 1 ? 'updated 1 min ago' : `updated ${minutes} min ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return hours === 1 ? 'updated 1 hour ago' : `updated ${hours} hours ago`;
  }
  const days = Math.floor(hours / 24);
  return days === 1 ? 'updated 1 day ago' : `updated ${days} days ago`;
}
