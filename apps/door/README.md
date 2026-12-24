# Ticket door

Scans ticket QR codes at one door of a show. It verifies each ticket's signature
on the phone, so it keeps working without network, and sends the scans to the
API when it can. Join with the 8 character door code from the organiser panel.

## Run

    flutter pub get
    flutter run --dart-define=API_URL=http://<your machine>:4130
    flutter test

Without `API_URL` the app talks to the live API. Plain http works in debug
builds only. A web build can only call an API that allows its origin.
