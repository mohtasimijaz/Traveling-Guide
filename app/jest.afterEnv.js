// Give screens up to 5 s to update before a test gives up (default 1 s). Fast machines still finish
// instantly; this only stops false failures when the computer is busy (e.g. Expo running alongside).
require('@testing-library/react-native').configure({ asyncUtilTimeout: 5000 });
