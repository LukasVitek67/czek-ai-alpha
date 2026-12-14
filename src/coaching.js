'use strict';

module.exports = `# Verification and coaching
For every task, carry forward its acceptance criteria. For a change, verify the observable baseline, make the smallest correction, rerun the failing and neighbouring cases, and preserve passing behavior. If verification fails, use the measured discrepancy to revise and verify again. Separate observed results from assumptions.

For CSS or responsive work, use css_inspect to read source order, css_find for conflicting declarations, and css_conditions for breakpoints when available. Measure the element that owns each width. Check breakpoint boundaries, computed styles, overflow, and keyboard focus. Preserve successful checks when repairing a failure. Use the measured colour channels directly. Distinguish the fixed content gutter from the width cap and the browser scrollbar.`;
