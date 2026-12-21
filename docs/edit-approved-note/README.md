# Note shown when editing an approved leave

The green note at the top of **Edit** tells the admin what saving does to the leave balance. In two cases it was incomplete or wrong. Only the note's text was changed.

## Why
Saving an edit to an approved leave first undoes the approval, which gives back the **paid** days. It then approves the leave again, which works out paid and unpaid days from the balance **at that moment**.

| Leave being edited | Before | Now |
|---|---|---|
| All days paid | Example: 3 days to 2 days gives 1 day back | Same example, shorter |
| Some days without pay | Said only that a shorter leave may not add days back | Also warns that saving any change, even only the reason, may turn days without pay into paid days and deduct them |
| No paid or unpaid days on record | Wrongly showed the "1 day goes back" example | Says that no days are given back and that saving may deduct the leave's days |

On 2026-12-21, 2 of the 826 approved leaves had days without pay, and none was without paid or unpaid days on record. The third text is a safeguard, for example for imported records.

## Leave types that need full credits
For every type except Vacation and Sick Leave, the server refuses the save when the credits do not cover all the days, so the note says that instead. This was added later, see [Credits are checked when a leave is approved](../approve-credit-check/README.md).

## Current texts
All start with: "This leave is already approved. Fix what is wrong, then click Save Changes."

| Leave being edited | Vacation, Sick | Other types |
|---|---|---|
| All days paid | Example: changing 3 days to 2 days gives 1 day back. | Same |
| Some days without pay | It has 2 days without pay. If the employee has credits now, saving may deduct them. | It has 2 days without pay. To keep it as Wellness Leave, the employee needs enough credits for all the days. |
| No days on record | No deducted days are recorded for it. Saving may deduct its days. | No deducted days are recorded for it. To keep it as Wellness Leave, the employee needs enough credits for all the days. |

Force Leave with paid days also says: "The balances below already include its days."

## Screenshots (sample data)
- [All days paid](screenshots/all-paid.png)
- [Some days without pay](screenshots/days-without-pay.png)
- [No days on record](screenshots/nothing-on-record.png)
- [Wellness Leave with days without pay](screenshots/wellness-days-without-pay.png)

## More
[Plan](PLAN.md) · [Impact](IMPACT.md) · [Test report](TEST-REPORT.md) · [Proof that core logic is unchanged](NO-CORE-CHANGES.md)
