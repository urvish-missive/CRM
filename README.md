# Email Automation (Mailflow)

A self-hosted email marketing and automation tool: contacts, lists, tags, HTML templates, campaigns that send
once or automatically, with open, click and unsubscribe tracking.

## Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 18, TypeScript, Vite, **Redux Toolkit**, **RTK Query**, React Router 7, React Hook Form + Zod, Tailwind CSS, Recharts, Sonner |
| API | Node 20+, **Express 5**, TypeScript, Zod validation, JWT auth (bcrypt), Helmet, CORS, rate limiting, Pino logging |
| Database | **MySQL 8** via **Prisma ORM** (migrations, typed queries) |
| Jobs | **MySQL-backed job queue** (Prisma `Job` table): rate-limited sending, retries with exponential backoff, delayed (scheduled) jobs |
| Email | Nodemailer (any SMTP: SES, SendGrid, Postmark, Mailgun…), Handlebars merge tags, html-to-text plain-text parts |

## Features

- **Contacts**: CRUD, search and filters, custom attributes, tags, bulk actions, CSV import (header aliases such as `first_name` or `Email Address` are mapped automatically).
- **Lists**: audiences for campaigns and triggers, with subscribed and total counts.
- **Templates**: HTML editor with merge-tag shortcuts, a live server-rendered preview (desktop and mobile), and test sends.
  The preview header looks like an inbox (From / To / Subject / preview text) and can render as any real contact.
- **Template gallery**: 20 ready-made responsive designs. 12 are professional **full-width** designs: sections run edge to edge with no card
  or border, in a restrained palette (white and light grey, one dark hero band, one accent colour, no gradients or emoji).
  They cover product launch, limited-time offer, product showcase, Black Friday, webinar, welcome, editorial newsletter,
  hospitality, product update, customer appreciation, program enrollment and property listing. The other 8 are classic boxed designs. Previews render with sample data,
  full screen, on desktop or mobile. *Use template* copies one into your templates.
- **AI email writer**: describe the topic, details, tone, length, audience, brand colour and call-to-action, and Claude writes
  the subject, preview text and a table-based, inline-styled HTML email with merge tags and an unsubscribe link.
  Available from Templates, the template editor and the campaign editor.
- **Sender emails**: connect Gmail, Outlook/Microsoft 365, Zoho, SendGrid, Amazon SES, Mailgun, Brevo, Postmark or any SMTP
  server. Connections are verified on save and can be test-sent. Passwords are encrypted (AES-256-GCM). Pick a default sender,
  or choose one per campaign.
- **Campaigns**: draft, send now, schedule, pause and resume, duplicate, plus live progress and per-recipient delivery and engagement.
  **Drip sending** sends one email every N seconds, minutes or hours instead of all at once, with an estimated finish time.
- **Attachments and media**: attach PDFs, photos, Office documents, spreadsheets, audio, video, CSV, calendar invites or zip
  files to a campaign (sent with every email) or to a template (also sent with test emails, and copied into campaigns started from it). Up to 10 files,
  10 MB each and 15 MB per email. The email editor can also upload and insert an image into the body, or a download link to
  any file. Uploads are reused from **My files**.
- **One kind of campaign, two ways to send.** Every campaign is written the same way. Choose **Send once** (to a list, now or
  at a set time) or **Send automatically** (to each person when they join a list, get a tag or are added, after an optional
  wait). Automatic campaigns are turned on and off; each person gets one at most once. For a series, make one automatic
  campaign per email with different waits (for example 0, 2 and 7 days).
- **Tracking**: open pixel, signed click redirects, and one-click unsubscribe (RFC 8058 `List-Unsubscribe-Post`). An unsubscribe footer is added automatically if a template has none.
- **Dashboard**: 14-day send, open and click chart, rates, and recent campaigns.

## Quick start

Prerequisites: Node 20+ and a MySQL 8 database (Hostinger MySQL or local MySQL).

```powershell
cd email-automation
npm install
Copy-Item server/.env.example server/.env   # set DATABASE_URL, secrets, and SMTP_*
npm run db:deploy -w server                # applies Prisma migrations to your MySQL database
npm run db:seed                            # optional demo data
npm run dev                                # API on :5050, web app on :5173
```

Open http://localhost:5173. The seed creates a local demo account: `demo@example.com` / `demo-password-123`.

### AI writer setup

The AI writer calls Claude (`AI_MODEL`, default `claude-opus-5-5`). Give the API credentials on the machine running the server:

```powershell
ant auth login      # browser sign-in to a Claude Console account, or set ANTHROPIC_API_KEY in server/.env
```

Restart the API afterwards. Without credentials, the rest of the app works and the AI button explains how to set it up.

