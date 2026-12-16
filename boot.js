/* Draait vóór de rest: bij een nieuw profiel met setup wizard meteen een donkere statusbalk en donker startscherm. */
(function () {
  try {
    var ps = JSON.parse(localStorage.getItem('jaarbudget.profiles') || 'null'), id = localStorage.getItem('jaarbudget.profile') || 'main', p = null;
    if (ps) for (var i = 0; i < ps.length; i++) if (ps[i].id === id) p = ps[i];
    if (!ps && !localStorage.getItem('jaarbudget.v2')) p = { wiz: true };   // onbekend apparaat
    if (!p || !p.wiz) return;
    document.documentElement.classList.add('wiz-boot');
    var m = document.querySelectorAll('meta[name=theme-color]');
    for (var j = 0; j < m.length; j++) m[j].parentNode.removeChild(m[j]);
    var n = document.createElement('meta'); n.name = 'theme-color'; n.content = '#141412'; document.head.appendChild(n);
  } catch (e) {}
})();
