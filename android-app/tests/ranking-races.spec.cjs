const { test, expect } = require('@playwright/test');
const { build } = require('esbuild');
let bundle;
test.beforeAll(async () => {
  const result = await build({ entryPoints:['www/ranking.js'], bundle:true, format:'iife', write:false,
    plugins:[{name:'fake-firebase',setup(b){
      b.onResolve({filter:/^firebase\//}, args => ({path:args.path,namespace:'fake'}));
      b.onLoad({filter:/.*/,namespace:'fake'}, () => ({contents:'export const { initializeApp,getAuth,deleteUser,signInAnonymously,doc,runTransaction,writeBatch,collection,getDocsFromServer,getFirestore,query,serverTimestamp,where,orderBy,limit } = window.fakeFirebase;'}));
    }}] });
  bundle = result.outputFiles[0].text;
});
test.beforeEach(async ({page}) => {
  await page.route('https://**/*', route => route.abort());
  await page.route('**/ranking.js*', route => route.fulfill({contentType:'text/javascript',body:bundle}));
  await page.addInitScript(() => {
    const auth = {currentUser:null,authStateReady:async()=>{}};
    const records = new Map();
    window.backend = {auth, records, events:[],deferAuth:true,deferWrite:false};
    window.fakeFirebase = {
      initializeApp:()=>({}),getAuth:()=>auth,getFirestore:()=>({}),
      signInAnonymously:() => new Promise(resolve => {
        backend.events.push('signup-start');
        backend.finishAuth = () => {auth.currentUser={uid:'alice'};backend.events.push('signup-finish');resolve({user:auth.currentUser});};
        if (!backend.deferAuth) backend.finishAuth();
      }),
      deleteUser:async()=>{backend.events.push('delete-user');auth.currentUser=null;},
      doc:(_db,_collection,id)=>({id}),collection:()=>({}),where:()=>({}),orderBy:()=>({}),limit:()=>({}),query:()=>({}),serverTimestamp:()=>0,
      getDocsFromServer:async()=>({empty:records.size===0,docs:[...records].map(([id,data])=>({id,data:()=>data,ref:{id}}))}),
      writeBatch:()=>{const ids=[];return{delete:ref=>ids.push(ref.id),commit:async()=>{ids.forEach(id=>records.delete(id));backend.events.push('delete-records');}};},
      runTransaction:async(_db,fn)=>{
        let write;
        await fn({get:async ref=>({exists:()=>records.has(ref.id)}),set:(ref,data)=>{write={ref,data};}});
        backend.events.push('write-start');
        await new Promise(resolve=>{backend.finishWrite=()=>{if(write)records.set(write.ref.id,write.data);backend.events.push('write-finish');resolve();};if(!backend.deferWrite)backend.finishWrite();});
      }
    };
  });
  await page.goto('/');
});
test('deletion waits for a signup already started by ranking load',async({page})=>{
  await page.locator('#openMazeHub').click();await page.locator('#openGameMenu').click();await page.locator('#openRankingFromGameMenu').click();await page.locator('[data-age="adult"]').click();
  await expect.poll(()=>page.evaluate(()=>backend.events)).toContain('signup-start');
  page.once('dialog',dialog=>dialog.accept());await page.locator('#deleteMyRecords').click();
  expect(await page.evaluate(()=>backend.events)).not.toContain('delete-user');
  await expect(page.locator('#deleteMyRecords')).toBeDisabled();
  await page.evaluate(()=>backend.finishAuth());
  await expect(page.locator('#rankingStatus')).toContainText('삭제했어요');
  expect(await page.evaluate(()=>backend.events)).toEqual(['signup-start','signup-finish','delete-user']);
});
test('a slow write holds the mutation lock until the real commit settles',async({page})=>{
  await page.clock.install();
  await page.evaluate(()=>{
    backend.deferAuth=false;backend.deferWrite=true;
    document.getElementById('startLayer').classList.add('hidden');document.getElementById('mazeResult').classList.remove('hidden');
    dispatchEvent(new CustomEvent('sounddraw:maze-complete',{detail:{attemptId:'slow-write',difficulty:'easy',soundBreaks:1,elapsedMs:9000,pathLength:10,turns:4,deadEnds:0}}));
  });
  await page.locator('#rankingNickname').fill('별');await page.locator('#rankingConsent').check();await page.locator('#saveMazeScore').click();await page.locator('[data-age="adult"]').click();
  await expect.poll(()=>page.evaluate(()=>backend.events)).toContain('write-start');
  await page.clock.fastForward(13000);
  await expect(page.locator('#rankingSaveStatus')).toContainText('기록 삭제를 잠시 기다려');
  await page.evaluate(()=>document.getElementById('deleteMyRecords').click());
  expect(await page.evaluate(()=>backend.events)).not.toContain('delete-user');
  await page.evaluate(()=>backend.finishWrite());
  await expect(page.locator('#rankingSaveStatus')).toContainText('저장됐어요');
  await page.locator('#openRankingFromResult').click();
  page.once('dialog',dialog=>dialog.accept());await page.locator('#deleteMyRecords').click();
  await expect(page.locator('#rankingStatus')).toContainText('삭제했어요');
  expect(await page.evaluate(()=>backend.records.size)).toBe(0);
});
