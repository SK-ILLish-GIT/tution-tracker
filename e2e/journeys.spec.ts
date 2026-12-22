import { expect, test, type Page } from '@playwright/test';

const password = 'correct-horse-battery';
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kathmandu' });

async function signIn(page: Page, role: 'admin' | 'teacher' | 'student') {
  const student = role === 'student';
  await page.goto(`/login?as=${student ? 'student' : 'institute'}`);
  await expect(
    page.getByRole('button', { name: student ? 'Student' : 'Institute', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page
    .getByLabel('Email', { exact: true })
    .fill(role === 'admin' ? 'e2e@example.com' : `${role}@example.test`);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(`/e2e/${student ? 'student' : 'teacher'}`);
}

test('student reload shares bounded refresh retries and recovers without signing in', async ({
  page,
}) => {
  await signIn(page, 'student');
  const home = page.getByRole('heading', { name: 'Hi, Test' });
  await expect(home).toBeVisible();
  let attempts = 0;
  await page.route('**/api/v1/auth/refresh', (route) => {
    attempts++;
    if (attempts === 1) return route.abort('internetdisconnected');
    if (attempts <= 3) return route.fulfill({ status: 503 });
    return route.continue();
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Unable to reconnect' })).toBeVisible();
  await expect(page).toHaveURL('/e2e/student');
  await expect(home).not.toBeVisible();
  expect(attempts).toBe(3);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(home).toBeVisible();
  expect(attempts).toBe(4);
});

test('rate-limited refresh respects Retry-After and a missing session requires login', async ({
  page,
}) => {
  await signIn(page, 'teacher');
  let attempts = 0;
  await page.route('**/api/v1/auth/refresh', (route) => {
    attempts++;
    return attempts === 1
      ? route.fulfill({ status: 429, headers: { 'Retry-After': '3' } })
      : route.continue();
  });
  await page.reload();
  await expect(page.getByRole('button', { name: /Try again in/ })).toBeDisabled();
  await expect(page).toHaveURL('/e2e/teacher');
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Your account' })).toBeVisible();
  expect(attempts).toBe(2);

  await page.getByRole('button', { name: 'Your account' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login(?:\?workspace=e2e)?$/);
  await page.goto('/e2e/teacher');
  await expect(page).toHaveURL('/login?workspace=e2e');
  expect(attempts).toBe(3);
});

test('an expired access token recovers from a temporary refresh failure during a page request', async ({
  page,
}) => {
  await signIn(page, 'student');
  await expect(page.getByRole('heading', { name: 'Your batches' })).toBeVisible();
  let attempts = 0;
  await page.route('**/api/v1/auth/refresh', (route) => {
    attempts++;
    return attempts === 1 ? route.fulfill({ status: 500 }) : route.continue();
  });
  await page.route('**/api/v1/me/invoices', (route) =>
    attempts < 2 ? route.fulfill({ status: 401 }) : route.continue(),
  );
  await page.getByRole('link', { name: 'Fees', exact: true }).click();
  await expect(page.getByText('You owe', { exact: true })).toBeVisible();
  await expect(page).toHaveURL('/e2e/student/fees');
  expect(attempts).toBe(2);
});

test('a second tab and CSV download can renew without a new login', async ({ page }) => {
  await signIn(page, 'teacher');
  const tab = await page.context().newPage();
  await tab.goto('/e2e/teacher/fees');
  await tab.getByRole('tab', { name: 'Reports' }).click();
  const download = tab.getByRole('button', { name: 'Download overdue list (CSV)' });
  await expect(download).toBeVisible();
  await tab.route(
    '**/api/v1/reports/defaulters?format=csv',
    (route) => route.fulfill({ status: 401 }),
    { times: 1 },
  );
  await tab.route('**/api/v1/auth/refresh', (route) => route.abort(), { times: 1 });
  const file = tab.waitForEvent('download');
  await download.click();
  expect((await file).suggestedFilename()).toBe('overdue-fees.csv');
  await expect(tab).toHaveURL('/e2e/teacher/fees');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Your account' })).toBeVisible();
  await tab.close();
});

test('new student requests access, admin approves and assigns a batch', async ({
  page,
  browser,
}) => {
  await page.goto('/e2e');
  await page.getByLabel('Your name').fill('Riya Sen');
  await page.getByLabel('Email', { exact: true }).fill('riya@example.test');
  await page.getByLabel('Phone', { exact: true }).fill('9000000001');
  await page.getByLabel(/Password \(at least/).fill(password);
  await page.getByRole('button', { name: 'Create profile and ask to join' }).click();
  await expect(page).toHaveURL('/me');

  const admin = await browser.newPage();
  await signIn(admin, 'admin');
  await admin.goto('/e2e/teacher/batches/unassigned');
  await admin
    .getByRole('listitem')
    .filter({ hasText: 'riya@example.test' })
    .getByRole('button', { name: 'Approve' })
    .click();
  await admin.getByRole('button', { name: 'Add Riya Sen to a batch' }).click();
  await admin.getByRole('menuitem', { name: 'Class 8 Maths' }).click();
  await admin.getByRole('button', { name: 'Add student', exact: true }).click();
  await expect(admin.getByText('Everyone is in a batch', { exact: false })).toBeVisible();
  await admin.close();

  await page.reload();
  await page.getByRole('button', { name: /e2e Classes/i }).click();
  await expect(page).toHaveURL('/e2e/student');
  await expect(page.getByText('Class 8 Maths', { exact: true }).first()).toBeVisible();
});

test('teacher schedules and marks a local midnight class; student sees it on the correct day', async ({
  page,
  browser,
}) => {
  const day = today();
  // It is still yesterday in the browser and in UTC at this instant.
  await page.clock.setFixedTime(new Date(`${day}T00:05:00+05:45`));
  await signIn(page, 'teacher');
  await page.goto('/e2e/teacher/classes');
  await page.getByRole('button', { name: 'Add class or holiday' }).click();
  await page.getByRole('button', { name: 'Extra class' }).click();
  await expect(page.getByRole('dialog')).toContainText('Asia/Kathmandu');
  await page.getByLabel('Batch', { exact: true }).selectOption({ label: 'Class 8 Maths' });
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(day);
  await page.getByLabel('Start time').fill('00:00');
  const created = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/sessions'),
  );
  await page.getByRole('button', { name: 'Add class', exact: true }).click();
  const response = await created;
  expect(response.status()).toBe(201);
  expect((await response.json()).session.startsAt).toBe(
    new Date(`${day}T00:00:00+05:45`).toISOString(),
  );
  const lesson = page.getByRole('link', { name: /Class 8 Maths/ });
  await expect(lesson).toContainText(/12:00\s*am/i);
  await lesson.click();
  const present = page.getByRole('button', { name: 'Present: Test Student' });
  await present.click();
  await expect(present).toHaveAttribute('aria-pressed', 'true');
  await page.route(
    '**/checkin/approve-all',
    (route) =>
      route.fulfill({
        status: 503,
        json: { error: { code: 'UNAVAILABLE', message: 'Could not finish the class' } },
      }),
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Finish', exact: true }).click();
  await page.getByRole('button', { name: 'Approve and finish' }).click();
  await expect(page.getByText('Could not finish the class')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Finish', exact: true })).toBeEnabled();
  await expect(page.getByText('Attendance saved')).not.toBeVisible();
  await page.getByRole('button', { name: 'Finish', exact: true }).click();
  await page.getByRole('button', { name: 'Approve and finish' }).click();
  await expect(page.getByText('Attendance saved')).toBeVisible();
  await page.reload();
  await expect(present).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Finish', exact: true })).toHaveCount(0);

  const student = await browser.newPage();
  await student.clock.setFixedTime(new Date(`${day}T00:05:00+05:45`));
  await signIn(student, 'student');
  await student.goto('/e2e/student/attendance');
  await student.getByRole('button', { name: `${day}, present` }).click();
  await expect(student.getByRole('list', { name: `Classes on ${day}` })).toContainText(
    /12:00\s*am/i,
  );
  await student.close();
});

test('student reports payment, admin accepts it, student opens the receipt', async ({
  page,
  browser,
}) => {
  const day = today();
  await page.clock.setFixedTime(new Date(`${day}T00:05:00+05:45`));
  await signIn(page, 'student');
  await page.goto('/e2e/student/fees');
  await page.getByRole('button', { name: 'I paid', exact: true }).click();
  await expect(page.getByLabel('Date paid')).toHaveValue(day);
  await page.getByLabel('Reference').fill('UPI-E2E-001');
  await page.getByRole('button', { name: 'Send to my teacher' }).click();
  await expect(page.getByText(/Your payment is waiting/)).toBeVisible();

  const admin = await browser.newPage();
  await signIn(admin, 'admin');
  await admin.goto('/e2e/teacher/fees');
  const claim = admin.getByRole('listitem').filter({ hasText: 'UPI-E2E-001' });
  await expect(claim).toContainText('Test Student');
  await claim.getByRole('button', { name: 'Accept' }).click();
  await expect(admin.getByText(/No payments waiting/)).toBeVisible();
  await admin.close();

  await page.reload();
  await page.getByRole('link', { name: /Receipt RC-/ }).click();
  await expect(page.getByText('Payment received')).toBeVisible();
  await expect(page.getByText('UPI-E2E-001')).toBeVisible();
  await expect(page.getByRole('heading', { name: '₹1,500' })).toBeVisible();
});

test('super-admin filters analytics by tuition and dates, exports and resets', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/platform/login');
  await page.getByLabel('Email', { exact: true }).fill('platform@example.test');
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('link', { name: 'Analytics' }).click();
  const tuition = page.getByRole('combobox', { name: 'Tuition' });
  const from = page.getByLabel('From', { exact: true });
  const to = page.getByLabel('To', { exact: true });
  const apply = page.getByRole('button', { name: 'Apply filters' });
  const [id] = await tuition.selectOption({ label: 'e2e Classes · e2e' });
  const day = await to.inputValue();
  await from.fill(day);
  await to.fill('2020-01-01');
  await expect(apply).toBeDisabled();
  await to.fill(day);
  const report = page.waitForResponse((res) => {
    const url = new URL(res.url());
    return (
      url.pathname === '/api/v1/platform/analytics' &&
      url.searchParams.get('instituteId') === id &&
      url.searchParams.get('from') === day &&
      url.searchParams.get('to') === day
    );
  });
  await apply.click();
  expect((await report).ok()).toBe(true);
  await expect(page.getByRole('heading', { name: 'e2e Classes', exact: true })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download as CSV' }).click();
  expect((await download).suggestedFilename()).toBe(`tuitioni-analytics-e2e-${day}-${day}.csv`);
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(tuition).toHaveValue('');
  await expect(page.getByRole('heading', { name: 'All tuitions' })).toBeVisible();
});
