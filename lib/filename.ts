function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

export function formatGifFilename(date: Date): string {
  if (Number.isNaN(date.getTime())) {
    throw new RangeError('Cannot format a GIF filename for an invalid date');
  }
  const year = pad(date.getFullYear(), 4);
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  const seconds = pad(date.getSeconds());
  return `prygif-${year}-${month}-${day}_${hours}-${minutes}-${seconds}.gif`;
}
