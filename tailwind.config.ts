import { fontFamily } from "tailwindcss/defaultTheme";
import type { Config } from "tailwindcss";

const config: Config = {
	darkMode: ["class"],
	content: ["./src/**/*.{html,js,svelte,ts}"],
	safelist: ["dark"],
	theme: {
		container: {
			center: true,
			padding: "1.5rem",
			screens: {
				"2xl": "1280px",
			},
		},
		extend: {
			colors: {
				border: "hsl(var(--border) / <alpha-value>)",
				input: "hsl(var(--input) / <alpha-value>)",
				ring: "hsl(var(--ring) / <alpha-value>)",
				background: "hsl(var(--background) / <alpha-value>)",
				foreground: "hsl(var(--foreground) / <alpha-value>)",
				surface: "hsl(var(--surface) / <alpha-value>)",
				primary: {
					DEFAULT: "hsl(var(--primary) / <alpha-value>)",
					foreground: "hsl(var(--primary-foreground) / <alpha-value>)",
				},
				secondary: {
					DEFAULT: "hsl(var(--secondary) / <alpha-value>)",
					foreground: "hsl(var(--secondary-foreground) / <alpha-value>)",
				},
				success: {
					DEFAULT: "hsl(var(--success) / <alpha-value>)",
					foreground: "hsl(var(--success-foreground) / <alpha-value>)",
				},
				destructive: {
					DEFAULT: "hsl(var(--destructive) / <alpha-value>)",
					foreground: "hsl(var(--destructive-foreground) / <alpha-value>)",
				},
				muted: {
					DEFAULT: "hsl(var(--muted) / <alpha-value>)",
					foreground: "hsl(var(--muted-foreground) / <alpha-value>)",
				},
				accent: {
					DEFAULT: "hsl(var(--accent) / <alpha-value>)",
					foreground: "hsl(var(--accent-foreground) / <alpha-value>)",
				},
				popover: {
					DEFAULT: "hsl(var(--popover) / <alpha-value>)",
					foreground: "hsl(var(--popover-foreground) / <alpha-value>)",
				},
				card: {
					DEFAULT: "hsl(var(--card) / <alpha-value>)",
					foreground: "hsl(var(--card-foreground) / <alpha-value>)",
				},
				badge: {
					DEFAULT: "hsl(var(--badge) / <alpha-value>)",
					foreground: "hsl(var(--badge-foreground) / <alpha-value>)",
				},
				icon: {
					DEFAULT: "hsl(var(--icon) / <alpha-value>)",
					foreground: "hsl(var(--icon-foreground) / <alpha-value>)",
				},
				easy: {
					DEFAULT: "hsl(var(--easy) / <alpha-value>)",
					foreground: "hsl(var(--easy-foreground) / <alpha-value>)",
				},
				medium: {
					DEFAULT: "hsl(var(--medium) / <alpha-value>)",
					foreground: "hsl(var(--medium-foreground) / <alpha-value>)",
				},
				hard: {
					DEFAULT: "hsl(var(--hard) / <alpha-value>)",
					foreground: "hsl(var(--hard-foreground) / <alpha-value>)",
				},
			},
			borderRadius: {
				xl: "calc(var(--radius) + 4px)",
				lg: "var(--radius)",
				md: "calc(var(--radius) - 2px)",
				sm: "calc(var(--radius) - 4px)",
			},
			fontFamily: {
				display: ["Fraunces", "Georgia", ...fontFamily.serif],
				sans: ["Inter", ...fontFamily.sans],
				mono: ["JetBrains Mono", ...fontFamily.mono],
			},
			boxShadow: {
				card: "var(--card-shadow)",
			},
		},
	},
};

export default config;
