# Backend plan: connecting the pass to real booms and tills

**Status:** draft proposal · **Applies to:** the Sandton City walkthrough guide in this repo

Today the guide is a front-end prototype. The membership, virtual parking ticket and slips live only in the visitor's browser, and the boom gates and tills are simulated (see `js/wallet.js`). This plan describes the backend needed to make those features real: what to build, who has to be involved, how the data flows, and the order to do it in.

---

## 1. The most important point: this needs partners

No amount of code lets an unofficial app open the mall's booms or receive shops' slips. Three parties have to agree to take part:

| Partner | What we need from them | Why |
| --- | --- | --- |
| **Mall management** | Permission, branding rules, real directory and floor-plan data, an introduction to the parking operator and tenants | The guide currently calls itself unofficial. Real integrations need the mall's backing. |
| **Parking operator** (the company running the booms and pay stations) | An integration API or webhook for entry, exit and payment events, and a way for the boom to recognise a pass (QR scan or number plate) | Only the parking system can issue tickets and lift booms. |
| **Retailers** (or their till / e-receipt provider) | A way to send a slip to a membership number at checkout | Only the till knows what was bought. |

**Recommendation:** treat Phase 0 (partnerships, section 9) as the critical path. Build the accounts and directory pieces while those conversations happen, and only build each integration once a partner has agreed to a pilot.

---

## 2. What the backend must do

1. **Accounts and membership**: sign up, sign in on a new phone, issue a membership number, and show a member QR code at tills and booms that can't be copied.
2. **Parking**: receive entry and exit events from the parking system, put a live ticket on the visitor's pass, show the fee, support paying in the app (optional), and remember where the car is.
3. **Slips**: receive slips from tills, match each one to a member and to the parking visit it happened during, and notify the visitor.
4. **Directory**: serve the real shop list, units, opening hours and floor plans, editable by mall staff, so `data/mall.js` stops being sample data.
5. **Privacy and compliance**: consent, data export and deletion, retention limits, and audit logs, meeting South Africa's POPIA.
6. **Operations**: an admin portal, monitoring, and partner onboarding.

Out of scope for the first version: loyalty points, card-linked offers and selling data. Each of these raises the privacy bar considerably and should be a separate decision.

---

## 3. Architecture

```mermaid
flowchart LR
  subgraph Client
    APP["Guide web app / PWA<br/>(this repo)"]
  end

  subgraph Partners
    PARCS["Parking system<br/>(booms, pay stations, LPR)"]
    POS["Retailer tills /<br/>e-receipt provider"]
  end

  subgraph Backend["Backend (South African cloud region)"]
    GW["API gateway<br/>auth, rate limits"]
    AUTH["Auth service<br/>phone OTP, passkeys"]
    MEM["Member service<br/>membership no., rotating QR"]
    PARK["Parking service<br/>tickets, fees, car location"]
    SLIP["Slip service<br/>ingest, match to visit"]
    DIR["Directory service<br/>shops, floors, hours"]
    NOTIF["Notifications<br/>web push / FCM / APNs"]
    ADMIN["Admin portal<br/>mall staff, partner keys"]
    DB[("PostgreSQL")]
    Q[["Event queue"]]
    CACHE[("Redis")]
  end

  APP -- HTTPS + JWT --> GW
  GW --> AUTH & MEM & PARK & SLIP & DIR
  PARCS -- signed webhooks --> PARK
  PARK -- tariff / payment API --> PARCS
  POS -- signed slip API --> SLIP
  PARK & SLIP --> Q --> NOTIF --> APP
  MEM & PARK & SLIP & DIR --> DB
  MEM --> CACHE
  ADMIN --> DIR & MEM
```

**Shape:** a small number of services in one repository and one deployment to start. A modular monolith is fine: keep the modules separate in code and split them out only if load or team size demands it.

### Recommended stack

| Concern | Choice | Notes |
| --- | --- | --- |
| Language / framework | TypeScript on Node.js (Fastify or NestJS) | Same language as the front end. Good webhook and queue libraries. |
| Database | PostgreSQL | Relational data with strong consistency for tickets and slips. Use row-level ownership checks. |
| Cache / short-lived codes | Redis | Rotating QR secrets, OTP attempts, rate limits. |
| Queue | Managed queue (e.g. SQS) or RabbitMQ | Decouples partner webhooks from notification and matching work, with retries. |
| Hosting | A South African region (e.g. AWS Cape Town or Azure South Africa North) | Keeps personal information in-country. POPIA restricts cross-border transfers (section 72), so in-country hosting avoids that analysis. |
| Notifications | Web Push for the PWA, FCM/APNs if native apps follow | |
| Payments (optional) | A licensed South African payment gateway with hosted checkout | We never handle card numbers, which keeps PCI DSS scope minimal. |
| Infrastructure as code | Terraform | |
| Observability | OpenTelemetry → hosted logs, metrics and traces | Personal data is redacted from logs. |

