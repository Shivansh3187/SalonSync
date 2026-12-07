# Architecture and data model

## High-level design

```mermaid
flowchart LR
  Client[React studio and role workspaces] --> Proxy[Nginx]
  Proxy --> API[Express REST and Socket.IO]
  API --> Mongo[(MongoDB replica set)]
  Mongo --> Relay[Outbox publisher]
  Relay --> Kafka[Kafka KRaft]
  Kafka --> Notify[Notifications]
  Kafka --> Analytics[Analytics]
  Kafka --> Audit[Audit]
  Notify --> Mongo
  Analytics --> Mongo
  Audit --> Mongo
  Notify --> SMTP[SMTP / Mailpit]
  API --> Gateway[Razorpay test API]
  Gateway -->|Signed webhook| API
  Mongo -->|Change stream| API
```

## Core modules

```mermaid
flowchart TB
  HTTP[app.js middleware] --> Auth[auth.js]
  HTTP --> Cat[catalog.js]
  HTTP --> Visits[appointments.js]
  HTTP --> Pay[payments.js]
  Auth & Cat & Visits & Pay --> Store[db.js models and transactions]
  Auth & Cat & Visits & Pay --> Events[events.js envelope and outbox]
  Events --> Store
  Worker[worker.js group lifecycle] --> Processing[processing.js projections and leased jobs]
  Processing --> Store
```

## Use cases

```mermaid
flowchart LR
  Visitor --> Browse[Browse menu and staff]
  Customer --> Reserve[Reserve, move or cancel a visit]
  Customer --> Pay[Pay and inspect receipts]
  Customer --> Review[Review a completed visit]
  Staff[Employee] --> Hours[Set shifts and leave]
  Staff --> Schedule[Start and complete assigned visits]
  Owner --> Directory[Manage accounts, specialists and prices]
  Owner --> Reserve
  Staff & Owner --> Insights[Read scoped performance]
  Owner --> Log[Review payments, feedback and audit history]
```

## Entity relationships

```mermaid
erDiagram
  USER ||--o| EMPLOYEE : has
  USER ||--o{ SESSION : opens
  EMPLOYEE }o--o{ SERVICE : offers
  USER ||--o{ APPOINTMENT : books
  EMPLOYEE ||--o{ APPOINTMENT : serves
  SERVICE ||--o{ APPOINTMENT : prices
  APPOINTMENT ||--o{ SLOT : occupies
  APPOINTMENT ||--o| PAYMENT : bills
  APPOINTMENT ||--o| REVIEW : receives
  USER ||--o{ NOTIFICATION : receives
  OUTBOX ||--o{ PROCESSED : deduplicates
  OUTBOX ||--o| AUDIT : projects
```

| Collection | Stored facts and access pattern |
| --- | --- |
| users, sessions | Unique normalized email, role and active flag. Password hashes are excluded from normal queries. Refresh sessions contain digests and a TTL expiry. |
| employees, services | Each employee profile references a unique user. Availability lives in the profile as weekdays, opening and closing minutes and local date exceptions. Service prices are integer paise. |
| appointments, slots | Customer, employee and service references, price/name/duration snapshots, absolute instants and payment state. Unique employee/time compound index enforces interval ownership. Indexes support per-person schedule reads. |
| payments, reviews | One payment order record and at most one review per appointment. Remote order identifiers are unique. |
| outboxes, counters | A transactional counter orders envelopes. The publication state, retry attempts and lease survive restarts. |
| processeds, metrics, audits | A unique group/event pair guards consumer effects. Metrics use a unique local-day/employee/service key. Audit records index event identity and event time. |
| notifications, mails | The recipient inbox and leased SMTP queue share a transaction. The mail queue stores content, retry time, attempt count and sent time. |

## Domain model

```mermaid
classDiagram
  class Employee {
    ObjectId user
    Array services
    Array days
    Number open
    Number close
    Array daysOff
  }
  class Appointment {
    ObjectId customer
    ObjectId employee
    Date start
    Date end
    Number price
    String status
    Date reminderAt
  }
  class Slot {
    ObjectId appointment
    ObjectId employee
    Date time
  }
  class Payment {
    String order
    String provider
    Number amount
    String status
  }
  class DomainEvent {
    String id
    String key
    Number version
    Date at
    String type
    Object data
  }
  class Outbox {
    Number sequence
    DomainEvent event
    Date leaseUntil
    Date published
  }
  class Processed {
    String group
    String eventId
  }
  Employee "1" --> "*" Appointment
  Appointment "1" --> "*" Slot
  Appointment "1" --> "0..1" Payment
  Outbox *-- DomainEvent
  Processed --> DomainEvent
```

## Booking sequence

```mermaid
sequenceDiagram
  actor Customer
  participant API
  participant Mongo
  participant Relay
  participant Kafka
  Customer->>API: POST /appointments
  API->>Mongo: Begin transaction, update employee revision
  API->>Mongo: Validate current hours, service and future start
  API->>Mongo: Insert visit and all 15-minute reservations
  alt Occupied interval
    Mongo-->>API: Unique index conflict
    API-->>Customer: 409; transaction rolls back
  else Free
    API->>Mongo: Insert sequenced outbox envelope and commit
    API-->>Customer: 201 confirmed
    Relay->>Mongo: Lease earliest unpublished envelope
    Relay->>Kafka: Publish with aggregate key and all-replica acknowledgement
    Relay->>Mongo: Mark published using lease token
  end
```

