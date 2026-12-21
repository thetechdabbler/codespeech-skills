// Example only: shows where an @invariant comment goes.
export async function createCharge(sub: Subscription, amount: number) {
  // @invariant no-charge-after-cancel: If a subscription is cancelled, do not create a new charge for it.
  if (sub.status === "cancelled") {
    throw new SubscriptionCancelled(sub.id);
  }
  return charges.create(sub.id, amount);
}
