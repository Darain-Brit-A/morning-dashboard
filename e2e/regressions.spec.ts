import { expect, test, type Page } from '@playwright/test';
import { db, mockSupabase } from './supabase.mock.ts';

const user = { id: '22222222-2222-2222-2222-222222222222', email: 'kim@example.test', password: 'a-long-test-password' };

test.beforeEach(async ({ context }) => {
  db.users.length = 0;
  for (const rows of Object.values(db.tables)) rows.length = 0;
  db.users.push({ ...user });
  db.tables.profiles!.push({ user_id: user.id, name: 'Kim', theme: 'system', units: 'celsius', location_name: null, latitude: null, longitude: null });
  await mockSupabase(context);
});

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.masthead')).toContainText('Kim');
}

test('saving twice from the keyboard stores one task', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: 'Capture', exact: true }).click();
  await page.getByLabel('Capture text').fill('Buy stamps');
  await page.keyboard.press('Control+Enter');
  await page.keyboard.press('Control+Enter');
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.waitForLoadState('networkidle');
  expect(db.tables.tasks!.length).toBe(1);
});

test('every task due today is on Today, however many there are', async ({ page }) => {
  const due = new Date();
  due.setHours(23, 59, 0, 0);
  for (let i = 1; i <= 7; i++) {
    db.tables.tasks!.push({
      id: i, user_id: user.id, title: `Errand ${i}`, notes: '', priority: 'medium', repeat: null, due_at: due.toISOString(),
      remind_at: null, reminded_at: null, completed_at: null, created_at: new Date().toISOString(),
    });
  }
  await signIn(page);
  await expect(page.getByTestId('summary')).toContainText('7 tasks due today');
  for (let i = 1; i <= 7; i++) await expect(page.getByRole('checkbox', { name: `Complete Errand ${i}` })).toBeVisible();
});
