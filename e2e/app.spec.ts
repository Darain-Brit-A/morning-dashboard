import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { db, mockSupabase, SUPABASE_URL } from './supabase.mock.ts';

const account = { name: 'Sam Rivera', email: 'sam@example.test', password: 'a-long-test-password' };
const SHOTS = process.env.SHOTS_DIR;

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    // The signed-out check of /api/account is an expected 401.
    if (m.type() === 'error' && !m.text().includes('401')) errors.push(m.text());
  });
  return errors;
}
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true, animations: 'disabled' });
};
const go = (page: Page, label: string) => page.getByRole('navigation').getByRole('link', { name: label }).click();
const local = (offsetHours: number) => {
  const d = new Date(Date.now() + offsetHours * 3_600_000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const todayAt = (hhmm: string) => `${local(0).slice(0, 10)}T${hhmm}`;

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Sam');
}

test.describe.configure({ mode: 'serial' });
test.beforeEach(({ context }) => mockSupabase(context));

test('sign-up validates and creates an account', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await shot(page, '00-auth');
  await page.getByRole('button', { name: 'New here? Create an account' }).click();
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Enter your name.');
  await page.getByLabel('Name').fill(account.name);
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Password').fill('short');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('at least 10');
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Good (morning|afternoon|evening), Sam|Still up, Sam/);
  await shot(page, '01-today-empty');
  expect(errors).toEqual([]);
});

test('tasks, goals, capture and reminders work and persist', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page);

  await page.getByRole('button', { name: 'Add task' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Add task' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Give the task a title.');
  await dialog.getByLabel('Title').fill('Send the quarterly report');
  await dialog.getByLabel('Priority').selectOption('high');
  await dialog.getByLabel('Deadline').fill(local(-2));
  await dialog.getByRole('button', { name: 'Add task' }).click();
  await expect(page.getByTestId('summary')).toContainText('1 task overdue');

  await page.getByLabel('New goal').fill('Finish the launch plan');
  await page.getByRole('button', { name: 'Add goal' }).click();
  await page.getByRole('checkbox', { name: 'Complete goal Finish the launch plan' }).click();

  // A task is what gets captured most, so it is the starting kind, and a day without a time reads as a day.
  await page.getByLabel('Capture text').fill('Buy stamps tomorrow');
  await expect(page.getByText('Buy stamps · Medium priority · due Tomorrow', { exact: true })).toBeVisible();
  await page.getByLabel('Capture text').fill('Idea: walking meetings on Fridays');
  await page.getByRole('group', { name: 'Kind' }).getByRole('button', { name: 'Idea' }).click();
  await page.getByRole('button', { name: 'Save idea' }).click();
  await expect(page.getByText('Idea saved')).toBeVisible();

  // The keyboard shortcut opens capture; a reminder that is already due fires at once.
  await page.locator('h1').click();
  await page.keyboard.press('c');
  await dialog.getByRole('group', { name: 'Kind' }).getByRole('button', { name: 'Reminder' }).click();
  await dialog.getByLabel('Capture text').fill('Call the dentist');
  await dialog.getByLabel('Remind me').fill(local(-1));
  await dialog.getByRole('button', { name: 'Save reminder' }).click();
  await expect(page.getByText('Reminder: Call the dentist')).toBeVisible();

  await go(page, 'Tasks');
  await page.getByRole('button', { name: 'New task' }).click();
  await dialog.getByLabel('Title').fill('Water the plants');
  await dialog.getByLabel('Priority').selectOption('low');
  await dialog.getByRole('button', { name: 'Add task' }).click();
  await page.getByRole('button', { name: 'Edit Water the plants' }).click();
  await dialog.getByLabel('Title').fill('Water the office plants');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await page.getByRole('checkbox', { name: 'Complete Water the office plants' }).click();
  await expect(page.getByText('50% complete')).toBeVisible();
  await shot(page, '02-tasks');

  await page.reload();
  await expect(page.getByText('50% complete')).toBeVisible();
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Completed' }).click();
  await page.getByRole('button', { name: 'Delete Water the office plants' }).click();
  await page.getByRole('button', { name: 'Confirm delete Water the office plants' }).click();
  await expect(page.getByText('No tasks match this view.')).toBeVisible();

  await go(page, 'Notes');
  await expect(page.getByText('Idea: walking meetings on Fridays')).toBeVisible();
  await page.getByRole('button', { name: 'Pin note' }).first().click();
  await expect(page.getByRole('button', { name: 'Unpin note' })).toBeVisible();
  await shot(page, '03-notes');
  expect(errors).toEqual([]);
});

