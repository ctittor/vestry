#!/usr/bin/env python3
"""Build data/directory/*.json (the real church directory) from the research notes in data/directory/sources.

Run:  python3 tools/build-directory.py
The JSON files are what `npm run db:seed:directory` loads. Every value comes from the public source named in the
file; values the sources do not publish are left empty, except where noted as a placeholder (dummy) in `dummy`.
"""
import json, re, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "directory", "sources")
OUT = os.path.join(ROOT, "data", "directory")
FETCHED = "2026-12-08"

DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]


def person(raw):
    """'PULIKOTTIL JAISON' (family name first, as the archdiocese lists it) -> 'Jaison Pulikottil'."""
    raw = re.sub(r"\s+", " ", raw.strip())
    if not raw or raw == "-":
        return ""
    suffix = ""
    m = re.search(r"\s*(\((?:Jr|Sr)\.?\)|\(.*?\))$", raw)
    if m:
        suffix = " " + m.group(1)
        raw = raw[: m.start()].strip()
    parts = raw.split(" ")
    if len(parts) == 1:
        return parts[0].title() + suffix
    family, given = parts[0], parts[1:]
    return (" ".join(given) + " " + family).title().replace("'S", "'s") + suffix


def time24(t):
    t = t.strip().lower().replace(".", ":").replace(";", ":").replace(" ", "")
    m = re.match(r"^(\d{1,2})(?::(\d{2}))?(am|pm)?$", t)
    if not m:
        return None
    h, mi, ap = int(m.group(1)), int(m.group(2) or 0), m.group(3)
    if ap == "pm" and h < 12:
        h += 12
    if ap == "am" and h == 12:
        h = 0
    if not ap and h < 5:  # "07:30" without am/pm in these listings is morning; a bare 1-4 is afternoon
        h += 12
    if h > 23 or mi > 59:
        return None
    return f"{h:02d}:{mi:02d}"


def day_range(label):
    label = label.strip()
    if "-" in label:
        a, b = [x.strip() for x in label.split("-", 1)]
        if a in DAYS and b in DAYS:
            i, j = DAYS.index(a), DAYS.index(b)
            return list(range(i, j + 1))
    return [DAYS.index(label)] if label in DAYS else []


def masses(spec):
    """'Sunday: 06:30am, 10:00am / Monday-Saturday: 6:30 AM' -> [{time, weekdays, note}] grouped by time+note."""
    out = {}
    if not spec or spec == "-":
        return []
    for seg in spec.split(" / "):
        if ":" not in seg:
            continue
        label, times = seg.split(":", 1)
        days = day_range(label)
        if not days:
            continue
        # notes in brackets apply to the time they follow
        for part in re.findall(r"[^,()]+(?:\([^)]*\))?", times):
            part = part.strip()
            if not part:
                continue
            note = ""
            nm = re.search(r"\(([^)]*)\)", part)
            if nm:
                note = nm.group(1).strip()
                part = part[: nm.start()].strip()
            if part.lower().startswith("also "):
                part = part[5:]
            t = time24(part)
            if not t:
                continue
            key = (t, note)
            out.setdefault(key, set()).update(days)
    return [
        {"time": t, "weekdays": sorted(d), "note": n}
        for (t, n), d in sorted(out.items(), key=lambda kv: (min(kv[1]), kv[0][0]))
    ]


