/** Parish trustees, administrators, office staff, council and committees: shared vocabulary. */
export const teamCategories = ["trustee", "administrator", "office_staff", "council", "committee", "other"] as const;
export type TeamCategory = (typeof teamCategories)[number];
export const teamCategoryLabels: Record<TeamCategory, { label: string; plural: string; description: string }> = {
  trustee: { label: "Trustee", plural: "Trustees", description: "Kaikkarans and trustees who administer the parish's temporal goods with the parish priest." },
  administrator: { label: "Administrator", plural: "Administrators", description: "Lay administrators, accountants and those in charge of parish institutions." },
  office_staff: { label: "Office staff", plural: "Parish office staff", description: "Office secretary, clerk, sacristan and other employees." },
  council: { label: "Parish council", plural: "Parish council", description: "Parish (pastoral) council office bearers and members." },
  committee: { label: "Committee", plural: "Committees & associations", description: "Finance and building committees, associations and ministries." },
  other: { label: "Other", plural: "Other responsibilities", description: "Anyone else with a parish responsibility." },
};
/** Suggestions for the position field (free text is always allowed). */
export const teamPositions: Record<TeamCategory, string[]> = {
  trustee: ["Trustee", "Kaikkaran", "Senior trustee", "Trustee (accounts)"],
  administrator: ["Parish administrator", "Accountant", "Finance officer", "School manager", "Cemetery administrator"],
  office_staff: ["Office secretary", "Office assistant", "Clerk", "Sacristan", "Driver", "Caretaker"],
  council: ["Parish council secretary", "Joint secretary", "Treasurer", "Council member", "Unit representative"],
  committee: ["Finance committee member", "Building committee convener", "Liturgy committee member", "Youth president", "Mothers' forum president", "Catechism representative"],
  other: ["Choir director", "Altar servers coordinator", "Volunteer coordinator"],
};
