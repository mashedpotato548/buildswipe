import { isOrderStatus, type OrderStatus } from "./order-status";

/** The filters of the order list, read from the query string: /orders?status=shipped&q=menara */
export type OrderFilters = {
  status?: OrderStatus;
  /** Free text matched against the customer name and the order reference. */
  search?: string;
};

type QueryValue = string | string[] | undefined;

const MAX_SEARCH_LENGTH = 100;

const first = (value: QueryValue) => (Array.isArray(value) ? value[0] : value);

/** Unknown statuses and blank searches are ignored rather than rejected. */
export function parseOrderFilters(query: Record<string, QueryValue>): OrderFilters {
  const filters: OrderFilters = {};

  const status = first(query.status);
  if (isOrderStatus(status)) filters.status = status;

  const search = first(query.q)?.trim().slice(0, MAX_SEARCH_LENGTH);
  if (search) filters.search = search;

  return filters;
}

export function hasActiveFilters(filters: OrderFilters): boolean {
  return filters.status !== undefined || filters.search !== undefined;
}

/** The inverse of parseOrderFilters: "/orders?q=menara" for links to a filtered list. */
export function ordersHref(filters: OrderFilters = {}): string {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.search) params.set("q", filters.search);
  const queryString = params.toString();
  return queryString ? `/orders?${queryString}` : "/orders";
}

/**
 * Turns a search text into a "contains" pattern for SQL LIKE / ILIKE (with
 * ESCAPE '\'), so that % and _ typed by the user are matched literally.
 */
export function toContainsPattern(search: string): string {
  return `%${search.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

/** Order ids in URLs (/orders/12) are plain positive integers. */
export function parseOrderId(raw: string): number | null {
  return /^[1-9]\d{0,8}$/.test(raw) ? Number(raw) : null;
}
