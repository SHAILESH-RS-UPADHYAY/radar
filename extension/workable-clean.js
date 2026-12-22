// Workable keeps an unsent form as a draft ("evergreen-persistence-<job>") and puts it back before RADAR fills, and
// RADAR keeps what it finds: Paired's "Current Salary" came back as an earlier try's wrong 3,300 (2026-12-10).
// Runs before Workable's page reads it, so every form starts clean. Its job board (jobs.workable.com) shows the same
// form and keeps the same draft, for an hour.
for (const k of Object.keys(localStorage)) if (k.startsWith('evergreen-persistence-')) localStorage.removeItem(k);
