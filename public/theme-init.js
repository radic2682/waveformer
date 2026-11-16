// 첫 화면이 그려지기 전에 저장된 테마를 적용한다(깜박임 방지). 시스템 설정이면 data-theme 을 두지 않는다.
try {
  var t = localStorage.getItem('waveformer.theme')
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t
} catch (e) {}
