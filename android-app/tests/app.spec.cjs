const { test, expect } = require('@playwright/test');
test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
});
async function audioFixture(page) {
  await page.addInitScript(() => {
    window.testStreams = [];
    window.testContexts = [];
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext();
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      const sink = ctx.createMediaStreamDestination();
      oscillator.frequency.value = 220; gain.gain.value = 0.16;
      oscillator.connect(gain); gain.connect(sink); oscillator.start();
      window.testStreams.push(sink.stream); window.testContexts.push(ctx);
      return sink.stream;
    };
  });
}
test('microphone stop releases its actual audio track', async ({ page }) => {
  await audioFixture(page); await page.goto('/');
  await page.locator('#startMic').click();
  await expect.poll(() => page.evaluate(() => SoundDraw.getState().micRunning)).toBe(true);
  await page.evaluate(() => SoundDraw.stopMicrophone(false));
  expect(await page.evaluate(() => testStreams[0].getAudioTracks()[0].readyState)).toBe('ended');
});
test('backgrounding releases audio and clears touching', async ({ page }) => {
  await audioFixture(page); await page.goto('/'); await page.locator('#startMic').click();
  await expect.poll(() => page.evaluate(() => SoundDraw.getState().micRunning)).toBe(true);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(await page.evaluate(() => testStreams[0].getAudioTracks()[0].readyState)).toBe('ended');
  expect(await page.evaluate(() => SoundDraw.getState().micRunning)).toBe(false);
});
test('late permission resolution cannot restart a cancelled microphone', async ({ page }) => {
  await audioFixture(page); await page.goto('/');
  await page.evaluate(() => {
    const original = navigator.mediaDevices.getUserMedia;
    navigator.mediaDevices.getUserMedia = async () => { await new Promise(resolve => window.resolvePermission = resolve); return original(); };
    window.pendingStart = SoundDraw.startMicrophone();
  });
  await page.evaluate(() => { SoundDraw.stopMicrophone(); window.resolvePermission(); });
  expect(await page.evaluate(() => window.pendingStart)).toBe(false);
  expect(await page.evaluate(() => testStreams[0].getAudioTracks()[0].readyState)).toBe('ended');
});
test('permission denial is explained in Korean and home remains usable', async ({ page }) => {
  await page.addInitScript(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Permission denied', 'NotAllowedError'); }; });
  await page.goto('/'); await page.locator('#startMic').click();
  await expect(page.locator('#error')).toContainText('마이크 권한');
  await expect(page.locator('#startLayer')).toBeVisible();
});

test('opening the app does not contact Firebase or create an anonymous account', async ({ page }) => {
  const external = [];
  page.on('request', request => { if (request.url().startsWith('https:')) external.push(request.url()); });
  await page.goto('/');
  await expect(page.locator('#openMazeHub')).toBeVisible();
  await page.waitForTimeout(500);
  expect(external).toEqual([]);
});

test('offline ranking explains connectivity while game menus keep working', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.locator('#openMazeHub')).toBeVisible();
  await context.setOffline(true);
  await page.locator('#openMazeHub').click();
  await page.locator('#openGameMenu').click();
  await page.locator('#openRankingFromGameMenu').click();
  await page.locator('[data-age="adult"]').click();
  await expect(page.locator('#rankingStatus')).toContainText('인터넷');
  await page.locator('#closeRanking').click();
  await expect(page.locator('#mazeDifficulty')).toBeVisible();
});