---

## 4. Key flows

### 4.1 Driving in: ticketless entry

**Decision: number-plate recognition (LPR).** The boom camera reads the plate, and the system matches it to a member who has registered that plate and opted in. Drivers don't need to take out their phone at the boom.

How it works and what it requires:
- **The operator does the reading.** The parking operator's cameras and software read plates. We never receive camera images, only the plate text, lane and time, and only for plates that match an opted-in member. The operator checks a plate against a list of opted-in plates we share as **keyed hashes**, so raw plates for non-members never reach us.
- **Opt-in for each vehicle.** The visitor registers a plate and turns on "Recognise my car at the boom". The app verifies the plate is theirs with a lightweight check (e.g. a photo of the licence disc, reviewed once), so nobody can register someone else's plate.
- **Misreads.** If the camera reads the plate with low confidence, or matches no one, the boom issues a normal paper ticket. The visitor can then scan that ticket into the app.
- **Shared and borrowed cars.** A plate can belong to only one active member at a time. Exit is still charged to the visit, not to a card on file, unless the member has turned on in-app payment.
- **QR as a backup.** The rotating pass QR (section 7) stays available for lanes without cameras and for rental cars.

```mermaid
sequenceDiagram
  autonumber
  participant V as Visitor's phone
  participant B as Boom (parking system)
  participant P as Parking service
  participant N as Notifications
  V->>B: Drive up · camera reads plate
  B->>B: Match plate against opted-in plate hashes
  B->>P: POST /webhooks/parking/entry {plateHash, confidence, lane, time} (signed)
  P->>P: Verify signature, resolve member by plate hash, create ticket
  P-->>B: 200 {ticketRef, allowEntry: true}
  B->>B: Lift boom
  P->>N: ticket.created
  N-->>V: Push "You're parked at P1 · 09:18"
  V->>P: GET /me/tickets/active
  P-->>V: Ticket with entrance, time and fee so far
```

If the visitor has no pass, the boom issues a paper ticket as it does today. The pass is opt-in, not a replacement.

### 4.2 Paying at the till: slip to pass

```mermaid
sequenceDiagram
  autonumber
  participant V as Visitor
  participant T as Till / e-receipt provider
  participant S as Slip service
  participant N as Notifications
  V->>T: Show member QR (or say the membership number)
  T->>S: POST /partner/v1/slips {memberToken, store, items, total, time, ref} (signed)
  S->>S: Verify partner + signature, check idempotency key
  S->>S: Resolve member, match to active parking visit (time window)
  S-->>T: 201 {slipId}
  S->>N: slip.received
  N-->>V: Push "Slip from Adidas · R 349.90"
```

Matching rule (the same as the prototype): a slip belongs to the visit whose entry and exit window contains the slip time. If there's no match, it's kept as a standalone slip.

### 4.3 Driving out

1. The boom scans the pass QR (or reads the plate) and sends `exit`.
2. The parking service calculates the fee using the operator's real tariff (fetched from the operator, never hard-coded) and checks it's paid:
   - **Paid in app beforehand:** allow exit.
   - **Not paid:** the operator's normal pay-station or card-at-exit flow applies.
3. The ticket closes, and the visit summary (time parked, fee, slips) appears in the pass.

### 4.4 Route back to the car

The ticket records the entrance and parking level, plus a bay if the operator has bay sensors. The app routes to it using the existing routing in `js/route.js`. No backend work is needed beyond storing the location.

---

## 5. Data model (first version)

```mermaid
erDiagram
  MEMBER ||--o{ VEHICLE : registers
  MEMBER ||--o{ DEVICE : signs_in_on
  MEMBER ||--o{ VISIT : has
  MEMBER ||--o{ SLIP : receives
  VISIT ||--o{ SLIP : contains
  VISIT }o--|| ENTRANCE : entered_at
  SLIP }o--|| STORE : issued_by
  PARTNER ||--o{ STORE : operates
  MEMBER ||--o{ CONSENT : gives
```

