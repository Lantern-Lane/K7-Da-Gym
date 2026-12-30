/**
 * K7 Da Gym — Model Town Branch Concept App
 * Vanilla ES module (no backend, no build step required).
 */

import { initBarbellScene } from "./scene.js";

/* --------------------------------------------------------------------------
   Business Config (honest facts only; confirm phone/WhatsApp with owner)
   -------------------------------------------------------------------------- */

export const CONFIG = {
  businessName: "K7 Da Gym",
  branch: "Model Town branch",
  address: "Model Town Club, near Gulati Chowk, opp. HDFC Bank",
  hoursLabel: "Daily, 6:00 AM – 9:00 PM",
  mapsQuery: "K7 Da Gym Model Town Club near Gulati Chowk opp HDFC Bank",
  // Fill in once confirmed with owner (digits with country code for WhatsApp, e.g. "9198XXXXXXXX").
  // While empty, both Call and WhatsApp buttons stay hidden automatically.
  phone: "",
  whatsapp: "",
};

const STORAGE_KEY = "k7_model_town_weekly_plan_v1";

export const DAYS = [
  { key: "mon", short: "Mon", full: "Monday", jsDay: 1 },
  { key: "tue", short: "Tue", full: "Tuesday", jsDay: 2 },
  { key: "wed", short: "Wed", full: "Wednesday", jsDay: 3 },
  { key: "thu", short: "Thu", full: "Thursday", jsDay: 4 },
  { key: "fri", short: "Fri", full: "Friday", jsDay: 5 },
  { key: "sat", short: "Sat", full: "Saturday", jsDay: 6 },
  { key: "sun", short: "Sun", full: "Sunday", jsDay: 0 },
];

export const FOCUS_OPTIONS = [
  "Push",
  "Pull",
  "Legs",
  "Upper body",
  "Lower body",
  "Cardio & core",
  "Rest day",
];

export const TIME_SLOTS = [
  "6–8 AM",
  "8–10 AM",
  "10 AM–1 PM",
  "4–6 PM",
  "6–9 PM",
];

/* --------------------------------------------------------------------------
   Pure Helpers (decoupled & unit-testable)
   -------------------------------------------------------------------------- */

export function sanitizeDigits(raw) {
  return String(raw || "").replace(/\D+/g, "");
}

export function buildDirectionsUrl(query) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function getDefaultWeekPlan() {
  return {
    mon: { focus: "Push", slot: "6–8 AM" },
    tue: { focus: "Pull", slot: "6–8 AM" },
    wed: { focus: "Rest day", slot: "6–9 PM" },
    thu: { focus: "Legs", slot: "6–8 AM" },
    fri: { focus: "Upper body", slot: "6–9 PM" },
    sat: { focus: "Cardio & core", slot: "8–10 AM" },
    sun: { focus: "Rest day", slot: "8–10 AM" },
  };
}

export function normalizeWeekPlan(candidate) {
  const base = getDefaultWeekPlan();
  if (!candidate || typeof candidate !== "object") return base;

  const out = {};
  for (const day of DAYS) {
    const entry = candidate[day.key];
    const focus =
      entry && FOCUS_OPTIONS.includes(entry.focus) ? entry.focus : base[day.key].focus;
    const slot =
      entry && TIME_SLOTS.includes(entry.slot) ? entry.slot : base[day.key].slot;
    out[day.key] = { focus, slot };
  }
  return out;
}

export function summarizeWeekPlan(plan) {
  let trainingDays = 0;
  let restDays = 0;
  for (const day of DAYS) {
    const focus = plan?.[day.key]?.focus;
    if (focus === "Rest day") restDays += 1;
    else trainingDays += 1;
  }
  return {
    trainingDays,
    restDays,
    label: `${trainingDays} training ${trainingDays === 1 ? "day" : "days"} · ${restDays} rest ${restDays === 1 ? "day" : "days"}`,
  };
}

export function getTodayDayKey(date = new Date()) {
  const jsDay = date.getDay();
  const match = DAYS.find((d) => d.jsDay === jsDay);
  return match ? match.key : "mon";
}

export function isWithinOpenHours(hour) {
  return hour >= 6 && hour < 21;
}

/* --------------------------------------------------------------------------
   Storage Helpers
   -------------------------------------------------------------------------- */

