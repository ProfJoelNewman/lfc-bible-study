# LFC Online Bible Study — Installable Church Web App (PWA)

A simple, senior-friendly, installable Progressive Web App (PWA) for **Life Fellowship Church of the Nazarene** (Deltona, FL) so congregation members always know when Bible Study meets and can join in one tap from their phone Home Screen.

## What's Inside

- **Live Thursday Countdown & One-Tap Google Meet Button** (`gqi-kxrs-ptb`) — automatically switches to a pulsing green **"LIVE RIGHT NOW"** state every Thursday 5:15–6:45 PM Eastern (`America/New_York`, DST-aware).
- **One-Tap Google Classroom Access** — uses the direct invite link with class code `gces3v6c` pre-filled, plus a 1-tap copy button.
- **Weekly Fellowship Chat** — direct link to the LFC Google Chat room.
- **Never Miss a Thursday Reminders** — both a **1-tap Google Calendar** recurring event button AND a downloadable **`.ics`** file (with 1-day + 30-minute alerts) for iPhone/Apple Calendar and Outlook.
- **Dumb-Proof Phone Install Wizard** — supports native 1-tap installation on Android/Chrome/Edge and step-by-step visual instructions for iPhone Safari (plus automatic detection if opened inside Facebook/Messenger/Gmail).
- **Accessible Text Size Toggle (`A / A+ / A++`)** — saves each person's preferred reading size on their device.
- **This Week's Study & Offline Personal Notes** — shows the current lesson & scripture and gives members a private on-device notepad for questions.
- **Built-In QR Code & Printable Bulletin Handout** — scan directly from Sunday morning screens or print straight from the **Share** tab.

---

## How Pastor Joel Updates This Week's Lesson (15 Seconds — No Coding!)

Every link, lesson title, scripture, and schedule notice lives in one plain-English file: **[`data/study.json`](data/study.json)**.

1. Open **`data/study.json`** right here on GitHub.
2. Click the **pencil (Edit)** icon in the top-right corner.
3. Update `"articleLabel"`, `"lessonTitle"`, `"scripture"`, `"summary"`, or `"upNext"`.
   - Need to cancel a week for a holiday? Set `"announcement" -> "enabled": true` and type your `"title"` and `"message"`.
4. Click **Commit changes…** → GitHub Pages automatically publishes the update in ~30 seconds!

---

## Running Locally

Because this is a zero-build static PWA, you can preview it locally with Python:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080` in Chrome or Edge.
