// The menu, the open folder and the icon under the finger, over everything on home (HomeHost).
import React from 'react';
import { useOver } from './state';

export default function HomeOver() {
  return useOver() ? <React.Fragment /> : null;
}
