import { preloadLanguage } from '../app/core/i18n/i18n.service';
import { en } from '../app/core/i18n/messages.en';

// The app downloads English on demand; tests have it in memory so switching stays instant.
preloadLanguage('en', en);