test('calendar shows events, conflicts and imported files', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page);
  await go(page, 'Calendar');
  const dialog = page.getByRole('dialog');

  for (const [title, start, end] of [['Team standup', '10:00', '11:00'], ['Design review', '10:30', '12:00'], ['Lunch with Ana', '13:00', '14:00']] as const) {
    await page.getByRole('button', { name: 'New event' }).click();
    await dialog.getByLabel('Title').fill(title);
    await dialog.getByLabel('Starts').fill(todayAt(start));
    await dialog.getByLabel('Ends').fill(todayAt(end));
    await dialog.getByRole('button', { name: 'Add event' }).click();
    await expect(dialog).toBeHidden();
  }
  await expect(page.getByRole('status').filter({ hasText: '1 time conflict' })).toBeVisible();

  const stamp = local(0).slice(0, 10).replaceAll('-', '');
  const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:x\r\nSUMMARY:Imported focus block\r\nDTSTART:${stamp}T160000\r\nDTEND:${stamp}T170000\r\nEND:VEVENT\r\nEND:VCALENDAR`;
  await page.getByLabel('Calendar name').fill('Imported');
  await page.getByLabel('Or an .ics file').setInputFiles({ name: 'a.ics', mimeType: 'text/calendar', buffer: Buffer.from(ics) });
  await page.getByRole('button', { name: 'Connect calendar' }).click();
  await expect(page.getByRole('button', { name: /Imported focus block/ })).toBeVisible();
  await shot(page, '04-calendar');

  await go(page, 'Today');
  await expect(page.getByRole('list', { name: 'Today’s timeline' }).getByRole('button')).toHaveCount(4);
  await expect(page.getByText('Team standup overlaps Design review')).toBeVisible();
  await shot(page, '05-today');
  expect(errors).toEqual([]);
});

test('a goal can be renamed, and Escape leaves it alone', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: 'Edit goal Finish the launch plan' }).click();
  await page.getByLabel('Goal', { exact: true }).fill('Discarded');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Edit goal Finish the launch plan' }).click();
  await page.getByLabel('Goal', { exact: true }).fill('Ship the launch plan');
  await page.getByLabel('Goal', { exact: true }).press('Enter');
  await expect(page.getByRole('checkbox', { name: 'Complete goal Ship the launch plan' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit goal Ship the launch plan' }).click();
  await page.getByLabel('Goal', { exact: true }).fill('Finish the launch plan');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Complete goal Finish the launch plan' })).toBeVisible();
});

test('unfinished goals carry over to today', async ({ page }) => {
  await signIn(page);
  const yesterday = local(-24).slice(0, 10);
  db.tables.goals!.push({ id: db.nextId++, user_id: db.users[0]!.id, date: yesterday, title: 'Draft the roadmap', done: false });
  await page.reload();
  await page.getByRole('button', { name: /Carry over 1 unfinished goal from Yesterday/ }).click();
  await expect(page.getByRole('checkbox', { name: 'Complete goal Draft the roadmap' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Carry over/ })).toBeHidden();
});

test('analytics and settings, with a dark theme that survives reload', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page);
  await go(page, 'Analytics');
  await expect(page.getByRole('img', { name: /Productivity score \d+/ })).toBeVisible();
  await page.getByRole('list', { name: 'Productivity score by day' }).getByRole('listitem').last().hover();
  await expect(page.locator('.tooltip')).toContainText('Score');
  await shot(page, '06-analytics');

  await go(page, 'Settings');
  await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await shot(page, '07-settings-dark');
  await go(page, 'Today');
  await shot(page, '08-today-dark');
  expect(errors).toEqual([]);
});

test('mobile layout has no horizontal scroll and keeps navigation usable', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page);
  for (const label of ['Today', 'Tasks', 'Calendar', 'Notes', 'Analytics', 'Settings']) {
    await go(page, label);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${label} overflows`).toBeLessThanOrEqual(0);
    await shot(page, `09-mobile-${label.toLowerCase()}`);
  }
  await page.getByRole('button', { name: 'Capture', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(errors).toEqual([]);
});

test('a narrow ribbon starts near the current time', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page);
  await expect(page.locator('.sun')).toBeInViewport();
});