function loadWeekPlan() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultWeekPlan();
    return normalizeWeekPlan(JSON.parse(raw));
  } catch {
    return getDefaultWeekPlan();
  }
}

function saveWeekPlan(plan) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(plan));
  } catch {
    // Ignore storage errors in private browsing mode
  }
}

/* --------------------------------------------------------------------------
   DOM Initializers (guarded so module can also be imported in Node tests)
   -------------------------------------------------------------------------- */

function setupContactButtons() {
  const directionsUrl = buildDirectionsUrl(CONFIG.mapsQuery);
  document.querySelectorAll(".js-directions").forEach((el) => {
    el.setAttribute("href", directionsUrl);
  });

  const phoneDigits = sanitizeDigits(CONFIG.phone);
  const waDigits = sanitizeDigits(CONFIG.whatsapp);

  const callBtns = document.querySelectorAll(".js-call-btn");
  callBtns.forEach((btn) => {
    if (phoneDigits) {
      btn.setAttribute("href", `tel:${CONFIG.phone.trim()}`);
      btn.hidden = false;
    } else {
      btn.hidden = true;
    }
  });

  const waBtns = document.querySelectorAll(".js-whatsapp-btn");
  waBtns.forEach((btn) => {
    if (waDigits) {
      const msg = encodeURIComponent(
        `Hi K7 Da Gym (${CONFIG.branch}), I'd like to confirm membership rates and timings.`
      );
      btn.setAttribute("href", `https://wa.me/${waDigits}?text=${msg}`);
      btn.hidden = false;
    } else {
      btn.hidden = true;
    }
  });

  document.body.classList.toggle("has-sticky-whatsapp", Boolean(waDigits));

  const phoneNote = document.getElementById("visitPhoneNote");
  if (phoneNote) {
    if (phoneDigits) {
      phoneNote.textContent = CONFIG.phone;
    } else {
      phoneNote.textContent = "To be confirmed with owner";
    }
  }
}

function setupHeaderAndVisitActions() {
  const header = document.getElementById("siteHeader");
  const progressBar = document.getElementById("scrollProgress");
  const updateHeader = () => {
    const y = window.scrollY;
    if (header) header.classList.toggle("scrolled", y > 28);
    if (progressBar) {
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const ratio = Math.min(1, Math.max(0, y / maxScroll));
      progressBar.style.transform = `scaleX(${ratio.toFixed(4)})`;
    }
  };
  updateHeader();
  window.addEventListener("scroll", updateHeader, { passive: true });
  window.addEventListener("resize", updateHeader, { passive: true });

  document.querySelectorAll(".js-visit-today").forEach((link) => {
    link.addEventListener("click", (e) => {
      const target = document.getElementById("visit");
      if (!target) return;
      e.preventDefault();
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    });
  });
}

function setupHoursTimeline() {
  const needle = document.getElementById("hoursNeedle");
  const statusEl = document.getElementById("hoursStatusLabel");
  if (!needle) return;
  const now = new Date();
  const fracHour = now.getHours() + now.getMinutes() / 60;
  const pct = Math.min(100, Math.max(0, (fracHour / 24) * 100));
  needle.style.left = `${pct.toFixed(2)}%`;
  if (statusEl) {
    statusEl.textContent = isWithinOpenHours(now.getHours())
      ? "Open now · 6am–9pm"
      : "Closed now · Opens 6am";
  }
}

function setupTiltCards() {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  if (reduce || !finePointer) return;

  const maxTilt = 7.5;
  document.querySelectorAll("[data-tilt]").forEach((card) => {
    let raf = 0;

    card.addEventListener("pointermove", (e) => {
      const rect = card.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      const rx = (0.5 - py) * maxTilt * 2;
      const ry = (px - 0.5) * maxTilt * 2;

      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        card.style.setProperty("--gx", `${(px * 100).toFixed(1)}%`);
        card.style.setProperty("--gy", `${(py * 100).toFixed(1)}%`);
        card.style.transform = `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-2px)`;
      });
    });

    card.addEventListener("pointerleave", () => {
      if (raf) cancelAnimationFrame(raf);
      card.style.transform = "";
    });
  });
}

