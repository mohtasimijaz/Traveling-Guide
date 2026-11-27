import { router } from 'expo-router';
import React from 'react';
import { ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton, Txt } from '@/components/ui';
import { colors } from '@/theme';

const SECTIONS: [string, string][] = [
  ['What we collect', 'When you agree to share usage data, Travelling Guide records: what you search for, which places you open, call or navigate to, the filters you use, and your approximate area (rounded to about 100 metres) at the time. Each install gets a random device ID. If you sign in, this activity is also linked to your email address.'],
  ['What you add', 'Price reports, ratings, reviews, photos and new places you submit are stored with your account. Reviews show your display name. Photos are checked before anyone else sees them.'],
  ['Why', 'To improve recommendations for visitors, find missing places and wrong prices, and understand which parts of each city people need help with.'],
  ['Location', 'Your location is used on your phone to sort places by distance. It is only sent to us, rounded, as part of usage data, and only while the app is open. We never track you in the background.'],
  ['Sharing', 'We do not sell your data. Search text is sent to OpenStreetMap services (Photon and Overpass) to find places. Directions open in Google Maps, which has its own privacy policy.'],
  ['Your choices', 'Turn usage sharing off any time in Profile. To delete your account and everything linked to it, email the address on the store listing and we will remove it within 30 days.'],
  ['Data sources', 'Place data © OpenStreetMap contributors (ODbL). Some landmark photos come from Wikimedia Commons under their own licences. Sample and collection photos are openly licensed; see Photo credits in Profile.'],
];

export default function Privacy() {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.sand }} contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 20, paddingBottom: insets.bottom + 40, gap: 14 }}>
      <IconButton icon="chevron-back" label="Back" onPress={() => router.back()} testID="back" />
      <Txt w="extrabold" size={28} style={{ letterSpacing: -0.6 }} accessibilityRole="header">
        Privacy policy
      </Txt>
      {SECTIONS.map(([h, body]) => (
        <React.Fragment key={h}>
          <Txt w="extrabold" size={16}>
            {h}
          </Txt>
          <Txt size={15} color={colors.text2} style={{ lineHeight: 23 }}>
            {body}
          </Txt>
        </React.Fragment>
      ))}
    </ScrollView>
  );
}