test('quick add understands dates and repeats, and overdue tasks move to today', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page);
  await page.keyboard.press('c');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('group', { name: 'Kind' }).getByRole('button', { name: 'Task' }).click();
  await dialog.getByLabel('Capture text').fill('Stand-up notes tomorrow 9:15am every day !low');
  await expect(dialog.getByRole('status')).toContainText('Stand-up notes · Low priority');
  await expect(dialog.getByRole('status')).toContainText('every day');
  await dialog.getByRole('button', { name: 'Save task' }).click();

  await go(page, 'Tasks');
  await page.getByRole('checkbox', { name: 'Complete Stand-up notes' }).click();
  // Finishing it leaves a fresh copy for the next day.
  const copies = db.tables.tasks!;
  const repeats = () => copies.filter((t) => t.title === 'Stand-up notes').map((t) => t.repeat);
  await expect.poll(repeats).toEqual([null, 'daily']);
  expect(Date.parse(copies.at(-1)!.due_at as string) - Date.parse(copies.at(-2)!.due_at as string)).toBeGreaterThan(20 * 3_600_000);

  await go(page, 'Today');
  await page.getByRole('button', { name: 'Move to today' }).click();
  await expect(page.getByRole('button', { name: 'Move to today' })).toBeHidden();
  expect(errors).toEqual([]);
});

test('a tick shows at once, can be undone, and is taken back if saving fails', async ({ page }) => {
  await signIn(page);
  const tasks = db.tables.tasks!;
  tasks.push({
    id: db.nextId++, user_id: db.users[0]!.id, title: 'Stretch', notes: '', priority: 'high', repeat: 'daily',
    due_at: new Date(Date.now() + 60_000).toISOString(), remind_at: null, reminded_at: null, completed_at: null, created_at: new Date().toISOString(),
  });
  const copies = () => tasks.filter((t) => t.title === 'Stretch').map((t) => [t.repeat, t.completed_at === null]);
  await page.reload();

  await page.getByRole('checkbox', { name: 'Complete Stretch' }).click();
  await expect(page.getByText('Completed “Stretch”')).toBeVisible();
  await expect.poll(copies).toEqual([[null, false], ['daily', true]]);
  // Undo puts the original back and removes the copy made for tomorrow.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(copies).toEqual([['daily', true]]);

  // The server refuses: the tick appears straight away, then goes, with the reason.
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route((url) => url.pathname === '/rest/v1/tasks', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    await held;
    await route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"message":"Database is down"}' });
  });
  const stretch = page.getByRole('checkbox', { name: 'Complete Stretch' });
  await stretch.click();
  await expect(stretch).toBeHidden();
  release();
  await expect(page.getByText('Database is down')).toBeVisible();
  await expect(stretch).toBeVisible();
});

test('on a phone the briefing comes first and lists what is still to come', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  // Fixed at 8 in the morning, so the events below are still ahead whenever this runs.
  const morning = new Date();
  morning.setHours(8, 0, 0, 0);
  await page.clock.setFixedTime(morning);
  await signIn(page);
  const at = (days: number, hour: number) => new Date(morning.getFullYear(), morning.getMonth(), morning.getDate() + days, hour).toISOString();
  db.tables.events!.length = 0;
  db.tables.events!.push({ id: db.nextId++, user_id: db.users[0]!.id, title: 'School run', starts: at(0, 9), ends: at(0, 10), all_day: false, location: '' });
  await page.reload();

  await expect(page.getByRole('heading', { name: 'Still to come today' })).toBeVisible();
  await expect(page.locator('.day')).toContainText('Next: School run');
  const top = async (name: string) => (await page.getByRole('heading', { name, exact: true }).boundingBox())!.y;
  expect(await top('Daily briefing')).toBeLessThan(await top('Priorities'));
  await shot(page, '11-mobile-morning');

  await page.clock.setFixedTime(new Date(at(0, 22)));
  db.tables.events!.push({ id: db.nextId++, user_id: db.users[0]!.id, title: 'Dentist', starts: at(1, 9), ends: at(1, 10), all_day: false, location: '' });
  await page.reload();
  await expect(page.locator('.day')).toContainText('Tomorrow starts with Dentist');
});

