import { expect, test, type Page } from '@playwright/test';

/** Design-system rules measured in the real page. The static ones are in checks/repo-rules.test.ts. */

async function openEditedStudio(page: Page) {
  await page.goto('./');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Find the whistle', exact: true }).click();
  await page.getByRole('button', { name: 'Reduce selection', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Edit history' }).getByRole('listitem')).toHaveCount(
    1,
  );
}

/** Opens the How it works dialog, the studio's other text-heavy state. */
async function openMethodDialog(page: Page) {
  await page.getByRole('button', { name: 'How it works' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
}

/** Every visible element that holds its own text and is set below 9px. */
async function textBelowFloor(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('body *')]
      .filter((element) => {
        const ownText = [...element.childNodes].some(
          (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim(),
        );
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return (
          ownText &&
          box.width > 0 &&
          box.height > 0 &&
          style.visibility !== 'hidden' &&
          !element.closest('.sr-only, [aria-hidden="true"]') &&
          parseFloat(style.fontSize) < 9
        );
      })
      .map(
        (element) =>
          `${element.className || element.tagName}: ${getComputedStyle(element).fontSize}`,
      ),
  );
}

test('no visible text is smaller than 9px', async ({ page }) => {
  await openEditedStudio(page);
  expect(await textBelowFloor(page), 'in the edited studio').toEqual([]);
  await openMethodDialog(page);
  expect(await textBelowFloor(page), 'in the How it works dialog').toEqual([]);
});

/** Controls under root smaller than 24 by 24px, apart from links inside running text. */
async function smallTargets(page: Page, root: string) {
  return page.evaluate(
    (root) =>
      [
        ...document
          .querySelector(root)!
          .querySelectorAll<HTMLElement>(
            'button, a[href], select, input:not([type="hidden"]):not([type="file"]), [role="button"]',
          ),
      ]
        .filter((element) => {
          const box = element.getBoundingClientRect();
          return (
            box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden'
          );
        })
        // A link sits in running text when its parent holds words of its own around it
        // ("Built by <a>…</a> with AI."). A link among other controls, as in a nav, does not.
        .filter(
          (element) =>
            !(
              element.tagName === 'A' &&
              [...(element.parentElement?.childNodes ?? [])].some(
                (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim(),
              )
            ),
        )
        .filter((element) => {
          const box = element.getBoundingClientRect();
          return box.width < 24 || box.height < 24;
        })
        .map((element) => {
          const box = element.getBoundingClientRect();
          const name =
            element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 30);
          return `${name}: ${Math.round(box.width)}×${Math.round(box.height)}px`;
        }),
    root,
  );
}

// WCAG 2.2 AA target size (2.5.8): at least 24 by 24 CSS px. Links inside running text are
// exempt, as WCAG allows. The design system's 44px goal for new controls is not met by the
// current phone layout; see docs/design-system.md.
test('phone controls are at least 24 by 24px', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Touch target size is a phone rule.');
  await openEditedStudio(page);
  expect(await smallTargets(page, 'body')).toEqual([]);
  await openMethodDialog(page);
  expect(await smallTargets(page, 'dialog[open]')).toEqual([]);
});

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  // Checks the computed styles, not just what happens to be running when the test looks, so a
  // short entrance animation that has already finished still counts.
  test('nothing is set to animate or transition', async ({ page }) => {
    const moving = () =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('*')].flatMap((element) =>
          [null, '::before', '::after'].flatMap((pseudo) => {
            const style = getComputedStyle(element, pseudo);
            const seconds = (list: string) =>
              list
                .split(',')
                .map((time) => parseFloat(time) * (time.trim().endsWith('ms') ? 0.001 : 1));
            const animates =
              style.animationName !== 'none' && seconds(style.animationDuration).some((s) => s > 0);
            const transitions = seconds(style.transitionDuration).some((s) => s > 0);
            return animates || transitions
              ? [
                  `${element.className || element.tagName}${pseudo ?? ''}: ${style.animationName} ${style.transitionDuration}`,
                ]
              : [];
          }),
        ),
      );
    await openEditedStudio(page);
    expect(await moving(), 'in the edited studio').toEqual([]);
    await openMethodDialog(page);
    expect(await moving(), 'in the How it works dialog').toEqual([]);
  });
});

test('editing, reading the method and exporting make no request to another site', async ({
  page,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  const elsewhere: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (!['data:', 'blob:'].includes(url.protocol) && url.origin !== origin)
      elsewhere.push(request.url());
  });
  await openEditedStudio(page);
  await openMethodDialog(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export WAV', exact: true }).click();
  await download;
  expect(elsewhere, 'Audio and edits stay in the browser.').toEqual([]);
});