# Titular feast from the church's dedication. These are the patrons' days in the liturgical calendar; a parish
# often keeps its festival on the nearest Sunday, so the seed marks the date as "liturgical day of the patron".
PATRONS = [
    (r"assumption", ("08-15", "Assumption of Our Lady")),
    (r"nativity|infant mary|ettunombu", ("09-08", "Nativity of Our Lady")),
    (r"lourd", ("02-11", "Our Lady of Lourdes")),
    (r"dolours|sorrows", ("09-15", "Our Lady of Sorrows (Dolours)")),
    (r"carmel|karmala", ("07-16", "Our Lady of Mount Carmel")),
    (r"rosary|jepamala", ("10-07", "Our Lady of the Rosary")),
    (r"fath?ima", ("05-13", "Our Lady of Fatima")),
    (r"immaculate|vimala", ("12-08", "Immaculate Conception")),
    (r"perpetual|nithya sahaya|p\. help", ("06-27", "Our Lady of Perpetual Help")),
    (r"arogya|good health|velankanni", ("09-08", "Our Lady of Good Health")),
    (r"annunciation", ("03-25", "Annunciation of the Lord")),
    (r"visitation", ("05-31", "Visitation of Our Lady")),
    (r"deva ?matha|daiva ?matha|mother of god", ("01-01", "Mary, Mother of God")),
    (r"holy cross|sleeba", ("09-14", "Exaltation of the Holy Cross")),
    (r"francis xavier|xavier", ("12-03", "St. Francis Xavier")),
    (r"francis assisi|assisi", ("10-04", "St. Francis of Assisi")),
    (r"john nep", ("05-16", "St. John Nepomucene")),
    (r"john the baptist|baptist", ("06-24", "Birth of St. John the Baptist")),
    (r"little flower|lisieux|therese", ("10-01", "St. Thérèse of Lisieux (Little Flower)")),
    (r"theresa|teresa of avila|avila", ("10-15", "St. Teresa of Ávila")),
    (r"alphonsa", ("07-28", "St. Alphonsa")),
    (r"mariam thres", ("06-08", "St. Mariam Thresia")),
    (r"euphras|euprasia", ("08-29", "St. Euphrasia")),
    (r"stanislaus", ("11-13", "St. Stanislaus Kostka")),
    (r"ephrem", ("06-09", "St. Ephrem")),
    (r"augustine", ("08-28", "St. Augustine")),
    (r"jude", ("10-28", "Sts. Simon and Jude")),
    (r"sebastian", ("01-20", "St. Sebastian")),
    (r"antony|anthony", ("06-13", "St. Antony of Padua")),
    (r"george|geevarghese", ("04-23", "St. George")),
    (r"joseph", ("03-19", "St. Joseph")),
    (r"thomas|thoma", ("07-03", "St. Thomas the Apostle (Dukhrana)")),
    (r"st\.? ?peter|peter and paul", ("06-29", "Sts. Peter and Paul")),
    (r"st\.? ?paul", ("06-29", "Sts. Peter and Paul")),
    (r"james", ("07-25", "St. James the Apostle")),
    (r"mathew|matthew", ("09-21", "St. Matthew")),
    (r"raphael|michael|gabriel", ("09-29", "Sts. Michael, Gabriel and Raphael")),
    (r"lawrence", ("08-10", "St. Lawrence")),
    (r"martin", ("11-03", "St. Martin de Porres")),
    (r"\banna\b|\banne\b", ("07-26", "Sts. Joachim and Anne")),
    (r"dominic", ("08-08", "St. Dominic")),
    (r"pius", ("08-21", "St. Pius X")),
    (r"ignatius", ("07-31", "St. Ignatius of Loyola")),
    (r"rock|rocky|roch", ("08-16", "St. Roch")),
    (r"rita", ("05-22", "St. Rita of Cascia")),
    (r"patrick", ("03-17", "St. Patrick")),
    (r"mary|marth mariam|mariam|our lady|matha", ("09-08", "Nativity of Our Lady")),
]


def patron(name):
    n = name.lower()
    for pat, val in PATRONS:
        if re.search(pat, n):
            return {"date": val[0], "title": val[1]}
    return None


def code(prefix, n):
    return f"{prefix}-{n}"


def slug(s):
    return re.sub(r"[^A-Z0-9]+", "", s.upper())[:10] or "X"


