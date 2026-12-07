// Money is stored and computed as integer centimes (1 MAD = 100 centimes),
// never as floating-point dirhams. Formatting happens only at display time.

/** 123450 -> "1,234.50 MAD" */
export function formatMad(centimes: number): string {
  if (!Number.isInteger(centimes)) {
    throw new Error(`Expected an integer number of centimes, got ${centimes}`);
  }
  const sign = centimes < 0 ? "-" : "";
  const absolute = Math.abs(centimes);
  const dirhams = Math.floor(absolute / 100);
  const cents = String(absolute % 100).padStart(2, "0");
  const grouped = String(dirhams).replace(/\B(?=(\d{3})+$)/g, ",");
  return `${sign}${grouped}.${cents} MAD`;
}

export function lineTotalCentimes(quantity: number, unitPriceCentimes: number): number {
  return quantity * unitPriceCentimes;
}
