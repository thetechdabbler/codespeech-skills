// Example only: shows where an @invariant comment goes.
export async function startRefund(order: Order, refunds: RefundStore) {
  // @invariant refund-once: If a refund is already in progress for an order, do not start another refund for it.
  if (await refunds.inProgress(order.id)) {
    throw new RefundAlreadyInProgress(order.id);
  }
  return refunds.create(order.id, order.total);
}
