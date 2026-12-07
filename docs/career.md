# SalonSync portfolio notes

## Résumé bullets

- Built a three-role salon platform with React, Express, MongoDB, Apache Kafka and Socket.IO, integrating booking, staff availability, payments, notifications and operating metrics.
- Implemented transaction-backed interval reservations with a compound unique index and tested overlapping concurrent requests with different service durations.
- Built a MongoDB transactional outbox and three Kafka consumer groups with idempotent projections, explicit offset commits, retries and a dead-letter topic.
- Integrated Razorpay test checkout, raw-body webhook authentication and server-priced orders alongside a clearly labelled local simulator.
- Added a Docker Compose environment, OpenAPI contract, Postman collection, Jest integration suite and Playwright browser workflows.

## Two-minute project explanation

SalonSync lets customers book a specialist, employees manage their shifts and owners see how the studio is performing. The booking screen queries the same availability rules the API uses when it accepts a visit. The interesting problem is what happens when two people see the same opening. A confirmed booking writes one reservation per fifteen-minute interval. MongoDB enforces a unique employee-and-time index. The appointment, its reservations and its outbox event commit in one transaction.

Three Kafka consumer groups then handle customer communications, business analytics and audit history. Each group records the event ID alongside its effect. If the broker redelivers an event, the revenue projection and inbox stay consistent. The API uses database change streams to tell authorized Socket.IO rooms when to refresh.

A reviewer can run the full demo locally, book and pay for a visit, inspect the email in Mailpit and follow the event through the owner dashboard. A local payment simulator makes that demonstration independent of a gateway account. The repository also includes configurable Razorpay test checkout.

## Five-minute project explanation

**The workflow.** Start with the public catalogue and select a service, a specialist and a slot. The customer can move the visit, pay, cancel or review a completed appointment. The employee dashboard limits schedule reads and state changes to the assigned employee. The owner can adjust prices, manage accounts, read payment history and filter studio analytics.

**The consistency boundary.** Price and duration are copied onto the visit when it is booked. A later catalogue edit therefore leaves the confirmed agreement intact. The transaction writes the employee schedule revision, the appointment, its interval rows and an outbox envelope. An overlapping request hits the compound slot index. Rescheduling uses a single transaction for releasing and acquiring capacity so an unsuccessful move preserves the original visit. Working-hour changes check existing bookings and share the employee write boundary.

**The event boundary.** Writing MongoDB and Kafka as two independent actions creates a crash window. The outbox moves the Kafka call outside the business transaction while retaining the obligation to publish. A leased relay sends the earliest outstanding record and records its acknowledgement. A crash between those actions can publish twice. Each consumer inserts a unique group/event marker in the same transaction as its materialized result. Kafka offsets advance after MongoDB succeeds. Repeated processing errors go to a separate topic with the source coordinates.

**The external boundaries.** A reminder has a real due time stored in MongoDB. A notification worker checks due records and enqueues mail transactionally. The mail dispatcher can retry an SMTP outage. For payments, the server creates an order from the price snapshot, verifies the checkout signature, verifies captured amount and currency and accepts signed gateway webhooks. The app records repeated success callbacks once. The local simulator exercises order creation and state transitions without transferring funds.

**The operating model.** Core writes live in one Express application so each business operation can use a local MongoDB transaction. Three independently deployable consumers isolate asynchronous concerns. The single-node broker and database replica set keep the demonstration small. The concurrency tests use a real disposable MongoDB replica set. A live smoke test crosses Kafka, real-time notifications and read projections. Browser tests exercise each role through the rendered UI.

## Interview questions

| Question | Answer |
| --- | --- |
| Why does a preflight availability check need a database constraint? | Two readers can observe the same free interval. Only the unique reservation index decides ownership when both commit. |
| What happens during a broker outage? | The API can commit its business transaction and outbox row. Publication retries with backoff. Inbox delivery and projections lag. |
| What does idempotency cover? | Consumer-side MongoDB effects and recognized payment state transitions. SMTP acknowledgement has an external crash window. |
| How do callbacks and webhooks interact? | Both reconcile the tracked order. A paid state absorbs repeated success and late failures. |
| How do users see fresh data? | Authenticated sockets receive scoped change signals. The browser rereads data from role-checked REST endpoints on change and reconnection. |
| Why aggregate by event date? | Operational metrics answer when booking, completion, cancellation and payment activity occurred in studio local time. |
| Which scaling limit appears first? | The global outbox counter and ordered publisher serialize event publication. Adding domain events increases pressure on those components. |
| Why a modular monolith? | Joint changes to capacity, appointments and outbox rows need one transactional boundary. Consumer groups can scale independently without splitting those writes. |

## Trade-offs and extensions

The 15-minute grid makes capacity conflicts simple and indexable. Finer increments increase reservation writes. Aggregate-key partitioning preserves visit ordering while allowing different visits to progress independently downstream. The conservative ordered relay makes recovery straightforward at demonstration scale and can delay unrelated events behind one failing record.

For a larger deployment, shard the relay by stable aggregate hash, keep sequence numbers per aggregate, increase broker replication, centralize secrets and monitor lag, queue age and delivery attempts. Add a multi-location time-zone model, automated refunds and a staff-facing waitlist as separate product extensions. Production capacity, revenue or performance figures would require a measured deployment.
