

function closingDate(snapshot) {
  return snapshot.quotes[0].timestamp.slice(0, 10);
}

export function shouldReplacePtaxSnapshot(currentSnapshot, nextSnapshot, now = new Date()) {
  if (!isFinalPtaxAvailableByBrazilDate(nextSnapshot, now)) return false;
  if (!isFinalPtaxAvailableByBrazilDate(currentSnapshot, now)) return true;
  return closingDate(nextSnapshot) > closingDate(currentSnapshot);
}
