// Yearly rollover guard.
// Uses the same rule as GET /api/system/audit (pendingRollover): the rollover is pending when no
// ROLLOVER row exists for the previous year AND at least one active employee was added before this
// year. While it is pending, actions that change VL/SL for the new year are refused, so the
// forwarded snapshot (taken when the rollover runs) is not changed by new-year activity.
// Server local time, like the audit and the closed-month lock.

async function getRolloverStatus(connection) {
    const currentYear = new Date().getFullYear();
    const prevYear = currentYear - 1;
    const [rolloverLogs] = await connection.execute(
        'SELECT id FROM yearly_action_logs WHERE action_type = "ROLLOVER" AND year = ? LIMIT 1',
        [prevYear]
    );
    const [legacyEmployees] = await connection.execute(
        'SELECT id FROM employees WHERE YEAR(created_at) < ? AND is_active = 1 LIMIT 1',
        [currentYear]
    );
    return {
        pending: legacyEmployees.length > 0 && rolloverLogs.length === 0,
        prevYear,
        currentYear
    };
}

function rolloverRequiredMessage(action, prevYear) {
    return `Rollover Required: ${action} is not allowed until the Yearly Rollover for ${prevYear} is completed in Settings.`;
}

// Throws when the rollover is pending. `action` names what was refused, e.g. "Filing a leave".
async function assertRolloverDone(connection, action) {
    const status = await getRolloverStatus(connection);
    if (status.pending) throw new Error(rolloverRequiredMessage(action, status.prevYear));
}

// A rollover forwards a finished year in which employees already existed:
// - the source year must be earlier than the current year, otherwise balances would be forwarded and
//   privileges reset before the year has ended;
// - at least one active employee must have been added in or before that year (same idea as the
//   audit's "legacy employee" rule), otherwise there is nothing to forward and the rollover would
//   reset this year's privilege leaves.
async function assertRolloverYearAllowed(connection, fromYear) {
    const currentYear = new Date().getFullYear();
    const year = parseInt(fromYear, 10);
    if (!Number.isInteger(year)) throw new Error('Please choose a valid source year.');
    if (year >= currentYear) {
        throw new Error(`Cannot roll over ${year} yet. A year can only be rolled over after it ends (from January 1, ${year + 1}).`);
    }
    const [employees] = await connection.execute(
        'SELECT id FROM employees WHERE YEAR(created_at) <= ? AND is_active = 1 LIMIT 1',
        [year]
    );
    if (employees.length === 0) {
        throw new Error(`Nothing to roll over for ${year}: no active employee was added in or before ${year}. Running it would reset this year's privilege leaves.`);
    }
}

module.exports = { getRolloverStatus, rolloverRequiredMessage, assertRolloverDone, assertRolloverYearAllowed };
