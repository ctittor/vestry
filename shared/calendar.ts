// Parish calendar helpers shared by the browser and tests. Dates are ISO YYYY-MM-DD strings in UTC arithmetic.
export type CalendarEvent = {
  id: string;
  kind: string;
  title: string;
  starts_on: string;
  ends_on?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  recurrence: "none" | "daily" | "weekly" | "monthly" | "yearly";
  weekdays?: number[];
  repeat_until?: string | null;
  [key: string]: unknown;
};
export type Occurrence = { date: string; event: CalendarEvent; generated?: boolean };
export type Feast = { date: string; title: string; rank: "solemnity" | "feast" | "memorial" | "season"; note?: string };

export const kindLabels: Record<string, string> = {
  feast: "Feast",
  mass: "Holy Mass",
  important_day: "Important day",
  celebration: "Celebration",
  function: "Function",
  meeting: "Meeting",
  other: "Other",
};
const DAY = 86400000;
export const toDate = (iso: string) => new Date(iso + "T00:00:00Z");
export const iso = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (isoDate: string, days: number) => iso(new Date(toDate(isoDate).getTime() + days * DAY));
export const weekday = (isoDate: string) => toDate(isoDate).getUTCDay();
const diffDays = (a: string, b: string) => Math.round((toDate(b).getTime() - toDate(a).getTime()) / DAY);

/** Gregorian Easter Sunday (Meeus/Jones/Butcher algorithm). */
export function easter(year: number) {
  const a = year % 19,
    b = Math.floor(year / 100),
    c = year % 100,
    d = Math.floor(b / 4),
    e = b % 4,
    f = Math.floor((b + 8) / 25),
    g = Math.floor((b - f + 1) / 3),
    h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4),
    k = c % 4,
    l = (32 + 2 * e + 2 * i - h - k) % 7,
    m = Math.floor((a + 11 * h + 22 * l) / 451),
    month = Math.floor((h + l - 7 * m + 114) / 31),
    day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Principal celebrations of the General Roman Calendar plus widely kept Indian observances.
 * Local conferences may transfer some days (for example Epiphany or Ascension to Sunday); parishes can hide
 * this calendar and enter their own approved dates instead.
 */
