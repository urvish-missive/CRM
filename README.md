# Sales CRM

A self-hosted CRM for a sales team: one shared workspace with roles, companies, contacts, a drag-and-drop deal
pipeline, calls/meetings/notes/tasks on every record, a sales dashboard, email campaigns and
an AI message writer.

> This project used to be **Mailflow**, an email-automation app. That version is saved in Git under the tag
> `mailflow-email-app` (`git checkout mailflow-email-app` to see it).

## Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 18, TypeScript, Vite, Redux Toolkit + RTK Query, React Router 7, React Hook Form + Zod, Tailwind CSS, Recharts, Sonner |
| API | Node 20+, Express 5, TypeScript, Zod validation, JWT auth (bcrypt), Helmet, CORS, rate limiting, Pino logging |
| Database | MySQL 8 via Prisma ORM |

## Features

- **Workspace and roles.** Signing up creates a workspace for your company and makes you its **Admin**. Admins invite
  teammates from **Team**: the app emails a one-time invite link (valid 7 days) from your connected mailbox, and shows it to copy.
  - **Admin**: sees and edits everything, plus team, pipeline and workspace settings.
  - **Manager**: sees and edits only the contacts, companies, campaigns and mailboxes they own (also on the dashboard), can
    hand their records to a teammate, and can make automation rules for their own leads.
  - **Sales rep**: sees and edits only what they own, and can only assign records to themselves.
  - A company is also visible to whoever owns a contact there. Records without an owner (such as website leads) are seen
    by admins only: filter Contacts by Unassigned, tick them and choose **Assign to**.
  - Admins can change roles and turn a person's access off. Their records stay and can be reassigned.
- **Companies**: name, website, industry, size, location, owner. A company page shows its contacts, deals, open
  pipeline value and all activity on the company, its contacts and its deals.
- **Contacts**: owner, company, stage (15 lead statuses, from New Lead to Converted – Won or Lost), phone, job
  title, source, LinkedIn profile. Search, filters, bulk change of stage or owner, and **import from Excel (.xlsx, every sheet) or CSV**. It recognises
  common column names (Person name, Designation, Company website, Category, Mobile phone, LinkedIn profile or bare
  LinkedIn id, ...), ignores placeholders such as NA or Not found, and matches existing contacts by email, then LinkedIn
  profile, then name and company. Rows with only a company become companies. Outreach columns are kept: "LinkedIn
  connection status" sets the contact's LinkedIn status (request sent / connected), a "Lead status" of Not interested
  marks the contact **do not contact**, and email/follow-up dates go on the contact's timeline. A "Date" or
  "Date added" column sets the Added date; day-first dates that Excel misread as US dates are put right. Campaigns
  skip do-not-contact people.
- **Deals pipeline**: a Kanban board you drag deals across, plus a sortable table (open / won / lost / all). Each deal
  has a value, expected close date, owner, company and contact. Moving a deal to Won or Lost closes it (and asks why
  it was lost); moving it back reopens it. Admins edit the stages and their win probability in **Settings**.
- **Activities and tasks**: log notes, calls, meetings and emails on a contact, company or deal, or schedule them as
  to-dos with a due date and an assignee. **Tasks** lists overdue / today / upcoming work for you or anyone on the
  team; the sidebar shows how many are due.
- **Dashboard**: won revenue, open pipeline (and probability-weighted value), win rate, average deal size and
  days to close, for this week, month, quarter, year or custom dates; won-by-month and forecast-by-month chart; pipeline by stage;
  team leaderboard.

- **Email campaigns** (`/email`): one email or a sequence of steps with a wait in days
  before each. Sent from a rep's own mailbox over SMTP, with merge fields (`{{firstName|there}}`), optional AI
  personalisation per contact, open and click tracking, and an unsubscribe link in every email. Mark a contact as
  replied to stop their sequence (done automatically for connected mailboxes, see *Email replies*). Add contacts from inside a campaign or by
  ticking them on **Contacts**.
- **Email setup** (`/email/setup`): connect mailboxes (presets for Gmail, Microsoft 365, Hostinger and Zoho; passwords
  are stored encrypted), a daily sending limit per mailbox, a Test button, and reusable email templates.
- **AI writer**: "Write with AI" on a contact writes an email, connection note or LinkedIn message from what the CRM
  knows about the person. Needs an Anthropic API key (see below).

## Quick start

Prerequisites: Node 20+ and a MySQL 8 database.

```powershell
npm install
Copy-Item server/.env.example server/.env   # set DATABASE_URL and JWT_SECRET
npm run db:deploy                          # creates the CRM tables
npm run db:seed                            # optional demo workspace
npm run dev                                # API on :5050, web app on :5173
```

Open http://localhost:5173 and sign up, or sign in with a seeded demo user: `demo@example.com` (admin),
`manager@example.com` (manager), `rep1@example.com` or `rep2@example.com` (reps). The password for all of them is in
`server/prisma/seed.ts`.

### Moving an existing Mailflow database