test('children save and delete device-only records with no external requests', async ({ page }) => {
  const external = [];
  page.on('request', request => { if (request.url().startsWith('https:')) external.push(request.url()); });
  await page.goto('/');
  await page.evaluate(() => {
    document.getElementById('startLayer').classList.add('hidden');
    document.getElementById('mazeResult').classList.remove('hidden');
    dispatchEvent(new CustomEvent('sounddraw:maze-complete', { detail: { attemptId: 'child-test-1', difficulty: 'easy', soundBreaks: 2, elapsedMs: 9000, pathLength: 10, turns: 4, deadEnds: 0 } }));
  });
  await page.locator('#rankingNickname').fill('작은별');
  await page.locator('#saveMazeScore').click();
  await page.locator('[data-age="child"]').click();
  await expect(page.locator('#rankingSaveStatus')).toContainText('이 기기에 저장');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('soundDrawLocalRecords')).length)).toBe(1);
  await page.locator('#openRankingFromResult').click();
  await expect(page.locator('#rankingTitle')).toHaveText('내 기기 미로 기록');
  await expect(page.locator('#rankingList')).toContainText('작은별');
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#deleteMyRecords').click();
  await expect(page.locator('#rankingStatus')).toContainText('삭제했어요');
  expect(external).toEqual([]);
});

test('adult publication requires explicit consent before Firebase is contacted', async ({ page }) => {
  const external = [];
  page.on('request', request => { if (request.url().startsWith('https:')) external.push(request.url()); });
  await page.goto('/');
  await page.evaluate(() => {
    document.getElementById('startLayer').classList.add('hidden');
    document.getElementById('mazeResult').classList.remove('hidden');
    dispatchEvent(new CustomEvent('sounddraw:maze-complete', { detail: { attemptId: 'adult-test-1', difficulty: 'easy', soundBreaks: 1, elapsedMs: 9000, pathLength: 10, turns: 4, deadEnds: 0 } }));
  });
  await page.locator('#rankingNickname').fill('테스트'); await page.locator('#saveMazeScore').click();
  await page.locator('[data-age="adult"]').click();
  await expect(page.locator('#rankingSaveStatus')).toContainText('공개에 동의');
  expect(external).toEqual([]);
});

test('draw, undo and PNG download work with a synthetic audio stream', async ({ page }) => {
  await audioFixture(page); await page.goto('/'); await page.locator('#startMic').click();
  await expect.poll(() => page.evaluate(() => SoundDraw.getState().voiceActive)).toBe(true);
  const before = await page.locator('#canvas').evaluate(canvas => canvas.toDataURL());
  await page.mouse.move(100, 340); await page.mouse.down(); await page.mouse.move(250, 450, { steps: 15 }); await page.mouse.up();
  expect(await page.locator('#canvas').evaluate(canvas => canvas.toDataURL())).not.toBe(before);
  const download = page.waitForEvent('download'); await page.locator('#save').click();
  expect((await download).suggestedFilename()).toMatch(/^sound-draw-.*\.png$/);
  await page.locator('#undo').click();
  await expect.poll(() => page.locator('#canvas').evaluate(canvas => canvas.toDataURL())).toBe(before);
});

test('practice and maze start, home stops microphone, and small landscape menus scroll', async ({ page }) => {
  await audioFixture(page); await page.goto('/');
  await page.locator('#openMazeHub').click(); await page.locator('#openPracticeMenu').click();
  await page.locator('[data-course="ㄱ"]').click();
  await expect.poll(() => page.evaluate(() => SoundDrawGame.active)).toBe(true);
  await page.evaluate(() => SoundDrawNavigation.home());
  expect(await page.evaluate(() => SoundDraw.getState().micRunning)).toBe(false);
  await page.locator('#openMazeHub').click(); await page.locator('#openGameMenu').click();
  await page.locator('[data-maze-difficulty="easy"]').click();
  await expect(page.locator('body')).toHaveClass(/mazeMode/);
  await page.evaluate(() => SoundDrawNavigation.home());
  await page.setViewportSize({ width: 740, height: 360 });
  await page.locator('#openMazeHub').click(); await page.locator('#openGameMenu').click();
  await expect(page.locator('#openRankingFromGameMenu')).toBeVisible();
  expect(await page.locator('#mazeDifficulty > section').evaluate(el => getComputedStyle(el).overflowY)).toBe('auto');
});

test('cached web app reloads offline and privacy stays available', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#openMazeHub')).toBeVisible();
  await page.locator('#openPrivacy').click();
  await expect(page.frameLocator('#privacyLayer iframe').locator('h1')).toHaveText('Sound Draw 개인정보처리방침');
});
