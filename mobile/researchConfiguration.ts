export const researchTiming = { minimum: 600_000, maximum: 900_000, quietPeriod: 30_000 };
export const developmentTiming = { minimum: 60_000, maximum: 60_000, quietPeriod: 3_000 };
export type ResearchActivity = { typing?: boolean; recording?: boolean; transcribing?: boolean; submitting?: boolean };
