// #courseCanvas 픽셀만 보고 랜덤 미로를 읽는다(앱 내부 상태는 쓰지 않음).
// random-maze.js의 buildGeometry와 같은 식으로 칸 중심을 구하고, 두 칸 중심 사이가
// 밝은 통로색이면 연결된 것으로 본다. 그다음 BFS로 출발점→도착점 경로를 푼다.
export const MAZE_PROFILES = { easy: [8, 6], normal: [11, 8], hard: [14, 10] };

export async function solveMaze(page, difficulty) {
  const [rows, cols] = MAZE_PROFILES[difficulty];
  return page.evaluate(({ rows, cols }) => {
    const stage = document.getElementById("stage").getBoundingClientRect();
    const canvas = document.getElementById("courseCanvas");
    const scale = canvas.width / stage.width;
    const image = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    const pixel = (x, y) => {
      const index = (Math.round(y * scale) * canvas.width + Math.round(x * scale)) * 4;
      return [image[index], image[index + 1], image[index + 2]];
    };
    const availableWidth = Math.max(180, stage.width - 36);
    const availableHeight = Math.max(220, stage.height - 76);
    const cell = Math.min(availableWidth / cols, availableHeight / rows);
    const left = (stage.width - cell * cols) / 2;
    const top = 54 + (availableHeight - cell * rows) / 2;
    const center = (row, col) => ({ x: left + (col + .5) * cell, y: top + (row + .5) * cell });
    const isLight = ([r, g, b]) => r > 200 && g > 200 && b > 200;
    const isGreen = ([r, g, b]) => g > 150 && r < 170 && b < 120;
    const isRed = ([r, g, b]) => r > 200 && g < 120 && b < 120;

    // 출발·도착 표시는 칸 중심 주변 원 안의 색 화소 수로 찾는다(가운데에 흰 모양이 있어도 됨).
    const markerScore = (row, col, test) => {
      const c = center(row, col);
      let count = 0;
      for (let dy = -.3; dy <= .3; dy += .06) {
        for (let dx = -.3; dx <= .3; dx += .06) {
          if (test(pixel(c.x + dx * cell, c.y + dy * cell))) count++;
        }
      }
      return count;
    };
    let start = null;
    let goal = null;
    let bestStart = 0;
    let bestGoal = 0;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const green = markerScore(row, col, isGreen);
        const red = markerScore(row, col, isRed);
        if (green > bestStart) { bestStart = green; start = [row, col]; }
        if (red > bestGoal) { bestGoal = red; goal = [row, col]; }
      }
    }
    const open = (row, col, row2, col2) => {
      const a = center(row, col);
      const b = center(row2, col2);
      return isLight(pixel((a.x + b.x) / 2, (a.y + b.y) / 2));
    };
    const key = (row, col) => row * cols + col;
    const degree = new Array(rows * cols).fill(0);
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        if (col + 1 < cols && open(row, col, row, col + 1)) { degree[key(row, col)]++; degree[key(row, col + 1)]++; }
        if (row + 1 < rows && open(row, col, row + 1, col)) { degree[key(row, col)]++; degree[key(row + 1, col)]++; }
      }
    }
    if (!start || !goal) return { ok: false, rows, cols, cell };
    const previous = new Map([[key(...start), null]]);
    const queue = [start];
    while (queue.length) {
      const [row, col] = queue.shift();
      if (row === goal[0] && col === goal[1]) break;
      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const row2 = row + dr;
        const col2 = col + dc;
        if (row2 < 0 || col2 < 0 || row2 >= rows || col2 >= cols || previous.has(key(row2, col2))) continue;
        if (!open(row, col, row2, col2)) continue;
        previous.set(key(row2, col2), [row, col]);
        queue.push([row2, col2]);
      }
    }
    const path = [];
    for (let current = goal; current; current = previous.get(key(...current))) path.push(current);
    path.reverse();
    const ok = path.length > 1 && path[0][0] === start[0] && path[0][1] === start[1];
    let turns = 0;
    for (let i = 2; i < path.length; i++) {
      const before = `${path[i - 1][0] - path[i - 2][0]},${path[i - 1][1] - path[i - 2][1]}`;
      const after = `${path[i][0] - path[i - 1][0]},${path[i][1] - path[i - 1][1]}`;
      if (before !== after) turns++;
    }
    return {
      ok,
      rows,
      cols,
      cell,
      start,
      goal,
      pathLength: path.length - 1,
      turns,
      deadEnds: degree.filter(value => value === 1).length,
      points: path.map(([row, col]) => center(row, col)),
      stageLeft: stage.left,
      stageTop: stage.top
    };
  }, { rows, cols });
}
