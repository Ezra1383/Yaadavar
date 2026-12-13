# Yaadavar – Client follow-up portal

A web app for an insurance agency's staff to follow up with clients: Life & Ati installments, one-year policy renewals and client milestones. Built from the *Yaadavar – Follow-up Portal Prototype* Figma file. The stack is **Node.js (Express)** with **MongoDB (Mongoose)**, and the frontend is plain HTML, CSS and JavaScript with no build step. The UI is bilingual, English and Persian (RTL), with all dates in the Jalali calendar.

## Run it

```bash
npm install
npm start            # http://localhost:3000
```

- With no `MONGODB_URI`, the app starts a local MongoDB itself (`mongodb-memory-server`). Its data is kept in `./data/db`. The first start downloads the mongod binary, about 600 MB.
- To use your own MongoDB, copy `.env.example` to `.env` and set `MONGODB_URI=mongodb://host:27017/yaadavar`.
- On first start with an empty database, demo data is loaded. All passwords are `demo1234`, or `DEMO_PASSWORD` if set. Set `SEED_LOCALE=fa` for Persian client names:

| Username | Role | Notes |
|---|---|---|
| `s.mousavi` | staff | Sara Mousavi, 8 clients; her Today list matches the prototype |
| `a.tehrani` | staff | Ali Tehrani, 2 clients (Sara can't see them) |
| `n.rahimi` | manager | team overview, reassigning, reminder rules, feedback triage, usability sessions |
| `admin` | admin | manager rights plus staff accounts and test-data reset |

- `npm run seed -- --reset` (add `--fa` for Persian names) rebuilds the demo clients. Staff accounts, feedback and usability results are kept.
- **Test server:** `docker compose up -d --build` runs the portal, MongoDB and HTTPS. See [docs/deployment.md](docs/deployment.md).
- `npm test` runs the API tests on a throwaway database.

## What's covered (weeks 5–8)

**Weeks 5–6: core data and basic reminder logic**
- Login with JWT in an httpOnly, SameSite=strict cookie, a login throttle, and roles (staff / manager / admin).
- Clients: add, edit and search by name, mobile, national ID or policy number. Persian digits are accepted, mobile numbers and national IDs are validated (code melli checksum), and duplicates are detected.
- Policies: add, edit and search. Two kinds:
  - **Life & Ati**: installment schedule (monthly, quarterly, 6-monthly or yearly), with the yearly increase applied each policy year.
  - **One-year**: third-party, car body, fire and others, with premium, payment method and no-claims discount.
- Jalali dates throughout: shared converter (`shared/jalali.js`, checked against ICU for every day from 1950 to 2080), a Jalali date picker, and typed input such as `1405/08/30` or `30 Aban 1405`.
- Clients and policies are assigned to staff. A manager can reassign them, and open follow-ups move along.
- Reminder rules are stored in MongoDB and edited under **Settings**. Defaults:
  - Birthday: on the day
  - Installment: 7 days before; if missed, 3 days after, then weekly until paid
  - Yearly review: 7 days before the anniversary
  - Retirement: 180 days before the savings period ends
  - Renewal: 30 and 7 days before expiry, on the expiry day, and 7 days after if not renewed
- Reminder dates are generated from the policy. The New client form previews them live.

**Weeks 7–8: core follow-up workflow**
- Automatic generation is idempotent (each reminder has a deduplication key). It runs on save, at start-up and hourly. Rule-timing changes regenerate open reminders.
- Older reminders for the same event are superseded, and missed birthday greetings expire.
- **Today**: due, overdue, renewal and milestone calls; summary cards; filters; and a staff filter for managers.
- **Log call**: outcome, note and next follow-up (Tomorrow, In 3 days, In a week, None, or a date). Each outcome sets the default next step and its effect:
  - *Already paid* marks the installment paid, or renews a one-year policy.
  - *Wants to stop* sets Do-not-call and stops reminders.
  - *Wrong number* flags the mobile.
  - A missed installment keeps getting a weekly call until it is paid.
- Client profile: policies (installment bar with click-to-toggle paid), the next follow-up, upcoming reminders and the call history.
- Staff see only their own clients and follow-ups. The **Calendar** lists planned follow-ups for 30 days at a time.

**Milestone flow:** policy entered → reminder generated → Today list → staff calls the client → outcome recorded → next follow-up created. This flow is covered by `test/workflow.test.js`.

## Weeks 9–10

**Week 9: manager view and alerts**
- **Alerts** (bell at the top of the menu):
  - the first check of the day pops up a summary of today's calls;
  - newly assigned calls pop up as they arrive;
  - a call-back booked for a set time (Log call → *At* 10:30) raises an urgent pop-up at that time, which stays until dismissed.
  - Each alert plays a short chime, and a Windows/desktop notification appears when the portal is in the background. Desktop notifications need HTTPS.
  - Sound and desktop notifications can be switched on or off per user, with a test button.
- **Team overview** (managers):
  - tiles for due today, overdue, calls logged and renewals;
  - a staff workload table: progress today, overdue count, oldest overdue, calls today and this week, the next 7 days, clients and last call;
  - a status per person (Behind / Not started / On track / All done);
  - the overdue list with a staff filter and **Reassign**;
  - call outcomes for the week and a log of recent changes.
- **Permissions**: one table in `server/permissions.js`. The rules are enforced on the server and the menu follows them.
  - Staff edit only their own clients; a policy can be edited by its assignee or by the client's owner.
  - Staff can close only follow-ups assigned to them. Cancelling policies and reassigning are manager-only.
  - Changing a password signs out other sessions.
  - Reassignments, rule changes, account changes and policy status changes go into an audit log.
- **Validation and error handling**:
  - the same checks (`shared/rules.js`) run in the browser as the user types and again on the server: names, mobile, national ID, policy number format, amounts, date ranges and policy terms, next follow-up at most a year ahead, time format;
  - error messages are in the user's language, keyed by error code;
  - server errors show a reference id that matches the server log;
  - an offline banner appears when the connection drops, and you are warned before leaving a form with unsaved changes;
  - if a follow-up was handled or moved by a colleague, the Today list refreshes.

**Week 10: deployment and usability testing**
- **Test server**: `APP_ENV=test` shows a "made-up data only" banner. The server refuses to start without a strong `JWT_SECRET`. It supports a secure cookie and has a `/api/health` check. The Docker setup is Dockerfile + `docker-compose.yml` (portal, MongoDB 7, Caddy for HTTPS), with Persian mock data (`SEED_LOCALE=fa`). An admin can reset the test data between sessions (**Settings → Test data**).
- **Usability tests** (managers):
  - one session per participant (code, job, experience, language, device);
  - 13 scripted tasks (10 for staff, 4 for managers, *Report a problem* for both), with a timer, result, wrong-turn count and observations per task;
  - the **SUS questionnaire** in Persian or English, scored automatically (grade and band);
  - a summary with SUS average, task success and time vs. target, printable task cards and SUS form, and CSV export.
- **Feedback** (everyone): *Report a problem* from any screen. The kinds are problem, missing requirement, workflow, idea, and Persian/dates. Each report records the screen, language and window size, and links to the usability session and task. Managers triage it with a status and an answer, which the reporter sees. It exports to CSV for the findings report.
- **Docs**:
  - [docs/usability-test-plan.md](docs/usability-test-plan.md): participants, setup, session script, tasks, measures, recording findings;
  - [docs/sus-questionnaire.md](docs/sus-questionnaire.md): English and Persian, with scoring;
  - [docs/persian-rtl-checklist.md](docs/persian-rtl-checklist.md): RTL layout, Persian digits and Jalali dates, the development results, and boxes to tick with staff;
  - [docs/deployment.md](docs/deployment.md).

Testing with real staff and recording what they find has to be done by people at the branch. The portal and the docs above are the tools for it.

**Not built yet:** Reports. The screen is a placeholder because reports are not part of weeks 5–10.

## Layout

```
server/
  index.js            start-up: DB, default rules, demo seed, hourly sync, HTTP
  app.js              Express app, security headers, routes, error handling
  models.js           User, Client, Policy, ReminderRule, FollowUp, Call
  services/reminders.js  rule engine (computeEvents, sync, preview)
  services/calls.js      Log call and outcome effects
  services/policies.js   create/update/renew/reassign
  services/audit.js      audit log;  services/csv.js  CSV export
  permissions.js      who may do what (staff / manager / admin) and record-level edit rules
  routes/             auth, clients, policies, followups (Today/Calendar/alerts), overview, admin,
                      feedback, usability, system (health, config, test-data reset)
shared/jalali.js      Jalali calendar used by server and browser
shared/rules.js       form validation used by server and browser
shared/usability.js   usability tasks, SUS statements and scoring
public/               index.html, css/app.css, js/{i18n,i18n-extra,ui,app,alerts,manager,testing}.js
test/                 API tests: workflow.test.js (weeks 5–8), weeks9-10.test.js
docs/                 deployment, usability test plan, SUS questionnaire, Persian/RTL checklist
Dockerfile, docker-compose.yml, deploy/Caddyfile   test server
```

Calendar dates are stored as Gregorian `YYYY-MM-DD` strings. They sort correctly and can't drift across time zones. "Today" follows `APP_TZ` (default `Asia/Tehran`).