# ---------------------------------------------------------------- Thrissur (complete from the official site)
def thrissur():
    details = {}
    for line in open(os.path.join(SRC, "tcr_parish_details.txt"), encoding="utf-8"):
        if line.startswith("#") or "|" not in line:
            continue
        pid, rest = line.split("|", 1)
        d = {}
        for kv in rest.strip().split("; "):
            if "=" in kv:
                k, v = kv.split("=", 1)
                d[k.strip()] = v.strip()
        details[int(pid)] = d
    foranes, parishes = [], []
    cur = None
    for fn in ("tcr_foranes_part1.txt", "tcr_foranes_part2.txt"):
        for line in open(os.path.join(SRC, fn), encoding="utf-8"):
            line = line.rstrip("\n")
            m = re.match(r"^## (.+?) \(forane (\d+)\) - (.+?); forane vicar (.+?)(?:; est (\d+))?$", line)
            if m:
                cur = {
                    "code": "TCR-F" + m.group(2).zfill(2),
                    "name": m.group(1) + " Forane",
                    "church": m.group(3),
                    "vicar": person(m.group(4)),
                    "source_id": int(m.group(2)),
                }
                foranes.append(cur)
                continue
            if line.startswith("#") or "|" not in line:
                continue
            name, place, vicar, phone, pid = [x.strip() for x in line.split("|")]
            pid = int(pid)
            d = details.get(pid, {})
            pin = re.sub(r"\D", "", d.get("pin", ""))
            pin = f"{pin[:3]} {pin[3:]}" if len(pin) == 6 and pin.startswith("6") else ""
            est = d.get("est", "-")
            est = "" if est in ("-", "0") else ("AD " + est if len(est) < 4 else est)
            asst = [person(a) for a in re.split(r",\s*", d.get("asst", "-").replace("Fr. ", "")) if a and a != "-"]
            p = {
                "code": code("TCR", pid),
                "name": name,
                "place": place,
                "forane": cur["code"],
                "vicar": person(vicar),
                "assistants": asst,
                "phone": phone if phone not in ("-", "") else "",
                "email": "" if d.get("email", "-") == "-" else d["email"],
                "website": "" if d.get("web", "-") == "-" else d["web"],
                "address": ", ".join(x for x in [place, "Thrissur", "Kerala " + pin if pin else "Kerala"] if x),
                "established": est,
                "families": int(d["families"]) if d.get("families", "-").isdigit() and d["families"] != "0" else None,
                "units": int(d["units"]) if d.get("units", "-").isdigit() and d["units"] != "0" else None,
                "masses": masses(d.get("mass", "")),
                "feast": patron(name),
                "source": f"https://trichurarchdiocese.org/parish/{pid}",
                "forane_church": False,
                "filial": False,
                "dummy": [],
            }
            if not p["masses"]:
                p["dummy"].append("masses")
            parishes.append(p)
    # mark each forane's head church
    for f in foranes:
        heads = [p for p in parishes if p["forane"] == f["code"] and re.search(r"forane|cathedral|basilica", p["name"], re.I)]
        if heads:
            heads[0]["forane_church"] = True
            f["head"] = heads[0]["code"]
    return {
        "archdiocese": {
            "code": "TCR",
            "name": "Archeparchy of Thrissur",
            "short_name": "Thrissur",
            "kind": "archeparchy",
            "rite": "syro_malabar",
            "province": "Thrissur (Syro-Malabar ecclesiastical province); suffragans: Irinjalakuda, Palghat, Ramanathapuram",
            "see_city": "Thrissur, Kerala",
            "cathedral": "Our Lady of Lourdes Metropolitan Cathedral, Thrissur (co-cathedral: Basilica of Our Lady of Dolours)",
            "head_title": "Metropolitan Archbishop",
            "head_name": "Mar Andrews Thazhath",
            "auxiliaries": "Mar Tony Neelankavil (Auxiliary Bishop); Mar Jacob Thoomkuzhy (Archbishop Emeritus); Vicars General: Msgr. Jose Vallooran, Msgr. Jose Konikkara",
            "established": "1887-05-20",
            "address": "Archbishop's House, P.B. No. 706, Thrissur, Kerala 680 005",
            "phone": "0487 2333325, 0487 2338203",
            "email": "curiatcr@gmail.com",
            "website": "https://www.trichurarchdiocese.org",
            "source": f"Official directory, trichurarchdiocese.org (foranes, parishes, vicars, Mass timings), fetched {FETCHED}",
            "notes": "Real directory data. Member, family and sacramental records remain synthetic.",
        },
        "foranes": foranes,
        "parishes": parishes,
    }


