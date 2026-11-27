import { Platform } from 'react-native';

export type Scheme = 'light' | 'dark';
/** What the user picked in Profile: a fixed theme, or whatever the phone is set to. */
export type ThemeMode = 'system' | Scheme;

const light = {
  /** Main text and icons. */
  ink: '#0B1F2A',
  ink2: '#13303F',
  /** Dark panels that stay dark in both themes: tab bar, dark buttons, the plan summary. */
  inkBg: '#0B1F2A',
  /** Text on photos and dark panels, and on the welcome screen (always dark). */
  cream: '#F7F3EC',
  /** Dark text on light, fixed-colour surfaces (coral buttons, white pills): the same in both themes. */
  night: '#0B1F2A',
  /** Page background. */
  sand: '#F7F3EC',
  /** Cards, sheets and fields. */
  card: '#FFFFFF',
  line: '#EDE7DC',
  lineStrong: '#E0D8CA',
  fieldBorder: '#E6DFD3',
  outlineBorder: '#D9D1C3',
  dashed: '#B9B1A2',
  handle: '#DCD5C8',
  skeleton: '#E8E1D5',
  mapBg: '#ECE6DA',
  muted: '#5B6B73',
  /** Body text a step lighter than ink. */
  text2: '#3B4A51',
  placeholder: '#9AA6AB',
  mutedOnDark: '#B9C8CF',
  sea: '#0E6E6B',
  seaDark: '#0B5452',
  seaTint: '#DCEFED',
  myLocationBg: '#E6F2F2',
  /** Icon bubble on a category tile. */
  tileBubble: 'rgba(255,255,255,0.6)',
  /** A selected chip: dark on the light theme, light on the dark one. */
  selectedBg: '#0B1F2A',
  selectedText: '#FFFFFF',
  coral: '#F26B3A',
  coralDeep: '#D2542A',
  coralText: '#A63E18',
  coralTint: '#FBE3D8',
  planCard: '#FFD9C9',
  planText: '#5B3A2E',
  indigo: '#4A51A8',
  indigoTint: '#E4E6F6',
  indigoText: '#3A3F86',
  saffron: '#9A6A00',
  saffronTint: '#F6ECD2',
  saffronText: '#7A5200',
  warnText: '#B07D00',
  okText: '#1F6B45',
  okTint: '#E2F2E8',
  okDot: '#1F9D5C',
  estText: '#7A4A00',
  estTint: '#FBEBCF',
  warnDot: '#E0A100',
  greyDot: '#A9B3B8',
  danger: '#B42318',
  white: '#FFFFFF',
};

export type Palette = typeof light;

const dark: Palette = {
  ink: '#EDF2F4',
  ink2: '#13303F',
  inkBg: '#22353F',
  cream: '#F7F3EC',
  night: '#0B1F2A',
  sand: '#0D171C',
  card: '#172329',
  line: '#24343C',
  lineStrong: '#31444D',
  fieldBorder: '#2C3E47',
  outlineBorder: '#3A4D56',
  dashed: '#52646C',
  handle: '#3A4C55',
  skeleton: '#1F2D34',
  mapBg: '#1B2529',
  muted: '#9AABB3',
  text2: '#C6D1D6',
  placeholder: '#6E8089',
  mutedOnDark: '#B9C8CF',
  sea: '#17837F',
  seaDark: '#6FD0C9',
  seaTint: '#14363A',
  myLocationBg: '#12302F',
  tileBubble: 'rgba(255,255,255,0.08)',
  selectedBg: '#EDF2F4',
  selectedText: '#0B1F2A',
  coral: '#F26B3A',
  coralDeep: '#D9602F',
  coralText: '#FFA483',
  coralTint: '#3B2219',
  planCard: '#3A2419',
  planText: '#F4C9B6',
  indigo: '#5A62C4',
  indigoTint: '#242849',
  indigoText: '#B6BBF6',
  saffron: '#A47300',
  saffronTint: '#33290F',
  saffronText: '#EBC870',
  warnText: '#E6B54A',
  okText: '#7BD8A5',
  okTint: '#16342A',
  okDot: '#2DB36C',
  estText: '#F2C47A',
  estTint: '#3A2C12',
  warnDot: '#E0A100',
  greyDot: '#7C8B92',
  danger: '#FF8A7A',
  white: '#FFFFFF',
};

const palettes: Record<Scheme, Palette> = { light, dark };
let current: Scheme = 'light';

/** The theme in use right now. */
export function currentScheme(): Scheme {
  return current;
}

/** Switches every colour in the app; called by AppProvider before it re-renders the screens. */
export function applyScheme(scheme: Scheme) {
  current = scheme;
}

/** The theme to show for a choice: "Same as phone" follows the phone's setting. */
export function resolveScheme(mode: ThemeMode | undefined, phone: string | null | undefined): Scheme {
  if (mode === 'light' || mode === 'dark') return mode;
  // "Same as phone", or a saved value we don't know.
  return phone === 'dark' ? 'dark' : 'light';
}

/** Colours of the current theme. Read them while rendering (not once at start-up) so they follow the theme. */
export const colors = {} as Palette;
for (const key of Object.keys(light) as (keyof Palette)[]) {
  Object.defineProperty(colors, key, { enumerable: true, get: () => palettes[current][key] });
}

/**
 * A style sheet (or style object) built for the current theme. Write `themed(() => StyleSheet.create({...}))`
 * instead of `StyleSheet.create({...})`; it is rebuilt once per theme and looks the same to the code using it.
 */
export function themed<T extends object>(make: () => T): T {
  const cache: Partial<Record<Scheme, T>> = {};
  const get = (): T => (cache[current] ??= make());
  return new Proxy({} as T, {
    get: (_t, prop) => Reflect.get(get(), prop),
    has: (_t, prop) => Reflect.has(get(), prop),
    ownKeys: () => Reflect.ownKeys(get()),
    getOwnPropertyDescriptor: (_t, prop) => {
      const d = Reflect.getOwnPropertyDescriptor(get(), prop);
      return d ? { ...d, configurable: true } : undefined;
    },
  });
}

export const fonts = {
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semibold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
  extrabold: 'PlusJakartaSans_800ExtraBold',
};

export const radius = { sm: 12, md: 16, lg: 22, xl: 28, pill: 999 };

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28 };

export const shadow = Platform.select({
  ios: { shadowColor: '#0B1F2A', shadowOpacity: 0.12, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
  android: { elevation: 6 },
  default: { boxShadow: '0 6px 20px rgba(11,31,42,0.12)' } as object,
});

type CategoryLook = { solid: string; tint: string; text: string; icon: string };
/** Look of each category: tile colours and icon (follows the theme). */
export const categoryStyle = themed(() => ({
  eat: { solid: colors.coralDeep, tint: colors.coralTint, text: colors.coralText, icon: 'restaurant-outline' },
  stay: { solid: colors.sea, tint: colors.seaTint, text: colors.seaDark, icon: 'bed-outline' },
  visit: { solid: colors.indigo, tint: colors.indigoTint, text: colors.indigoText, icon: 'business-outline' },
  need: { solid: colors.saffron, tint: colors.saffronTint, text: colors.saffronText, icon: 'medkit-outline' },
})) as Record<'eat' | 'stay' | 'visit' | 'need', CategoryLook>;