The CRM uses a new set of tables and a single new migration (`20261217150000_crm_init`). A database that still has
the old Mailflow tables will not accept it with `migrate deploy`. Point `DATABASE_URL` at a new, empty database
(recommended), or, if you no longer need the old email data, reset the old one with
`node prisma/with-env.mjs migrate reset` run inside the `server` folder (this **deletes all data** in that database).

### Email, tracking and AI settings (server/.env)

| Variable | What it is for |
| --- | --- |
| `ENCRYPTION_KEY` | Required to save mailbox passwords. 64 hex characters: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `TRACKING_SECRET` | Signs open/click/unsubscribe links (defaults to `JWT_SECRET`). |
| `PUBLIC_API_URL` | Public address of the API, used in tracking and unsubscribe links. Must be reachable from the internet in production, or opens and clicks are not recorded. |
| `ANTHROPIC_API_KEY` | Turns on the AI writer. Create one in the Claude Console. On your own computer you can run `ant auth login` instead. |
| `AI_MODEL` | Defaults to `claude-opus-5-5`. |
| `WORKER_ENABLED`, `WORKER_INTERVAL_SECONDS` | The background sender that runs campaign steps (on, every 30 s). |

## Project layout

```
server/
  prisma/schema.prisma      data model (CRM records, plus SenderAccount, EmailTemplate, Campaign, CampaignStep,
                            CampaignEnrollment, EmailMessage, LinkedInOutreach)
  prisma/seed.ts            demo data
  src/lib/access.ts         role and ownership rules
  src/modules/*             auth, team, workspace (settings + stages), companies, contacts, deals, activities,
                            dashboard, email (senders, templates, campaigns, tracking), ai
  src/services/             mailer, merge fields, tracking links, AI writer, outreach worker
client/src/
  features/*                one folder per area: RTK Query slice + pages
  components/pickers.tsx    owner, company, contact and stage pickers
  hooks/usePermissions.ts   the same role rules, for showing and hiding actions
```

## Production (Hostinger Node.js)

Set `NODE_ENV=production`, `DATABASE_URL`, a long random `JWT_SECRET`, and `CLIENT_URL` (your site's `https://`
URL; invite links point there). For email campaigns also set `ENCRYPTION_KEY` and `PUBLIC_API_URL` (your site's
`https://` URL), and `ANTHROPIC_API_KEY` for the AI writer. `npm run build` then `npm start`: the API serves the
built web app and runs the campaign sender. Run a single instance of the app.

## Lead scores and automations

- **Score** (0-100, `services/lead-score.ts`) is worked out on request from
  contact details and engagement. The dashboard's *Needs attention* lists due follow-ups, hot leads and quiet leads.
- **Automations** (`/automations`, `services/automations.ts`): rules made of a trigger, conditions and up to five actions. Events are
  saved as pending runs and carried out by the background worker, so `WORKER_ENABLED` must be on. An admin's rules act on every lead, a manager's only on the leads that manager owns.
  Changes made by a rule don't trigger other rules, and file imports don't count as new leads.

## Going live (Hostinger)

This is a Node.js app, not a folder of files to upload: in hPanel choose **Websites → Create site → Web App**, connect the GitHub
repository and use branch `main`, root folder `./`, build command `npm run build`, entry file `server/dist/index.js`. One app serves both
the API and the website. If no build command is offered, leave it on None: without a `server/.env` file, `npm install` builds the app. Set the values of `server/.env` as environment variables, with `NODE_ENV=production`, and `CLIENT_URL` and
`PUBLIC_API_URL` both the public https address. Keep `ENCRYPTION_KEY` the same, or saved mailbox passwords can no longer be read.
When it starts, the live app creates or updates its own tables, so a new, empty database needs no extra step. Your computer can use
another database: that one is set in `server/.env` and updated with `npm run db:deploy`.
Never go live with a demo login: its password is in this repository.

## Email replies and notifications

Every campaign email is also a note on the contact (campaign, step, mailbox, text), and so is one that could not be sent.

Every two minutes the server reads the inbox of each connected mailbox (IMAP, read-only, `services/reply-reader.ts`) with the
same login as for sending. Emails from contacts become a note on the contact, stop their campaigns, run *They reply* rules and
notify the owner (the bell; pop-ups while the CRM is open). Out-of-office replies are only noted; bounces and mail from other people are
left alone. Switch it off or change the server per mailbox in **Email setup → Accounts**. Needs `WORKER_ENABLED`. Microsoft 365 does
not allow password sign-in for reading mail, so replies to those mailboxes are not read.

## Website forms (WordPress Contact Form 7)

Settings → Website forms → **Connect my website** creates a private form key, then **Download crm-forms.zip**
gives a WordPress plugin with the CRM address and key built in. Install it under Plugins → Add New → Upload Plugin.
Every Contact Form 7 submission then becomes a Lead contact (matched by email, so repeat senders aren't duplicated),
with the message and any other fields saved as a note.

- Endpoint: `POST /api/inbound/forms`, header `X-CRM-Key: <form key>`, body `{ form, page, fields: { ... } }` (JSON or form-encoded).
- The website must be able to reach the CRM, so this only works once the CRM is online with a public `PUBLIC_API_URL`.
  Download the plugin again after changing the address.
