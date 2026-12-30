(() => {
"use strict";
const $ = id => document.getElementById(id);
const stage = $("stage");
const courseCanvas = $("courseCanvas");
const courseCtx = courseCanvas.getContext("2d");
const coursePicker = $("coursePicker");
const courseGrid = $("courseGrid");
const gameResult = $("gameResult");
const gameResultText = $("gameResultText");
const gameHint = $("gameHint");
const courseMenu = $("courseMenu");
const startLayer = $("startLayer");
const line = (...points) => points;
const circleCourse = () => {
const points = [];
const center = { x: 50, y: 53 };
const radius = 38;
const steps = 52;
for (let i = 0; i <= steps; i++) {
const degree = -130 - (280 * i / steps);
const radian = degree * Math.PI / 180;
points.push([
center.x + Math.cos(radian) * radius,
center.y + Math.sin(radian) * radius
]);
}
return points;
};
const COURSES = [
{ id: "ㄱ", level: "쉬움", width: .155, obstacles: 0, points: line([12,12],[88,12],[88,88]) },
{ id: "ㄴ", level: "쉬움", width: .150, obstacles: 0, points: line([12,12],[12,88],[88,88]) },
{ id: "ㄷ", level: "쉬움", width: .145, obstacles: 0, points: line([88,12],[12,12],[12,88],[88,88]) },
{ id: "ㄹ", level: "보통", width: .130, obstacles: 1, points: line([12,12],[88,12],[88,46],[14,46],[30,88],[88,88]) },
{ id: "ㅁ", level: "보통", width: .135, obstacles: 2, points: line([12,12],[88,12],[88,88],[12,88],[12,34]) },
{ id: "ㅂ", level: "어려움", width: .118, obstacles: 3, points: line([12,12],[12,88],[88,88],[88,12],[70,12],[70,50],[28,50]) },
{ id: "ㅅ", level: "어려움", width: .108, obstacles: 4, obstacleFractions: [.14,.32,.68,.86], points: line([55,8],[12,90],[50,56],[90,90]) },
{ id: "ㅇ", level: "어려움", width: .118, obstacles: 0, points: circleCourse() }
];
let activeCourse = null;
let geometry = null;
let runActive = false;
let complete = false;
let hintTimer = null;
let hasProgress = false;
let courseProgress = 0;
let lastPaintedPoint = null;
// 소리가 끊긴 동안 실제 손가락 이동을 무시하고 마지막 색칠 위치를 보존한다.
let resumeMode = false;
let rawPointer = null;
let virtualPoint = null;
let previousVoiceActive = false;
const syntheticPointerEvents = new WeakSet();
function clamp(value, min, max) {
return Math.max(min, Math.min(max, value));
}
function distance(a, b) {
return Math.hypot(a.x - b.x, a.y - b.y);
}
// 설정의 "연습 통로 넓게"(1.3배). 랜덤 미로(random-maze.js)에는 적용하지 않는다.
function courseWidthScale() {
return window.SoundDrawSettings?.get().wideCourses ? 1.3 : 1;
}
// 색 말고 모양으로도 출발(▶)과 도착(■)을 구분한다.
function drawMarkerShape(ctx, center, radius, kind) {
ctx.save();
ctx.fillStyle = "#fff";
ctx.beginPath();
if (kind === "start") {
const size = radius * .55;
ctx.moveTo(center.x - size * .6, center.y - size);
ctx.lineTo(center.x + size, center.y);
ctx.lineTo(center.x - size * .6, center.y + size);
ctx.closePath();
} else {
const half = radius * .42;
ctx.rect(center.x - half, center.y - half, half * 2, half * 2);
}
ctx.fill();
ctx.restore();
}
window.SoundDrawMarkers = { draw: drawMarkerShape };
function projectToSegment(point, from, to) {
const dx = to.x - from.x;
const dy = to.y - from.y;
const lengthSquared = dx * dx + dy * dy;
if (!lengthSquared) {
return { distance: distance(point, from), t: 0, point: { ...from } };
}
const t = clamp(((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared, 0, 1);
const projected = { x: from.x + t * dx, y: from.y + t * dy };
return { distance: distance(point, projected), t, point: projected };
}
function sampleCourseAtProgress(segments, totalLength, targetProgress, corridorWidth) {
if (!segments.length) return null;
const clampedProgress = clamp(targetProgress, 0, totalLength);
let segment = segments[segments.length - 1];
for (const candidate of segments) {
if (clampedProgress <= candidate.startProgress + candidate.length) {
segment = candidate;
break;
}
}
const localDistance = clampedProgress - segment.startProgress;
const edgeMargin = Math.min(segment.length * .2, corridorWidth * .6);
const minDistance = segment.length > edgeMargin * 2 ? edgeMargin : segment.length * .25;
const maxDistance = segment.length > edgeMargin * 2 ? segment.length - edgeMargin : segment.length * .75;
const adjustedDistance = clamp(localDistance, minDistance, maxDistance);
const t = segment.length ? clamp(adjustedDistance / segment.length, 0, 1) : 0;
const point = {
x: segment.from.x + (segment.to.x - segment.from.x) * t,
y: segment.from.y + (segment.to.y - segment.from.y) * t
};
const length = Math.max(segment.length, 1e-6);
const ux = (segment.to.x - segment.from.x) / length;
const uy = (segment.to.y - segment.from.y) / length;
const nx = -uy;
const ny = ux;
return { point, progress: segment.startProgress + adjustedDistance, ux, uy, nx, ny };
}
function buildObstacles(course, segments, totalLength, corridorWidth) {
const count = course.obstacles || 0;
if (!count) return [];
const fractions = course.obstacleFractions || (count === 1
? [.5]
: Array.from({ length: count }, (_, index) => (index + 1) / (count + 1)));
const size = corridorWidth / 2;
const half = size / 2;
return fractions.map((fraction, index) => {
const sample = sampleCourseAtProgress(segments, totalLength, totalLength * fraction, corridorWidth);
if (!sample) return null;
const side = index % 2 === 0 ? -1 : 1;
const offset = side * (corridorWidth / 2 - half);
const center = {
x: sample.point.x + sample.nx * offset,
y: sample.point.y + sample.ny * offset
};
return {
center,
size,
half,
side,
ux: sample.ux,
uy: sample.uy,
nx: sample.nx,
ny: sample.ny,
angle: Math.atan2(sample.uy, sample.ux),
progress: sample.progress
};
}).filter(Boolean);
}
function transformedGeometry(course) {
const rect = window.SoundDraw.getStageRect();
const usableWidth = Math.max(180, rect.width - 42);
const usableHeight = Math.max(180, rect.height - 118);
const size = Math.min(usableWidth, usableHeight);
const x = (rect.width - size) / 2;
const y = (rect.height - size) / 2 + 14;
const points = course.points.map(([px, py]) => ({
x: x + px / 100 * size,
y: y + py / 100 * size
}));
const widthScale = courseWidthScale();
const corridorWidth = clamp(size * course.width * widthScale, 34, 58 * widthScale);
const markerRadius = clamp(corridorWidth * .32, 14, 21);
const segments = [];
let totalLength = 0;
for (let i = 1; i < points.length; i++) {
const from = points[i - 1];
const to = points[i];
const length = distance(from, to);
segments.push({
index: i - 1,
from,
to,
length,
startProgress: totalLength,
endProgress: totalLength + length
});
totalLength += length;
}
const obstacles = buildObstacles(course, segments, totalLength, corridorWidth);
return {
width: rect.width,
height: rect.height,
dpr: window.SoundDraw.getDpr(),
size,
points,
segments,
obstacles,
totalLength,
corridorWidth,
markerRadius,
start: points[0],
goal: points[points.length - 1]
};
}
function segmentIndexAtProgress(progress) {
if (!geometry?.segments?.length) return 0;
for (let index = 0; index < geometry.segments.length; index++) {
if (progress <= geometry.segments[index].endProgress + .5) return index;
}
return geometry.segments.length - 1;
}
function localCourseProjection(point) {
if (!geometry?.segments?.length) return null;
// 화면에서는 코너가 둥글게 이어지므로 현재 선분과 앞뒤 인접 선분을
// 하나의 연속 통로처럼 판정한다. 비인접 선분은 제외해 지름길은 막는다.
const currentIndex = hasProgress ? segmentIndexAtProgress(courseProgress) : 0;
const candidateIndices = [currentIndex - 1, currentIndex, currentIndex + 1]
.filter(index => index >= 0 && index < geometry.segments.length);
let best = null;
for (const index of candidateIndices) {
const segment = geometry.segments[index];
const projection = projectToSegment(point, segment.from, segment.to);
const progress = segment.startProgress + segment.length * projection.t;
if (!best || projection.distance < best.distance) {
best = { ...projection, progress, segmentIndex: index };
}
}
return best;
}
function intersectsObstacle(point, brushRadius, progress) {
if (!geometry?.obstacles?.length) return false;
for (const obstacle of geometry.obstacles) {
const activeRange = geometry.corridorWidth * .9 + obstacle.half + brushRadius;
if (Number.isFinite(progress) && Math.abs(progress - obstacle.progress) > activeRange) continue;
const dx = point.x - obstacle.center.x;
const dy = point.y - obstacle.center.y;
const localU = dx * obstacle.ux + dy * obstacle.uy;
const localN = dx * obstacle.nx + dy * obstacle.ny;
const overflowU = Math.max(Math.abs(localU) - obstacle.half, 0);
const overflowN = Math.max(Math.abs(localN) - obstacle.half, 0);
if (overflowU * overflowU + overflowN * overflowN <= brushRadius * brushRadius) {
return true;
}
}
return false;
}
function strokeCourse(ctx, points) {
ctx.beginPath();
ctx.moveTo(points[0].x, points[0].y);
for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
ctx.stroke();
}
function resizeCourseCanvas() {
const rect = window.SoundDraw.getStageRect();
const dpr = window.SoundDraw.getDpr();
courseCanvas.width = Math.round(rect.width * dpr);
courseCanvas.height = Math.round(rect.height * dpr);
courseCanvas.style.width = rect.width + "px";
courseCanvas.style.height = rect.height + "px";
courseCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
courseCtx.clearRect(0, 0, rect.width, rect.height);
}
function drawCourse() {
resizeCourseCanvas();
if (!activeCourse) return;
geometry = transformedGeometry(activeCourse);
const { points, corridorWidth, markerRadius, start, goal, obstacles } = geometry;
courseCtx.save();
courseCtx.lineCap = "round";
courseCtx.lineJoin = "round";
courseCtx.strokeStyle = "#27303d";
courseCtx.lineWidth = corridorWidth + 10;
strokeCourse(courseCtx, points);
courseCtx.strokeStyle = "#edf0f4";
courseCtx.lineWidth = corridorWidth;
strokeCourse(courseCtx, points);
courseCtx.setLineDash([9, 11]);
courseCtx.strokeStyle = "rgba(89,99,113,.35)";
courseCtx.lineWidth = 2;
strokeCourse(courseCtx, points);
courseCtx.setLineDash([]);
obstacles.forEach(obstacle => {
courseCtx.save();
courseCtx.translate(obstacle.center.x, obstacle.center.y);
courseCtx.rotate(obstacle.angle);
courseCtx.fillStyle = "#5c6673";
courseCtx.strokeStyle = "#27303d";
courseCtx.lineWidth = 2;
courseCtx.fillRect(-obstacle.half, -obstacle.half, obstacle.size, obstacle.size);
courseCtx.strokeRect(-obstacle.half, -obstacle.half, obstacle.size, obstacle.size);
courseCtx.restore();
});
courseCtx.fillStyle = "#78c442";
courseCtx.beginPath();
courseCtx.arc(start.x, start.y, markerRadius, 0, Math.PI * 2);
courseCtx.fill();
courseCtx.strokeStyle = "rgba(255,255,255,.95)";
courseCtx.lineWidth = 3;
courseCtx.stroke();
courseCtx.fillStyle = "#ff5148";
courseCtx.beginPath();
courseCtx.arc(goal.x, goal.y, markerRadius, 0, Math.PI * 2);
courseCtx.fill();
courseCtx.stroke();
drawMarkerShape(courseCtx, start, markerRadius, "start");
drawMarkerShape(courseCtx, goal, markerRadius, "goal");
courseCtx.restore();
}
function showHint(message, type = "", duration = 0) {
clearTimeout(hintTimer);
gameHint.textContent = message;
gameHint.className = type || "";
gameHint.classList.remove("hidden");
if (duration) hintTimer = setTimeout(() => gameHint.classList.add("hidden"), duration);
}
function flashCourse() {
courseCanvas.classList.remove("courseFlash");
void courseCanvas.offsetWidth;
courseCanvas.classList.add("courseFlash");
}
function resetResumeControl() {
resumeMode = false;
rawPointer = null;
virtualPoint = null;
}
function resetProgress() {
hasProgress = false;
courseProgress = 0;
lastPaintedPoint = null;
}
function resetAttempt(clear = true, message = "커서를 초록점에 맞추세요") {
runActive = false;
complete = false;
resetResumeControl();
resetProgress();
if (clear) window.SoundDraw.clearCanvas(false);
showHint(message);
}
function failAtWall() {
runActive = false;
resetResumeControl();
resetProgress();
window.SoundDraw.cancelStroke();
window.SoundDraw.clearCanvas(false);
showHint("벽이나 장애물에 닿았어요. 초록점에서 다시 시작하세요", "warning", 1800);
flashCourse();
}
async function selectCourse(courseId) {
activeCourse = COURSES.find(course => course.id === courseId) || COURSES[0];
runActive = false;
complete = false;
resetResumeControl();
resetProgress();
document.body.classList.add("gameMode");
courseMenu.classList.remove("hidden");
courseMenu.textContent = `${activeCourse.id} 코스`;
coursePicker.classList.add("hidden");
gameResult.classList.add("hidden");
startLayer.classList.add("hidden");
window.SoundDraw.clearCanvas(false);
drawCourse();
showHint("커서를 초록점에 맞추세요");
const started = await window.SoundDraw.startMicrophone();
if (!started) {
startLayer.classList.remove("hidden");
coursePicker.classList.add("hidden");
}
}
function miniPreview(course) {
const points = course.points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
const start = course.points[0];
const goal = course.points[course.points.length - 1];
const width = Math.max(8, course.width * 58 * courseWidthScale());
return `
<svg viewBox="0 0 100 100" aria-hidden="true">
<polyline points="${points}" fill="none" stroke="#27303d" stroke-width="${width + 4}" stroke-linecap="round" stroke-linejoin="round"/>
<polyline points="${points}" fill="none" stroke="#edf0f4" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="${start[0]}" cy="${start[1]}" r="5.5" fill="#78c442"/>
<circle cx="${goal[0]}" cy="${goal[1]}" r="5.5" fill="#ff5148"/>
</svg>`;
}
function populateCourseGrid() {
const wide = courseWidthScale() > 1;
courseGrid.innerHTML = COURSES.map(course => `
<button class="courseCard" type="button" data-course="${course.id}">
${miniPreview(course)}
<span>${course.id}</span>
<small>${course.level}${wide ? " · 넓게" : ""}</small>
</button>`).join("");
courseGrid.querySelectorAll("[data-course]").forEach(button => {
button.addEventListener("click", () => selectCourse(button.dataset.course));
});
}
// 이미 있는 코스 카드의 미리보기와 "넓게" 표시만 바꾼다(practice-mode.js가 뺀 카드는 그대로 둔다).
function refreshCourseCards() {
const wide = courseWidthScale() > 1;
courseGrid.querySelectorAll("[data-course]").forEach(button => {
const course = COURSES.find(item => item.id === button.dataset.course);
if (!course) return;
button.querySelector("svg").outerHTML = miniPreview(course);
button.querySelector("small").textContent = `${course.level}${wide ? " · 넓게" : ""}`;
});
}
function openPicker() {
coursePicker.classList.remove("hidden");
}
function closePicker() {
coursePicker.classList.add("hidden");
if (!activeCourse) startLayer.classList.remove("hidden");
}
function showSuccess() {
complete = true;
runActive = false;
resetResumeControl();
showHint("도착!", "success", 900);
gameResultText.textContent = `${activeCourse.id} 코스를 완주했어요.`;
// 이 기기 안의 연습 도장(records.js). 시간·충돌은 남기지 않는다.
dispatchEvent(new CustomEvent("sounddraw:practice-complete", { detail: { course: activeCourse.id } }));
setTimeout(() => gameResult.classList.remove("hidden"), 320);
}
function deactivate() {
activeCourse = null;
geometry = null;
runActive = false;
complete = false;
resetResumeControl();
resetProgress();
document.body.classList.remove("gameMode");
courseMenu.classList.add("hidden");
coursePicker.classList.add("hidden");
gameResult.classList.add("hidden");
gameHint.classList.add("hidden");
resizeCourseCanvas();
window.SoundDraw?.clearCanvas(false);
}
const gameApi = {
get active() { return Boolean(activeCourse); },
deactivate,
onPointerDown(point, brushSize) {
if (!activeCourse || !geometry || complete) return !complete;
const target = hasProgress && lastPaintedPoint ? lastPaintedPoint : geometry.start;
const tolerance = geometry.markerRadius + Math.max(9, brushSize * .35);
if (distance(point, target) > tolerance) {
showHint(
hasProgress ? "마지막으로 색칠한 끝부분을 다시 터치하세요" : "커서를 초록점에 맞추고 시작하세요",
"warning",
1500
);
flashCourse();
return false;
}
if (!hasProgress) {
window.SoundDraw.clearCanvas(false);
courseProgress = 0;
lastPaintedPoint = { ...geometry.start };
hasProgress = true;
}
runActive = true;
complete = false;
resetResumeControl();
showHint("소리 크기를 조절하며 빨간점까지 이동하세요", "", 1600);
return true;
},
canDraw(point, brushSize) {
if (!activeCourse) return true;
if (!runActive || complete || !geometry) return false;
const projection = localCourseProjection(point);
const brushRadius = brushSize / 2;
const safeRadius = geometry.corridorWidth / 2 - brushRadius;
if (!projection || safeRadius < 2 || projection.distance > safeRadius + 2 || intersectsObstacle(point, brushRadius, projection.progress)) {
failAtWall();
return false;
}
courseProgress = projection.progress;
lastPaintedPoint = { ...point };
hasProgress = true;
const goalTolerance = geometry.markerRadius + Math.max(5, brushRadius * .35);
const nearCourseEnd = geometry.totalLength - courseProgress <= goalTolerance * 1.4;
if (nearCourseEnd && distance(point, geometry.goal) <= goalTolerance) showSuccess();
return true;
},
onPointerUp() {
if (!activeCourse || complete) return;
if (runActive) {
runActive = false;
resetResumeControl();
window.SoundDraw.cancelStroke();
showHint("마지막으로 색칠한 끝부분을 다시 터치하세요", "", 1700);
}
},
onClear() {
if (activeCourse) resetAttempt(false);
}
};
window.SoundDrawGame = gameApi;
populateCourseGrid();
// 무음 중에는 app.js의 실제 pointermove 처리를 막아 진행 위치를 고정한다.
// 소리가 돌아오면 마지막 색칠 위치를 기준으로 손가락의 상대 이동량만 적용한다.
stage.addEventListener("pointermove", event => {
if (syntheticPointerEvents.has(event) || !event.isPrimary) return;
if (!activeCourse || !runActive || complete) return;
const state = window.SoundDraw.getState();
if (!resumeMode && state.voiceActive) return;
event.preventDefault();
event.stopImmediatePropagation();
const raw = { x: event.clientX, y: event.clientY };
if (!rawPointer) {
rawPointer = raw;
return;
}
if (!state.voiceActive) {
rawPointer = raw;
return;
}
if (!virtualPoint) virtualPoint = lastPaintedPoint ? { ...lastPaintedPoint } : { ...state.touchPoint };
const rect = window.SoundDraw.getStageRect();
virtualPoint = {
x: clamp(virtualPoint.x + raw.x - rawPointer.x, 0, rect.width),
y: clamp(virtualPoint.y + raw.y - rawPointer.y, 0, rect.height)
};
rawPointer = raw;
const synthetic = new PointerEvent("pointermove", {
bubbles: true,
cancelable: true,
composed: true,
pointerId: event.pointerId,
pointerType: "mouse",
isPrimary: event.isPrimary,
buttons: event.buttons || 1,
button: 0,
pressure: event.pressure,
clientX: rect.left + virtualPoint.x,
clientY: rect.top + virtualPoint.y
});
syntheticPointerEvents.add(synthetic);
stage.dispatchEvent(synthetic);
}, { capture: true, passive: false });
stage.addEventListener("pointerdown", event => {
if (!event.isPrimary) return;
resetResumeControl();
previousVoiceActive = window.SoundDraw.getState().voiceActive;
}, { capture: true });
stage.addEventListener("pointerup", event => {
if (event.isPrimary) resetResumeControl();
}, { capture: true });
stage.addEventListener("pointercancel", event => {
if (event.isPrimary) resetResumeControl();
}, { capture: true });
function monitorVoiceState() {
const state = window.SoundDraw.getState();
if (activeCourse && runActive && !complete) {
if (previousVoiceActive && !state.voiceActive) {
resumeMode = true;
rawPointer = null;
virtualPoint = lastPaintedPoint ? { ...lastPaintedPoint } : { ...state.touchPoint };
showHint("소리가 멈췄어요. 마지막 지점에서 이어집니다", "", 1300);
}
} else {
resetResumeControl();
}
previousVoiceActive = state.voiceActive;
requestAnimationFrame(monitorVoiceState);
}
requestAnimationFrame(monitorVoiceState);
$("startGame").addEventListener("click", () => {
startLayer.classList.add("hidden");
openPicker();
});
$("closeCoursePicker").addEventListener("click", closePicker);
courseMenu.addEventListener("click", openPicker);
$("retryCourse").addEventListener("click", () => {
gameResult.classList.add("hidden");
resetAttempt(true);
});
$("nextCourse").addEventListener("click", () => {
gameResult.classList.add("hidden");
openPicker();
});
$("exitGame").addEventListener("click", () => {
window.SoundDraw.stopMicrophone(false);
deactivate();
startLayer.classList.remove("hidden");
});
// "연습 통로 넓게"를 바꾸면 카드 표시를 고치고, 진행 중인 코스는 새 폭으로 다시 시작한다.
let lastWideCourses = courseWidthScale() > 1;
addEventListener("sounddraw:settings-change", event => {
const wide = event.detail.wideCourses;
if (wide === lastWideCourses) return;
lastWideCourses = wide;
refreshCourseCards();
if (!activeCourse) return;
drawCourse();
resetAttempt(true, wide ? "통로를 넓혔어요. 초록점에서 시작하세요" : "통로를 원래대로 했어요. 초록점에서 시작하세요");
});
// 진행 중에 무대 크기가 바뀌면 코스 좌표가 달라지므로 초록점에서 다시 시작한다.
addEventListener("sounddraw:resize", () => {
if (!activeCourse) {
resizeCourseCanvas();
return;
}
const before = geometry && { width: geometry.width, height: geometry.height };
drawCourse();
const resized = before && (Math.abs(geometry.width - before.width) > 2 || Math.abs(geometry.height - before.height) > 2);
if (resized && hasProgress && !complete) resetAttempt(true, "화면 크기가 바뀌어 초록점에서 다시 시작해요");
});
resizeCourseCanvas();
})();
