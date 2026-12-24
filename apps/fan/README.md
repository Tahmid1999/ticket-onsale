# Ticket on-sale, fan app

The Android app for the ticket on-sale demo: join the queue, pick seats, pay
with a Stripe test card and keep the tickets on the phone.

## Run

```
flutter pub get
flutter run --dart-define=STRIPE_PK=pk_test_...
```

Without `STRIPE_PK` the app says that card payment is not set up in this build.
`--dart-define=API_URL=http://<host>:<port>` points it at another server than
the public demo. Cleartext HTTP works in debug builds only.

## Check

```
flutter gen-l10n
dart analyze --fatal-infos lib test
flutter test
```

`flutter test test/screens/shots_test.dart --dart-define=SHOTS=<folder>` writes
a picture of each screen.
