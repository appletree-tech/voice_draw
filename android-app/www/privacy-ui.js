(() => {
  const layer = document.createElement('div');
  layer.id = 'privacyLayer'; layer.className = 'modalLayer hidden';
  layer.setAttribute('role', 'dialog'); layer.setAttribute('aria-modal', 'true'); layer.setAttribute('aria-label', '개인정보 및 이용 안내');
  layer.innerHTML = '<section><div class="modalHeader"><h2>개인정보·이용 안내</h2><button id="closePrivacy" class="iconButton" type="button" aria-label="닫기">×</button></div><iframe title="Sound Draw 개인정보처리방침" src="privacy.html"></iframe></section>';
  document.body.append(layer);
  document.getElementById('openPrivacy').onclick = () => { window.SoundDraw?.pause(); layer.classList.remove('hidden'); document.getElementById('closePrivacy').focus(); };
  document.getElementById('closePrivacy').onclick = () => { layer.classList.add('hidden'); document.getElementById('openPrivacy').focus(); };
})();
