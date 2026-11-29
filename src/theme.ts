import { extendTheme, ThemeConfig } from "@chakra-ui/react";
import { EVL_TOKENS } from "./home/tokens";

// The home views' tokens (src/home/tokens.css), for Chakra code: colour `evl.greenInk`,
// radius `evlCard`, etc.
const T = EVL_TOKENS;

const config: ThemeConfig = {
  initialColorMode: "light",
  useSystemColorMode: false,
};

const theme = extendTheme({
  config,
  colors: {
    brand: {
      50: "#e6f7ed",
      100: "#c3ebd3",
      200: "#9ddfb7",
      300: "#74d39b",
      400: "#4ec77f",
      500: "#16a34a",
      600: "#12863d",
      700: "#0e6930",
      800: "#0a4c23",
      900: "#062f16",
    },
    evl: {
      green: T["--evl-green"],
      greenInk: T["--evl-green-ink"],
      greenSoft: T["--evl-green-soft"],
      ink: T["--evl-ink"],
      ink2: T["--evl-ink-2"],
      muted: T["--evl-muted"],
      hairline: T["--evl-hairline"],
      hairline2: T["--evl-hairline-2"],
      bg: T["--evl-bg"],
      bgSoft: T["--evl-bg-soft"],
    },
  },
  radii: {
    evlCard: T["--evl-r-card"],
    evlPill: T["--evl-r-pill"],
  },
  sizes: {
    evlMax: T["--evl-max"],
  },
  styles: {
    global: (props: { colorMode: string }) => ({
      body: {
        bg: props.colorMode === "dark" ? "gray.800" : "#f0f4f8",
      },
    }),
  },
});

export default theme;