| Table | Key fields | Notes |
| --- | --- | --- |
| `member` | `id`, `member_no` (12 digits, Luhn), `display_name`, `phone_hash`, `created_at`, `deleted_at` | Phone number stored encrypted. Hash used for lookup. |
| `vehicle` | `id`, `member_id`, `plate_ciphertext`, `plate_hash`, `lpr_opt_in` | Number plates are personal information under POPIA. |
| `device` | `id`, `member_id`, `push_endpoint`, `passkey_id`, `last_seen` | |
| `consent` | `member_id`, `purpose` (`slips`, `parking`, `lpr`, `marketing`), `granted_at`, `withdrawn_at`, `text_version` | One row per purpose. Marketing is off by default. |
| `visit` (parking ticket) | `id`, `member_id`, `operator_ticket_ref`, `entrance_id`, `entry_at`, `exit_at`, `fee_cents`, `paid_at`, `car_location` | |
| `slip` | `id`, `member_id`, `visit_id?`, `store_id`, `partner_ref`, `issued_at`, `total_cents`, `items` (JSONB), `idempotency_key` (unique) | Amounts stored as integer cents. |
| `store`, `entrance`, `floor`, `unit` | Directory data | Replaces `data/mall.js`. Edited in the admin portal. |
| `partner` | `id`, `type` (`parking`, `pos`), `api_key_hash`, `webhook_secret`, `ip_allowlist`, `status` | |
| `audit_log` | `actor`, `action`, `subject`, `at`, `ip` | Append-only. Covers admin and partner actions. |

---

## 6. APIs

### App API (visitor, JWT from the auth service)

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/auth/otp/start`, `/auth/otp/verify` | Sign in with a phone OTP, then offer a passkey |
| `GET` | `/me` | Profile and membership number |
| `GET` | `/me/pass-token` | Short-lived signed token for the rotating QR (see section 7) |
| `PUT` / `DELETE` | `/me/vehicles/:id` | Manage plates and the LPR opt-in |
| `GET` | `/me/tickets/active`, `/me/tickets` | Live ticket and history |
| `POST` | `/me/tickets/:id/pay` | Start hosted checkout (optional) |
| `GET` | `/me/slips?from=&to=` | Slips, with paging |
| `GET` | `/me/export` | POPIA access request: all data as JSON |
| `DELETE` | `/me` | Delete account and data (section 7) |
| `GET` | `/directory` | Shops, floors and hours (public, cacheable) |

### Partner API (parking operator and tills)

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/webhooks/parking/entry`, `/exit`, `/payment` | Events from the parking system |
| `POST` | `/partner/v1/slips` | Send a slip to a member |
| `POST` | `/partner/v1/members/verify` | Check a scanned pass token before use |

**Rules for every partner call:**
- An API key per partner, plus an **HMAC-SHA256 signature** over the body and a timestamp. Requests more than 5 minutes old are rejected, to stop replays.
- A required **idempotency key**, so retries never create duplicate tickets or slips.
- An optional IP allowlist and mutual TLS where the partner supports it.
- Versioned paths (`/v1`) and a published OpenAPI spec for onboarding.

---

## 7. Security and privacy (POPIA)

Personal information involved: phone number, name, number plates, location (entrance and parking), purchase history and payment status. Purchase history combined with location is sensitive, so treat it that way.

**Consent and purpose**
- Ask for consent separately for each purpose: slips, parking, number-plate recognition, and (off by default) marketing. Record the wording version that was accepted.
- Collect only what each feature needs. For example, slips don't need a name.

**The pass QR can't be copied**
- The QR code never contains the raw membership number. It contains a **signed, short-lived token**: the member ID plus a 30-second time window, signed by the server. It's generated on the phone from a per-device secret, so it works offline at the boom, and it changes every 30 seconds. A screenshot is useless a minute later.
- The membership number shown on the card is for typing in at tills. The till then confirms with `/members/verify`, which only returns "valid / not valid" and never any personal details.

**Data protection**
- TLS everywhere. Phone numbers and plates encrypted with keys in a managed key service. Database encrypted at rest.
- Staff access through the admin portal only, with roles, multi-factor sign-in and the audit log.
- No personal data in logs or analytics. Analytics use aggregated, anonymised counts only.

