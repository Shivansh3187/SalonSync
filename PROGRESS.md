# SalonSync delivery record

Verified on 7 December 2026. Source, infrastructure, seed data, tests, screenshots, API references and career notes are in this repository. The delivery machine ran the compiled frontend, Express API, MongoDB replica set, Apache Kafka KRaft broker, outbox publisher, all three consumer groups and Mailpit natively.

## Acceptance checks

| Check | Result | Scope |
| --- | --- | --- |
| Clean dependency installation | Passed | Exported the staged repository into a fresh directory and ran npm ci with Node 24.15.0. |
| Dependency audit | Passed | npm audit reported zero known vulnerabilities, including development dependencies, at verification time. |
| Lint and frontend build | Passed | ESLint on server, client, test and script sources. Vite production build also passed from the clean source export. |
| Backend tests | 20 passed, 0 failed, 0 skipped | Jest and Supertest with a disposable real MongoDB replica set. Includes authorization, refresh rotation, concurrent overlapping starts and durations, reschedule rollback, duplicate capture, signed webhook processing, worker retries, deduplication, reminders, readiness, staff administration and historical price preservation. |
| Browser workflows | 4 passed, 0 failed, 0 skipped | Playwright with local Chrome exercised the compiled UI. Covered visitor search and mobile navigation, registration and booking through payment and cancellation, employee working hours, and owner analytics and service editing. |
| Live integration smoke | Passed | Real HTTP, MongoDB, Kafka, three consumer groups and authenticated Socket.IO. Verified the captured demo payment, cancellation, inbox, audit record and revenue. Repeated after restarting the native application processes. |
| SMTP capture | Passed | Mailpit received welcome, booking, reschedule, cancellation and payment messages from Nodemailer. SMTP failure/retry is additionally tested with a controlled failing transport. |
| OpenAPI and Postman | Validated specification; collection supplied | Swagger CLI validated the OpenAPI 3.0.3 file. Both artifacts describe 33 application operations. The Postman collection was not separately run in Newman. |
| Compose configuration | Passed | Docker Compose v2.39.4 validated the configuration, including 13 services. Remote image manifests resolved for the six base and supporting images. |
| Docker execution | Unexecuted locally | The delivery host has no Docker Engine. The CI workflow builds and starts Compose, performs the live smoke test, runs browser tests and checks Mailpit and Kafka UI. |
| Razorpay external transactions | Unexecuted | No merchant test credentials were supplied. Demo payment success and failure, replay handling and locally signed webhook validation were exercised. |
| GitHub Actions and hosting | Unexecuted externally | The repository was prepared locally. Publication and remote deployment are owner-controlled. |

The native installation retains synthetic QA activity. A fresh installation seeds only the studio catalogue, accounts and historical demonstration records. The archive excludes the native database, generated passwords and keys, dependency directories, build output, traces and Git metadata.

## Operational notes

- Studio time is Asia/Kolkata, currency is INR and capacity is reserved in 15-minute increments.
- Local external-service replacements are the labelled demo payment provider and SMTP capture. The Razorpay provider accepts test keys only.
- Fault-injection tests exercise publisher send failure and SMTP failure with controlled transports. The live smoke test exercises a healthy real Kafka broker.
- The broker and database use single-node configurations. Paid cancellations require manual refund reconciliation. SMTP delivery can duplicate across a crash boundary.
- The README includes startup, credentials, deployment and GitHub publication instructions. The CI configuration contains the outstanding container-runtime check.