Service durations and starts are aligned to 15 minutes. Intervals are half-open, so adjacent visits can share a boundary. Scheduling uses Asia/Kolkata and stores timestamps in UTC. A shared employee-document write coordinates bookings with availability changes. The unique slot index provides the final conflict check. Cancellation frees slots. A failed move rolls back both slot release and acquisition. A visit carries its booked price and duration through subsequent catalogue changes.

## Payment sequence

```mermaid
sequenceDiagram
  participant Browser
  participant API
  participant Provider
  participant Mongo
  Browser->>API: Request appointment order
  API->>Mongo: Check ownership and read saved price
  API->>Provider: Create INR test order
  API-->>Browser: Persisted order ID and public key
  Browser->>Provider: Hosted checkout
  Provider-->>Browser: Signed checkout result
  Browser->>API: Submit order, payment ID and signature
  API->>Provider: Verify captured payment and order
  Provider->>API: Signed payment webhook
  API->>Mongo: Reconcile payment and visit, append event atomically
```

The local simulator skips the external calls and labels receipts as demo. Signing keys remain on the backend. Repeated captures return the existing paid record. A late failure cannot reverse a recorded success. Keep Razorpay automatic capture enabled. Paid cancellations retain their receipt for manual refund reconciliation.

## Kafka events

```mermaid
flowchart LR
  O[(Sequenced outbox)] --> P[Leased relay]
  P --> T[salonsync.domain.v1 / three partitions]
  T --> N[notifications-v1]
  T --> A[analytics-v1]
  T --> L[audit-v1]
  N --> I[Inbox and SMTP queue]
  A --> M[Local-day metrics]
  L --> H[Event history]
  N & A & L -->|Exhausted processing retries| D[salonsync.dead.v1]
```

The envelope contains a UUID, schema version 1, type, timestamp, actor, aggregate key and a bounded data object. Appointment, payment and review events for the same visit share its ID as their message key. Account and catalogue changes use their respective record IDs. The `salonsync-` prefix precedes each consumer group label shown above.

| Type | Main effects |
| --- | --- |
| user.registered | Welcome email and inbox entry for the registered person |
| appointment.created | Confirmation, booking count and staff schedule refresh |
| appointment.rescheduled | Updated time in notifications and persistent reminder |
| appointment.cancelled | Cancellation notices, released reservations and cancellation count |
| appointment.started | In-progress visit notice and audit history |
| appointment.completed | Completion notices and completed count |
| payment.success | Receipt notification and revenue in paise |
| payment.failed | Failure notification and auditable payment state |
| review.created | Feedback notice and audit history |
| staff.updated, service.updated, user.updated | Configuration audit history, staff update notice when applicable |

All consumers record their processed marker and projection in one MongoDB transaction. Offsets advance after a successful transaction, a proven duplicate, or an acknowledged dead-letter write. The original broker coordinates and consumer group accompany a dead letter. After correcting the cause, replay the original envelope through the affected group with its original ID. Already successful groups recognize the ID.

## Data flow

```mermaid
flowchart LR
  Cookie[HttpOnly refresh cookie] --> Rotation[Session rotation]
  Rotation --> Token[In-memory access token]
  Token --> REST[REST ownership and role checks]
  Token --> WS[Authenticated socket rooms]
  REST --> DB[(Visits and related records)]
  DB -->|Database change| WS
  WS -->|Resource changed| Browser[Client refetches authorized data]
  DB --> Due[Due reminder claim]
  Due --> Queue[(Inbox and mail queue)]
  Queue --> SMTP
```

The notification worker checks persisted reminder timestamps. Rescheduling sets a new due time. Cancellation and completion clear it. Claim and inbox creation commit together. SMTP uses a stable Message-ID and leased retries. A crash after the SMTP server accepts a message and before acknowledgement can deliver a duplicate email.

## Deployment and Docker networking

```mermaid
flowchart TB
  Browser -->|127.0.0.1:8080| Frontend[frontend / Nginx]
  Frontend -->|api:4000| API[api]
  API -->|mongo:27017| M[(mongo / rs0)]
  Workers[publisher, analytics, audit, notifications] --> M
  Workers -->|kafka:9092| K[kafka / KRaft]
  Workers -->|mailpit:1025| Mail[mailpit]
  Browser -->|127.0.0.1:8025| Mail
  Browser -->|127.0.0.1:8081| Monitor[kafka-ui]
  Monitor --> K
```

```mermaid
flowchart LR
  subgraph salonsync-studio
    mongo --> replica
    kafka --> topics
    replica & topics --> seed
    seed --> api
    api --> frontend
    seed & topics --> workers[worker containers]
  end
  mongo --- dbvol[(mongodb)]
  kafka --- logvol[(kafkadata)]
  seed & api & workers --- state[(studio-state)]
```

The first diagram shows runtime traffic. The second shows startup dependencies and persistent storage. Worker processes reconnect independently. Compose restarts failed long-running services. Readiness probes cover HTTP, Mongo and Kafka. A failed broker after startup can delay projections while the API continues accepting transactional bookings.
