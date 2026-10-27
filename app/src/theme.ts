import { Platform } from 'react-native';

export const colors = {
  ink: '#0B1F2A',
  ink2: '#13303F',
  sand: '#F7F3EC',
  card: '#FFFFFF',
  line: '#EDE7DC',
  lineStrong: '#E0D8CA',
  muted: '#5B6B73',
  mutedOnDark: '#B9C8CF',
  sea: '#0E6E6B',
  seaDark: '#0B5452',
  seaTint: '#DCEFED',
  coral: '#F26B3A',
  coralDeep: '#D2542A',
  coralText: '#A63E18',
  coralTint: '#FBE3D8',
  indigo: '#4A51A8',
  indigoTint: '#E4E6F6',
  indigoText: '#3A3F86',
  saffron: '#9A6A00',
  saffronTint: '#F6ECD2',
  saffronText: '#7A5200',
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

/** Look of each category: tile colours and icon. */
export const categoryStyle = {
  eat: { solid: colors.coralDeep, tint: colors.coralTint, text: colors.coralText, icon: 'restaurant-outline' },
  stay: { solid: colors.sea, tint: colors.seaTint, text: colors.seaDark, icon: 'bed-outline' },
  visit: { solid: colors.indigo, tint: colors.indigoTint, text: colors.indigoText, icon: 'business-outline' },
  need: { solid: colors.saffron, tint: colors.saffronTint, text: colors.saffronText, icon: 'medkit-outline' },
} as const;
