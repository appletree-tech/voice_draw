(() => {
  let band = null;
  let pending = null;
  let resolveChoice;
  const layer = document.createElement('div');
  layer.id = 'audienceLayer'; layer.className = 'modalLayer hidden';
  layer.setAttribute('role', 'dialog'); layer.setAttribute('aria-modal', 'true'); layer.setAttribute('aria-labelledby', 'audienceTitle');
  layer.innerHTML = '<section><h2 id="audienceTitle">연령대 확인</h2><p>이 기기에서 이용하는 분의 연령대를 선택해 주세요. 선택한 연령대는 서버로 전송하지 않습니다.</p><button type="button" data-age="child">12세 이하</button><button type="button" data-age="teen">13~17세</button><button type="button" data-age="adult">18세 이상</button><button id="cancelAge" type="button" class="quietButton">취소</button></section>';
  document.body.append(layer);
  function finish(value) {
    if (value) band = value;
    layer.classList.add('hidden');
    resolveChoice?.(value); pending = null; resolveChoice = null;
  }
  layer.querySelectorAll('[data-age]').forEach(button => button.onclick = () => finish(button.dataset.age));
  document.getElementById('cancelAge').onclick = () => finish(null);
  window.SoundDrawAudience = {
    get: () => band,
    cancel: () => { if (pending) { finish(null); return true; } return false; },
    choose() {
      if (band) return Promise.resolve(band);
      if (pending) return pending;
      window.SoundDraw?.pause();
      layer.classList.remove('hidden');
      pending = new Promise(resolve => { resolveChoice = resolve; });
      return pending;
    }
  };
})();
