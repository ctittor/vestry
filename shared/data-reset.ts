/** Shared descriptions for the super administrator's data reset (server/data-reset.ts, src/data-reset.tsx). */
export type ResetScope = "content" | "catechism";

export const resetScopes: Record<ResetScope, { title: string; summary: string; groups: { label: string; tables: string[] }[]; keeps: string[] }> = {
  content: {
    title: "Clear all church content",
    summary:
      "Removes everything entered by parishes, foranes, unit presidents and church authorities. The catechism module is not touched — use its own clear option.",
    groups: [
      { label: "Members & households", tables: ["persons", "households", "household_memberships", "membership_history", "person_relationships", "person_photos", "person_merge_history"] },
      { label: "Sacramental registers", tables: ["entries", "entry_versions", "amendments", "annotations"] },
      { label: "Certificates issued", tables: ["certificate_issues"] },
      { label: "Digital archive & OCR", tables: ["volumes", "assets", "archive_pages", "ocr_jobs", "ocr_results"] },
      { label: "Clergy & calendar", tables: ["parish_clergy", "parish_calendar_events", "profile_photos"] },
      { label: "Forane activities & alerts", tables: ["forane_activities", "forane_activity_parishes", "forane_events", "change_alerts", "alert_reads"] },
    ],
    keeps: [
      "All user accounts and passwords (including administrators)",
      "Archdioceses, foranes, parishes, parish profiles and units",
      "Register forms, certificate template choices and access policies",
      "Catechism module content",
      "The audit trail",
    ],
  },
  catechism: {
    title: "Clear catechism module",
    summary: "Removes catechism content only. Members, registers and every other module stay as they are.",
    groups: [
      { label: "Academic years & classes", tables: ["catechism_years", "catechism_classes", "catechism_class_teachers"] },
      { label: "Teachers & students", tables: ["catechism_teachers", "catechism_students", "catechism_enrollments", "profile_photos"] },
      { label: "Attendance, exams & marks", tables: ["catechism_attendance", "catechism_exams", "catechism_marks"] },
    ],
    keeps: [
      "Catechism head and teacher logins (they can sign in; their classes are empty)",
      "Members, households, registers, certificates and archive",
      "Parishes, units, accounts and settings",
    ],
  },
};

export const resetPhrase = (scope: ResetScope) => (scope === "content" ? "CLEAR ALL CHURCH DATA" : "CLEAR CATECHISM DATA");
