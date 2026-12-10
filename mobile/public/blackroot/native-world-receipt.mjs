// Read-only post-render receipt for the offline Android WebView. The caller
// supplies the actual completed draw epoch, never a refreshed observer clock.
export function createNativeWorldReceipt(marker, emit) {
 let last = null, lastFrame = 0;
 return (monotonicAt, renderedAt, observedAt, snapshot, moving) => {
  if (![monotonicAt, renderedAt, observedAt].every(Number.isFinite) ||
      monotonicAt < 0 || renderedAt <= 0 || observedAt < renderedAt ||
      snapshot.active !== true || !Number.isSafeInteger(snapshot.renderedFrames) ||
      snapshot.renderedFrames <= lastFrame || (last !== null && monotonicAt < last)) return false;
  if (last !== null && monotonicAt - last < (moving ? 120 : 500)) return false;
  emit(marker, JSON.stringify({observedAt, rendered:{...snapshot,at:renderedAt}, current:snapshot}));
  last = monotonicAt;lastFrame = snapshot.renderedFrames;
  return true;
 };
}
