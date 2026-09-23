import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const browser = await chromium.launch({ ...(executablePath ? {executablePath} : {}) });
try {
  await fs.mkdir('../screenshots', {recursive:true});
  const page = await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2});
  await page.route('https://**/*', route => route.abort());
  await page.goto('http://127.0.0.1:4173');
  await page.locator('#openMazeHub').waitFor();
  await page.screenshot({path:'../screenshots/01-home.png'});
  await page.locator('#openMazeHub').click(); await page.locator('#openPracticeMenu').click();
  await page.screenshot({path:'../screenshots/02-practice.png'});
  await page.evaluate(() => SoundDrawNavigation.home());
  await page.locator('#openMazeHub').click(); await page.locator('#openGameMenu').click();
  await page.screenshot({path:'../screenshots/03-maze-menu.png'});
  await page.locator('#openRankingFromGameMenu').click();
  await page.screenshot({path:'../screenshots/04-age-screen.png'});
  await page.locator('[data-age="child"]').click();
  await page.locator('#rankingTitle').waitFor();
  await page.screenshot({path:'../screenshots/05-device-records.png'});
  const svg = await fs.readFile('www/icon.svg','utf8');
  for (const [density,size] of [['mdpi',48],['hdpi',72],['xhdpi',96],['xxhdpi',144],['xxxhdpi',192]]) {
    await page.setViewportSize({width:size,height:size});
    await page.setContent(`<html><body style="margin:0;width:100vw;height:100vh">${svg}</body></html>`);
    await page.screenshot({path:`android/app/src/main/res/mipmap-${density}/ic_launcher.png`,omitBackground:true,scale:'css'});
    await page.setContent(`<html><body style="margin:0;width:100vw;height:100vh;border-radius:50%;overflow:hidden">${svg}</body></html>`);
    await page.screenshot({path:`android/app/src/main/res/mipmap-${density}/ic_launcher_round.png`,omitBackground:true,scale:'css'});
  }
  await page.setViewportSize({width:512,height:512});
  await page.setContent(`<html><body style="margin:0;width:100vw;height:100vh">${svg}</body></html>`);
  await page.screenshot({path:'../screenshots/store-icon.png',scale:'css'});
  await page.setViewportSize({width:1024,height:500});
  await page.setContent(`<html><body style="margin:0;width:1024px;height:500px;background:linear-gradient(125deg,#101527,#253968);color:#f8fbff;font-family:system-ui;display:flex;align-items:center;justify-content:center;gap:64px"><div style="width:236px;height:236px">${svg}</div><div><div style="font-size:64px;font-weight:850;letter-spacing:-2px">Sound Draw</div><div style="font-size:30px;margin-top:20px;color:#c8d6f4">소리가 그림이 되는 순간</div><div style="font-size:20px;margin-top:26px;color:#79daca">자유 그리기 · 연습 코스 · 랜덤 미로</div></div></body></html>`);
  await page.screenshot({path:'../screenshots/feature-graphic.png',scale:'css'});
} finally { await browser.close(); }