function setupWorkoutPlanner() {
  const dayTabsEl = document.getElementById("dayTabs");
  const indicatorEl = document.getElementById("dayTabIndicator");
  const focusOptionsEl = document.getElementById("focusOptions");
  const slotOptionsEl = document.getElementById("slotOptions");
  const dayPanelEl = document.getElementById("dayPanel");
  const dayPanelKicker = document.getElementById("dayPanelKicker");
  const dayPanelTitle = document.getElementById("dayPanelTitle");
  const plannerSummary = document.getElementById("plannerSummary");
  const plannerMeterFill = document.getElementById("plannerMeterFill");
  const plannerNote = document.getElementById("plannerNote");
  const weekStripEl = document.getElementById("weekStrip");

  if (!dayTabsEl || !focusOptionsEl || !slotOptionsEl || !weekStripEl) return;

  let plan = loadWeekPlan();
  const todayKey = getTodayDayKey();
  let selectedDayKey = todayKey;

  const renderAll = (animateSwitch = false) => {
    const summary = summarizeWeekPlan(plan);
    if (plannerSummary) plannerSummary.textContent = summary.label;
    if (plannerMeterFill) {
      plannerMeterFill.style.width = `${((summary.trainingDays / 7) * 100).toFixed(1)}%`;
    }

    const activeIdx = Math.max(0, DAYS.findIndex((d) => d.key === selectedDayKey));
    if (indicatorEl) {
      indicatorEl.style.transform = `translateX(${activeIdx * 100}%)`;
    }

    // Day Tabs
    dayTabsEl.innerHTML = "";
    for (const day of DAYS) {
      const entry = plan[day.key];
      const isSelected = day.key === selectedDayKey;
      const isRest = entry.focus === "Rest day";
      const isToday = day.key === todayKey;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "day-tab";
      if (isRest) btn.classList.add("is-rest");
      if (isToday) btn.classList.add("is-today");
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(isSelected));
      btn.setAttribute("aria-controls", "dayPanel");
      btn.dataset.day = day.key;

      const code = document.createElement("span");
      code.className = "day-tab-code";
      code.textContent = day.short;

      const sub = document.createElement("span");
      sub.className = "day-tab-sub";
      sub.textContent = isRest ? "Rest" : entry.focus.split(" ")[0];

      btn.append(code, sub);
      btn.addEventListener("click", () => {
        if (selectedDayKey === day.key) return;
        selectedDayKey = day.key;
        renderAll(true);
      });
      dayTabsEl.appendChild(btn);
    }

    // Selected Day Panel
    const currentDay = DAYS.find((d) => d.key === selectedDayKey) || DAYS[0];
    const currentEntry = plan[currentDay.key];
    const isRestDay = currentEntry.focus === "Rest day";

    if (animateSwitch && dayPanelEl) {
      dayPanelEl.classList.add("is-switching");
      window.setTimeout(() => dayPanelEl.classList.remove("is-switching"), 150);
    }

    if (dayPanelKicker) {
      dayPanelKicker.textContent =
        currentDay.key === todayKey ? "Today's plan" : "Selected day";
    }
    if (dayPanelTitle) {
      dayPanelTitle.textContent = currentDay.full;
    }

    // Focus Radio Buttons
    focusOptionsEl.innerHTML = "";
    for (const focus of FOCUS_OPTIONS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "seg-btn";
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", String(currentEntry.focus === focus));
      btn.textContent = focus;
      btn.addEventListener("click", () => {
        plan = {
          ...plan,
          [currentDay.key]: { ...plan[currentDay.key], focus },
        };
        saveWeekPlan(plan);
        renderAll(false);
      });
      focusOptionsEl.appendChild(btn);
    }

    // Visit Window Radio Buttons (within 6am–9pm daily hours)
    slotOptionsEl.innerHTML = "";
    for (const slot of TIME_SLOTS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "seg-btn";
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", String(!isRestDay && currentEntry.slot === slot));
      btn.disabled = isRestDay;
      btn.textContent = slot;
      btn.addEventListener("click", () => {
        if (isRestDay) return;
        plan = {
          ...plan,
          [currentDay.key]: { ...plan[currentDay.key], slot },
        };
        saveWeekPlan(plan);
        renderAll(false);
      });
      slotOptionsEl.appendChild(btn);
    }

    if (plannerNote) {
      if (isRestDay) {
        plannerNote.textContent = `${currentDay.full} is marked as a rest day. Your week saves automatically on this device.`;
      } else {
        plannerNote.textContent = `${currentDay.full}: ${currentEntry.focus} between ${currentEntry.slot}. K7 Da Gym is open daily 6am–9pm.`;
      }
    }

    // Saved Weekly Overview Strip
    weekStripEl.innerHTML = "";
    for (const day of DAYS) {
      const entry = plan[day.key];
      const cell = document.createElement("div");
      cell.className = "week-cell";
      if (day.key === selectedDayKey) cell.classList.add("is-selected");
      if (entry.focus === "Rest day") cell.classList.add("is-rest");

      const dEl = document.createElement("span");
      dEl.className = "week-cell-day";
      dEl.textContent = day.key === todayKey ? `${day.short} · Today` : day.short;

      const fEl = document.createElement("span");
      fEl.className = "week-cell-focus";
      fEl.textContent = entry.focus;

      const tEl = document.createElement("span");
      tEl.className = "week-cell-time";
      tEl.textContent = entry.focus === "Rest day" ? "Recovery" : entry.slot;

      cell.append(dEl, fEl, tEl);
      weekStripEl.appendChild(cell);
    }
  };

  renderAll(false);
}