### Connecting a real sender

Open **Sender emails → Connect sender**, pick the provider and enter your credentials. Gmail and Outlook need an
**app password** (with 2-Step Verification on), not your normal password. To try it locally, use *Other SMTP server* with
host `localhost`, port `1025`, SSL off and no username. That is Mailpit.

## Project layout

```
email-automation/
├─ server/
│  ├─ prisma/schema.prisma     data model
│  ├─ prisma/seed.ts           demo data
│  └─ src/
│     ├─ app.ts                Express app (security middleware, routes)
│     ├─ index.ts              API entry (also runs workers when RUN_WORKERS_IN_API=true)
│     ├─ worker.ts             standalone worker entry
│     ├─ modules/*             auth, contacts, tags, lists, templates, campaigns, automations, messages, senders, ai,
│     │                        attachments, dashboard, tracking
│     ├─ services/             render, tracking, delivery, campaign dispatch, automation engine, mailer, AI writer, default templates
│     ├─ queues/ + workers/    MySQL-backed job queues and processors
│     └─ lib/ + middleware/    prisma, logger, validation, errors, auth
└─ client/
   └─ src/
      ├─ app/                  store, RTK Query base API, typed hooks
      ├─ features/*            one folder per domain: API slice (injectEndpoints) + pages
      ├─ components/           UI kit, layout, email editor
      └─ types/                shared API types
```

## How sending works

1. **Campaign send** sets the campaign to `SENDING` and enqueues a *dispatch* job (or a delayed job when scheduled).
2. The dispatcher pages through the list in batches of 500 and creates one `EmailMessage` per subscribed contact.
   A unique `(campaignId, contactId)` key makes this idempotent, so retries never double-send. Each message is enqueued for delivery.
3. **Send workers** are rate-limited (`SEND_RATE_PER_SECOND`). Each one claims a message with a conditional update, renders it with
   the contact's merge tags, rewrites links for click tracking, adds the open pixel and sends it over SMTP. Failures retry
   4 times with exponential backoff.
4. **Automatic campaigns**: when a contact is created, joins a list or gets a tag, every live campaign with that trigger
   creates an `EmailMessage` for them (unique per campaign and contact) and queues it with the campaign's wait as the job
   delay. Turning a campaign off holds its waiting emails; turning it on again queues them for their original times.
   Older multi-step automations can be moved over once with `npm run convert:automations -w server`.
5. A **maintenance job** runs every 5 minutes, recovers jobs whose worker restarted mid-run, cleans up old completed jobs, and re-enqueues messages stuck in `QUEUED`.
6. **Drip campaigns** (`sendIntervalSeconds > 0`) give each message a `scheduledFor` time `interval` apart and enqueue it as a
   delayed job. Pausing stops delivery; resuming re-spaces the remaining messages from the moment you resume.
7. **Files** are stored under `UPLOAD_DIR` (default `server/uploads`, one folder per user) with an extension allowlist.
   Images and download links in the body point at `/media/:id/:signature/:name`, an HMAC-signed public URL, so recipients
   can open them without logging in. Deleting a file removes it from every campaign and template that uses it.
8. **Senders**: each message records the sender account it goes out through. Workers keep one pooled SMTP connection
   per sender, rebuilt when the account is edited. With no sender connected, the `SMTP_*` settings in `.env` are used.

## Hostinger Node.js & Production notes

- Set `NODE_ENV=production`, `DATABASE_URL` (your Hostinger MySQL connection string), `RUN_WORKERS_IN_API=true`, and strong `JWT_SECRET`, `TRACKING_SECRET` and `ENCRYPTION_KEY` values in Hostinger hPanel Environment Variables (or `server/.env`). Changing `ENCRYPTION_KEY` later makes saved sender passwords unreadable, so you would have to re-enter them.
- Set `PUBLIC_API_URL` and `CLIENT_URL` to your site's `https://` URL (tracking links and inserted images point at `PUBLIC_API_URL`).
- Run `npm run build` (generates Prisma client, compiles `server/dist`, and builds `client/dist`), run `npm run db:deploy -w server`, and set the startup command/file to `npm start` (`node server/dist/index.js`). Express automatically serves `client/dist` in production.
- Keep `UPLOAD_DIR` on persistent storage and back it up.
- Use a real SMTP provider and authenticate your sending domain (SPF, DKIM, DMARC).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | API (tsx watch) and Vite together |
| `npm run build` | Compile the server and build the client |
| `npm run typecheck` | Type-check both packages |
| `npm run db:migrate` / `db:seed` | Prisma migrate dev / seed |
| `npm run worker -w server` | Standalone worker (dev) |
| `npm run db:studio -w server` | Prisma Studio |
