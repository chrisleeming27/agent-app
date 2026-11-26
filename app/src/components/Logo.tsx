import Svg, { Path } from "react-native-svg";

import { color } from "@/theme/tokens";

// The mark: a pounamu square with one corner folded to reveal brass.
// The square and its cut corner match design/design-system/components/Logo;
// the brass flap is the cut corner folded back over the square.
export function LogoMark({ size = 40 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 72 72" accessibilityLabel="Know My Home">
      <Path d="M0 0 H72 V54 L54 72 H0 Z" fill={color.light.brand} />
      <Path d="M54 54 H72 L54 72 Z" fill={color.light.accent} />
    </Svg>
  );
}