# ---------------------------------------------------------------- Irinjalakuda (parish list + forane vicars)
IJK_FORANES = [
    ("01", "Irinjalakuda", "Dr. Lazar Kuttikadan", "St. Thomas' Cathedral Church", "Irinjalakuda 680 121", r"^Irinjalakuda, St\. Thomas Cathedral"),
    ("02", "Ambazhakad", "Jose Aricatt", "St. Thomas' Forane Church", "Ambazhakad, Palayamparambu 680 741", r"^Ambazhakad"),
    ("03", "Chalakudy", "Varghese Pathadan", "St. Mary's Forane Church", "Chalakudy 680 307", r"^Chalakudy, Nativity"),
    ("04", "Edathiruthy", "Joy Paliakkara", "Our Lady of Carmel Forane Church", "Edathiruthy 680 703", r"^Edathiruthy Forane"),
    ("05", "Kalparambu", "Pauly Kannookadan (Jr.)", "Our Lady of Rosary Forane Church", "Kalparambu, Aripalam 680 688", r"^Kalparambu"),
    ("06", "Kodakara", "Jaison Karippai", "St. Joseph's Forane Church", "Kodakara 680 684", r"^Kodakara Forane"),
    ("07", "Kuttikad", "Liju Paul Parambath", "St. Sebastian's Forane Church", "Kuttikad 680 721", r"^Kuttikad"),
    ("08", "Mala", "Dr. Joji Palamattath", "St. Stanislaus' Forane Church", "Mala 680 732", r"^Mala, St\. Stanislaus"),
    ("09", "Parappukara", "Raphael Panjikaran", "St. John Nepomucene's Forane Church", "Parappukara 680 310", r"^Parappukara"),
    ("10", "Puthenchira", "Binoy Pozholiparambil", "St. Mary's Forane Church", "Puthenchira East 680 682", r"^Puthenchira, Nativity"),
]
# Details published on the eparchy's parish pages that were read during research.
IJK_EXTRA = {
    r"^Chalakudy, Nativity": {"established": "AD 600", "phone": "0480 2701614", "email": "fr.vicar@marianpilgrimcentre.com",
                              "website": "www.marianpilgrimcentre.com", "assistants": ["Jibin Nayathodan", "Dixon Kanjookaran"], "pin": "680 307",
                              "source": "https://irinjalakudadiocese.com/parish/chalakudy-st-marys-forane-church/"},
    r"^Ambazhakad": {"phone": "85470 58660", "families": 1100, "pin": "680 741",
                     "source": "https://www.irinjalakudadiocese.com/parishes/ambazhakad-st-thomas-forane-church"},
    r"^Irinjalakuda West": {"vicar": "Varghese Konthuruthy",
                            "source": "https://irinjalakudadiocese.com/parish/irinjalakuda-west-our-lady-of-dolours-church/"},
}


def split_name(full):
    """'Aloor East (Filial Church), St. Mary's Church' -> place, church, filial"""
    filial = "(Filial Church)" in full or "(Mission Station)" in full
    if "," in full:
        place, church = full.split(",", 1)
    else:
        place, church = full, full
    place = re.sub(r"\s*\((Filial Church|Mission Station|Quasi)\)", "", place).strip()
    place = re.sub(r"\s+Forane.*$", "", place).strip()
    return place, church.strip(), filial


def irinjalakuda():
    foranes = [
        {"code": "IJK-F" + n, "name": f"{name} Forane", "church": church, "vicar": vicar, "address": addr}
        for n, name, vicar, church, addr, _ in IJK_FORANES
    ]
    parishes = []
    i = 0
    for line in open(os.path.join(SRC, "ijk_parishes.txt"), encoding="utf-8"):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        i += 1
        place, church, filial = split_name(line)
        p = {
            "code": code("IJK", str(i).zfill(3)), "name": line, "place": place, "forane": None, "vicar": "", "assistants": [],
            "phone": "", "email": "", "website": "", "address": f"{place}, Thrissur, Kerala", "established": "",
            "families": None, "units": None, "masses": [], "feast": patron(church),
            "source": "https://www.irinjalakudadiocese.com/parishes", "forane_church": False, "filial": filial, "dummy": [],
        }
        for n, name, vicar, fchurch, addr, pat in IJK_FORANES:
            if re.search(pat, line):
                p["forane"], p["vicar"], p["forane_church"] = "IJK-F" + n, vicar, True
                p["address"] = addr.replace(" 680", ", Thrissur, Kerala 680")
        for pat, extra in IJK_EXTRA.items():
            if re.search(pat, line):
                pin = extra.get("pin")
                for k, v in extra.items():
                    if k != "pin":
                        p[k] = v
                if pin and pin not in p["address"]:
                    p["address"] = f"{place}, Thrissur, Kerala {pin}"
        if not p["masses"]:
            p["dummy"].append("masses")
        if not p["forane"]:
            p["dummy"].append("forane")
        parishes.append(p)
    for f in foranes:
        heads = [p for p in parishes if p["forane"] == f["code"]]
        if heads:
            f["head"] = heads[0]["code"]
    return {
        "archdiocese": {
            "code": "IJK", "name": "Eparchy of Irinjalakuda", "short_name": "Irinjalakuda", "kind": "eparchy", "rite": "syro_malabar",
            "province": "Suffragan of the Archeparchy of Thrissur", "see_city": "Irinjalakuda, Thrissur, Kerala",
            "cathedral": "St. Thomas Cathedral, Irinjalakuda", "head_title": "Bishop", "head_name": "Mar Pauly Kannookadan",
            "auxiliaries": "", "established": "1978-06-22",
            "address": "Bishop's House, P.B. No. 59, Irinjalakuda, Thrissur, Kerala 680 121",
            "phone": "0480 2826820, 0480 2826830", "email": "ijkbph@gmail.com", "website": "https://www.irinjalakudadiocese.com",
            "source": f"Official site irinjalakudadiocese.com (parish list, forane vicars), fetched {FETCHED}",
            "notes": "Parish names and forane vicars are real. The eparchy's site does not publish each parish's forane, vicar or Mass timings in a readable list, so those are left for the parishes to complete; placeholder Mass timings are marked [Dummy].",
        },
        "foranes": foranes,
        "parishes": parishes,
    }


