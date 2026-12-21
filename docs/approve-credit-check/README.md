# Credits are checked when a leave is approved

Some leave types need credits for every day. The system already refused to **file** or **edit** such a leave when the credits were short. Now it refuses to **approve** it too.

## Why
Credits can be used up between filing and approving. An employee with 3 Wellness Leave credits could file two 3-day leaves. The first approval used all the credits, and the second leave was then approved as 3 days without pay, with no warning.

## What happens now

| Leave type | Approve when the credits do not cover all the days |
|---|---|
| Special, Wellness, Solo Parent, Maternity, Paternity, Special Benefits for Women | Refused. The leave, the balances and the ledger do not change |
| Vacation, Sick | As before: the rest is without pay |
| Force | As before, see "Known limits" |

The admin sees, for example: *"Not enough Wellness Leave credits: 0 left, 3 needed. Click Disapprove."* If some credits are left, it says *"Click Edit to shorten it, or Disapprove."*

- A leave that was undone is checked too when the Approve button is clicked.
- When Edit or Remove has to put an approved leave back, that is not checked, so the original leave can always return.
- Leaves that were already approved do not change.

## The note in Edit
For an approved leave with days without pay, the note now depends on the leave type. For every type except Vacation and Sick Leave, it says that the employee needs enough credits for all the days. See [the note's documentation](../edit-approved-note/README.md).

## Start using it
Restart the ELRMS server. For the installed desktop app, build and install it again.

## Known limits
- **Force Leave.** Disapproving a Force Leave moves all its days to VL, even when no Force Leave credits are left, so Force Leave can go below 0. Refusing to approve such a leave would lead the admin to that step. Both need to be fixed together.
- The credits are read just before the leave is approved. If something other than a leave action changes the balance in that instant, the leave can still be split into paid and unpaid days.

## More
[Plan](PLAN.md) · [Impact](IMPACT.md) · [Test report](TEST-REPORT.md) · [Proof that core logic is unchanged](NO-CORE-CHANGES.md)
