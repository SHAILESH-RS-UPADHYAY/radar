# Monthly pay multiplied by 12 twice: map and rule

## Where pay is parsed (writes salary_min / salary_max / salary_currency)

- `src/lib/scraper/utils.ts` `parseSalaryRange(text)`: numbers, k/m/lpa/lakh, currency. Knows nothing about the period.
- `src/lib/scraper/alert-email.ts` (~line 390): if the text after the figure says "a month", it multiplies by 12 (added in b33b9f4, 2026-12-18 19:53 UTC). **This is conversion #1.**
- `src/lib/scraper/adapters.ts`: Lever (`salaryRange.min/max/currency`, plus `interval`, which was ignored), Ashby (compensation summary text), Workable (`salary.min/max`), Breezy (salary text). All other adapters store null.
- `src/lib/scraper/boards.ts`: HN Who's Hiring, and two more boards that pass salary text to parseSalaryRange.
- `src/lib/pipeline/scrape.ts`: upserts the values as they are (rounded).

## Where pay is read

- `src/lib/vault/filters.ts` `payLpa` / `belowPayFloor`: an INR figure from 5k up to 2 lakh is taken as monthly and multiplied by 12. **This is conversion #2.** So an alert's ₹15k/month is stored as 180,000, read as monthly, and becomes 21.6 LPA (×144 in total).
- `src/components/dashboard/types.ts` `formatSalary`: shows INR under 2 lakh as "₹Nk/mo". It makes the same guess, so a yearly 180,000 shows as "₹180k/mo".
- `src/lib/apply/pay.ts` `payBand`: drops figures under an annual floor (INR 1 lakh) as "hourly or monthly". No conversion.
- `src/lib/autopilot/coach.ts` and `api/jobs/[id]`, `api/apply/prepare`: show or pass the raw numbers.

## The rule

1. Pay is converted to yearly in exactly one place, `parseSalaryRange`, from the words beside the figure ("a month", "/mo", "per hour", "LPA", "a year"). The period it read is stored in `jobs.salary_period` ('year' | 'month' | 'hour').
2. 'month' rows are stored already multiplied by 12. 'hour' rows keep the hourly figure and are never read as a year's pay.
3. Readers (payLpa, formatSalary, payBand) never convert a row whose period is known. The old small-figure guess stays only for rows with no period (rows stored before this fix).
4. Structured feeds that state the interval (Lever) set the period from it.
