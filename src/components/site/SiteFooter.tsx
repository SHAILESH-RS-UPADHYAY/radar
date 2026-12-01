import { BiosLook } from './footer/BiosLook';
import { CockpitLook } from './footer/CockpitLook';
import { CircuitLook } from './footer/CircuitLook';
import { FooterRotator } from './footer/FooterRotator';

/**
 * The site footer changes look each hour. The circuit board is the main one: it is what the server draws and it
 * comes back every other hour, with the CRT BIOS screen and the cockpit HUD taking the hours between.
 */
export function SiteFooter() {
  return (
    <footer className="relative overflow-hidden border-t border-phosphor/20 bg-black">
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
