import { ORDER_STATUS_LABELS, type OrderStatus } from "@/lib/order-status";

export function StatusBadge({ status }: { status: OrderStatus }) {
  return <span className={`status status--${status}`}>{ORDER_STATUS_LABELS[status]}</span>;
}
