export type IntentStatus =
  | 'requires_payment_method'
  | 'requires_action'
  | 'processing'
  | 'requires_capture'
  | 'succeeded'
  | 'canceled';

export type Intent = {
  id: string;
  status: IntentStatus;
  amountCents: number;
  clientSecret: string | null;
  chargeId: string | null;
};

export interface PaymentProvider {
  createIntent(a: {
    amountCents: number;
    captureMethod: 'manual' | 'automatic';
    holdId: string;
    // Lets the webhook inbox and reconciliation tell whose sale an intent is. The stub ignores it.
    workspaceId?: string;
    idempotencyKey: string;
  }): Promise<Intent>;
  retrieve(id: string): Promise<Intent>;
  capture(
    id: string,
    idempotencyKey: string,
  ): Promise<{ chargeId: string; feeCents: number }>;
  cancel(id: string, idempotencyKey: string): Promise<void>;
  // The charge and its real fee once the intent has succeeded, else null. Lets the succeeded
  // webhook and a refused capture record the money without capturing again.
  captured(id: string): Promise<{ chargeId: string; feeCents: number } | null>;
  // Whole-order refund of the charge.
  refund(
    chargeId: string,
    idempotencyKey: string,
  ): Promise<{ refundId: string }>;
  // Moves the organizer's share to the connected account. The stub ignores `destination`.
  transfer(a: {
    amountCents: number;
    chargeId: string;
    destination: string | null;
    transferGroup: string;
    idempotencyKey: string;
  }): Promise<{ transferId: string }>;
  // A transfer already made from this charge, else null. Past the 24 h idempotency window
  // a retried transfer would be a second one, so a retry looks first.
  findTransfer(a: {
    chargeId: string;
    destination: string | null;
    transferGroup: string;
  }): Promise<{ transferId: string } | null>;
}

// The provider says this intent can never be captured (canceled, expired, not authorized).
// Callers must not retry it; network and 5xx errors are thrown as-is so a job retry can happen.
export class CaptureRefused extends Error {}

// The provider says this refund will never happen (already refunded, disputed, bad charge).
// Network and 5xx errors are thrown as-is: the refund may have gone through.
export class RefundRefused extends Error {}

// The provider says this transfer will never happen (bad account, balance, charge).
// Network and 5xx errors are thrown as-is: the transfer may have gone through.
export class TransferRefused extends Error {}
