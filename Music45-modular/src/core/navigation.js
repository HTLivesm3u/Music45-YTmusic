/** Bottom navigation and browser back/forward synchronization. */
const KNOWN_TABS = ['home', 'search', 'library'];

export function initNavigation() {
  const navItems = [...document.querySelectorAll('.nav-item')];
  if (!navItems.length) return;

  function showTab(tab) {
    if (!KNOWN_TABS.includes(tab)) tab = 'home';
    const target = document.getElementById(`tab-${tab}`);
    navItems.forEach(button => button.classList.toggle('active', button.dataset.tab === tab));
    document.querySelectorAll('.tab-view').forEach(view => { view.style.display = 'none'; });
    if (target) target.style.display = 'block';
  }

  navItems.forEach(button => button.addEventListener('click', () => {
    const tab = button.dataset.tab || 'home';
    showTab(tab);
    // Tapping a tab always closes any open detail page cleanly.
    const albumView = document.getElementById('album-view');
    const artistView = document.getElementById('artist-view');
    if (albumView) albumView.style.display = 'none';
    if (artistView) artistView.style.display = 'none';
    document.body.classList.remove('detail-view-active');
    history.pushState({ tab, detail: null, bannerView: false, lyricsView: false }, '', `#${tab}`);
  }));

  window.addEventListener('popstate', event => {
    const state = event.state || {};
    const tab = KNOWN_TABS.includes(state.tab) ? state.tab : 'home';
    showTab(tab);
  });

  const initial = history.state?.tab || location.hash.slice(1);
  showTab(KNOWN_TABS.includes(initial) ? initial : 'home');
}
