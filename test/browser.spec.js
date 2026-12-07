const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const { randomBytes } = require('node:crypto');
const { DateTime } = require('luxon');
const secret = () =>
  process.env.DEMO_PASSWORD || fs.readFileSync('.local/demo-password', 'utf8').trim();
const snap = async (page, name) => {
  if (process.env.SCREENSHOTS) {
    fs.mkdirSync('docs/screenshots', { recursive: true });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: 'docs/screenshots/' + name + '.png', animations: 'disabled' });
  }
};
async function login(page, email) {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(secret());
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Welcome,/ })).toBeVisible();
}
test('visitor can search the menu and use the mobile studio navigation', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: /Hair Precision/ })).toBeVisible();
  await snap(page, 'studio');
  await page.setViewportSize({ width: 390, height: 844 });
  await snap(page, 'mobile');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.getByRole('link', { name: 'Services', exact: true }).first().click();
  await page.getByRole('textbox', { name: 'Search services' }).fill('Signature');
  await expect(page.getByRole('heading', { name: 'Signature cut' })).toBeVisible();
  await page.getByRole('button', { name: 'Dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});
test('customer registers, reserves, reschedules, pays and cancels a visit in the browser', async ({
  page,
}) => {
  await page.goto('/register');
  await page.getByLabel('Full name').fill('Browser Guest');
  await page
    .getByLabel('Email', { exact: true })
    .fill('browser-' + randomBytes(6).toString('hex') + '@salonsync.test');
  await page.getByLabel('Password').fill(randomBytes(16).toString('hex'));
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome, Browser' })).toBeVisible();
  await page.goto('/book');
  await page
    .getByRole('combobox', { name: 'Service', exact: true })
    .selectOption({ label: 'Signature cut' });
  await page
    .getByRole('combobox', { name: 'Specialist', exact: true })
    .selectOption({ label: 'Leena Das' });
  const date = DateTime.now().setZone('Asia/Kolkata').plus({ days: 2 }).toISODate();
  if (!(await page.getByRole('button', { name: date, exact: true }).count()))
    await page.getByRole('button', { name: 'Next month' }).click();
  await page.getByRole('button', { name: date, exact: true }).click();
  await page.locator('.times button').first().click();
  await snap(page, 'booking');
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  const visit = page.locator('article.visit').first();
  await expect(visit).toContainText('Signature cut');
  await visit.getByRole('button', { name: 'Reschedule' }).click();
  await visit.locator('.times button').last().click();
  await visit.getByRole('button', { name: 'Save new time' }).click();
  await expect(page.getByRole('status')).toContainText('Visit rescheduled');
  await visit.getByRole('button', { name: 'Pay now' }).click();
  await visit.getByRole('button', { name: 'Open payment' }).click();
  await expect(visit).toContainText('Local demo payment');
  await visit.getByRole('button', { name: 'Simulate success' }).click();
  await expect(visit).toContainText('· paid');
  await visit.getByRole('button', { name: 'Cancel visit' }).click();
  await visit.getByRole('button', { name: 'Confirm cancellation' }).click();
  await expect(visit.locator('.badge')).toHaveText('cancelled');
});
test('employee can save working hours and inspect assigned visits', async ({ page }) => {
  await login(page, 'employee@salonsync.test');
  await page.getByRole('link', { name: 'Working hours', exact: true }).click();
  await expect(page.getByLabel('Opens')).toHaveValue('09:00');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status')).toContainText('Working hours saved');
  await page.getByRole('link', { name: 'Appointments', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your schedule' })).toBeVisible();
});
test('owner can explore revenue and manage the service catalogue', async ({ page }) => {
  await login(page, 'owner@salonsync.test');
  await page.getByRole('link', { name: 'Analytics', exact: true }).click();
  await page.getByRole('button', { name: 'Last 30 days' }).click();
  await expect(page.locator('.recharts-surface').first()).toBeVisible();
  await snap(page, 'analytics');
  await page.locator('.side').getByRole('link', { name: 'Services', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search services' }).fill('Signature');
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
  await expect(page.getByLabel('Service name')).toHaveValue('Signature cut');
  await page.getByRole('button', { name: 'Save service' }).click();
  await expect(page.getByRole('status')).toContainText('Changes saved');
});