export function liturgicalFeasts(year: number): Feast[] {
  const e = easter(year);
  const out: Feast[] = [];
  const add = (date: string, title: string, rank: Feast["rank"], note?: string) => out.push({ date, title, rank, note });
  const ymd = (m: number, d: number) => `${year}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const holyWeekStart = addDays(e, -7);
  const easterOctaveEnd = addDays(e, 7);
  const inHolyWeekOrOctave = (d: string) => d >= holyWeekStart && d <= easterOctaveEnd;
  // Moveable celebrations.
  add(addDays(e, -46), "Ash Wednesday", "season", "Beginning of Lent");
  add(addDays(e, -7), "Palm Sunday of the Passion of the Lord", "solemnity");
  add(addDays(e, -3), "Holy Thursday (Maundy Thursday)", "solemnity");
  add(addDays(e, -2), "Good Friday of the Passion of the Lord", "solemnity");
  add(addDays(e, -1), "Holy Saturday — Easter Vigil", "solemnity");
  add(e, "Easter Sunday of the Resurrection of the Lord", "solemnity");
  add(addDays(e, 7), "Divine Mercy Sunday", "feast");
  add(addDays(e, 39), "Ascension of the Lord", "solemnity", "Transferred to Sunday in some regions");
  add(addDays(e, 49), "Pentecost Sunday", "solemnity");
  add(addDays(e, 56), "Most Holy Trinity", "solemnity");
  add(addDays(e, 60), "Most Holy Body and Blood of Christ (Corpus Christi)", "solemnity", "Transferred to Sunday in some regions");
  add(addDays(e, 68), "Most Sacred Heart of Jesus", "solemnity");
  add(addDays(e, 69), "Immaculate Heart of the Blessed Virgin Mary", "memorial");
  // Advent: the First Sunday falls between 27 November and 3 December.
  const christmas = ymd(12, 25);
  const advent1 = addDays(christmas, -((weekday(christmas) || 7) + 21));
  add(addDays(advent1, -7), "Our Lord Jesus Christ, King of the Universe", "solemnity");
  ["First", "Second", "Third", "Fourth"].forEach((n, i) => add(addDays(advent1, i * 7), `${n} Sunday of Advent`, "season"));
  // Holy Family: Sunday within the Christmas octave, otherwise 30 December.
  const holyFamily = [26, 27, 28, 29, 30, 31].map((d) => ymd(12, d)).find((d) => weekday(d) === 0) || ymd(12, 30);
  add(holyFamily, "The Holy Family of Jesus, Mary and Joseph", "feast");
  const epiphany = ymd(1, 6);
  add(addDays(epiphany, 7 - weekday(epiphany) || 7), "Baptism of the Lord", "feast");
  // Fixed dates with the standard transfers for Holy Week / Advent Sundays.
  const stJoseph = ymd(3, 19);
  add(
    stJoseph >= holyWeekStart && stJoseph <= e ? addDays(holyWeekStart, -1) : weekday(stJoseph) === 0 && stJoseph < e ? addDays(stJoseph, 1) : stJoseph,
    "St Joseph, Spouse of the Blessed Virgin Mary",
    "solemnity",
  );
  const annunciation = ymd(3, 25);
  add(
    inHolyWeekOrOctave(annunciation) ? addDays(easterOctaveEnd, 1) : weekday(annunciation) === 0 && annunciation < e ? addDays(annunciation, 1) : annunciation,
    "Annunciation of the Lord",
    "solemnity",
  );
  const immaculate = ymd(12, 8);
  add(weekday(immaculate) === 0 ? addDays(immaculate, 1) : immaculate, "Immaculate Conception of the Blessed Virgin Mary", "solemnity");
  for (const [m, d, title, rank, note] of [
    [1, 1, "Mary, the Holy Mother of God", "solemnity"],
    [1, 6, "Epiphany of the Lord", "solemnity", "Transferred to Sunday in some regions"],
    [2, 2, "Presentation of the Lord", "feast"],
    [2, 11, "Our Lady of Lourdes", "memorial"],
    [6, 24, "Nativity of St John the Baptist", "solemnity"],
    [6, 29, "Sts Peter and Paul, Apostles", "solemnity"],
    [7, 3, "St Thomas the Apostle (Dukrana)", "feast", "Solemnity for the Syro-Malabar Church"],
    [7, 28, "St Alphonsa of the Immaculate Conception", "memorial", "Kept in India"],
    [8, 6, "Transfiguration of the Lord", "feast"],
    [8, 15, "Assumption of the Blessed Virgin Mary", "solemnity"],
    [9, 5, "St Teresa of Kolkata", "memorial", "Kept in India"],
    [9, 8, "Nativity of the Blessed Virgin Mary", "feast"],
    [9, 14, "Exaltation of the Holy Cross", "feast"],
    [10, 1, "St Thérèse of the Child Jesus", "memorial"],
    [10, 7, "Our Lady of the Rosary", "memorial"],
    [11, 1, "All Saints", "solemnity"],
    [11, 2, "Commemoration of All the Faithful Departed (All Souls)", "feast"],
    [12, 3, "St Francis Xavier", "memorial"],
    [12, 25, "Nativity of the Lord (Christmas)", "solemnity"],
    [12, 26, "St Stephen, the First Martyr", "feast"],
  ] as [number, number, string, Feast["rank"], string?][])
    add(ymd(m, d), title, rank, note);
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Expands recurring parish events into dated occurrences within [from, to]. */
export function expandEvents(events: CalendarEvent[], from: string, to: string, cap = 3000): Occurrence[] {
  const out: Occurrence[] = [];
  for (const ev of events) {
    const span = ev.ends_on ? Math.max(0, diffDays(ev.starts_on, ev.ends_on)) : 0;
    const until = ev.repeat_until && ev.repeat_until < to ? ev.repeat_until : to;
    const push = (start: string) => {
      for (let i = 0; i <= span; i++) {
        const d = addDays(start, i);
        if (d >= from && d <= to && out.length < cap) out.push({ date: d, event: ev });
      }
    };
    const startScan = addDays(from, -span) > ev.starts_on ? addDays(from, -span) : ev.starts_on;
    if (ev.recurrence === "none") push(ev.starts_on);
    else if (ev.recurrence === "daily" || ev.recurrence === "weekly") {
      const days = ev.recurrence === "weekly" ? (ev.weekdays?.length ? ev.weekdays : [weekday(ev.starts_on)]) : null;
      for (let d = startScan; d <= until && out.length < cap; d = addDays(d, 1))
        if (!days || days.includes(weekday(d))) push(d);
    } else {
      const s = toDate(ev.starts_on);
      for (let n = 0; n < 2400 && out.length < cap; n++) {
        const y = s.getUTCFullYear() + (ev.recurrence === "yearly" ? n : Math.floor((s.getUTCMonth() + n) / 12));
        const m = ev.recurrence === "yearly" ? s.getUTCMonth() : (s.getUTCMonth() + n) % 12;
        const candidate = new Date(Date.UTC(y, m, s.getUTCDate()));
        if (candidate.getUTCMonth() !== m) continue; // skip 31st / 29 Feb in short months
        const d = iso(candidate);
        if (d > until) break;
        if (addDays(d, span) >= from) push(d);
      }
    }
  }
  return out.sort(
    (a, b) => a.date.localeCompare(b.date) || String(a.event.start_time || "").localeCompare(String(b.event.start_time || "")),
  );
}
export const formatTime = (t?: string | null) => {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
export const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