**Retention** (proposed, to confirm with the mall's information officer)

| Data | Keep for |
| --- | --- |
| Visits and parking tickets | 12 months, then aggregate |
| Slips | Until the member deletes them, or 3 years |
| LPR plate reads with no matching member | Not stored by us at all |
| Audit logs | 3 years |

**Visitor rights:** in-app data export (`/me/export`) and account deletion (`DELETE /me`). Deletion is soft for 30 days, to allow undo and fraud checks, then a hard delete. The prototype's "Download my data" and "Delete everything" buttons map directly onto these.

**Also needed:** a privacy notice, an operator agreement with each partner, a named information officer, and a breach-response plan, including notifying the Information Regulator and affected people when required.

---

## 8. Changes to this repo's front end

The UI already exists, so the work is mostly swapping the data layer:

| File | Change |
| --- | --- |
| `js/wallet.js` | Replace `localStorage` reads and writes with calls to the app API. Keep a local cache so the pass and QR still work with no signal underground. |
| `js/app.js` | Add a sign-in screen. Remove "Simulate a till slip" (keep it behind a `?demo` flag). Remove the "Demo only" notes once the integrations are live. Subscribe to push notifications. |
| `data/mall.js` | Load from `GET /directory` instead. The layout engine in `js/layout.js` would take real floor-plan coordinates rather than generated slots. |
| New `sw.js` | A service worker for offline use and web push, so the site works as an installable PWA. |
| `index.html` | Drop the "unofficial" wording only once the mall formally backs the project. |

---

## 9. Phased roadmap

Effort figures are rough guesses for a small team of two or three developers, and depend heavily on how quickly partners respond.

```mermaid
gantt
  dateFormat  YYYY-MM-DD
  axisFormat  %b
  section Partners
  Phase 0 · Partnerships & data          :p0, 2027-01-11, 8w
  section Build
  Phase 1 · Accounts, directory, PWA     :p1, 2027-01-11, 6w
  Phase 2 · Slips pilot (2–3 retailers)  :p2, after p1, 6w
  Phase 3 · Parking pilot (one entrance) :p3, after p2, 8w
  Phase 4 · Roll-out & hardening         :p4, after p3, 6w
```

| Phase | Deliverables | Done when |
| --- | --- | --- |
| **0. Partnerships** | Agreement in principle with mall management. Named contacts at the parking operator and 2–3 pilot retailers. Real directory and floor-plan data. A POPIA review with the mall's information officer. | Signed pilot agreements, and data received. |
| **1. Foundations** | Auth (OTP and passkeys), member service, directory service, admin portal, PWA and push, CI/CD, infrastructure in a South African region. | Visitors can sign up, see a real directory, and get a membership card that syncs across devices. |
| **2. Slips pilot** | Partner API, signing, idempotency, slip ingest and matching, notifications, partner onboarding docs. | Real slips from pilot stores arrive in passes within seconds, with no duplicates over a two-week pilot. |
| **3. Parking pilot** | Parking webhooks, LPR opt-in and plate verification at one entrance lane (QR as a backup), live ticket, fee from the operator's tariff, optional in-app payment, route to car. | One entrance lane runs ticketless for pass holders, and the paper ticket still works for everyone else. |
| **4. Roll-out** | All lanes and more retailers, load testing, security review or penetration test, runbooks, on-call, accessibility audit. | Production launch, with monitoring and agreed service levels. |

---

## 10. Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Parking operator has no integration API | No ticketless entry | Fall back to "scan your paper ticket into the app": the app reads the ticket's barcode for timer, fee and route-to-car. That needs no boom integration. |
| Few retailers join | Slips feature is thin | Start with anchors. Let visitors photograph slips as a fallback, with on-device text recognition. |
| Boom outage or network loss | Visitors stuck at the boom | The boom must always fall back to its normal paper or card flow. The pass is never the only way out. |
| Privacy incident | Legal and reputational harm | Minimal data, encryption, audit logs, a breach plan, and an external security test before launch. |
| Misleading users during transition | Trust | Keep the "demo" labels until each integration is truly live. |

---

## 11. Decisions needed

1. **Is the mall on board?** Everything after Phase 1 depends on it.
2. ~~Number-plate recognition or QR at the boom?~~ **Decided: number-plate recognition**, with the rotating QR as a backup. Still to confirm: that the operator's cameras and software can match against a list of opted-in plates, and how plate ownership is verified.
3. **In-app parking payment: now or later?** It adds a payment provider and more compliance work. It could wait until after the parking pilot.
4. **Native apps or the PWA only?** The PWA is enough for the pilots. Native apps help with background notifications and wallet passes (Apple Wallet and Google Wallet).
5. **Who is the "responsible party" under POPIA:** the mall, or your project? This decides who signs the operator agreements.