test('date forms keep an event’s length and never drop a half-typed date', async ({ page }) => {
  await signIn(page);
  const dialog = page.getByRole('dialog');
  await go(page, 'Calendar');
  await page.getByRole('button', { name: 'New event' }).click();
  await dialog.getByLabel('Starts').fill('2031-03-10T09:00');
  await dialog.getByLabel('Ends').fill('2031-03-10T10:30');
  await dialog.getByLabel('Starts').fill('2031-04-02T14:00');
  await expect(dialog.getByLabel('Ends')).toHaveValue('2031-04-02T15:30');
  await page.keyboard.press('Escape');

  await go(page, 'Tasks');
  await page.getByRole('button', { name: 'New task' }).click();
  await dialog.getByLabel('Title').fill('Renew the passport');
  // Only the first part of the date is typed.
  await dialog.getByLabel('Deadline').focus();
  await page.keyboard.type('12');
  await dialog.getByRole('button', { name: 'Add task' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Finish the date and time');
  expect(db.tables.tasks!.some((t) => t.title === 'Renew the passport')).toBe(false);
});

test('opening with no connection says so and recovers, rather than asking to sign in', async ({ page, context }) => {
  test.setTimeout(90_000);
  await signIn(page);
  // The sign-in token has expired overnight and the server cannot be reached to renew it.
  await page.evaluate(() => {
    const key = 'morning-dashboard-auth';
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), expires_at: 1 }));
  });
  const down = (route: import('@playwright/test').Route) => route.abort('internetdisconnected');
  await context.route(`${SUPABASE_URL}/**`, down);
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Cannot reach the server', { timeout: 45_000 });
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeHidden();
  await context.unroute(`${SUPABASE_URL}/**`, down);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Sam');
});

test('a connected calendar file is downloaded once, not on every read', async ({ page }) => {
  let downloads = 0;
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (r.method() === 'GET' && url.pathname === '/rest/v1/feeds' && url.searchParams.get('select')?.includes('ics')) downloads++;
  });
  await signIn(page);
  await expect.poll(() => downloads).toBe(1);
  await go(page, 'Calendar');
  await page.getByRole('button', { name: 'Next week' }).click();
  await page.getByRole('button', { name: 'Previous week' }).click();
  await expect(page.getByRole('button', { name: /Imported focus block/ })).toBeVisible();
  expect(downloads).toBe(1);
});

test('every page passes an accessibility scan, light and dark', async ({ page }) => {
  test.setTimeout(90_000);
  const scan = async (where: string) => {
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => `${where}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).slice(0, 4).join(', ')}`)).toEqual([]);
  };
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await scan('sign in');
  await signIn(page);
  for (const theme of ['Light', 'Dark']) {
    await go(page, 'Settings');
    await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: theme }).click();
    for (const label of ['Today', 'Tasks', 'Calendar', 'Notes', 'Analytics', 'Settings']) {
      await go(page, label);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await scan(`${theme} ${label}`);
    }
  }
});

test('a forgotten password can be asked for', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Forgot your password?' }).click();
  await page.getByLabel('Email').fill(account.email);
  await page.getByRole('button', { name: 'Email me a link' }).click();
  await expect(page.getByRole('status')).toContainText('reset link is on its way');
});

test.describe('offline', () => {
  test.use({ serviceWorkers: 'allow' });
  test('the app still opens without a connection', async ({ page, context }) => {
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
    await context.setOffline(false);
  });
});

test('closed sign-up, export, password change and account deletion', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'New here? Create an account' }).click();
  await page.getByLabel('Name').fill('Stranger');
  await page.getByLabel('Email').fill('stranger@example.test');
  await page.getByLabel('Password').fill('another-long-password');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Sign-up is closed on this dashboard');
  errors.length = 0; // the refused request is logged by the browser

  await signIn(page);
  await go(page, 'Settings');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export as JSON' }).click();
  expect((await download).suggestedFilename()).toBe('morning-dashboard-export.json');

  const next = 'an-even-longer-password';
  await page.getByLabel('Current password').fill(account.password);
  await page.getByLabel('New password, at least 10 characters').fill(next);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Password changed.')).toBeVisible();

  await page.getByLabel('Password, to delete your account and all its data').fill(next);
  await page.getByRole('button', { name: 'Delete account permanently' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  expect(db.users).toHaveLength(0);
  expect(errors).toEqual([]);
});

// Talks to the real weather service. Run with LIVE=1.
test('live weather', async ({ page }) => {
  test.skip(!process.env.LIVE, 'needs internet access');
  const errors = watchErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'New here? Create an account' }).click();
  await page.getByLabel('Name').fill(account.name);
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await go(page, 'Settings');
  await page.getByLabel('City').fill('London');
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('button', { name: /London.*United Kingdom/ }).first().click();
  await go(page, 'Today');
  await expect(page.locator('.temp')).toContainText('°C', { timeout: 20_000 });
  await expect(page.getByRole('list', { name: 'Next days' }).getByRole('listitem')).toHaveCount(4);
  await shot(page, '10-today-weather');
  expect(errors).toEqual([]);
});
