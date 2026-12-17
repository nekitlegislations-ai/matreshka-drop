const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  try {
    const workerUrl = 'https://matreshka-drop.nekit-legislations.workers.dev';
    const healthResponse = await fetch(workerUrl + '/health', { signal: AbortSignal.timeout(10000), cache: 'no-store' });
    const health = await healthResponse.json();
    assert.ok(healthResponse.ok && health.ok && health.db, 'Live Worker/D1 health check failed: ' + JSON.stringify(health));
    const authProbeResponse = await fetch(workerUrl + '/api/auth/google-login', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ credential: '' }),
      signal: AbortSignal.timeout(10000)
    });
    const authProbe = await authProbeResponse.json();
    assert.equal(authProbeResponse.status, 400, 'Google auth endpoint or AUTH_SECRET is not configured: ' + JSON.stringify(authProbe));
    const liveGooglePage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await liveGooglePage.goto('https://nekitlegislations-ai.github.io/matreshka-drop/', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await liveGooglePage.locator('#auth:not(.hidden)').waitFor({ timeout: 15000 });
    const liveGoogleFrame = liveGooglePage.locator('#googleSignInNativeButton iframe');
    await liveGoogleFrame.waitFor({ timeout: 20000 });
    const liveGoogleBox = await liveGoogleFrame.boundingBox();
    assert.ok(liveGoogleBox && liveGoogleBox.width > 150 && liveGoogleBox.height > 30, 'Real Google Sign-In iframe did not render at a clickable size');
    assert.equal(await liveGooglePage.evaluate(() => googleSignInReady), true, 'Real Google Sign-In did not initialize on the published site');
    await liveGooglePage.close();

    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', error => errors.push(error.message));
    await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: `window.google={accounts:{id:{
        initialize(config){window.__googleCredentialCallback=config.callback},
        renderButton(target){const button=document.createElement('button');button.id='mockGoogleButton';button.type='button';button.textContent='Continue with Google';button.addEventListener('click',()=>window.__googleCredentialCallback({credential:'mock-google-credential'}));target.appendChild(button)},
        prompt(callback){window.__googlePromptCalled=true;callback?.({isNotDisplayed:()=>false,isSkippedMoment:()=>false})}
      }}}`
    }));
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
    await page.locator('.md-red-card').waitFor();
    await page.locator('#mockGoogleButton').waitFor();
    assert.equal(await page.locator('#googleSignInFallback').isVisible(), false, 'Fallback should hide only after a Google button is rendered');
    assert.equal(await page.evaluate(() => googleSignInReady), true, 'Google button should initialize');
    const authButtons = await page.evaluate(() => ({
      login: getComputedStyle(document.querySelector('#loginBtn')).backgroundColor,
      loginTab: getComputedStyle(document.querySelector('#authLoginTab')).backgroundColor,
      registerTab: getComputedStyle(document.querySelector('#authRegisterTab')).backgroundColor
    }));
    assert.deepEqual(authButtons, {
      login: 'rgb(5, 5, 6)',
      loginTab: 'rgb(5, 5, 6)',
      registerTab: 'rgb(5, 5, 6)'
    }, 'Auth buttons should remain black');

    await page.setViewportSize({ width: 390, height: 844 });
    const authLayout = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      card: document.querySelector('.md-red-card')?.getBoundingClientRect().width
    }));
    assert.ok(authLayout.scrollWidth <= authLayout.width + 1, 'Auth screen overflows horizontally on mobile');
    assert.ok(authLayout.card > 0 && authLayout.card <= authLayout.width, 'Auth card does not fit mobile viewport');

    await page.locator('#mockGoogleButton').click();
    await page.locator('#main:not(.hidden)').waitFor();
    await page.locator('#home.active').waitFor();
    await page.waitForFunction(() => (document.querySelector('#balance .drop-currency-value')?.textContent || '').replace(/[\\s\\u00a0]/g, '') === '100000', { timeout: 10000 });
    const postLogin = await page.evaluate(() => ({
      authDisplay: getComputedStyle(document.querySelector('#auth')).display,
      authVisibility: getComputedStyle(document.querySelector('#auth')).visibility,
      authPointerEvents: getComputedStyle(document.querySelector('#auth')).pointerEvents,
      balance: document.querySelector('#balance .drop-currency-value')?.textContent || '',
      navVisible: getComputedStyle(document.querySelector('#nav')).display !== 'none'
    }));
    assert.equal(postLogin.authDisplay, 'none', 'Auth overlay must be removed after login');
    assert.equal(postLogin.authVisibility, 'hidden', 'Auth overlay must not cover the app');
    assert.equal(postLogin.authPointerEvents, 'none', 'Auth overlay must not intercept clicks');
    assert.equal(postLogin.balance.replace(/[\\s\\u00a0]/g, ''), '100000', 'Balance must render immediately after login');
    assert.equal(postLogin.navVisible, true, 'Bottom navigation must be visible after login');
    await page.locator('#nav [data-page="games"]').click();
    await page.locator('#games.active').waitFor();
    await page.locator('#nav [data-page="bonuses"]').click();
    await page.locator('#bonuses.active').waitFor();
    await page.locator('#nav [data-page="profile"]').click();
    await page.locator('#profile.active').waitFor();
    await page.locator('.md-header-balance').click();
    await page.locator('#wallet.active').waitFor();
    await page.locator('#nav [data-page="home"]').click();
    await page.locator('#home.active').waitFor();

    await page.locator('.avatar-btn').click();
    await page.locator('#profileDrawer:not(.hidden)').waitFor();
    await page.locator('.md-profile-drawer-user').click();
    await page.locator('#profileDrawer.hidden').waitFor();
    await page.locator('#profile.active .md-profile-editor-card').waitFor();
    await page.locator('#profile .profile-avatar-options button').nth(1).click();
    assert.equal((await page.locator('#profileAvatar').innerText()).trim(), '🐼', 'Profile avatar selection must update');

    const fallbackPage = await browser.newPage();
    let popupCount = 0;
    fallbackPage.on('popup', () => popupCount++);
    await fallbackPage.route('https://accounts.google.com/**', route => route.abort());
    await fallbackPage.goto('file://' + path.join(process.cwd(), 'index.html'), { waitUntil: 'domcontentloaded' });
    await fallbackPage.locator('#googleSignInFallback').waitFor();
    await fallbackPage.locator('#googleSignInFallback').click();
    await fallbackPage.locator('#googleAuthDiagnostic:not([hidden])').waitFor();
    assert.match(await fallbackPage.locator('#googleAuthDiagnostic').innerText(), /не удалось загрузить Google/i);
    assert.equal(popupCount, 0, 'Fallback must not open a blank popup when Google SDK is unavailable');
    await fallbackPage.close();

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
    console.log('Browser smoke passed: Google button render/callback, SDK fallback, mobile layout, and all 7 game boards.');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exit(1);
});
