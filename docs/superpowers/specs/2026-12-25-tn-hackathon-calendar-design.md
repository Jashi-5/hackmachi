# Tamil Nadu Hackathon Calendar: design

Status: waiting for approval. Nothing is built.

## Intent

One place that finds hackathons in Tamil Nadu, keeps them up to date, and shows every deadline on a calendar. It is for the owner and their friends now, and might open to more people later.

## Goals

1. **Priority:** Tamil Nadu hackathons with registration deadline, payment deadline, fee, team size, venue, registration link and all other published details, on a calendar that looks for new hackathons every day.
2. Bigger hackathons outside Tamil Nadu.
3. Other competitions in Tamil Nadu.

**Not now:** logins, sync between devices, registering or paying inside the app, a store-published Android app.

**Failure would be:** a friend misses a deadline because the app showed a wrong or outdated date without a warning.

## Approaches

| Option | Trade-off |
|---|---|
| **1. Website plus scheduled scanner (going with this)** | Free, installs on a phone. Code and site are public; personal lists stay on one device |
| 2. Full app with logins and a database | Sync and team lists, but more upkeep and holds other people's data |
| 3. Android app | Native feel, but no iPhone and harder to share |

Option 1 was recommended for a small group, and the owner said it is for friends for now. The scanner carries over if option 2 is needed later.

## Sources

Checked live on 2026-12-25 from a home PC.

| Site | Role | What it provides |
|---|---|---|
| Unstop | Main | 24 open TN hackathons and 64 other TN competitions. Deadline, team size, rounds; fee amount on the detail record |
| Knowafest | Main | 58 upcoming TN events, 20 under Hackathons. All 58 have a closing time and location; 21 have a fee amount |
| Devfolio | Extra | 28 listings nationwide. Times are in UTC; location missing on 10 |
| MLH | Removed 2026-12-25 | Terms ban republishing without written consent |
| Internshala, Devpost | Not scanned | Terms ban automated collection. Links can be added by hand |

Store facts and a link back. Do not copy posters or full descriptions.

## Rules for dates and fees

1. **Read every date a source gives.** Knowafest's closing timer can contradict its own page: AI-Agentathon's timer says 18 Dec 2026, its text says 18 Jan 2027, and Unstop also says 18 Jan 2027.
2. **When dates differ, show the earliest one that has not passed,** and list every other date with its source. Example: HackNexus'27 shows 20 Jan (Knowafest) with a note that Unstop says 26 Jan at midnight.
3. **An event stays open while any source says it is open.** Example: DATAXSCAPE 2.0 is past on Knowafest (13 Dec) but open on Unstop (26 Dec).
4. **A 00:00 deadline is shown as midnight at the end of the previous day.** All times are shown in IST.
5. **Payment deadline has three labels:** "published", "assumed" (same as registration) or "set by you".
6. **A fee in the text beats a "free" flag.** Say per person or per team only when the source does; otherwise say "check".

## Behaviour

- **Scan:** every 6 hours, so new hackathons appear at least daily. New ones carry a "New" label for 3 days. Each event shows when it was last checked.
- **Register button:** on every event, in the list and on its page. It opens the organiser's own registration page when the source gives one, otherwise the event's page on the source site. If sources give different links, show each with its site name. Only http and https links are accepted.
- **Merge:** the same event on several sites, or listed twice on one site, becomes one entry. Uncertain matches stay separate.
- **Failure:** if a site fails or returns nothing, keep its last good data, show its age, and alert the owner.
- **Calendar:** month view and closing-soon list, with registration, payment, submission rounds and event day.
- **Filters:** city, online or offline, free or paid, fits my team, closing this week.
- **My list:** saved, registered, paid, submitted, plus own payment date. Kept on the device.
- **Reminders:** add to Google Calendar, a calendar feed, and one Telegram group for new events, changed dates, and deadlines 3 days and 1 day away.
- **Outside Tamil Nadu:** prize of ₹2 lakh or more, or 2,000+ registrations (about 46 on 2026-12-25).
- **Manual add:** paste a link or details. The poster reader is optional and needs a paid AI key.

## How it is made (builder's calls)

- Plain JavaScript for scanner and site, one JSON data file, no database.
- GitHub Actions runs the scan and GitHub Pages hosts the site. Both are free for a public project.
- The site asks search engines not to list it while it is only for friends. Anyone with the link can still open it.
- The Telegram key is kept in GitHub's secret storage, never in the code.

## Phases

| Phase | Done when |
|---|---|
| 0. Cloud test | All four sites return data to GitHub's servers |
| 1. Scanner | 20 events match their original pages by hand; every example under "Rules" is an automated check |
| 2. Calendar | This week's deadlines can be checked on a phone |
| 3. Reminders | A test date change reaches the Telegram group |
| 4. Wider coverage | Outside hackathons, other competitions and manual add work with live data |

## Before opening it to everyone

- Ask Unstop for permission. Its terms page could not be found, though its crawler rules allow the public data used here.
- Decide on logins (option 2).

## Known limits

- No scanner finds every hackathon. Some exist only on posters or college sites.
- GitHub's scheduled runs can be late, and Google can take many hours to refresh a subscribed calendar. Urgent changes go through Telegram.
