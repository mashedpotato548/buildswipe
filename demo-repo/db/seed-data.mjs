// Sample data for the demo. Everything here is fixed: running the seed twice,
// today or next year, produces exactly the same rows. All names are fictional.

/** @typedef {'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled'} OrderStatus */

/** @type {{ id: number, name: string, city: string, contactEmail: string }[]} */
export const customers = [
  { id: 1, name: "Souk Express Distribution", city: "Casablanca", contactEmail: "purchasing@souk-express.example" },
  { id: 2, name: "Menara Catering Services", city: "Marrakech", contactEmail: "orders@menara-catering.example" },
  { id: 3, name: "Bab Mansour Grocers", city: "Meknes", contactEmail: "contact@bab-mansour.example" },
  { id: 4, name: "Rif Coast Hotels", city: "Tangier", contactEmail: "supplies@rif-coast.example" },
  { id: 5, name: "Oudaya Fine Foods", city: "Rabat", contactEmail: "orders@oudaya-foods.example" },
  { id: 6, name: "Souss Valley Market", city: "Agadir", contactEmail: "achats@souss-valley.example" },
  { id: 7, name: "Maison Zellige, SARL", city: "Fez", contactEmail: "commandes@maison-zellige.example" },
  { id: 8, name: "Épicerie du Détroit", city: "Tetouan", contactEmail: "contact@epicerie-detroit.example" },
  { id: 9, name: "Oriental Supplies Co.", city: "Oujda", contactEmail: "orders@oriental-supplies.example" },
  { id: 10, name: "Sebou River Canteens", city: "Kenitra", contactEmail: "kitchen@sebou-canteens.example" },
  { id: 11, name: "Atlantic Breeze Restaurants", city: "Essaouira", contactEmail: "orders@atlantic-breeze.example" },
  { id: 12, name: "Corniche Bakery Group", city: "Casablanca", contactEmail: "supply@corniche-bakery.example" },
  // A customer that has not ordered yet.
  { id: 13, name: "Toubkal Mountain Lodge", city: "Marrakech", contactEmail: "reception@toubkal-lodge.example" },
];

/** The wholesaler's catalogue. Prices are in centimes (42500 = 425.00 MAD). */
const products = [
  { sku: "OIL-OLV-5L", description: "Extra virgin olive oil, 5 L can", unitPriceCentimes: 42500 },
  { sku: "COU-MED-25K", description: "Medium couscous, 25 kg sack", unitPriceCentimes: 31000 },
  { sku: "TEA-GRN-1K", description: "Gunpowder green tea, 1 kg box", unitPriceCentimes: 9850 },
  { sku: "SUG-CON-2K", description: "Sugar cone, 2 kg", unitPriceCentimes: 2475 },
  { sku: "SAR-TIN-50", description: "Sardines in olive oil, carton of 50 tins", unitPriceCentimes: 37500 },
  { sku: "FLR-WHT-50K", description: "Soft wheat flour, 50 kg sack", unitPriceCentimes: 26500 },
  { sku: "ARG-OIL-1L", description: "Culinary argan oil, 1 L bottle", unitPriceCentimes: 38000 },
  { sku: "OLV-GRN-10K", description: "Green olives, 10 kg bucket", unitPriceCentimes: 21000 },
  { sku: "DAT-MJL-5K", description: "Medjool dates, 5 kg box", unitPriceCentimes: 44950 },
  { sku: "HAR-JAR-12", description: "Harissa, case of 12 jars", unitPriceCentimes: 14400 },
  { sku: "SPC-RAS-1K", description: "Ras el hanout, 1 kg bag", unitPriceCentimes: 16500 },
  { sku: "WTR-SPR-6", description: "Spring water 1.5 L, pack of 6", unitPriceCentimes: 2700 },
  { sku: "ALM-RAW-5K", description: "Raw almonds, 5 kg bag", unitPriceCentimes: 47500 },
  { sku: "SOP-BLK-24", description: "Black soap, case of 24 tubs", unitPriceCentimes: 19200 },
];

const ORDER_COUNT = 40;
const ORDERING_CUSTOMERS = 12;
// Order 1 is the oldest. One order every 53 hours spreads the 40 orders over
// about three months and over different times of day.
const FIRST_ORDER_AT = Date.UTC(2026, 8, 1, 8, 15); // 1 September 2026, 08:15 UTC
const HOURS_BETWEEN_ORDERS = 53;

/**
 * Older orders are delivered, the most recent ones are still in progress, and
 * every ninth order was cancelled.
 * @param {number} n order number, 1 to 40
 * @returns {OrderStatus}
 */
function statusFor(n) {
  if (n % 9 === 0) return "cancelled";
  if (n <= 22) return "delivered";
  if (n <= 30) return "shipped";
  if (n <= 36) return "confirmed";
  return "pending";
}

/** @param {number} n order number, 1 to 40 */
function itemsFor(n) {
  const count = 1 + (n % 4);
  return Array.from({ length: count }, (_, index) => {
    // 5 and the catalogue size (14) share no factor, so the products of one
    // order are always different from each other.
    const product = products[(n * 3 + index * 5) % products.length];
    return {
      position: index + 1,
      sku: product.sku,
      description: product.description,
      quantity: 1 + ((n * 7 + index * 3) % 12),
      unitPriceCentimes: product.unitPriceCentimes,
    };
  });
}

export const orders = Array.from({ length: ORDER_COUNT }, (_, index) => {
  const n = index + 1;
  return {
    id: n,
    reference: `AT-2026-${String(n).padStart(4, "0")}`,
    customerId: customers[(n * 5) % ORDERING_CUSTOMERS].id,
    status: statusFor(n),
    placedAt: new Date(FIRST_ORDER_AT + (n - 1) * HOURS_BETWEEN_ORDERS * 3_600_000).toISOString(),
    items: itemsFor(n),
  };
});
