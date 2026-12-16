const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', error => errors.push(error.message));
    await page.route('https://accounts.google.com/**', route => route.abort());
    await page.route('https://matreshka-drop.nekit-legislations.workers.dev/**', async route => {
      const url = new URL(route.request().url());
      const now = Date.now();
      const user = { id: 'google:test-user', username: 'test@example.com', first_name: 'Тестовый игрок', nickname: 'Tester', balance: 100000, is_admin: false };
      let data = { ok: true };
      if (url.pathname === '/api/auth/google-login') data = { token: 'browser-smoke-token', user };
      else if (url.pathname === '/api/me') data = { user };
      else if (url.pathname === '/api/transactions') data = { transactions: [] };
      else if (url.pathname === '/api/casino/active') data = { session: null };
      else if (url.pathname === '/api/crash/state') data = {
        round: { round_id: 'smoke-round', phase: 'betting', betting_started_at: now, flight_started_at: null, crash_multiplier: null, finished_at: null, current_multiplier: 1 },
        ownBet: null, bets: [], history: [], totalStake: 0, balance: user.balance, serverNow: now
      };
      else if (url.pathname === '/api/referrals') data = { code: 'SMOKE123', total: 0, qualified: 0, claimed: [], tiers: [] };
      else if (url.pathname === '/api/online') data = { online: 1 };
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });

    await page.goto('file://' + path.join(process.cwd(), 'index.html'), { waitUntil: 'domcontentloaded' });
    await page.locator('.md-auth-form').waitFor();
    assert.equal(await page.locator('.md-auth-santa-cap').count(), 1, 'Christmas cap should render on auth card');
    assert.equal(await page.locator('#googleSignInFallback').isVisible(), true, 'Google sign-in fallback should be visible');

    await page.setViewportSize({ width: 390, height: 844 });
    const authLayout = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      card: document.querySelector('.md-auth-form')?.getBoundingClientRect().width
    }));
    assert.ok(authLayout.scrollWidth <= authLayout.width + 1, 'Auth screen overflows horizontally on mobile');
    assert.ok(authLayout.card > 0 && authLayout.card <= authLayout.width, 'Auth card does not fit mobile viewport');

    await page.evaluate(() => finishGoogleLogin('mock-google-credential'));
    await page.locator('#main:not(.hidden)').waitFor();
    await page.locator('#home.active').waitFor();

    const games = [
      ['mines', '.premium-mine-cell', 25],
      ['higher', '.premium-coin', 1],
      ['plinko', '#plinkoCanvas', 1],
      ['double', '#doubleTable', 1],
      ['keno', '.keno-number', 40],
      ['nuts', '.nuts-cell', 35],
      ['crash', '#crashFlight svg', 1]
    ];
    for (const [game, selector, expected] of games) {
      await page.evaluate(type => openGame(type), game);
      await page.locator(selector).first().waitFor({ timeout: 5000 });
      assert.equal(await page.locator(selector).count(), expected, game + ' board element count');
      const board = await page.locator('#gameBoard').innerText();
      assert.ok(board.trim().length > 0, game + ' board should not be empty');
    }

    await page.setViewportSize({ width: 390, height: 844 });
    const gameLayout = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth
    }));
    assert.ok(gameLayout.scrollWidth <= gameLayout.width + 1, 'Game screen overflows horizontally on mobile');
    assert.deepEqual(errors, [], 'Browser runtime errors detected');
    console.log('Browser smoke passed: Google auth shell, mobile layout, and all 7 game boards.');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exit(1);
});
