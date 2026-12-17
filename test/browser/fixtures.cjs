// The shared `test` every planner browser spec imports instead of @playwright/test.
//
// It exists for one reason: a browser suite that does not fail on an uncaught
// page error is not testing the page. Three of the thirteen specs listened for
// 'pageerror' by hand and the rest did not, so a ReferenceError thrown on every
// parcel click could — and in this codebase once did — sail past a fully green
// run. Wiring it into the page fixture means every spec gets the check whether
// or not its author thought about it, and an exception anywhere breaks the test
// that provoked it.
//
// Escape hatch: a spec that legitimately provokes an error overrides the
// `allowedPageErrors` fixture with regexes to ignore.
//
//     test.use({ allowedPageErrors: [/ResizeObserver loop/] });

const base = require('@playwright/test');

const test = base.test.extend({
    // Patterns whose matching page errors are tolerated for this spec/file.
    allowedPageErrors: [[], { option: true }],

    page: async ({ page, allowedPageErrors }, use, testInfo) => {
        const errors = [];
        page.on('pageerror', (error) => {
            const message = String((error && error.message) || error);
            if (allowedPageErrors.some(pattern => pattern.test(message))) return;
            errors.push(message);
        });

        await use(page);

        // Only speak up when the test would otherwise have passed: if it already
        // failed, its own assertion is the more useful message and a second
        // error on top of it just buries the first.
        if (errors.length > 0 && testInfo.status === testInfo.expectedStatus) {
            throw new Error(
                `${errors.length} uncaught page error(s) during this test:\n  `
                + errors.join('\n  '),
            );
        }
    },
});

module.exports = { test, expect: base.expect };
