import { BiosLook } from './footer/BiosLook';
import { CockpitLook } from './footer/CockpitLook';
import { CircuitLook } from './footer/CircuitLook';
import { FooterRotator } from './footer/FooterRotator';

/**
 * The site footer changes look each hour. The circuit board is the main one: it is what the server draws and it
 * comes back every other hour, with the CRT BIOS screen and the cockpit HUD taking the hours between.
 */
export function SiteFooter() {
  // Below 1360px the look button (fixed bottom right, see SiteNav) would sit on the last line: leave it room.
  return (
    <footer className="relative overflow-hidden border-t border-phosphor/20 bg-black max-[1360px]:pb-16">
      <FooterRotator
        looks={[
          <CircuitLook key="circuit" />,
          <BiosLook key="bios" />,
          <CircuitLook key="circuit-2" />,
          <CockpitLook key="cockpit" />,
        ]}
      />
    </footer>
  );
}