# ---------------------------------------------------------------- Ernakulam-Angamaly (parish list + forane vicars)
EAM_FORANES = [
    ("Angamaly", "Lukose Kunnathoor", "St. George's Basilica, Angamaly", r"^Angamaly$"),
    ("Cherthala", "Joshy Vezhaparambil", "St. Mary's Forane Church, Cherthala", r"^Cherthala$"),
    ("Edappally", "Jacob Puthussery", "St. George's Forane Church, Edappally", r"^Edappally$"),
    ("Ernakulam", "Thomas (Binu) Mangattu (Administrator)", "St. Mary's Cathedral Basilica, Ernakulam", r"^Ernakulam$"),
    ("Kanjoor", "Joy Kannampuzha", "St. Mary's Forane Church, Kanjoor", r"^Kanjoor$"),
    ("Karukutty", "Mathew Konattukuzhy", "Karukutty Forane Church", r"^Karukutty$"),
    ("Kizhakkambalam", "Francis Arickal", "Kizhakkambalam Forane Church", r"^Kizhakkambalam$"),
    ("Koratty", "Johnson Kakkattu", "St. Mary's Forane Church, Koratty", r"^Koratty$"),
    ("Manjapra", "Varghese Pottackal", "Manjapra Forane Church", r"^Manjapra$"),
    ("Mookkannoor", "Augustine Bharanikulangara", "Mookkannoor Forane Church", r"^Mookkannoor$"),
    ("Moozhikkulam", "Xavier Thelakkat", "Moozhikkulam Forane Church", r"^Moozhikkulam$"),
    ("Pallippuram", "Peter Kannampuzha", "Pallippuram Forane Church", r"^Pallippuram$"),
    ("Paravur", "Sebastian Vadakkumpadan (Jr.)", "Paravur Forane Church", r"^Paravur North$"),
    ("Thripunithura", "Joseph Thamaravely", "Thripunithura Forane Church", r"^Thripunithura$"),
    ("Vaikom", "Berchmans Kodackal", "Vaikom Forane Church", r"^Vaikom$"),
    ("Vallam", "Sebastian Madassery", "Vallam Forane Church", r"^Vallam$"),
]