function setupScrollAnimations(sceneCtrl) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const hero = document.getElementById("hero");
  const reveals = Array.from(document.querySelectorAll(".reveal"));

  if (reduce) {
    reveals.forEach((el) => el.classList.add("is-visible"));
    return;
  }

  document.documentElement.classList.add("js-anim");

  const hasGsap = typeof window.gsap !== "undefined" && typeof window.ScrollTrigger !== "undefined";
  if (hasGsap) {
    window.gsap.registerPlugin(window.ScrollTrigger);

    // Choreographed hero editorial arrival synchronized with 3D barbell assembly
    const tl = window.gsap.timeline({ defaults: { ease: "power3.out" } });
    tl.from("#heroRule", { scaleX: 0, duration: 0.65 }, 0.08)
      .from(".title-line", { yPercent: 108, duration: 0.85 }, 0.16)
      .from(".hero-stagger", { y: 18, opacity: 0, duration: 0.72, stagger: 0.09 }, 0.28);

    // Drive 3D exploded barbell directly from hero scroll progress
    if (hero && sceneCtrl) {
      window.ScrollTrigger.create({
        trigger: hero,
        start: "top top",
        end: "bottom top",
        scrub: 0.4,
        onUpdate: (self) => {
          sceneCtrl.setScrollProgress(self.progress);
        },
      });
    }

    // Subtle parallax lift on landmark card
    const landmarkCard = document.querySelector(".landmark-card");
    if (landmarkCard) {
      window.gsap.fromTo(
        landmarkCard,
        { y: 20 },
        {
          y: -14,
          ease: "none",
          scrollTrigger: {
            trigger: "#visit",
            start: "top bottom",
            end: "bottom top",
            scrub: 0.6,
          },
        }
      );
    }

    // Crisp scroll reveals
    reveals.forEach((el) => {
      window.ScrollTrigger.create({
        trigger: el,
        start: "top 88%",
        once: true,
        onEnter: () => el.classList.add("is-visible"),
      });
    });
    return;
  }

  // Fallback without GSAP
  const revealObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          revealObserver.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.1 }
  );
  reveals.forEach((el) => revealObserver.observe(el));

  if (hero && sceneCtrl) {
    const onScroll = () => {
      const h = Math.max(1, hero.offsetHeight);
      const progress = Math.min(1, Math.max(0, window.scrollY / h));
      sceneCtrl.setScrollProgress(progress);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }
}

/* --------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------- */

function boot() {
  setupContactButtons();
  setupHeaderAndVisitActions();
  setupHoursTimeline();
  setupTiltCards();
  setupWorkoutPlanner();

  const canvasWrap = document.getElementById("canvasWrap");
  const heroFallback = document.getElementById("heroFallback");
  let sceneCtrl = null;
  try {
    sceneCtrl = initBarbellScene(canvasWrap, heroFallback);
  } catch {
    if (canvasWrap) canvasWrap.style.display = "none";
    if (heroFallback) heroFallback.hidden = false;
  }

  setupScrollAnimations(sceneCtrl);

  // Subtle honest local open-hours note in Visit section
  const hoursEl = document.getElementById("visitHoursText");
  if (hoursEl) {
    const nowHour = new Date().getHours();
    hoursEl.textContent = isWithinOpenHours(nowHour)
      ? `${CONFIG.hoursLabel} · Open now`
      : `${CONFIG.hoursLabel} · Closed now`;
  }
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
}
