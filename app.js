/* ==========================================================================
   Life Fellowship Church — Online Bible Study PWA Controller
   Zero-dependency, offline-first, timezone-accurate Eastern scheduler & install wizard
   ========================================================================== */
(function () {
  "use strict";

  const FALLBACK_DATA = {
    church: {
      name: "Life Fellowship Church of the Nazarene",
      shortName: "Life Fellowship Church",
      location: "Deltona, Florida",
      website: "https://www.deltonanaz.com",
      pastorName: "Pastor Joel Newman",
      helpPhoneDisplay: "(321) 578-7636",
      helpPhoneHref: "+13215787636"
    },
    schedule: {
      dayOfWeek: 4, // Thursday (0=Sun..6=Sat)
      dayName: "Thursday",
      startHour: 17,
      startMinute: 30,
      endHour: 18,
      endMinute: 30,
      doorsOpenMinutesEarly: 15,
      graceMinutesAfter: 15,
      timeZone: "America/New_York",
      displayTime: "5:30 – 6:30 PM Eastern",
      note: "Every Thursday unless otherwise announced"
    },
    announcement: {
      enabled: false,
      type: "info",
      title: "",
      message: ""
    },
    links: {
      meetUrl: "https://meet.google.com/gqi-kxrs-ptb",
      meetCode: "gqi-kxrs-ptb",
      classroomUrl: "https://classroom.google.com/c/ODg1OTk0Mjg4NzUz?cjc=gces3v6c",
      classroomCode: "gces3v6c",
      chatUrl: "https://chat.google.com/room/AAQAHGLaVzw?cls=7",
      googleSiteUrl: "https://sites.google.com/view/lfcbiblestudy/home"
    },
    currentStudy: {
      seriesTitle: "Foundations of Faith: Nazarene Articles of Faith",
      articleLabel: "Article VII · Prevenient Grace",
      lessonTitle: "Lesson 2: The Grace That Goes Before",
      scripture: "John 1:12–13; 16:8–9; Romans 5:6–8, 18, 20; Philippians 2:12–13; Titus 2:11",
      summary:
        "Before we ever reach out to God, God's grace is already reaching out to us. Join us as we explore how the grace of God through Jesus Christ awakens our hearts, enables real repentance and faith, and draws every person toward salvation.",
      upNext: "Lesson 3: Living Faith, Sober Warnings, and Faithful Perseverance",
      articles: [
        { number: 1, title: "The Triune God", status: "completed", subtitle: "Father, Son, and Holy Spirit — one eternally existent God" },
        { number: 2, title: "Jesus Christ", status: "completed", subtitle: "Eternal Son, Promised Savior, and Only Way" },
        { number: 3, title: "The Holy Spirit", status: "completed", subtitle: "The Person, Presence, and Work of the Spirit" },
        { number: 4, title: "The Holy Scriptures", status: "completed", subtitle: "Plenary Inspiration and Authority of God's Word" },
        { number: 5, title: "Sin, Original and Personal", status: "completed", subtitle: "Understanding our fallen condition and need for grace" },
        { number: 6, title: "Atonement", status: "completed", subtitle: "The Cross of Christ and Unlimited Grace for Every Person" },
        { number: 7, title: "Prevenient Grace", status: "current", subtitle: "God's grace going before us to awaken faith and freedom" }
      ]
    }
  };

  let appData = FALLBACK_DATA;
  let deferredInstallPrompt = null;
  let toastTimer = null;
  let notesSaveTimer = null;

  const $ = (id) => document.getElementById(id);

  /* ------------------------------------------------------------------------
     TOAST & CLIPBOARD
     ------------------------------------------------------------------------ */
  function showToast(message) {
    const el = $("toast");
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 3000);
  }

  async function copyText(text, friendlyLabel, buttonEl) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      showToast(`Copied! ${friendlyLabel}`);
      if (buttonEl) {
        const span = buttonEl.querySelector("span");
        const orig = span ? span.textContent : "";
        buttonEl.classList.add("is-copied");
        if (span) span.textContent = "Copied!";
        setTimeout(() => {
          buttonEl.classList.remove("is-copied");
          if (span && orig) span.textContent = orig;
        }, 2000);
      }
    } catch (_err) {
      showToast(`Code: ${text}`);
    }
  }

  /* ------------------------------------------------------------------------
     EASTERN TIME SCHEDULER & LIVE COUNTDOWN ENGINE
     Accurately handles EST/EDT regardless of user's own device timezone
     ------------------------------------------------------------------------ */
  function getZonedParts(date, timeZone) {
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false
    });
    const parts = {};
    for (const p of fmt.formatToParts(date)) {
      if (p.type !== "literal") parts[p.type] = p.value;
    }
    const weekdayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    return {
      year: parseInt(parts.year, 10),
      month: parseInt(parts.month, 10),
      day: parseInt(parts.day, 10),
      weekday: weekdayMap[parts.weekday],
      hour: parseInt(parts.hour, 10) % 24,
      minute: parseInt(parts.minute, 10),
      second: parseInt(parts.second, 10)
    };
  }

  // Convert a wall-clock date/time in a named timezone into an exact UTC Date instant
  function zonedWallTimeToUtc(year, month, day, hour, minute, timeZone) {
    const utcGuess = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
    const zonedAtGuess = getZonedParts(utcGuess, timeZone);
    const guessWallAsUtc = Date.UTC(
      zonedAtGuess.year,
      zonedAtGuess.month - 1,
      zonedAtGuess.day,
      zonedAtGuess.hour,
      zonedAtGuess.minute,
      0
    );
    const targetWallAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
    const diffMs = targetWallAsUtc - guessWallAsUtc;
    return new Date(utcGuess.getTime() + diffMs);
  }

  function addDaysToYmd(year, month, day, deltaDays) {
    const d = new Date(Date.UTC(year, month - 1, day + deltaDays, 12, 0, 0));
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate()
    };
  }

  function getScheduleSnapshot(now) {
    const sched = appData.schedule;
    const tz = sched.timeZone || "America/New_York";
    const nowEt = getZonedParts(now, tz);
    const nowMins = nowEt.hour * 60 + nowEt.minute;
    const startMins = sched.startHour * 60 + sched.startMinute;
    const endMins = sched.endHour * 60 + sched.endMinute;
    const openMins = startMins - (sched.doorsOpenMinutesEarly || 15);
    const closeMins = endMins + (sched.graceMinutesAfter || 15);

    const isClassDay = nowEt.weekday === sched.dayOfWeek;

    let state = "upcoming";
    let daysUntil = (sched.dayOfWeek - nowEt.weekday + 7) % 7;

    if (isClassDay) {
      if (nowMins >= startMins && nowMins < closeMins) {
        state = "live";
        daysUntil = 0;
      } else if (nowMins >= openMins && nowMins < startMins) {
        state = "opening";
        daysUntil = 0;
      } else if (nowMins < openMins) {
        state = "today";
        daysUntil = 0;
      } else {
        // Class already finished today; point to next week
        state = "upcoming";
        daysUntil = 7;
      }
    }

    const nextYmd = addDaysToYmd(nowEt.year, nowEt.month, nowEt.day, daysUntil);
    const nextStartUtc = zonedWallTimeToUtc(
      nextYmd.year,
      nextYmd.month,
      nextYmd.day,
      sched.startHour,
      sched.startMinute,
      tz
    );
    const nextEndUtc = zonedWallTimeToUtc(
      nextYmd.year,
      nextYmd.month,
      nextYmd.day,
      sched.endHour,
      sched.endMinute,
      tz
    );

    const msUntilStart = nextStartUtc.getTime() - now.getTime();
    const msUntilEnd = nextEndUtc.getTime() - now.getTime();

    return {
      state,
      nextYmd,
      nextStartUtc,
      nextEndUtc,
      msUntilStart,
      msUntilEnd,
      tz
    };
  }

  function formatDuration(ms) {
    const totalMin = Math.max(0, Math.ceil(ms / 60000));
    const days = Math.floor(totalMin / (60 * 24));
    const hours = Math.floor((totalMin % (60 * 24)) / 60);
    const mins = totalMin % 60;
    const parts = [];
    if (days > 0) parts.push(`${days} ${days === 1 ? "day" : "days"}`);
    if (hours > 0) parts.push(`${hours} ${hours === 1 ? "hr" : "hrs"}`);
    if (days === 0 && mins > 0) parts.push(`${mins} ${mins === 1 ? "min" : "min"}`);
    return parts.join(", ") || "less than a minute";
  }

  function updateLiveStatus() {
    const now = new Date();
    const snap = getScheduleSnapshot(now);
    const heroCard = $("hero-card");
    const pillText = $("live-pill-text");
    const heading = $("hero-heading");
    const countdown = $("countdown-line");
    const localNote = $("local-time-note");
    const meetTitle = $("meet-btn-title");
    const meetSub = $("meet-btn-sub");

    heroCard.dataset.state = snap.state;

    const dateLabel = new Intl.DateTimeFormat("en-US", {
      timeZone: snap.tz,
      weekday: "long",
      month: "long",
      day: "numeric"
    }).format(snap.nextStartUtc);

    if (snap.state === "live") {
      pillText.textContent = "LIVE RIGHT NOW · CLASS IN SESSION";
      heading.textContent = "Bible Study Is Live!";
      const remMins = Math.max(1, Math.ceil(snap.msUntilEnd / 60000));
      countdown.textContent =
        snap.msUntilEnd > 0
          ? `We're meeting right now (${remMins} min remaining) — come on in!`
          : "Wrapping up tonight's study — jump in to say hello!";
      meetTitle.textContent = "TAP TO JOIN LIVE CLASS NOW";
      meetSub.textContent = `Google Meet is open · Code: ${appData.links.meetCode}`;
    } else if (snap.state === "opening") {
      const minsLeft = Math.max(1, Math.ceil(snap.msUntilStart / 60000));
      pillText.textContent = `STARTING IN ${minsLeft} MIN · DOORS OPEN`;
      heading.textContent = "Class Starts in Minutes!";
      countdown.textContent = `Bible Study starts at 5:30 PM Eastern (in ${minsLeft} min).`;
      meetTitle.textContent = "TAP TO ENTER GOOGLE MEET";
      meetSub.textContent = `Room is ready · Code: ${appData.links.meetCode}`;
    } else if (snap.state === "today") {
      pillText.textContent = "TONIGHT · 5:30 – 6:30 PM EASTERN";
      heading.textContent = "We Meet Tonight!";
      countdown.textContent = `Starts in ${formatDuration(snap.msUntilStart)} · Today at 5:30 PM ET`;
      meetTitle.textContent = "Join Tonight's Google Meet";
      meetSub.textContent = `Same link every Thursday · Code: ${appData.links.meetCode}`;
    } else {
      pillText.textContent = `EVERY ${appData.schedule.dayName.toUpperCase()} · ${appData.schedule.displayTime.toUpperCase()}`;
      heading.textContent = "LFC Online Bible Study";
      countdown.textContent = `Next Study: ${dateLabel} (in ${formatDuration(snap.msUntilStart)})`;
      meetTitle.textContent = "Tap Here to Join Google Meet";
      meetSub.textContent = `Same link every Thursday · ${appData.schedule.displayTime}`;
    }

    // Helpful automatic local timezone note if member is traveling outside Eastern Time
    try {
      const userTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (userTz && userTz !== snap.tz) {
        const userStartStr = new Intl.DateTimeFormat("en-US", {
          timeZone: userTz,
          weekday: "short",
          hour: "numeric",
          minute: "2-digit",
          timeZoneName: "short"
        }).format(snap.nextStartUtc);
        const etStartStr = new Intl.DateTimeFormat("en-US", {
          timeZone: snap.tz,
          weekday: "short",
          hour: "numeric",
          minute: "2-digit",
          timeZoneName: "short"
        }).format(snap.nextStartUtc);
        if (userStartStr !== etStartStr) {
          localNote.textContent = `In your local time zone: ${userStartStr}`;
          localNote.hidden = false;
        } else {
          localNote.hidden = true;
        }
      } else {
        localNote.hidden = true;
      }
    } catch (_e) {
      localNote.hidden = true;
    }

    // Keep Google Calendar deep link synced to the upcoming Thursday
    updateCalendarLink(snap);
  }

  /* ------------------------------------------------------------------------
     SMART CALENDAR ENGINE (1-Tap Google Calendar + Universal .ics File)
     ------------------------------------------------------------------------ */
  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function formatWallStamp(ymd, hour, minute) {
    return `${ymd.year}${pad2(ymd.month)}${pad2(ymd.day)}T${pad2(hour)}${pad2(minute)}00`;
  }

  function getPortalUrl() {
    const href = window.location.href.split("#")[0].split("?")[0];
    return href.startsWith("http") ? href : appData.links.googleSiteUrl;
  }

  function buildEventDescription() {
    const L = appData.links;
    return [
      "Life Fellowship Church — Weekly Online Bible Study",
      "Every Thursday, 5:30 – 6:30 PM Eastern (unless otherwise announced)",
      "",
      `JOIN GOOGLE MEET: ${L.meetUrl}`,
      `Meet Code: ${L.meetCode}`,
      "",
      `STUDY GUIDES (Google Classroom): ${L.classroomUrl}`,
      `Class Code: ${L.classroomCode}`,
      "",
      `FELLOWSHIP CHAT (Google Chat): ${L.chatUrl}`,
      "",
      `EASY ONE-TAP PORTAL: ${getPortalUrl()}`
    ].join("\n");
  }

  function updateCalendarLink(snap) {
    const btnGcal = $("btn-gcal");
    if (!btnGcal) return;
    const sched = appData.schedule;
    const startStamp = formatWallStamp(snap.nextYmd, sched.startHour, sched.startMinute);
    const endStamp = formatWallStamp(snap.nextYmd, sched.endHour, sched.endMinute);

    const params = new URLSearchParams({
      action: "TEMPLATE",
      text: "LFC Online Bible Study (Life Fellowship Church)",
      dates: `${startStamp}/${endStamp}`,
      ctz: sched.timeZone || "America/New_York",
      recur: "RRULE:FREQ=WEEKLY;BYDAY=TH",
      location: appData.links.meetUrl,
      details: buildEventDescription()
    });
    btnGcal.href = `https://calendar.google.com/calendar/render?${params.toString()}`;
  }

  function downloadIcsFile() {
    const snap = getScheduleSnapshot(new Date());
    const sched = appData.schedule;
    const tz = sched.timeZone || "America/New_York";
    const startStamp = formatWallStamp(snap.nextYmd, sched.startHour, sched.startMinute);
    const endStamp = formatWallStamp(snap.nextYmd, sched.endHour, sched.endMinute);

    const nowUtc = new Date();
    const dtstamp =
      `${nowUtc.getUTCFullYear()}${pad2(nowUtc.getUTCMonth() + 1)}${pad2(nowUtc.getUTCDate())}T` +
      `${pad2(nowUtc.getUTCHours())}${pad2(nowUtc.getUTCMinutes())}${pad2(nowUtc.getUTCSeconds())}Z`;

    const escapedDesc = buildEventDescription()
      .replace(/\\/g, "\\\\")
      .replace(/\n/g, "\\n")
      .replace(/,/g, "\\,")
      .replace(/;/g, "\\;");

    const icsLines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Life Fellowship Church//LFC Online Bible Study Portal//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VTIMEZONE",
      `TZID:${tz}`,
      `X-LIC-LOCATION:${tz}`,
      "BEGIN:DAYLIGHT",
      "TZOFFSETFROM:-0500",
      "TZOFFSETTO:-0400",
      "TZNAME:EDT",
      "DTSTART:19700308T020000",
      "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
      "END:DAYLIGHT",
      "BEGIN:STANDARD",
      "TZOFFSETFROM:-0400",
      "TZOFFSETTO:-0500",
      "TZNAME:EST",
      "DTSTART:19701101T020000",
      "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
      "END:STANDARD",
      "END:VTIMEZONE",
      "BEGIN:VEVENT",
      "UID:lfc-online-bible-study-weekly@lifefellowshipchurch.deltona",
      `DTSTAMP:${dtstamp}`,
      `DTSTART;TZID=${tz}:${startStamp}`,
      `DTEND;TZID=${tz}:${endStamp}`,
      "RRULE:FREQ=WEEKLY;BYDAY=TH",
      "SUMMARY:LFC Online Bible Study (Life Fellowship Church)",
      `LOCATION:${appData.links.meetUrl}`,
      `URL:${appData.links.meetUrl}`,
      `DESCRIPTION:${escapedDesc}`,
      "BEGIN:VALARM",
      "TRIGGER:-P1D",
      "ACTION:DISPLAY",
      "DESCRIPTION:Tomorrow at 5:30 PM ET: LFC Online Bible Study!",
      "END:VALARM",
      "BEGIN:VALARM",
      "TRIGGER:-PT30M",
      "ACTION:DISPLAY",
      "DESCRIPTION:LFC Online Bible Study starts in 30 minutes! Open your LFC Study app to join Google Meet.",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR"
    ].join("\r\n");

    const blob = new Blob([icsLines], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "LFC-Online-Bible-Study.ics";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast("Calendar file downloaded! Tap it to save weekly Thursday reminders.");
  }

  /* ------------------------------------------------------------------------
     RENDER CONTENT FROM data/study.json
     ------------------------------------------------------------------------ */
  function populateContent(data) {
    appData = data;
    const L = data.links;
    const S = data.currentStudy;
    const C = data.church;

    // Primary Links & Codes
    $("btn-join-meet").href = L.meetUrl;
    $("meet-code-value").textContent = L.meetCode;
    $("btn-classroom").href = L.classroomUrl;
    $("study-classroom-btn").href = L.classroomUrl;
    $("class-code-value").textContent = L.classroomCode;
    $("btn-chat").href = L.chatUrl;
    if ($("legacy-site-link") && L.googleSiteUrl) {
      $("legacy-site-link").href = L.googleSiteUrl;
    }

    // Optional Pastor Announcement Banner
    const ann = data.announcement;
    const annEl = $("announcement-banner");
    if (ann && ann.enabled && ann.message) {
      $("announcement-title").textContent = ann.title || "Schedule Notice";
      $("announcement-message").textContent = ann.message;
      annEl.hidden = false;
    } else {
      annEl.hidden = true;
    }

    // Current Study Details
    $("home-lesson-title").textContent = `${S.articleLabel} — ${S.lessonTitle}`;
    $("home-lesson-scripture").textContent = S.scripture;

    $("study-series-title").textContent = S.seriesTitle;
    $("study-heading").textContent = S.articleLabel;
    $("study-lesson-title").textContent = S.lessonTitle;
    $("study-scripture-text").textContent = S.scripture;
    $("study-summary-text").textContent = S.summary;
    $("study-upnext-text").textContent = S.upNext;

    // Articles Roadmap
    const list = $("articles-list");
    list.innerHTML = "";
    (S.articles || []).forEach((art) => {
      const li = document.createElement("li");
      li.className = `article-row${art.status === "current" ? " is-current" : ""}`;

      const num = document.createElement("span");
      num.className = "article-num";
      num.textContent = art.number;

      const body = document.createElement("div");
      body.className = "article-body";

      const title = document.createElement("strong");
      title.textContent = `Article ${art.number}: ${art.title}`;
      if (art.status === "current") {
        const pill = document.createElement("span");
        pill.className = "article-pill";
        pill.textContent = "Studying Now";
        title.appendChild(pill);
      }

      const sub = document.createElement("span");
      sub.textContent = art.subtitle;

      body.appendChild(title);
      body.appendChild(sub);
      li.appendChild(num);
      li.appendChild(body);
      list.appendChild(li);
    });

    // Pastor Help Contact
    if (C) {
      $("help-pastor-name").textContent = C.pastorName;
      $("help-phone-text").textContent = `Call ${C.helpPhoneDisplay}`;
      $("btn-call-pastor").href = `tel:${C.helpPhoneHref}`;
      $("btn-sms-pastor").href = `sms:${C.helpPhoneHref}`;
    }

    updateLiveStatus();
    renderQrCode();
  }

  /* ------------------------------------------------------------------------
     QR CODE & SHARE
     ------------------------------------------------------------------------ */
  function renderQrCode() {
    const container = $("qr-container");
    const urlDisplay = $("share-url-display");
    if (!container || !window.LFCQR) return;
    const shareUrl = getPortalUrl();
    urlDisplay.textContent = shareUrl;
    try {
      container.innerHTML = window.LFCQR.renderSvg(shareUrl, {
        fg: "#171A21",
        bg: "#FFFFFF",
        quiet: 3
      });
    } catch (_e) {
      container.textContent = shareUrl;
    }
  }

  async function sharePortal() {
    const url = getPortalUrl();
    const message = `Join our Life Fellowship Church Online Bible Study! Every Thursday, 5:30–6:30 PM Eastern. Tap here for the one-tap app: ${url}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: "LFC Online Bible Study",
          text: "Join Life Fellowship Church Online Bible Study — every Thursday at 5:30 PM Eastern!",
          url
        });
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
    }
    await copyText(message, "Paste into any text message or email.");
  }

  /* ------------------------------------------------------------------------
     NAVIGATION TABS
     ------------------------------------------------------------------------ */
  function switchTab(tabName) {
    const panels = document.querySelectorAll(".tab-panel");
    panels.forEach((p) => {
      const active = p.id === `tab-${tabName}`;
      p.hidden = !active;
      p.classList.toggle("is-active", active);
    });

    document.querySelectorAll("[data-tab]").forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle("is-active", active);
      if (active) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });

    window.scrollTo({ top: 0, behavior: "instant" });
    if (tabName === "share") renderQrCode();
  }

  /* ------------------------------------------------------------------------
     ACCESSIBLE TEXT SIZE TOGGLE (A / A+ / A++)
     ------------------------------------------------------------------------ */
  function applyTextSize(size) {
    const valid = ["normal", "large", "xlarge"].includes(size) ? size : "normal";
    document.documentElement.dataset.textSize = valid;
    document.querySelectorAll(".size-btn").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.size === valid));
    });
    try {
      localStorage.setItem("lfc_text_size", valid);
    } catch (_e) {}
  }

  /* ------------------------------------------------------------------------
     OFFLINE PERSONAL STUDY NOTES
     ------------------------------------------------------------------------ */
  function initNotes() {
    const ta = $("personal-notes");
    const status = $("notes-status");
    if (!ta) return;

    try {
      const saved = localStorage.getItem("lfc_study_notes");
      if (saved) ta.value = saved;
    } catch (_e) {}

    ta.addEventListener("input", () => {
      status.textContent = "Saving…";
      clearTimeout(notesSaveTimer);
      notesSaveTimer = setTimeout(() => {
        try {
          localStorage.setItem("lfc_study_notes", ta.value);
          status.textContent = "Saved on device";
        } catch (_e) {
          status.textContent = "Not saved";
        }
      }, 300);
    });

    $("btn-copy-notes").addEventListener("click", () => {
      if (!ta.value.trim()) {
        showToast("Write a note or question above first!");
        return;
      }
      copyText(ta.value, "Your study notes are copied.");
    });

    $("btn-clear-notes").addEventListener("click", () => {
      if (!ta.value.trim()) return;
      if (window.confirm("Clear your saved Bible study notes from this device?")) {
        ta.value = "";
        try {
          localStorage.removeItem("lfc_study_notes");
        } catch (_e) {}
        status.textContent = "Cleared";
        showToast("Notes cleared.");
      }
    });
  }

  /* ------------------------------------------------------------------------
     DUMB-PROOF PWA INSTALL WIZARD & PLATFORM DETECTION
     ------------------------------------------------------------------------ */
  function detectPlatform() {
    const ua = navigator.userAgent || "";
    const isIos =
      /iPad|iPhone|iPod/.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isInApp = /FBAN|FBAV|Instagram|Line\/|Twitter|GSA\/|Messenger/i.test(ua);
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true;

    return {
      device: isIos ? "ios" : isAndroid ? "android" : "desktop",
      isIos,
      isAndroid,
      isInApp,
      isStandalone
    };
  }

  function selectModalDevice(device) {
    document.querySelectorAll(".device-tab").forEach((tab) => {
      const active = tab.dataset.device === device;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll(".device-guide").forEach((guide) => {
      const active = guide.id === `guide-${device}`;
      guide.hidden = !active;
      guide.classList.toggle("is-active", active);
    });
  }

  function openInstallModal() {
    const plat = detectPlatform();
    selectModalDevice(plat.device);
    $("modal-native-box").hidden = !deferredInstallPrompt;
    $("install-modal").hidden = false;
    $("modal-close-btn").focus();
  }

  function closeInstallModal() {
    $("install-modal").hidden = true;
  }

  async function triggerInstallFlow() {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      try {
        const choice = await deferredInstallPrompt.userChoice;
        if (choice && choice.outcome === "accepted") {
          showToast("Installing LFC Bible Study to your Home Screen!");
          closeInstallModal();
        }
      } catch (_e) {}
      deferredInstallPrompt = null;
      $("modal-native-box").hidden = true;
      return;
    }
    openInstallModal();
  }

  function initInstallExperience() {
    const plat = detectPlatform();
    const installCard = $("install-card");
    const headerInstallBtn = $("header-install-btn");
    const installedChip = $("installed-chip");
    const installLabel = $("btn-install-label");

    if (plat.isStandalone) {
      installCard.hidden = true;
      headerInstallBtn.hidden = true;
      installedChip.hidden = false;
    } else {
      if (plat.isIos) {
        installLabel.textContent = "How to Add to iPhone Home Screen";
      } else if (plat.isAndroid) {
        installLabel.textContent = "Add App to My Android Phone";
      } else {
        installLabel.textContent = "Install App on This Device";
      }

      if (plat.isInApp) {
        const banner = $("inapp-banner");
        const msg = $("inapp-message");
        msg.innerHTML = plat.isIos
          ? "You opened this inside another app. Tap the <strong>Safari compass</strong> or <strong>⋯ → Open in Safari</strong> so you can add the icon to your Home Screen!"
          : "You opened this inside another app. Tap <strong>⋮ → Open in Chrome</strong> so you can install the app icon in one tap!";
        banner.hidden = false;
      }
    }

    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (!plat.isStandalone) {
        installCard.hidden = false;
        headerInstallBtn.hidden = false;
        installLabel.textContent = "Tap to Install App Now (1-Tap)";
      }
    });

    window.addEventListener("appinstalled", () => {
      deferredInstallPrompt = null;
      installCard.hidden = true;
      headerInstallBtn.hidden = true;
      installedChip.hidden = false;
      closeInstallModal();
      showToast("LFC Bible Study is now on your Home Screen!");
    });

    $("btn-install-now").addEventListener("click", triggerInstallFlow);
    $("header-install-btn").addEventListener("click", triggerInstallFlow);
    $("btn-open-install-guide").addEventListener("click", openInstallModal);
    $("modal-native-install-btn").addEventListener("click", triggerInstallFlow);
    $("modal-close-btn").addEventListener("click", closeInstallModal);
    $("modal-done-btn").addEventListener("click", closeInstallModal);

    $("install-modal").addEventListener("click", (e) => {
      if (e.target === $("install-modal")) closeInstallModal();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("install-modal").hidden) closeInstallModal();
    });

    document.querySelectorAll(".device-tab").forEach((tab) => {
      tab.addEventListener("click", () => selectModalDevice(tab.dataset.device));
    });
  }

  /* ------------------------------------------------------------------------
     ONLINE / OFFLINE & SERVICE WORKER REGISTRATION
     ------------------------------------------------------------------------ */
  function initOfflineAndSw() {
    const offlineBanner = $("offline-banner");
    function syncOnline() {
      offlineBanner.hidden = navigator.onLine !== false;
    }
    window.addEventListener("online", syncOnline);
    window.addEventListener("offline", syncOnline);
    syncOnline();

    if ("serviceWorker" in navigator && window.location.protocol.startsWith("http")) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(() => {});
      });
    }
  }

  /* ------------------------------------------------------------------------
     BOOTSTRAP
     ------------------------------------------------------------------------ */
  async function init() {
    // Restore saved text size
    try {
      const savedSize = localStorage.getItem("lfc_text_size");
      if (savedSize) applyTextSize(savedSize);
    } catch (_e) {}

    // Wire text-size buttons
    document.querySelectorAll(".size-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        applyTextSize(btn.dataset.size);
        const label =
          btn.dataset.size === "xlarge"
            ? "Extra large text enabled"
            : btn.dataset.size === "large"
            ? "Large text enabled"
            : "Normal text size";
        showToast(label);
      });
    });

    // Wire navigation tabs
    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });
    document.querySelectorAll("[data-jump-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.jumpTab));
    });

    // Wire copy buttons
    document.querySelectorAll("[data-copy-target]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.copyTarget;
        if (target === "meet") {
          copyText(appData.links.meetCode, `Meet Code: ${appData.links.meetCode}`, btn);
        } else if (target === "classroom") {
          copyText(appData.links.classroomCode, `Class Code: ${appData.links.classroomCode}`, btn);
        }
      });
    });

    // Wire calendar, share, print
    $("btn-ics").addEventListener("click", downloadIcsFile);
    $("btn-native-share").addEventListener("click", sharePortal);
    $("btn-copy-portal-url").addEventListener("click", () =>
      copyText(getPortalUrl(), "Portal link copied!", $("btn-copy-portal-url"))
    );
    $("btn-print-flyer").addEventListener("click", () => window.print());

    initNotes();
    initInstallExperience();
    initOfflineAndSw();

    // Apply URL hash immediately before network fetch so deep links never flash Home
    const hash = (window.location.hash || "").replace("#", "");
    if (["home", "study", "help", "share"].includes(hash)) {
      switchTab(hash);
    }

    // Render fallback immediately so UI is instant, then load live data/study.json
    populateContent(FALLBACK_DATA);
    try {
      const res = await fetch("./data/study.json", { cache: "no-cache" });
      if (res.ok) {
        const json = await res.json();
        populateContent(json);
      }
    } catch (_err) {
      // Offline or file:// fallback already active
    }

    // Refresh live countdown every 30 seconds
    setInterval(updateLiveStatus, 30000);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
