# Usability test plan (Week 10)

This plan is for testing the Yaadavar portal with real staff before it is used with real clients. The portal has the tools for it built in, under **Usability tests** (managers) and **Report a problem** (everyone). This document covers how to run the sessions.

## 1. What we want to learn

1. Can staff do their daily follow-up work without help? That work is: find today's calls, log the outcome, set the next follow-up, add a new client and policy.
2. Does the manager see who is behind, and can they move work to someone else?
3. Do the Persian screens, Persian digits and Jalali dates read correctly in everyday use?
4. What is **missing** or works differently from how the branch really works?
5. How usable is the portal overall? This is measured with the **SUS** questionnaire. The target is 68 or more, which is "good".

## 2. Participants

- **5 to 8 staff members**: sales/follow-up staff who will use the portal daily. Five sessions usually find most of the serious problems. Include at least one person with little computer experience and one who has been at the agency for years.
- **1 to 2 managers or branch heads** for the manager tasks.
- Each participant gets a **code** (P1, P2, …). Only codes go into the portal. Keep the list of names on paper, apart from the results.
- Tell each participant that **the portal is being tested, not them**. Taking part is voluntary, and they can stop at any time.

## 3. Setup (before each session)

| What | How |
|---|---|
| Test server | Running as described in `docs/deployment.md`, opened on HTTPS on the participant's usual PC. |
| Fresh data | Sign in as `admin` → **Settings → Test data → فارسی → Reset test data**. Every participant starts from the same Today list. |
| Session record | Facilitator (manager account) → **Usability tests → New session**. Enter the participant code, job, years at the agency, test language (normally فارسی) and device. |
| Task cards | **Usability tests → Task cards & SUS form → Print**. Print one set per participant, plus a paper SUS form in case the PC is needed. |
| Participant account | Staff tasks use `s.mousavi`. The made-up clients are assigned to this account. Manager tasks use `n.rahimi`. Sign the participant in before you start, or make signing in part of task 1. |
| Recording (optional) | Screen recording or a second observer only **with the participant's consent**. |

Use two PCs if you can: the participant works on one, and the facilitator keeps the session screen open on another. With one PC, keep the session screen on paper (printed task cards) and enter the results right after.

## 4. Session script (about 45 minutes)

1. **Welcome (5 min).** Explain the purpose, say there are no wrong answers, and ask them to think aloud ("say what you are looking for and what you expect").
2. **Tasks (25–30 min).** Hand over one task card at a time and read it aloud. Press **Start** on the timer. Do not help unless the participant is stuck for about 2 minutes or asks twice; record that as *With help*. Then press **Stop** and pick the result. Count *wrong turns*: opening the wrong screen, or saving something wrong and correcting it.
3. Whenever something goes wrong, is missing or is slow, press **Record problem** on that task. The report is linked to the session and the task.
4. **SUS questionnaire (5 min).** Press **Open SUS questionnaire** and hand over the PC. The participant answers the 10 statements in their language. The score is shown only to the facilitator.
5. **Short interview (5–10 min).** Ask:
   - What would you need before you use this every day?
   - What is missing compared with how you work now (paper, Excel, phone notes)?
   - Did anything about the Persian text, numbers or dates look wrong or strange?
   - Which part was the most annoying, and which the most useful?

   Write the answers in **Session notes**. Record each missing requirement with **Record problem → Something is missing**.
6. **Mark completed.**

## 5. Tasks

All task texts (English and Persian), target times and success criteria are in `shared/usability.js`. The session screen and the printed cards show them. With freshly reset data:

| # | Task | Who | Target | Success |
|---|---|---|---|---|
| 1 | Who to call first | staff | 60 s | Names the first client on Today (Kamran Nouri) |
| 2 | Log a call: will pay | staff | 90 s | Maryam Ahmadi, "Answered, will pay", next follow-up in 3 days |
| 3 | Log a call: no answer | staff | 60 s | Kamran Nouri, "No answer", tomorrow |
| 4 | New client with Life & Ati | staff | 240 s | Shirin Kazemi + policy 1405/990001 saved; reads the first reminder date |
| 5 | Find by policy number | staff | 60 s | Finds 1404/558210 (Ali Rezaei), reads the expiry |
| 6 | Call back at a set time | staff | 90 s | Ali Rezaei, tomorrow 10:30 |
| 7 | Renewal already paid | staff | 90 s | Narges Hosseini, "Already renewed", next year's expiry shown |
| 8 | Persian screen and dates | staff | 60 s | Reads Zahra Karimi's next installment date in Jalali |
| 9 | Turn on alerts | staff | 60 s | Bell → desktop notifications allowed, sound on |
| 10 | Report a problem | everyone | 90 s | Sends one report |
| 11 | Who is behind | manager | 60 s | Oldest overdue follow-up: Ali Tehrani, 3 days |
| 12 | Move an overdue follow-up | manager | 90 s | Reassigns it from the overview |
| 13 | Change a reminder rule | manager | 120 s | Installment reminder set to 5 days before |

Managers get tasks 11–13 first, then task 10. Tasks build on each other: task 3 assumes task 2 is done. Run them in order, and reset the data before the next participant.

## 6. What is measured

| Measure | Where to find it |
|---|---|
| Task success (success / with help / failed / skipped) | Usability tests → *Results per task* |
| Time on task vs. target (amber when slower) | same table |
| Wrong turns per task | same table |
| SUS score per participant, average, lowest–highest | tiles at the top, and the sessions table |
| Problems, missing requirements, workflow comments | Feedback (filter by session or kind) |
| Observations and interview answers | each session's notes |

**SUS scoring** is automatic:
- odd statements score *answer − 1*;
- even statements score *5 − answer*;
- the sum × 2.5 gives 0–100.

Grades follow the Sauro–Lewis curved scale (A+ ≥ 84.1 … C ≥ 65 … F < 51.7). The bands are: excellent ≥ 80.3, good ≥ 68, OK ≥ 51, poor below. 68 is the average across published studies.

## 7. After the sessions: recording what was found

1. **Feedback → Export CSV** and **Usability tests → Export CSV**. Both open in Excel, with Persian text intact (UTF-8 with BOM).
2. Go through **Feedback** with the team and give each report a status:
   - **New → Planned / In progress / Fixed / Won't change**;
   - add an answer to the reporter.

   Staff see the answers under *My reports*.
3. Sort the findings into three groups:
   - **Problems** (bugs): fix before going live if the severity is high or critical.
   - **Missing requirements**: decide with the branch manager whether each is needed before going live.
   - **Workflow feedback**: steps in the wrong order, too many clicks, or different from how the branch works.
4. Write a short report: the SUS average, the task success rates, the top 5 problems with how many participants hit each, and the list of missing requirements with decisions.
5. Fix the issues, reset the test data, and run 2–3 more sessions to confirm the fixes.

## 8. Persian / RTL check during the sessions

Use `docs/persian-rtl-checklist.md`. The facilitator ticks each item while watching the participant. A participant's comment about text, numbers or dates becomes a report of kind **Persian / dates**.
