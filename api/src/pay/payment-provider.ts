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
    idempotencyKey: string;
  }): Promise<Intent>;
  retrieve(id: string): Promise<Intent>;
  capture(
    id: string,
    idempotencyKey: string,
  ): Promise<{ chargeId: string; feeCents: number }>;
  cancel(id: string, idempotencyKey: string): Promise<void>;
}

// The provider says this intent can never be captured (canceled, expired, not authorized).
// Callers must not retry it; network and 5xx errors are thrown as-is so a job retry can happen.
export class CaptureRefused extends Error {}