def ernakulam():
    foranes = []
    for n, (name, vicar, church, _) in enumerate(EAM_FORANES, 1):
        foranes.append({"code": f"EAM-F{n:02d}", "name": f"{name} Forane", "church": church, "vicar": vicar, "address": ""})
    parishes = []
    i = 0
    for line in open(os.path.join(SRC, "eam_parishes.txt"), encoding="utf-8"):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        i += 1
        kind = re.search(r"\((Chapel|Monastery|Shrine)\)", line)
        place = re.sub(r"\s*\((Chapel|Monastery|Shrine|New)\)", "", line).strip()
        p = {
            "code": code("EAM", str(i).zfill(3)), "name": f"{line} Parish" if not kind else line, "place": place, "forane": None,
            "vicar": "", "assistants": [], "phone": "", "email": "", "website": "", "address": f"{place}, Ernakulam, Kerala",
            "established": "", "families": None, "units": None, "masses": [], "feast": None,
            "source": "https://ernakulamarchdiocese.org/parish", "forane_church": False, "filial": bool(kind and kind.group(1) == "Chapel"), "dummy": [],
        }
        for n, (name, vicar, church, pat) in enumerate(EAM_FORANES, 1):
            if re.search(pat, line):
                p.update({"forane": f"EAM-F{n:02d}", "vicar": vicar, "forane_church": True, "name": church})
                p["feast"] = patron(church)
        if line == "Angamaly":
            p.update({"phone": "0484 2452678", "families": 3114,
                      "source": "https://www.ernakulamarchdiocese.org (St. George Forane Church, Angamaly)"})
        p["dummy"].append("masses")
        if not p["forane"]:
            p["dummy"].append("forane")
        parishes.append(p)
    for f in foranes:
        heads = [p for p in parishes if p["forane"] == f["code"]]
        if heads:
            f["head"] = heads[0]["code"]
    return {
        "archdiocese": {
            "code": "EAM", "name": "Major Archeparchy of Ernakulam-Angamaly", "short_name": "Ernakulam-Angamaly",
            "kind": "major_archeparchy", "rite": "syro_malabar",
            "province": "See of the Major Archbishop of the Syro-Malabar Church",
            "see_city": "Ernakulam (Kochi), Kerala",
            "cathedral": "St. Mary's Cathedral Basilica, Ernakulam (co-cathedral: St. Hormis, Angamaly)",
            "head_title": "Major Archbishop", "head_name": "Mar Raphael Thattil",
            "auxiliaries": "Mar Joseph Pamplany (Vicar of the Major Archbishop)",
            "established": "1896-07-28",
            "address": "Major Archbishop's House, Broadway, P.B. No. 2580, Ernakulam, Kochi, Kerala 682 031",
            "phone": "0484 2352629, 0484 2352906", "email": "", "website": "https://www.ernakulamarchdiocese.org",
            "source": f"Official site ernakulamarchdiocese.org (parish list, forane vicars), fetched {FETCHED}",
            "notes": "Parish names and forane vicars are real. The archeparchy's site loads parish details by script, so each parish's forane, vicar and Mass timings are left for the parishes to complete; placeholder Mass timings are marked [Dummy].",
        },
        "foranes": foranes,
        "parishes": parishes,
    }


IMPORTANT_DAYS = [
    ("01-03", "St. Kuriakose Elias Chavara", "Feast of St. Kuriakose Elias Chavara, CMI."),
    ("06-08", "St. Mariam Thresia", "Feast of St. Mariam Thresia Chiramel Mankidiyan (Thrissur)."),
    ("07-03", "Dukhrana – St. Thomas Day", "Feast of St. Thomas the Apostle; Syro-Malabar Church day."),
    ("07-28", "St. Alphonsa", "Feast of St. Alphonsa of the Immaculate Conception."),
    ("08-29", "St. Euphrasia", "Feast of St. Euphrasia Eluvathingal (Thrissur)."),
    ("10-16", "Bl. Kunjachan", "Memorial of Blessed Augustine Thevarparampil (Kunjachan)."),
]


def main():
    data = {"thrissur": thrissur(), "irinjalakuda": irinjalakuda(), "ernakulam-angamaly": ernakulam()}
    for key, d in data.items():
        d["fetched"] = FETCHED
        d["important_days"] = [{"date": a, "title": b, "description": c} for a, b, c in IMPORTANT_DAYS]
        with open(os.path.join(OUT, f"{key}.json"), "w", encoding="utf-8") as fh:
            json.dump(d, fh, ensure_ascii=False, indent=1)
        n = len(d["parishes"])
        print(f"{key}: {len(d['foranes'])} foranes, {n} parishes, "
              f"{sum(1 for p in d['parishes'] if p['masses'])} with Mass timings, "
              f"{sum(1 for p in d['parishes'] if p['vicar'])} with vicar, "
              f"{sum(1 for p in d['parishes'] if p['forane'])} with forane")


if __name__ == "__main__":
    sys.exit(main())
