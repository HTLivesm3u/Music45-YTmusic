import './styles.css';
import { initNavigation } from './core/navigation.js';
import './legacy-app.js';

// The legacy application initializes on DOMContentLoaded. Navigation is independent
// and is initialized after the DOM is ready so its listeners do not race the app.
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initNavigation, { once: true });
} else {
  initNavigation();
}
