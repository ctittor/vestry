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
    # Religious priests are listed with their congregation last ("MANJADIKKAL SHOJO SDV").
    if len(parts) > 2 and parts[-1].upper() in ("SDV", "CMI", "CST", "MST", "MCBS", "OCD", "OFM", "SJ", "SVD", "VC", "MI", "CFIC", "RCJ", "SDB", "MSFS", "OIC", "CMF", "MSJ"):
        suffix = f" ({parts[-1].upper()})" + suffix
        parts = parts[:-1]
    if len(parts) == 1:
        return parts[0].title() + suffix
    # A few family names have two words ("Maliakkal Koonan", "Thattil Kuruvila").
    n = 2 if len(parts) > 2 and parts[1].lower() in ("koonan", "kuruvila") else 1
    family, given = " ".join(parts[:n]), parts[n:]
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
    ("07", "Kuttikad", "Liju Paul Parambeth", "St. Sebastian's Forane Church", "Kuttikad 680 721", r"^Kuttikad"),
    ("08", "Mala", "Dr. Joji Paul Palamattath", "St. Stanislaus' Forane Church", "Mala 680 732", r"^Mala, St\. Stanislaus"),
    ("09", "Parappukara", "Raphael Panjikaran", "St. John Nepomucene's Forane Church", "Parappukara 680 310", r"^Parappukara"),
    ("10", "Puthenchira", "Benoy Pozholiparambil", "St. Mary's Forane Church", "Puthenchira East 680 682", r"^Puthenchira, Nativity"),
]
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


def clean_priest(raw):
    """'V. Rev. Dr. Kuttikadan Lazar' -> ('Dr. Lazar Kuttikadan'), names on the eparchy site are family name first."""
    raw = (raw or "").strip()
    if not raw or raw == "-":
        return ""
    dr = bool(re.search(r"\bDr\.", raw))
    raw = re.sub(r"^(V\.\s*)?Rev\.?\s*(Fr\.|Dr\.|Msgr\.)?\s*(Adv\.)?\s*", "", raw).strip()
    raw = re.sub(r"^Fr\.\s*", "", raw)
    name = person(raw)
    return ("Dr. " + name) if dr else name


def ijk_details():
    out = {}
    path = os.path.join(SRC, "ijk_parish_details.txt")
    for line in open(path, encoding="utf-8"):
        if line.startswith("#") or "|" not in line:
            continue
        idx, est, pin, phone, email, web, families, vicar, asst = [x.strip() for x in line.split("|")]
        out[int(idx)] = {
            "established": "" if est in ("-", "") else ("AD " + est if len(est) < 4 else est),
            "pin": "" if pin in ("-", "") or len(re.sub(r"\D", "", pin)) != 6 else pin,
            "phone": "" if phone == "-" else phone,
            "email": "" if email == "-" else email,
            "website": "" if web == "-" else web,
            "families": int(families) if families.isdigit() else None,
            "vicar": clean_priest(vicar),
            "assistants": [clean_priest(a) for a in asst.split(",") if a.strip() and a.strip() != "-"],
        }
    return out


def ijk_slug(name):
    fixes = {"Perambra (Filial Church), St. Paul's Church": "Perambra, St. Paul's Church (Filial Church)",
             "Rappal (Quasi), St. George's Church": "Rappal, St. George's (Quasi) Church", "Potta, Little Flower Church": "Potta, Little Flower"}
    s = fixes.get(name, name).lower().replace("\u2019", "'")
    s = re.sub(r"[.'(),]", "", s)
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


IJK_SLUGS = []


def irinjalakuda():
    details = ijk_details()
    IJK_SLUGS.clear()
    IJK_SLUGS.extend(ijk_slug(l.strip()) for l in open(os.path.join(SRC, "ijk_parishes.txt"), encoding="utf-8") if l.strip() and not l.startswith("#"))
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
        d = details.get(i)
        if d:
            for k in ("established", "phone", "email", "website", "families"):
                if d[k]:
                    p[k] = d[k]
            if d["vicar"]:
                p["vicar"] = d["vicar"]
            p["assistants"] = d["assistants"]
            if d["pin"]:
                p["address"] = f"{place}, Thrissur, Kerala {d['pin']}"
            p["source"] = f"https://www.irinjalakudadiocese.com/parishes/{IJK_SLUGS[i - 1]}"
        for n, name, vicar, fchurch, addr, pat in IJK_FORANES:
            if re.search(pat, line):
                p["forane"], p["vicar"], p["forane_church"] = "IJK-F" + n, vicar, True
                p["address"] = addr.replace(" 680", ", Thrissur, Kerala 680")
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
            "source": f"Official site irinjalakudadiocese.com (parish list, parish pages, forane vicars), fetched {FETCHED}",
            "notes": "Parish names, forane vicars, parish vicars, assistant vicars, year established, PIN, phone and families are from the eparchy's parish pages. The site does not publish each parish's forane or Mass timings, so those are left for the parishes to complete; placeholder Mass timings are marked [Dummy].",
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


# Parish festivals that are publicly documented. "rule" is MM-DD (fixed) or "sunday:<month>:<n>" (n-th Sunday,
# -1 = last); "days" is how many days before (negative) and after the main day the festival runs.
SPECIAL_FEASTS = {
    "TCR-47": [{"rule": "sunday:11:2", "from": -3, "to": 1, "title": "Lourdes Palli Perunnal – cathedral feast",
                "description": "Annual feast of the Lourdes Metropolitan Cathedral: main day on the second Sunday of November; begins on the Thursday before and ends on the Monday after.",
                "source": "eventslate.com – Lourdes Church Thrissur Festival"},
               {"rule": "02-11", "from": 0, "to": 0, "title": "Our Lady of Lourdes – titular day",
                "description": "Memorial of Our Lady of Lourdes, patroness of the cathedral.", "source": "Liturgical calendar"}],
    "TCR-73": [{"rule": "sunday:11:4", "from": -2, "to": 1, "title": "Puthenpally Perunnal – basilica feast",
                "description": "Annual feast of the Basilica of Our Lady of Dolours: main day on the fourth Sunday of November; begins on the Friday before and ends on the Monday after.",
                "source": "eventslate.com / traveltriangle.com"},
               {"rule": "09-15", "from": 0, "to": 0, "title": "Feast of Our Lady of Dolours",
                "description": "Feast of the patroness of the basilica.", "source": "trawell.in – Dolours Basilica"}],
    "TCR-13": [{"rule": "10-24", "from": -1, "to": 0, "title": "Feast of St. Raphael (Malakhayude Perunnal)",
                "description": "Ollur's famous feast of the Archangel Raphael, held on 23–24 October since 1839.",
                "source": "Wikipedia – Feast of Saint Raphael, Ollur"}],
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
        for p in d["parishes"]:
            p["special_feasts"] = SPECIAL_FEASTS.get(p["code"], [])
        with open(os.path.join(OUT, f"{key}.json"), "w", encoding="utf-8") as fh:
            json.dump(d, fh, ensure_ascii=False, indent=1)
        n = len(d["parishes"])
        print(f"{key}: {len(d['foranes'])} foranes, {n} parishes, "
              f"{sum(1 for p in d['parishes'] if p['masses'])} with Mass timings, "
              f"{sum(1 for p in d['parishes'] if p['vicar'])} with vicar, "
              f"{sum(1 for p in d['parishes'] if p['forane'])} with forane")


if __name__ == "__main__":
    sys.exit(main())
