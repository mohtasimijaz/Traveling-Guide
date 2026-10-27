/* global jest */
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

// Icon fonts load through the native asset system, which doesn't exist under Jest.
jest.mock('@expo/vector-icons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  const Ionicons = (props) => React.createElement(Text, { testID: props.testID, accessibilityElementsHidden: true }, props.name);
  Ionicons.glyphMap = {};
  return { Ionicons };
});
