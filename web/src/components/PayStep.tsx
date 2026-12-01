'use client';

import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
// The pure entry: the main one injects js.stripe.com (and its fraud cookies) the moment the
// module is evaluated, which would be every show page, stub mode included. The type import
// is erased.
import type { Stripe } from '@stripe/stripe-js';
import { loadStripe } from '@stripe/stripe-js/pure';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Hold, Provider } from '@/api';
import { useSeatNames } from '@/seat-names';
import { HoldRing } from './HoldRing';
import { totalCents, vatCents, type SeatView } from '@/seats';
import styles from './PayStep.module.css';

// Test mode for good: a live key counts as no key, so the card form can never take money.
const STRIPE_PK = process.env.NEXT_PUBLIC_STRIPE_PK?.startsWith('pk_test_')
  ? process.env.NEXT_PUBLIC_STRIPE_PK
  : undefined;
let stripe: Promise<Stripe | null> | undefined;

type Props = {
  hold: Hold;
  // The whole hold (or pay window) the show gives, for the ring; the end comes with the hold.
  totalMs: number;
  seats: SeatView[];
  payment: { clientSecret: string; provider: Provider } | null;
  busy: boolean;
  focusOnMount: boolean;
  onPay: () => void;
  onRelease: () => void;
  onStubPay: () => void;
  onCardPaid: () => void;
  onCardError: (reason: string) => void;
  onLapse: () => void;
  announce: (text: string) => void;
};

function useCountdown(until: string | null, onZero: () => void, onMinute: () => void) {
  const [left, setLeft] = useState(() => (until ? Date.parse(until) - Date.now() : 0));
  const calls = useRef({ onZero, onMinute });
  calls.current = { onZero, onMinute };

  useEffect(() => {
    if (!until) return;
    const end = Date.parse(until);
    let last = end - Date.now();
    const tick = () => {
      const now = end - Date.now();
      setLeft(now);
      if (last > 60_000 && now <= 60_000 && now > 0) calls.current.onMinute();
      if (last > 0 && now <= 0) calls.current.onZero();
      last = now;
    };
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [until]);

  const sec = Math.max(0, Math.ceil(left / 1000));
  return { left, time: `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` };
}

export function PayStep(p: Props) {
  const t = useTranslations('hold');
  const tp = useTranslations('pay');
  const names = useSeatNames();
  const heading = useRef<HTMLHeadingElement>(null);
  const paying = p.hold.status === 'paying';
  const { left, time } = useCountdown(
    paying ? p.hold.payingUntil : p.hold.heldUntil,
    p.onLapse,
    () => p.announce(t('oneMinute')),
  );
  const total = names.money(totalCents(p.seats));

  // Each step replaces the button that was just pressed, so focus would fall to the page.
  useEffect(() => {
    if (p.focusOnMount) heading.current?.focus();
  }, [p.focusOnMount, p.hold.status]);

  return (
    <section className={styles.pay} aria-labelledby="hold-heading">
      <h2 id="hold-heading" ref={heading} tabIndex={-1}>
        {t('heading')}
      </h2>
      <HoldRing left={left} total={p.totalMs}>
        <p className={paying ? styles.timerPaying : styles.timer}>
          {paying ? t('paying', { time }) : t('yours', { time })}
        </p>
      </HoldRing>
      <ul className={styles.seats}>
        {p.seats.map((s) => (
          <li key={s.id}>
            <span>{names.short(s)}</span>
            <span className={styles.num}>{names.money(s.priceCents)}</span>
          </li>
        ))}
      </ul>
      <p className={styles.total}>
        <span>{t('total', { total })}</span>
        <span className={styles.muted}>{t('vat', { vat: names.money(vatCents(p.seats)) })}</span>
      </p>
      <p className={styles.ref}>{t('ref', { id: p.hold.holdId })}</p>

      {!paying && (
        <div className={styles.actions}>
          <button type="button" className="primary" disabled={p.busy} onClick={p.onPay}>
            {t('pay', { total })}
          </button>
          <button type="button" disabled={p.busy} onClick={p.onRelease}>
            {t('release')}
          </button>
        </div>
      )}

      {paying && p.payment && (
        <div className={styles.method}>
          <h3>{tp('heading')}</h3>
          {p.payment.provider === 'stub' ? (
            <>
              <p className={styles.muted}>{tp('stubNote')}</p>
              <button type="button" className="primary" disabled={p.busy} onClick={p.onStubPay}>
                {tp('stubButton')}
              </button>
            </>
          ) : STRIPE_PK ? (
            <CardForm
              clientSecret={p.payment.clientSecret}
              total={total}
              onPaid={p.onCardPaid}
              onError={p.onCardError}
            />
          ) : (
            <NoCardForm />
          )}
        </div>
      )}
    </section>
  );
}

// The fan gets plain words; whoever deployed it gets the variable's name in the console.
function NoCardForm() {
  const tp = useTranslations('pay');
  useEffect(() => {
    console.warn('NEXT_PUBLIC_STRIPE_PK is empty or not a pk_test_ key, so the card form cannot load.');
  }, []);
  return <p>{tp('noKey')}</p>;
}

function CardForm(props: {
  clientSecret: string;
  total: string;
  onPaid: () => void;
  onError: (reason: string) => void;
}) {
  const locale = useLocale() as 'en' | 'de';
  stripe ??= loadStripe(STRIPE_PK!);
  return (
    <Elements
      stripe={stripe}
      options={{
        clientSecret: props.clientSecret,
        locale,
        // Stripe's dark theme, set to the page's colours. The card fields live in Stripe's
        // own frame, which cannot read the page's CSS, so the values are repeated here.
        appearance: {
          theme: 'night',
          variables: {
            colorBackground: '#161922',
            colorText: '#eceef3',
            colorPrimary: '#ffffff',
            colorDanger: '#ff6b5a',
            borderRadius: '8px',
            fontFamily: 'Geist, system-ui, sans-serif',
          },
        },
      }}
    >
      <CardFields {...props} />
    </Elements>
  );
}

function CardFields({ total, onPaid, onError }: { total: string; onPaid: () => void; onError: (r: string) => void }) {
  const tp = useTranslations('pay');
  const stripe = useStripe();
  const elements = useElements();
  const [sending, setSending] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements) return;
    setSending(true);
    // 3-D Secure runs in a modal for test cards, so a redirect only happens for methods
    // that need one; the return lands on this page, which resumes from GET /holds/mine.
    const { error } = await stripe.confirmPayment({
      elements,
      redirect: 'if_required',
      confirmParams: { return_url: window.location.href },
    });
    setSending(false);
    if (error) onError(error.message ?? '');
    else onPaid();
  };

  return (
    <form onSubmit={submit}>
      <PaymentElement />
      <p className={styles.hint}>{tp('cardHint')}</p>
      <button type="submit" className="primary" disabled={!stripe || sending}>
        {tp('cardButton', { total })}
      </button>
    </form>
  );
}
