import { test, expect, openGuardedContext } from "../lib/fixtures.mjs";
import { pointerInput, tapOrClick, waitForVoice } from "../lib/app.mjs";
import { projectContextOptions } from "../lib/offline.mjs";
import { solveMaze } from "../lib/maze-solver.mjs";
import { runMaze } from "../lib/maze-run.mjs";

async function openDifficultyMenu(page, testInfo) {
  await tapOrClick(page, "#openMazeHub", testInfo);
  await tapOrClick(page, "#openGameMenu", testInfo);
  await expect(page.locator("#mazeDifficulty")).toBeVisible();
}

async function openByCode(page, testInfo, code) {
  await openDifficultyMenu(page, testInfo);
  await page.fill("#mazeCodeInput", code);
  await tapOrClick(page, "#openMazeCode", testInfo);
}

const canvasHash = page => page.evaluate(() => {
  const canvas = document.getElementById("courseCanvas");
  const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
  let hash = 0x811C9DC5;
  for (let i = 0; i < data.length; i += 7) hash = Math.imul(hash ^ data[i], 0x01000193) >>> 0;
  return `${canvas.width}x${canvas.height}:${hash.toString(16)}`;
});

test.describe("오늘의 미로와 미로 코드", () => {
  test("같은 코드는 다른 브라우저에서도 같은 미로이고, 다른 코드는 다른 미로다", async ({ page, browser }, testInfo) => {
    await page.goto("/");
    await openByCode(page, testInfo, "E7K2QF");
    await expect(page.locator("body")).toHaveClass(/mazeMode/);
    expect(await page.evaluate(() => window.SoundDrawGame.mazeCode)).toBe("E7K2QF");
    const first = await canvasHash(page);

    const other = await openGuardedContext(browser, { contextOptions: projectContextOptions(testInfo) });
    try {
      const otherPage = await other.context.newPage();
      await otherPage.goto(testInfo.project.use.baseURL);
      await openByCode(otherPage, testInfo, "E7K2QF");
      await expect(otherPage.locator("body")).toHaveClass(/mazeMode/);
      expect(await canvasHash(otherPage)).toBe(first);
      await tapOrClick(otherPage, "#mazeMenu", testInfo);
      await otherPage.fill("#mazeCodeInput", "E7K2QG");
      await tapOrClick(otherPage, "#openMazeCode", testInfo);
      await expect.poll(() => otherPage.evaluate(() => window.SoundDrawGame.mazeCode)).toBe("E7K2QG");
      expect(await canvasHash(otherPage)).not.toBe(first);
    } finally {
      await other.close();
    }
  });

  test("코드 입력은 소문자·혼동 글자를 바로잡고, 형식이 틀리면 안내한다", async ({ page }, testInfo) => {
    await page.goto("/");
    await openDifficultyMenu(page, testInfo);
    for (const wrong of ["X12345", "E7K2Q", "E7K2QU", ""]) {
      await page.fill("#mazeCodeInput", wrong);
      await tapOrClick(page, "#openMazeCode", testInfo);
      await expect(page.locator("#mazeCodeError")).toContainText("미로 코드는");
      await expect(page.locator("body")).not.toHaveClass(/mazeMode/);
    }
    await page.fill("#mazeCodeInput", " n0-ilo1 ");
    await tapOrClick(page, "#openMazeCode", testInfo);
    await expect.poll(() => page.evaluate(() => window.SoundDrawGame.mazeCode)).toBe("N01101");
    await expect(page.locator("#mazeMenu")).toHaveText("미로 · 보통");
  });

  test("오늘의 미로는 한국 날짜가 같으면 같고, 자정(KST)이 지나면 바뀐다", async ({ page }, testInfo) => {
    await page.clock.setFixedTime(new Date("2026-12-30T00:30:00Z"));
    await page.goto("/");
    const morning = await page.evaluate(() => window.SoundDrawMaze.dailyCode("easy"));
    await page.clock.setFixedTime(new Date("2026-12-30T14:59:00Z"));
    expect(await page.evaluate(() => window.SoundDrawMaze.dailyCode("easy"))).toBe(morning);
    await openDifficultyMenu(page, testInfo);
    await expect(page.locator("#dailyMazeDate")).toHaveText("12월 30일");
    await tapOrClick(page, '[data-daily-difficulty="easy"]', testInfo);
    await expect.poll(() => page.evaluate(() => window.SoundDrawGame.mazeCode)).toBe(morning);

    await page.clock.setFixedTime(new Date("2026-12-30T15:01:00Z"));
    const nextDay = await page.evaluate(() => window.SoundDrawMaze.dailyCode("easy"));
    expect(nextDay).not.toBe(morning);
    expect(nextDay).toMatch(/^E[0-9A-HJKMNP-TV-Z]{5}$/);
    expect(await page.evaluate(() => window.SoundDrawMaze.dailyCode("hard"))).toMatch(/^H/);
    await tapOrClick(page, "#mazeMenu", testInfo);
    await expect(page.locator("#dailyMazeDate")).toHaveText("12월 31일");
  });

  test("씨앗 1–1000 모두 정답 경로가 있고, 같은 씨앗은 같은 미로, 코드는 씨앗으로 되돌아간다", async ({ page }) => {
    await page.goto("/");
    const result = await page.evaluate(() => {
      const problems = [];
      const reachable = maze => {
        const { rows, cols, openings, start, metrics } = maze;
        const seen = new Set([start.row * cols + start.col]);
        const queue = [[start.row, start.col]];
        const steps = [[-1, 0, 1], [0, 1, 2], [1, 0, 4], [0, -1, 8]];
        while (queue.length) {
          const [row, col] = queue.shift();
          for (const [dr, dc, bit] of steps) {
            if (!(openings[row * cols + col] & bit)) continue;
            const next = (row + dr) * cols + col + dc;
            if (!seen.has(next)) { seen.add(next); queue.push([row + dr, col + dc]); }
          }
        }
        return seen.has(metrics.goal.row * cols + metrics.goal.col) && seen.size === rows * cols;
      };
      for (const difficulty of ["easy", "normal", "hard"]) {
        for (let seed = 1; seed <= 1000; seed++) {
          const maze = window.SoundDrawMaze.generate(difficulty, seed);
          if (!reachable(maze)) problems.push(`${difficulty} ${seed} 경로 없음`);
          if (seed <= 100 && JSON.stringify(window.SoundDrawMaze.generate(difficulty, seed)) !== JSON.stringify(maze)) {
            problems.push(`${difficulty} ${seed} 결과가 다름`);
          }
          const code = window.SoundDrawMaze.codeFor(difficulty, seed);
          const parsed = window.SoundDrawMaze.parseCode(code);
          if (parsed.seed !== seed || parsed.difficulty !== difficulty) problems.push(`${code} 되돌리기 실패`);
        }
      }
      const max = window.SoundDrawMaze.parseCode(window.SoundDrawMaze.codeFor("hard", 0x1FFFFFF));
      return { problems, maxSeed: max.seed, maxCode: max.code };
    });
    expect(result.problems).toEqual([]);
    expect(result).toMatchObject({ maxSeed: 0x1FFFFFF, maxCode: "HZZZZZ" });
  });

  test("완주하면 결과 카드에 코드가 보이고 복사되며, 기록에는 남고 랭킹 저장에는 들어가지 않는다", async ({ page, context }, testInfo) => {
    test.setTimeout(90_000);
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: testInfo.project.use.baseURL });
    await page.goto("/");
    await openByCode(page, testInfo, "E00042");
    await waitForVoice(page);
    const solution = await solveMaze(page, "easy");
    await page.evaluate(() => {
      window.__completed = [];
      addEventListener("sounddraw:maze-complete", event => window.__completed.push(event.detail));
    });
    await runMaze(page, await pointerInput(page, testInfo), solution, { overshootMs: 100 });
    await expect(page.locator("#mazeResult")).toBeVisible();
    await expect(page.locator("#mazeCodeText")).toHaveText("E00042");
    expect((await page.evaluate(() => window.__completed))[0].mazeCode).toBe("E00042");
    const record = await page.evaluate(() => JSON.parse(localStorage.getItem("soundDrawRecords")).maze[0]);
    expect(record.code).toBe("E00042");

    await tapOrClick(page, "#copyMazeCode", testInfo);
    await expect(page.locator("#mazeCodeStatus")).toHaveText("복사했어요.");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("E00042");

    // 같은 미로를 다시 하면 그 미로의 이전 기록과 비교한다
    await page.evaluate(detail => dispatchEvent(new CustomEvent("sounddraw:maze-complete", {
      detail: { ...detail, attemptId: "again", soundBreaks: detail.soundBreaks + 2 }
    })), (await page.evaluate(() => window.__completed))[0]);
    await expect(page.locator("#personalBest")).toContainText("이 미로 내 최고");

    await page.fill("#rankingNickname", "코드시험");
    await tapOrClick(page, "#saveMazeScore", testInfo);
    await expect(page.locator("#rankingSaveStatus")).toHaveText("랭킹에 저장됐어요.");
    const write = await page.evaluate(() => globalThis.__fb.writes[0].data);
    expect(write).not.toHaveProperty("mazeCode");
    expect(Object.keys(write).sort()).toEqual(
      ["createdAt", "deadEnds", "difficulty", "elapsedMs", "nickname", "pathLength", "soundBreaks", "turns", "uid"]
    );

    await tapOrClick(page, "#newMaze", testInfo);
    await expect.poll(() => page.evaluate(() => window.SoundDrawGame.mazeCode)).not.toBe("E00042");
    expect(await page.evaluate(() => window.SoundDrawGame.mazeCode)).toMatch(/^E[0-9A-HJKMNP-TV-Z]{5}$/);
  });

  test("클립보드를 쓸 수 없으면 코드를 선택해 두고 안내한다", async ({ page }, testInfo) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new Error("denied")) } });
    });
    await page.goto("/");
    await openByCode(page, testInfo, "H12345");
    await page.evaluate(() => {
      document.getElementById("mazeCodeText").textContent = window.SoundDrawGame.mazeCode;
      document.getElementById("mazeResult").classList.remove("hidden");
    });
    await tapOrClick(page, "#copyMazeCode", testInfo);
    await expect(page.locator("#mazeCodeStatus")).toHaveText("코드를 길게 눌러 복사해 주세요.");
    expect(await page.evaluate(() => getSelection().toString())).toBe("H12345");
  });
});
