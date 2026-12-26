import { createContext, useContext } from 'react';
import APPS from '../apps/apps.json';

export { APPS };

/** Match an address to an app. Some servers drop the ".html". */
export const appAt = (pathname) => {
  const page = pathname.split('/').pop().replace(/\.html$/, '');
  return APPS.find((app) => app.page.replace(/\.html$/, '') === page) || APPS[0];
};

/** { app, openApp(app) } */
export const NavigationContext = createContext(null);
export const useNavigation = () => useContext(NavigationContext);

/** False while a kept-alive app is hidden behind another one. */
export const ActiveContext = createContext(true);
export const useAppActive = () => useContext(ActiveContext);
