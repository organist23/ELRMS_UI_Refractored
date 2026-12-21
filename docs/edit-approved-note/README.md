# Note shown when editing an approved leave

The green note at the top of **Edit** tells the admin what saving does to the leave balance. In two cases it was incomplete or wrong. Only the note's text was changed.

## Why
Saving an edit to an approved leave first undoes the approval, which gives back the **paid** days. It then approves the leave again, which works out paid and unpaid days from the balance **at that moment**.

| Leave being edited | Before | Now |
|---|---|---|
| All days paid | Example: 3 days to 2 days gives 1 day back | Same text |
| Some days without pay | Said only that a shorter leave may not add days back | Also warns that saving any change, even only the reason, may turn days without pay into paid days and deduct them |
| No paid or unpaid days on record | Wrongly showed the "1 day goes back" example | Says that no days are given back and that saving may deduct the leave's days |

On 2026-12-21, 2 of the 826 approved leaves had days without pay, and none was without paid or unpaid days on record. The third text is a safeguard, for example for imported records.

## Screenshots (sample data)
- [All days paid](screenshots/all-paid.png)
- [Some days without pay](screenshots/days-without-pay.png)
- [No days on record](screenshots/nothing-on-record.png)

## More
[Plan](PLAN.md) · [Impact](IMPACT.md) · [Test report](TEST-REPORT.md) · [Proof that core logic is unchanged](NO-CORE-CHANGES.md)
