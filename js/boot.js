try {
  var r = document.documentElement;
  var t = localStorage.getItem('pflanzen.theme');
  if (t === 'light' || t === 'dark') r.dataset.theme = t;
  var l = JSON.parse(localStorage.getItem('pflanzen.look') || '{}') || {};
  if (l.accent && l.accent !== 'moos') r.dataset.accent = l.accent;
  if (l.size === 'large') r.dataset.size = 'large';
  if (l.season !== false) {
    var m = new Date().getMonth() + 1;
    r.dataset.season = (m === 12 || m <= 2) ? 'winter' : m <= 5 ? 'spring' : m <= 8 ? 'summer' : 'autumn';
  }
} catch (e) {}
if (navigator.standalone || matchMedia('(display-mode: standalone)').matches) {
  document.documentElement.classList.add('standalone');
}
