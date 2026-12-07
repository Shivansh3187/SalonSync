# SalonSync

SalonSync is an event-driven salon booking and operations platform. Customers reserve and pay for visits, employees control their schedules, and owners manage the studio from one responsive workspace.

![SalonSync studio landing page](docs/screenshots/studio.png)

## Start locally

From the repository root, run:

```sh
docker compose up --build -d
```

Compose initializes a MongoDB replica set, creates Kafka topics, generates local secrets, seeds the studio and starts the application. The demo uses Indian rupees and Asia/Kolkata time. Docker Engine with Compose v2 and internet access for the first image and dependency download are required.

| Local URL | Service |
| --- | --- |
| [Studio](http://localhost:8080) | Landing page, booking and role workspaces |
| [Interactive API](http://localhost:8080/docs/) | Swagger UI |
| [Readiness](http://localhost:8080/health/ready) | Backend and MongoDB connectivity |
| [Email inbox](http://localhost:8025) | Mailpit captures local mail |
| [Kafka UI](http://localhost:8081) | Read-only broker monitor in Compose |

### Demo access

| Role | Email |
| --- | --- |
| Customer | `customer@salonsync.test` |
| Employee | `employee@salonsync.test` |
| Owner | `owner@salonsync.test` |

The three demo accounts share a password generated for this installation. Read it locally:

```sh
docker compose exec api cat /app/state/demo-password
```

For native execution the generated password is in `.local/demo-password`. An explicit `DEMO_PASSWORD` in a private `.env` overrides generation on the first seed. Re-running the seed preserves existing accounts and bookings. The seed includes six services, three staff profiles, twelve historical visits, sample demo payments and a review. The historical events populate the same consumers used by new bookings.

### Other startup commands

```sh
docker compose ps
docker compose logs --tail=80 api publisher notifications analytics audit
docker compose run --rm seed
docker compose stop
docker compose start
```

For native development, use Node 24, an initialized MongoDB replica set and a Kafka KRaft broker. The default host ports are 27018 and 29092. Copy `.env.example` to `.env` when overriding settings, then run:

```sh
npm ci
npm run dev:stack
```

After a production build, `npm run dev:stack -- --preview` serves the compiled frontend on the same port. The native launcher initializes topics, seeds the database and starts Vite, the API, the publisher and all three consumers. Individual scripts are available for independently running the API, the frontend, a consumer or the seed. Native SMTP fallback renders messages locally and stores their content and delivery state in MongoDB. Set `SMTP_URL` to capture native mail in an SMTP inbox.

## Product features

| Workspace | Capabilities |
| --- | --- |
| Customer | Registration, profile, searchable services and specialists, availability calendar, booking, rescheduling, cancellation, status updates, payment history, inbox, reminders and reviews |
| Employee | Assigned visits, date and status filters, start and completion actions, weekly working hours, dates off, inbox, feedback and personal performance |
| Owner | Customer and employee accounts, specialist assignments, pricing and service availability, bookings on behalf of customers, payment records, feedback, audit search, revenue, popular services and employee performance |

The UI includes responsive navigation, dark mode, loading and error states, searchable and paginated directories, and authenticated live updates. Visit states are booked, in progress, completed and cancelled. Employees can begin or complete a visit after its start time. Customers can review completed visits once.

![Customer booking screen](docs/screenshots/booking.png)

![Owner analytics](docs/screenshots/analytics.png)

## Technology and structure

| Location | Responsibility |
| --- | --- |
| `client/src` | React and Vite, Tailwind, React Router, Axios, Socket.IO client and Recharts |
| `server/app.js`, `server/start.js` | Express middleware, API routing, health checks, Swagger and authenticated Socket.IO rooms |
| `server/auth.js`, `catalog.js`, `appointments.js`, `payments.js` | Access sessions, staff and catalogue management, reservations, reviews and payments |
| `server/db.js`, `events.js` | Mongoose schemas, indexes, transactions and versioned envelopes |
| `server/worker.js`, `processing.js` | KafkaJS topic initialization, ordered outbox publisher, consumers, reminders and SMTP delivery |
| `test`, `scripts` | Jest/Supertest, Playwright, integration smoke and native orchestration |
| `docker-compose.yml`, `Dockerfile`, `client/Dockerfile` | KRaft, MongoDB, Nginx, workers, email capture and monitoring |
| `docs`, `.github/workflows` | Architecture, API references, screenshots, career notes and CI |

## Configuration

| Variable | Default or purpose |
| --- | --- |
| APP_ORIGIN | Exact public origin, initially `http://localhost:8080`. Used for CORS, cookie-request origin checks and test clients. |
| PORT, HOST | Native API port 4000 on loopback. Compose binds the API to the internal container network. |
| MONGO_URI | Native replica-set URI. Compose uses `mongo:27017` and replica set `rs0`. |
| KAFKA_BROKERS | Comma-separated broker endpoints. Compose uses `kafka:9092`. |
| STATE_DIR | Generated secrets directory, `.local` natively or the private `studio-state` volume in Compose. |
| JWT_SECRET | Optional signing secret of at least 32 characters. Local startup generates one when empty. |
| DEMO_PASSWORD | Optional first-seed password, at least ten characters. |
| COOKIE_SECURE | Enable for an HTTPS deployment. Defaults to false for local HTTP. |
| TRUST_PROXY | Set to 1 behind the single trusted Nginx hop. Leave unset for standalone API access. |
| PAYMENT_PROVIDER | `demo` or `razorpay`. |
| RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET | Razorpay test account key pair. The server requires a test-mode public key. |
| RAZORPAY_WEBHOOK_SECRET | Secret associated with the test webhook endpoint. |
| SMTP_URL, MAIL_FROM | Nodemailer transport URL and sender address. Compose sends to Mailpit. |
| WORKER | Role for standalone worker launch. A command-line argument takes precedence. |

## Payments, events and security

Demo checkout can simulate success or failure without external credentials. For Razorpay, set the provider and its three environment variables, enable automatic capture, and configure a reachable HTTPS test webhook at `/api/v1/payments/webhook` for `payment.captured` and `payment.failed`. Restart the API after configuration changes. The server checks the raw webhook HMAC, checkout signature, order ownership, captured amount and currency. Card details stay with hosted checkout.

Access tokens live in browser memory. Refresh tokens rotate through HttpOnly, SameSite cookies with database-backed digests. Each protected query verifies the active account, role and relevant ownership. Credential endpoints have rate limits. Request schemas validate IDs and accepted fields. Database writes use typed inputs. Nginx restricts frontend content sources, and the API uses Helmet and exact-origin checks.

MongoDB transactions commit reservations and outbox records together. Consumers use independent groups and a unique processed-event marker. SMTP work and reminder times survive worker restarts. Analytics group events by the date of business activity in studio time. Paid cancellations retain their recorded revenue until a refund is handled outside the demo.

## Verification

```sh
npm ci
npm run lint
npm test
npm run build
docker compose config -q
```

Jest uses a disposable real replica set through mongodb-memory-server. For an installed MongoDB executable, set `MONGOMS_SYSTEM_BINARY` to its full path. Otherwise allow the test runner to download MongoDB on first use. The suite covers overlapping requests, reservation rollback, authentication, authorization, invalid input, idempotency, SMTP and broker failures, reminders, readiness and signed webhooks.

Against a running demo installation, supply its demo password through the local environment or native state file:

```sh
npm run smoke
npx playwright install chromium
npx playwright test
```

The smoke script creates an isolated customer, pays for and cancels a demo visit, observes an authenticated socket and waits for Kafka-driven results. Playwright covers registration, booking, rescheduling, payment, cancellation, working hours, service administration, desktop and mobile layouts. `CHROME_PATH` selects an existing Chromium executable. `SCREENSHOTS=1` refreshes repository screenshots. GitHub Actions additionally starts the container stack and checks SMTP delivery and the Kafka UI.

See [verification results](PROGRESS.md) for the checks actually executed on the delivery machine.

## Deployment and publication

The supplied Compose profile is a loopback-only demo. Copy the tracked repository contents to a Docker host and run the startup command above. For a private remote demonstration, forward the web port over SSH. Retain the three named data volumes between releases.

An internet-facing deployment requires TLS termination, secure cookies, the exact public origin, real secret injection, authenticated MongoDB and Kafka, restricted monitoring access, tested backups and replacement of the shared demo accounts. Set the reverse proxy's allowed WebSocket origin and restrict its trusted hop count to the deployed topology. Use managed or replicated data infrastructure for availability. Review SMTP recipients and keep payment processing in test mode.

To publish, create an empty GitHub repository under your account, add its URL as the `origin` remote, then push the local `main` branch. The workflow runs on pushes and pull requests. If starting from the ZIP, initialize Git, stage the contents and create the initial commit first.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| API waits for startup | Inspect the replica, topics and seed container exit codes. MongoDB must elect its writable primary before the seed runs. |
| Native transaction error | Confirm the URI points to the intended replica set, and that its advertised member name is resolvable. |
| Booking returns 409 | Another request reserved a shared interval. Refresh availability. A failed reschedule preserves the original slot. |
| Sign-in fails after hostname change | Use the configured origin consistently. Check the first-seed password and secure-cookie setting. |
| Workspace data lags | Inspect publisher and consumer logs, consumer group lag and `salonsync.dead.v1`. Committed appointments remain in MongoDB during broker downtime. |
| Mail appears delayed | Inspect the notifications worker, SMTP transport and Mailpit. Reminders are due 24 hours before a visit or immediately for closer bookings. |
| Checkout awaits capture | Check automatic capture and the signed test webhook. Late capture can reconcile a missed browser callback. |
| Port already in use | Stop the native or Compose instance that owns the studio port before starting another copy. |

## Limits and supporting material

This release models one studio, one currency, one time zone and a 15-minute scheduling grid. The local broker and replica set each have one node. Scaling targets include per-aggregate relay concurrency, retention for historical outbox/processed rows, location-aware calendars and an automated refund workflow. SMTP may deliver a duplicate after a crash between remote acceptance and local acknowledgement.

- [System design, database, event reference and diagrams](docs/architecture.md)
- [OpenAPI specification](docs/openapi.json) and [Postman collection](docs/SalonSync.postman_collection.json)
- [Résumé and interview material](docs/career.md)
- [Mobile screenshot](docs/screenshots/mobile.png)
- [Technical and visual references](docs/references.md)
