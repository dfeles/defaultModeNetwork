import { createContext, useContext } from 'react';

/**
 * { settings, set(key, value), update(patch), animated, setAnimated(key, cfg),
 *   clearAnimated(key), showAnim }
 */
export const DitherContext = createContext(null);
export const useDither = () => useContext(DitherContext);
