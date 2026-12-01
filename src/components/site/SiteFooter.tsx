import { BiosLook } from './footer/BiosLook';
import { CockpitLook } from './footer/CockpitLook';
import { CircuitLook } from './footer/CircuitLook';
import { FooterRotator } from './footer/FooterRotator';

/** The site footer wears a different look each hour, in turn: a CRT BIOS screen, a cockpit HUD, a circuit board. */
export function SiteFooter() {
  return (
    <footer className="relative overflow-hidden border-t border-phosphor/20 bg-black">
      <FooterRotator looks={[<BiosLook key="bios" />, <CockpitLook key="cockpit" />, <CircuitLook key="circuit" />]} />
    </footer>
  );
}
